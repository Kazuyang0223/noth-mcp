//! Runs one llama-server at a time. Every question waits its turn in one queue; the server is swapped when
//! the next question needs another model, and stopped as soon as nobody is waiting.
use super::decide::{probs, prompt, Opt};
use super::queue::Queue;
use super::state::{self, Backend, MMPROJ_FILE, MODEL_FILE, SERVER_EXE};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// A started model server. Dropping it stops the process.
pub struct Running {
    pub port: u16,
    alive: Box<dyn FnMut() -> bool + Send>,
    kill: Box<dyn FnMut() + Send>,
}

impl Drop for Running {
    fn drop(&mut self) {
        (self.kill)();
    }
}

/// Starts a server for (backend, model id). Replaced by a fake in tests.
pub type Spawner = Box<dyn Fn(&Path, Backend, &str) -> Result<Running, String> + Send + Sync>;

/// What an install job is doing (shown as a percent).
#[derive(Clone)]
pub struct Installing {
    pub what: String,
    pub done: u64,
    pub total: u64,
}

pub struct Model {
    pub home: PathBuf,
    queue: Queue,
    cur: Mutex<Option<(String, Backend, Running)>>,
    spawner: Spawner,
    pub installing: Mutex<Option<Installing>>,
    pub cancel: AtomicBool,
    /// Bumped by ■ Stop: every image job started before it is cancelled.
    pub image_stops: std::sync::atomic::AtomicU64,
}

impl Model {
    pub fn new(home: PathBuf) -> Arc<Model> {
        Model::with_spawner(home, Box::new(spawn_any))
    }

    pub fn with_spawner(home: PathBuf, spawner: Spawner) -> Arc<Model> {
        let root = state::root(&home);
        let _ = state::migrate_v03(&root);
        Arc::new(Model { home, queue: Queue::default(), cur: Mutex::new(None), spawner, installing: Mutex::new(None), cancel: Default::default(), image_stops: Default::default() })
    }

    pub fn root(&self) -> PathBuf {
        state::root(&self.home)
    }

    pub fn stop(&self) {
        *self.cur.lock().unwrap() = None;
    }

    /// Wait for our turn, make sure `id` is the loaded model, run `f` with its port.
    /// Afterwards the server stops unless someone is waiting or the caller says more is coming (`keep`).
    pub fn run<T>(&self, id: &str, keep: bool, f: impl FnOnce(u16) -> Result<T, String>) -> Result<T, String> {
        let _turn = self.queue.enter();
        let port = self.ensure(id);
        let r = port.and_then(f);
        if !keep && self.queue.waiting() == 0 {
            self.stop();
        }
        r
    }

    fn ensure(&self, id: &str) -> Result<u16, String> {
        let backend = state::load(&self.root()).backend;
        let mut g = self.cur.lock().unwrap();
        if let Some((cid, cb, r)) = g.as_mut() {
            if cid == id && *cb == backend && (r.alive)() {
                return Ok(r.port);
            }
        }
        *g = None; // stop the previous model before loading the next one
        let r = (self.spawner)(&self.root(), backend, id)?;
        let port = r.port;
        *g = Some((id.to_string(), backend, r));
        Ok(port)
    }

    /// Local LLM chat turn, streamed: `on(reasoning, answer)` gets each new piece as it arrives.
    /// `think` is ignored for models that cannot switch reasoning.
    pub fn chat(&self, id: &str, messages: &[Value], think: Option<bool>, tools: &[Value], keep: bool, on: &dyn Fn(&str, &str)) -> Result<super::chat::Reply, String> {
        let root = self.root();
        let s = state::load(&root);
        let e = super::catalog::entry(id).ok_or_else(|| format!("unknown model {id}"))?;
        if !(s.installed.iter().any(|x| x == id) && state::model_ready(&root, id)) {
            return Err(format!("{} is not installed", e.name));
        }
        if !s.llm_on {
            return Err("Local LLM is OFF".into());
        }
        let body = super::chat::body(messages, think.filter(|_| e.think), tools, true);
        self.run(id, keep, |port| {
            let r = match ureq::post(&format!("http://127.0.0.1:{port}/v1/chat/completions")).timeout(Duration::from_secs(900)).send_json(body) {
                Ok(r) => r,
                Err(ureq::Error::Status(_, r)) => return super::chat::parse_reply(&r.into_json().unwrap_or(Value::Null)),
                Err(e) => return Err(format!("the model did not answer: {e}")),
            };
            let mut st = super::chat::Stream::default();
            for line in std::io::BufRead::lines(std::io::BufReader::new(r.into_reader())) {
                let line = line.map_err(|e| format!("the model stopped answering: {e}"))?;
                let (rs, c) = st.line(&line);
                if !rs.is_empty() || !c.is_empty() {
                    on(&rs, &c);
                }
            }
            super::chat::parse_reply(&st.finish())
        })
    }

