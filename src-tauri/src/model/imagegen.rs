//! Running image models: sd-server start arguments, the generation job, 4K upscaling, the temp folder.
use super::image::{image_entry, parse_job, request, size, ImageCfgIn, ImageEntry, JobState};
use super::pins::Pin;
use super::server::{free_port, launch, Model, Running};
use super::state::{self, Backend, SD_CLI_EXE, SD_SERVER_EXE};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Where an image model's file is kept: `<role>.<ext>` (diffusion.gguf, llm.gguf, vae.safetensors …).
pub fn image_file(dir: &Path, role: &str, pin: &Pin) -> PathBuf {
    let ext = pin.url.rsplit('.').next().unwrap_or("bin");
    dir.join(format!("{role}.{ext}"))
}

/// sd-server arguments. Weights wait in RAM (`--offload-to-cpu`) on a GPU whose VRAM is unknown or too small.
pub fn sd_args(dir: &Path, e: &ImageEntry, port: u16, backend: Backend, vram_gb: Option<f64>) -> Vec<String> {
    let mut a: Vec<String> = vec!["--listen-ip".into(), "127.0.0.1".into(), "--listen-port".into(), port.to_string()];
    for (role, pin) in e.files {
        let flag = match *role {
            "diffusion" => "--diffusion-model",
            "llm" => "--llm",
            "llm_vision" => "--llm_vision",
            "vae" => "--vae",
            _ => continue,
        };
        a.push(flag.into());
        a.push(image_file(dir, role, pin).to_string_lossy().into_owned());
    }
    if backend.gpu() && vram_gb.is_none_or(|v| e.mem_gb > v) {
        a.push("--offload-to-cpu".into());
    }
    a
}

pub(crate) fn spawn_sd(root: &Path, backend: Backend, id: &str) -> Result<Running, String> {
    let e = image_entry(id).ok_or_else(|| format!("unknown image model {id}"))?;
    if !state::sd_runtime_ready(root, backend) {
        return Err(format!("the {} image runtime is not installed", backend.name()));
    }
    if !state::image_ready(root, id) {
        return Err(format!("{} is not installed", e.name));
    }
    let rt = state::sd_runtime_dir(root, backend);
    let port = free_port()?;
    let mut cmd = Command::new(rt.join(SD_SERVER_EXE));
    cmd.current_dir(&rt).args(sd_args(&state::model_dir(root, id), e, port, backend, state::load(root).vram_gb));
    launch(cmd, port, "/sdcpp/v1/capabilities")
}

/// Taken when an image job starts; it is cancelled once ■ Stop is pressed after that.
#[derive(Clone, Copy)]
pub struct ImageToken(u64);
impl ImageToken {
    pub fn cancelled(self, m: &Model) -> bool {
        m.image_stops.load(Ordering::SeqCst) != self.0
    }
}

impl Model {
    pub fn image_token(&self) -> ImageToken {
        ImageToken(self.image_stops.load(Ordering::SeqCst))
    }
    /// ■ Stop: cancel every image job already started or waiting.
    pub fn cancel_images(&self) {
        self.image_stops.fetch_add(1, Ordering::SeqCst);
    }
}

/// Progress while an image job runs: (image, count, step, steps).
pub type OnImage<'a> = &'a dyn Fn(u32, u32, u32, u32);

fn stamp() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

