use crate::history::{Commit, Event};
use crate::model::{Actor, Graph};
use crate::validate::parse_graph;
use crate::{NothError, Result};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;


#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProjectMeta {
    pub id: String,
    pub name: String,
    pub updated: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct Store {
    pub root: PathBuf,
}

struct LockGuard(fs::File);
impl Drop for LockGuard {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

fn slug(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
        .collect();
    let s = s.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-");
    if s.is_empty() { "project".into() } else { s }
}

/// Write via temp file + rename (retried: Windows may briefly refuse while a reader has the file open).
pub(crate) fn atomic_write(path: &Path, data: &str) -> Result<()> {
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    fs::write(&tmp, data)?;
    let mut last = None;
    for _ in 0..100 {
        match fs::rename(&tmp, path) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last = Some(e);
                std::thread::sleep(Duration::from_millis(10));
            }
        }
    }
    let _ = fs::remove_file(&tmp);
    Err(last.unwrap().into())
}

/// Read a file, retrying briefly (a concurrent rename can make it momentarily unavailable on Windows).
fn read_retry(path: &Path) -> std::io::Result<String> {
    let mut last = None;
    for _ in 0..50 {
        match fs::read_to_string(path) {
            Ok(s) => return Ok(s),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(e),
            Err(e) => {
                last = Some(e);
                std::thread::sleep(Duration::from_millis(10));
            }
        }
    }
    Err(last.unwrap())
}

impl Store {
    /// `NOTH_HOME` if set, else `%APPDATA%\NOTH` (or `~/.noth` elsewhere).
    pub fn open_default() -> Result<Store> {
        let root = if let Ok(h) = std::env::var("NOTH_HOME") {
            PathBuf::from(h)
        } else if let Ok(a) = std::env::var("APPDATA") {
            PathBuf::from(a).join("NOTH")
        } else {
            PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".into())).join(".noth")
        };
        Store::open(root)
    }

    pub fn open(root: PathBuf) -> Result<Store> {
        fs::create_dir_all(root.join("projects"))?;
        Ok(Store { root })
    }

    pub fn dir(&self, id: &str) -> PathBuf {
        self.root.join("projects").join(id)
    }

    pub fn list(&self) -> Result<Vec<ProjectMeta>> {
        let mut out = vec![];
        for ent in fs::read_dir(self.root.join("projects"))? {
            let d = ent?.path();
            if let Ok(s) = read_retry(&d.join("meta.json")) {
                if let Ok(mut m) = serde_json::from_str::<ProjectMeta>(&s) {
                    // `updated` = last graph write
                    if let Ok(t) = fs::metadata(d.join("graph.json")).and_then(|m| m.modified()) {
                        m.updated = t.into();
                    }
                    out.push(m);
                }
            }
        }
        out.sort_by(|a, b| b.updated.cmp(&a.updated));
        Ok(out)
    }

    pub fn meta(&self, id: &str) -> Result<ProjectMeta> {
        let s = read_retry(&self.dir(id).join("meta.json"))
            .map_err(|_| NothError::NotFound(format!("project {id}")))?;
        Ok(serde_json::from_str(&s)?)
    }