    /// Decisions model: probability of each option.
    pub fn decide(&self, st: &str, question: &str, opts: &[Opt], keep: bool) -> Result<Vec<f64>, String> {
        if opts.is_empty() || opts.len() > 10 {
            return Err("a decision needs 1 to 10 options".into());
        }
        let root = self.root();
        let s = state::load(&root);
        if !(state::model_ready(&root, state::DECISIONS) && state::runtime_ready(&root, s.backend)) {
            return Err("the Decisions model is not installed".into());
        }
        if !s.decisions_on {
            return Err("the Decisions model is OFF".into());
        }
        let body = json!({ "prompt": prompt(st, question, opts), "n_predict": 1, "n_probs": 20, "temperature": 0.0, "cache_prompt": true });
        self.run(state::DECISIONS, keep, |port| {
            let v: Value = ureq::post(&format!("http://127.0.0.1:{port}/completion"))
                .timeout(Duration::from_secs(300))
                .send_json(body)
                .map_err(|e| format!("the model did not answer: {e}"))?
                .into_json()
                .map_err(|e| e.to_string())?;
            probs(&top_tokens(&v), opts.len())
        })
    }
}

/// Context size per model: decisions are one short prompt; LLM work needs room for files and chat.
fn ctx(id: &str) -> u32 {
    if id == state::DECISIONS {
        2048
    } else {
        16384
    }
}

/// Image models run on sd-server, everything else on llama-server.
fn spawn_any(root: &Path, backend: Backend, id: &str) -> Result<Running, String> {
    if super::image::image_entry(id).is_some() {
        super::imagegen::spawn_sd(root, backend, id)
    } else {
        spawn_llama(root, backend, id)
    }
}

pub(crate) fn free_port() -> Result<u16, String> {
    std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map_err(|e| e.to_string()).map(|a| a.port())
}