impl Model {
    /// Make the node's images. Waits its turn in the shared queue (the loaded LLM is stopped first).
    /// `image`: a data URL to redraw from. Returns the files written to `images-tmp`.
    pub fn gen_image(&self, id: &str, c: &ImageCfgIn, prompt: &str, image: Option<&str>, keep: bool, on: OnImage) -> Result<Vec<PathBuf>, String> {
        let root = self.root();
        let s = state::load(&root);
        let e = image_entry(id).ok_or_else(|| format!("unknown image model {id}"))?;
        if !(s.images.iter().any(|x| x == id) && state::image_ready(&root, id)) {
            return Err(format!("{} is not installed", e.name));
        }
        if !s.image_on {
            return Err("image generation is OFF".into());
        }
        let sz = size(&c.ratio, &c.quality, e.max_px)?;
        if sz.upscale && !state::upscaler_path(&root).is_file() {
            return Err("4K needs the upscaler; install it from the Gen Image settings".into());
        }
        let body = request(c, e, &sz, prompt, image);
        let count = c.count.clamp(1, 4) as u32;
        let ext = match c.format.as_str() {
            "jpg" => "jpg",
            "webp" => "webp",
            _ => "png",
        };
        let token = self.image_token();
        self.run(id, keep, |port| {
            if token.cancelled(self) {
                return Err("cancelled".into());
            }
            let base = format!("http://127.0.0.1:{port}/sdcpp/v1");
            let sub: Value = match ureq::post(&format!("{base}/img_gen")).timeout(Duration::from_secs(30)).send_json(body) {
                Ok(r) => r.into_json().map_err(|e| e.to_string())?,
                Err(ureq::Error::Status(_, r)) => {
                    let v: Value = r.into_json().unwrap_or(Value::Null);
                    return Err(v["error"]["message"].as_str().or(v["message"].as_str()).unwrap_or("the image model refused the request").to_string());
                }
                Err(e) => return Err(format!("the image model did not answer: {e}")),
            };
            let job = sub["id"].as_str().ok_or("the image model gave no job id")?.to_string();
            let mut asked_cancel = false;
            let pngs = loop {
                if token.cancelled(self) && !asked_cancel {
                    asked_cancel = true;
                    let _ = ureq::post(&format!("{base}/jobs/{job}/cancel")).timeout(Duration::from_secs(5)).call();
                }
                let v: Value = ureq::get(&format!("{base}/jobs/{job}"))
                    .timeout(Duration::from_secs(10))
                    .call()
                    .map_err(|e| format!("the image model stopped answering: {e}"))?
                    .into_json()
                    .map_err(|e| e.to_string())?;
                match parse_job(&v) {
                    JobState::Running { image, step, steps } => on(image.min(count), count, step, steps),
                    JobState::Done(imgs) => break imgs,
                    JobState::Failed(msg) => return Err(msg),
                    JobState::Cancelled => return Err("cancelled".into()),
                }
                std::thread::sleep(Duration::from_millis(500));
            };
            let dir = state::images_tmp(&root);
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let t = stamp();
            let mut out = vec![];
            for (i, bytes) in pngs.iter().enumerate() {
                if !sz.upscale {
                    let p = dir.join(format!("{t}-{}.{ext}", i + 1));
                    fs::write(&p, bytes).map_err(|e| e.to_string())?;
                    out.push(p);
                    continue;
                }
                if token.cancelled(self) {
                    return Err("cancelled".into());
                }
                on(i as u32 + 1, count, 0, 0);
                let small = dir.join(format!("{t}-{}-base.png", i + 1));
                fs::write(&small, bytes).map_err(|e| e.to_string())?;
                let p = dir.join(format!("{t}-{}.{ext}", i + 1));
                let r = upscale(&root, state::load(&root).backend, &small, &p);
                let _ = fs::remove_file(&small);
                r?;
                out.push(p);
            }
            Ok(out)
        })
        .inspect(|_| tmp_trim(&root, 1 << 30))
    }
}

/// What switching to `b` must download: the LLM runtime if missing, and the image runtime too when image models are installed.
pub fn backend_job(root: &Path, b: Backend) -> super::install::Job {
    let s = state::load(root);
    super::install::Job {
        runtime: (!state::runtime_ready(root, b)).then_some(b),
        sd: (!s.images.is_empty() && !state::sd_runtime_ready(root, b)).then(|| super::install::sd_plan(root, b)),
        ..super::install::Job::none()
    }
}

/// ESRGAN ×4 with sd-cli (the 4K step). The output format follows the file extension.
fn upscale(root: &Path, backend: Backend, input: &Path, output: &Path) -> Result<(), String> {
    let rt = state::sd_runtime_dir(root, backend);
    let mut cmd = Command::new(rt.join(SD_CLI_EXE));
    cmd.current_dir(&rt)
        .args(["-M", "upscale", "--upscale-model"])
        .arg(state::upscaler_path(root))
        .arg("-i")
        .arg(input)
        .arg("-o")
        .arg(output);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let st = cmd.output().map_err(|e| format!("could not start the upscaler: {e}"))?;
    if !st.status.success() || !output.is_file() {
        return Err("the 4K upscale failed (try 1080p)".into());
    }
    Ok(())
}

/// Delete every generated image (at start and exit).
pub fn tmp_clear(root: &Path) {
    let _ = fs::remove_dir_all(state::images_tmp(root));
}

/// Keep the generated images under `limit` bytes, deleting the oldest first.
pub fn tmp_trim(root: &Path, limit: u64) {
    let Ok(rd) = fs::read_dir(state::images_tmp(root)) else { return };
    let mut files: Vec<(SystemTime, u64, PathBuf)> = rd
        .flatten()
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            m.is_file().then(|| (m.modified().unwrap_or(UNIX_EPOCH), m.len(), e.path()))
        })
        .collect();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    files.sort_by_key(|f| f.0);
    for (_, len, p) in files {
        if total <= limit {
            break;
        }
        if fs::remove_file(&p).is_ok() {
            total -= len;
        }
    }
}