    pub fn create(&self, name: &str) -> Result<ProjectMeta> {
        let base = slug(name);
        let mut id = base.clone();
        let mut i = 2;
        loop {
            match fs::create_dir(self.dir(&id)) {
                Ok(()) => break,
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    id = format!("{base}-{i}");
                    i += 1;
                }
                Err(e) => return Err(e.into()),
            }
        }
        let m = ProjectMeta { id: id.clone(), name: name.into(), updated: Utc::now() };
        let d = self.dir(&id);
        fs::write(d.join("log.jsonl"), "")?;
        atomic_write(&d.join("graph.json"), &serde_json::to_string(&Graph::default())?)?;
        atomic_write(&d.join("meta.json"), &serde_json::to_string(&m)?)?;
        Ok(m)
    }

    /// Load the current graph (takes the project lock so it never sees a half-written file).
    pub fn load(&self, id: &str) -> Result<Graph> {
        let _lock = self.lock(id)?;
        self.load_unlocked(id)
    }

    fn load_unlocked(&self, id: &str) -> Result<Graph> {
        let p = self.dir(id).join("graph.json");
        let s = read_retry(&p).map_err(|_| NothError::NotFound(format!("project {id}")))?;
        match parse_graph(&s) {
            // The log is the source of truth: if it is ahead of graph.json (crash between the
            // log append and the graph write), rebuild from it.
            Ok(g) if self.last_seq(id)? <= g.seq => Ok(g),
            Ok(_) => self.recover(id),
            Err(e) => self.recover(id).map_err(|_| e),
        }
    }

    fn last_seq(&self, id: &str) -> Result<u64> {
        Ok(self.events_since(id, 0)?.last().map(|e| e.seq).unwrap_or(0))
    }

    /// Cut a partial (crash-truncated) last line so the next append starts on a clean line.
    fn repair_log(&self, id: &str) -> Result<()> {
        let p = self.dir(id).join("log.jsonl");
        let s = fs::read(&p)?;
        if s.is_empty() || s.ends_with(b"\n") {
            return Ok(());
        }
        let keep = s.iter().rposition(|b| *b == b'\n').map(|i| i + 1).unwrap_or(0);
        OpenOptions::new().write(true).open(&p)?.set_len(keep as u64)?;
        Ok(())
    }

    /// Rebuild a graph from the log (used when graph.json is corrupt).
    fn recover(&self, id: &str) -> Result<Graph> {
        let ev = self.events_since(id, 0)?;
        let last = ev.last().map(|e| e.seq).unwrap_or(0);
        crate::history::replay(&ev, last)
    }

    fn lock(&self, id: &str) -> Result<LockGuard> {
        let dir = self.dir(id);
        if !dir.is_dir() {
            return Err(NothError::NotFound(format!("project {id}")));
        }
        // OS file lock: released on drop or process exit, so a crash never leaves a stale lock.
        let f = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join(".lock"))?;
        // Blocking wait: the OS queues waiters fairly, and a holder that dies releases automatically.
        f.lock()?;
        Ok(LockGuard(f))
    }

    /// Lock → load → `f` → engine/drift → log events → save. Returns the closure result and the new seq.
    pub fn mutate<R>(
        &self,
        id: &str,
        by: Actor,
        f: impl FnOnce(&mut Graph, &mut Vec<Event>) -> Result<R>,
    ) -> Result<(R, u64)> {
        let _lock = self.lock(id)?;
        let prev = self.load_unlocked(id)?;
        let mut g = prev.clone();
        let mut ev = vec![];
        let r = f(&mut g, &mut ev)?;
        let last_commit = self.commits(id)?.last().map(|c| c.seq);
        crate::pipeline::after_write(&prev, &mut g, by, last_commit, &mut ev);
        self.write_events(id, &mut g, ev)?;
        Ok((r, g.seq))
    }

    fn write_events(&self, id: &str, g: &mut Graph, mut ev: Vec<Event>) -> Result<()> {
        let d = self.dir(id);
        if !ev.is_empty() {
            self.repair_log(id)?;
            let mut buf = String::new();
            for e in ev.iter_mut() {
                g.seq += 1;
                e.seq = g.seq;
                buf.push_str(&serde_json::to_string(e)?);
                buf.push('\n');
            }
            let mut f = OpenOptions::new().append(true).create(true).open(d.join("log.jsonl"))?;
            f.write_all(buf.as_bytes())?;
        }
        // Written in place under the lock; if a crash leaves it truncated, `load` rebuilds it from the log.
        fs::write(d.join("graph.json"), serde_json::to_string(g)?)?;
        Ok(())
    }

    pub fn events_since(&self, id: &str, seq: u64) -> Result<Vec<Event>> {
        let s = read_retry(&self.dir(id).join("log.jsonl"))?;
        let mut out = vec![];
        // Lines that don't parse (a crash-truncated tail, or a read racing an append) are skipped.
        for line in s.lines().filter(|l| !l.trim().is_empty()) {
            if let Ok(e) = serde_json::from_str::<Event>(line) {
                if e.seq > seq {
                    out.push(e);
                }
            }
        }
        Ok(out)
    }

    /// Commits, derived from the `commit` events in the log (no separate file to get out of sync).
    pub fn commits(&self, id: &str) -> Result<Vec<Commit>> {
        Ok(self
            .events_since(id, 0)?
            .into_iter()
            .filter(|e| e.op == "commit")
            .enumerate()
            .map(|(i, e)| Commit {
                c: i as u32 + 1,
                seq: e.seq,
                m: e.v.get("m").and_then(|m| m.as_str()).unwrap_or_default().to_string(),
                by: e.by,
                ts: e.ts,
            })
            .collect())
    }

    /// Named checkpoint: logs a `commit` event and clears drift flags (except skip).
    pub fn commit(&self, id: &str, m: &str, by: Actor) -> Result<Commit> {
        let msg = m.to_string();
        self.mutate(id, by, |g, ev| {
            crate::drift::clear_on_commit(g);
            ev.push(Event::new(by, "commit", None, serde_json::json!({ "m": msg })));
            Ok(())
        })?;
        self.commits(id)?.into_iter().rev().find(|c| c.m == m && c.by == by)
            .ok_or_else(|| NothError::Invalid("commit not recorded".into()))
    }

    /// Whole project (graph + log + commits) as compact JSON.
    pub fn export(&self, id: &str) -> Result<String> {
        let b = crate::history::Bundle {
            v: 1,
            meta: self.meta(id)?,
            graph: self.load(id)?,
            log: self.events_since(id, 0)?,
            commits: self.commits(id)?,
        };
        Ok(serde_json::to_string(&b)?)
    }

    /// Import a bundle as a NEW project. Rejects non-JSON, unknown versions, and graphs that don't match their log.
    pub fn import(&self, json: &str) -> Result<ProjectMeta> {
        let b: crate::history::Bundle = serde_json::from_str(json).map_err(|e| NothError::Json(e.to_string()))?;
        if b.v != 1 {
            return Err(NothError::Invalid(format!("unsupported bundle version {}", b.v)));
        }
        let strip = |g: &Graph| {
            let mut g = g.clone();
            g.nodes.iter_mut().for_each(|n| { n.t0 = None; n.t1 = None; });
            g
        };
        let last = b.log.last().map(|e| e.seq).unwrap_or(0);
        let r = crate::history::replay(&b.log, last)?;
        if strip(&r) != strip(&b.graph) {
            return Err(NothError::Invalid("graph does not match its log".into()));
        }
        let m = self.create(&format!("{} (imported)", b.meta.name))?;
        let d = self.dir(&m.id);
        let mut log = String::new();
        for e in &b.log {
            log.push_str(&serde_json::to_string(e)?);
            log.push('\n');
        }
        fs::write(d.join("log.jsonl"), log)?;
        fs::write(d.join("graph.json"), serde_json::to_string(&b.graph)?)?;
        Ok(m)
    }

    pub fn last_used(&self) -> Option<String> {
        let s = fs::read_to_string(self.root.join("state.json")).ok()?;
        let v: serde_json::Value = serde_json::from_str(&s).ok()?;
        v.get("last")?.as_str().map(Into::into)
    }

    pub fn set_last_used(&self, id: &str) -> Result<()> {
        atomic_write(&self.root.join("state.json"), &serde_json::json!({ "last": id }).to_string())
    }
}