/// Start a server process (no window) and wait until `GET ready` answers 200.
pub(crate) fn launch(mut cmd: Command, port: u16, ready: &str) -> Result<Running, String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let child = cmd.spawn().map_err(|e| format!("could not start the model: {e}"))?;
    let child = Arc::new(Mutex::new(child));
    let (a, k) = (child.clone(), child.clone());
    let mut running = Running {
        port,
        alive: Box::new(move || matches!(a.lock().unwrap().try_wait(), Ok(None))),
        kill: Box::new(move || {
            let mut c: std::sync::MutexGuard<'_, Child> = k.lock().unwrap();
            let _ = c.kill();
            let _ = c.wait();
        }),
    };
    let t0 = Instant::now();
    loop {
        if !(running.alive)() {
            return Err("the model stopped while loading (not enough memory?)".into());
        }
        let ok = ureq::get(&format!("http://127.0.0.1:{port}{ready}"))
            .timeout(Duration::from_secs(2))
            .call()
            .is_ok_and(|r| r.status() == 200);
        if ok {
            return Ok(running);
        }
        if t0.elapsed() > Duration::from_secs(300) {
            return Err("the model took too long to load".into());
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

fn spawn_llama(root: &Path, backend: Backend, id: &str) -> Result<Running, String> {
    let rt = state::runtime_dir(root, backend);
    let md = state::model_dir(root, id);
    if !state::runtime_ready(root, backend) {
        return Err(format!("the {} runtime is not installed", backend.name()));
    }
    if !state::model_ready(root, id) {
        return Err(format!("model {id} is not installed"));
    }
    let port = free_port()?;
    let mut cmd = Command::new(rt.join(SERVER_EXE));
    cmd.current_dir(&rt)
        .arg("-m")
        .arg(md.join(MODEL_FILE))
        .args(["--host", "127.0.0.1", "--port", &port.to_string(), "-c", &ctx(id).to_string(), "--no-webui", "-np", "1", "--jinja"])
        .args(["-ngl", if backend.gpu() { "99" } else { "0" }]);
    if md.join(MMPROJ_FILE).is_file() {
        cmd.arg("--mmproj").arg(md.join(MMPROJ_FILE));
    }
    launch(cmd, port, "/health")
}

/// (token, logprob) of the first generated token, from a llama-server /completion reply.
pub fn top_tokens(v: &Value) -> Vec<(String, f64)> {
    let first = &v["completion_probabilities"][0];
    if let Some(a) = first["top_logprobs"].as_array() {
        return a.iter().filter_map(|t| Some((t["token"].as_str()?.to_string(), t["logprob"].as_f64()?))).collect();
    }
    if let Some(a) = first["probs"].as_array() {
        return a
            .iter()
            .filter_map(|t| Some((t["tok_str"].as_str()?.to_string(), t["prob"].as_f64()?.max(1e-12).ln())))
            .collect();
    }
    vec![]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU16, Ordering};

    /// A fake server that records starts and stops.
    fn fake(log: Arc<Mutex<Vec<String>>>) -> Spawner {
        let port = Arc::new(AtomicU16::new(1000));
        Box::new(move |_, b, id| {
            log.lock().unwrap().push(format!("start {id} {}", b.name()));
            let (l, name) = (log.clone(), id.to_string());
            Ok(Running {
                port: port.fetch_add(1, Ordering::SeqCst),
                alive: Box::new(|| true),
                kill: Box::new(move || l.lock().unwrap().push(format!("stop {name}"))),
            })
        })
    }

    fn model() -> (tempfile::TempDir, Arc<Model>, Arc<Mutex<Vec<String>>>) {
        let d = tempfile::tempdir().unwrap();
        let log = Arc::new(Mutex::new(vec![]));
        let m = Model::with_spawner(d.path().to_path_buf(), fake(log.clone()));
        (d, m, log)
    }

    #[test]
    fn stops_when_queue_empty_unless_kept() {
        let (_d, m, log) = model();
        m.run("a", true, |_| Ok(())).unwrap();
        assert_eq!(*log.lock().unwrap(), vec!["start a cpu"]);
        m.run("a", false, |_| Ok(())).unwrap();
        assert_eq!(*log.lock().unwrap(), vec!["start a cpu", "stop a"], "same model reused, then stopped");
    }

    #[test]
    fn swap_stops_previous() {
        let (_d, m, log) = model();
        m.run("a", true, |_| Ok(())).unwrap();
        m.run("b", false, |_| Ok(())).unwrap();
        assert_eq!(*log.lock().unwrap(), vec!["start a cpu", "stop a", "start b cpu", "stop b"]);
    }

    #[test]
    fn backend_change_restarts() {
        let (d, m, log) = model();
        m.run("a", true, |_| Ok(())).unwrap();
        let root = state::root(d.path());
        let mut s = state::load(&root);
        s.backend = Backend::Vulkan;
        state::save(&root, &s).unwrap();
        m.run("a", false, |_| Ok(())).unwrap();
        assert_eq!(*log.lock().unwrap(), vec!["start a cpu", "stop a", "start a vulkan", "stop a"]);
    }

    #[test]
    fn decide_refuses_when_not_installed() {
        let (_d, m, _) = model();
        let e = m.decide("x", "y?", &[Opt { name: "a".into(), means: String::new() }], false).unwrap_err();
        assert!(e.contains("not installed"), "{e}");
    }

    #[test]
    fn reads_top_logprobs() {
        let v = json!({"completion_probabilities":[{"top_logprobs":[{"token":"A","logprob":-0.1},{"token":"B","logprob":-2.5}]}]});
        assert_eq!(top_tokens(&v), vec![("A".to_string(), -0.1), ("B".to_string(), -2.5)]);
    }

    /// Real model: `NOTH_SMOKE_HOME=<home with model/> cargo test -p noth smoke -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn smoke_real_model() {
        let home = std::env::var("NOTH_SMOKE_HOME").expect("NOTH_SMOKE_HOME");
        let m = Model::new(home.into());
        let opts = |v: &[(&str, &str)]| v.iter().map(|(n, w)| Opt { name: n.to_string(), means: w.to_string() }).collect::<Vec<_>>();
        let p = m
            .decide(
                "My payout has failed three days in a row and support chat keeps timing out. I need this fixed today.",
                "Which team should handle this message?",
                &opts(&[("billing", "Payments, payouts, invoices, refunds"), ("technical", "Bugs, outages, integrations, API errors"), ("sales", "Pricing, upgrades, new accounts")]),
                false,
            )
            .unwrap();
        println!("choice {p:?}");
        assert!(p[0] > 0.5, "{p:?}");
    }
}
