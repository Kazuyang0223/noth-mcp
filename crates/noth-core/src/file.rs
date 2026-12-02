//! Workflow files on disk, and the app state (current file, recent files) shared by the app and MCP.
use crate::how::HOW_TO_FOLLOW;
use crate::model::{kind_def, Kind, Workflow};
use crate::validate::{parse, validate};
use crate::{NothError, Result};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const RECENT_MAX: usize = 5;

/// `NOTH_HOME` if set, else `%APPDATA%\NOTH` (or `~/.noth` elsewhere). Created if missing.
pub fn home() -> PathBuf {
    let root = if let Ok(h) = std::env::var("NOTH_HOME") {
        PathBuf::from(h)
    } else if let Ok(a) = std::env::var("APPDATA") {
        PathBuf::from(a).join("NOTH")
    } else {
        PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| ".".into())).join(".noth")
    };
    let _ = fs::create_dir_all(&root);
    root
}

/// Write via temp file + rename (retried: Windows may briefly refuse while a reader has the file open).
pub fn atomic_write(path: &Path, data: &str) -> Result<()> {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d)?;
    }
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
pub fn read_retry(path: &Path) -> std::io::Result<String> {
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

struct LockGuard(fs::File);
impl Drop for LockGuard {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

/// OS file lock per workflow path, kept in the temp folder so no junk appears next to the user's file.
fn lock(path: &Path) -> Result<LockGuard> {
    let abs = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let mut h = std::collections::hash_map::DefaultHasher::new();
    abs.to_string_lossy().to_lowercase().hash(&mut h);
    let dir = std::env::temp_dir().join("noth-locks");
    fs::create_dir_all(&dir)?;
    let f = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join(format!("{:016x}.lock", h.finish())))?;
    f.lock()?;
    Ok(LockGuard(f))
}

pub fn load(path: &Path) -> Result<Workflow> {
    let s = read_retry(path).map_err(|e| NothError::Io(format!("{}: {e}", path.display())))?;
    let mut w = parse(&s)?;
    upgrade(&mut w);
    Ok(w)
}

/// Bring files from older versions up to date: decisions gained `enable` and `done` (on top).
pub fn upgrade(w: &mut Workflow) {
    let def = kind_def(Kind::Decision);
    for n in w.nodes.iter_mut().filter(|n| n.kind == Kind::Decision) {
        for (id, ins) in [("en", true), ("done", false)] {
            let ports = if ins { &mut n.ins } else { &mut n.outs };
            if !ports.iter().any(|p| p.id == id) {
                let src = if ins { &def.ins } else { &def.outs };
                if let Some(p) = src.iter().find(|p| p.id == id) {
                    ports.insert(0, p.clone());
                }
            }
        }
    }
}

fn write(path: &Path, w: &mut Workflow) -> Result<String> {
    w.how = HOW_TO_FOLLOW.to_string();
    validate(w)?;
    let text = serde_json::to_string_pretty(w)? + "\n";
    atomic_write(path, &text)?;
    Ok(text)
}

/// Validate and save (adds `howToFollow`). Returns the exact text written.
pub fn save(path: &Path, w: &mut Workflow) -> Result<String> {
    let _l = lock(path)?;
    write(path, w)
}

/// Result of [`save_checked`].
#[derive(Debug)]
pub enum Saved {
    /// Written; the exact text on disk.
    Ok(String),
    /// Not written: the file changed since `expected` (e.g. the AI wrote it). The current disk text.
    Conflict(String),
}

/// Save only if the file still holds `expected` (what the caller last loaded or wrote), checked under the lock.
pub fn save_checked(path: &Path, w: &mut Workflow, expected: &str) -> Result<Saved> {
    let _l = lock(path)?;
    if let Ok(disk) = read_retry(path) {
        if disk != expected {
            return Ok(Saved::Conflict(disk));
        }
    }
    write(path, w).map(Saved::Ok)
}

/// Lock → load → `f` → save. Nothing is written if `f` or validation fails.
pub fn mutate<T>(path: &Path, f: impl FnOnce(&mut Workflow) -> Result<T>) -> Result<T> {
    let _l = lock(path)?;
    let mut w = load(path)?;
    let r = f(&mut w)?;
    write(path, &mut w)?;
    Ok(r)
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct AppState {
    #[serde(default)]
    pub current: Option<PathBuf>,
    #[serde(default)]
    pub recent: Vec<PathBuf>,
}

pub fn state(home: &Path) -> AppState {
    read_retry(&home.join("state.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn same(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy())
}

/// Make `path` the current file and put it first in the recent list (unique, at most 5, untitled excluded).
pub fn set_current(home: &Path, path: &Path) -> Result<AppState> {
    let mut s = state(home);
    s.current = Some(path.to_path_buf());
    s.recent.retain(|p| !same(p, path));
    if !is_untitled(home, path) {
        s.recent.insert(0, path.to_path_buf());
    }
    s.recent.truncate(RECENT_MAX);
    atomic_write(&home.join("state.json"), &serde_json::to_string(&s)?)?;
    Ok(s)
}

pub fn is_untitled(home: &Path, path: &Path) -> bool {
    path.starts_with(home.join("untitled"))
}

/// A fresh "Untitled" buffer file under `<home>/untitled`.
pub fn new_untitled(home: &Path) -> Result<PathBuf> {
    let dir = home.join("untitled");
    fs::create_dir_all(&dir)?;
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let mut i = 0;
    let p = loop {
        let p = dir.join(format!("{t}-{i}.json"));
        if !p.exists() {
            break p;
        }
        i += 1;
    };
    save(&p, &mut Workflow::empty("Untitled"))?;
    Ok(p)
}
