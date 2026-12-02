//! Watches the folder of the open workflow file. When the file changes on disk and the new content is
//! not what the app itself last wrote (i.e. the AI wrote it through MCP), emits `file-changed`.
use noth_core::model::Workflow;
use noth_core::validate::parse;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Default)]
pub struct Cur {
    pub path: Option<PathBuf>,
    /// Exact text last loaded or written by the app; equal content is never reported as a change.
    pub last: String,
}

#[derive(Serialize, Clone)]
struct Changed {
    path: String,
    wf: Workflow,
}

pub struct FileWatch {
    pub cur: Arc<Mutex<Cur>>,
    w: Mutex<Option<RecommendedWatcher>>,
    dir: Mutex<Option<PathBuf>>,
}

impl FileWatch {
    pub fn start(app: AppHandle) -> FileWatch {
        let cur: Arc<Mutex<Cur>> = Arc::default();
        let (tx, rx) = mpsc::channel::<notify::Result<notify::Event>>();
        let w = notify::recommended_watcher(tx).ok();
        let c = cur.clone();
        std::thread::spawn(move || loop {
            let Ok(_) = rx.recv() else { return };
            while rx.recv_timeout(Duration::from_millis(80)).is_ok() {}
            let path = c.lock().unwrap().path.clone();
            let Some(path) = path else { continue };
            let Ok(text) = std::fs::read_to_string(&path) else { continue };
            {
                let mut g = c.lock().unwrap();
                if g.path.as_ref() != Some(&path) || g.last == text {
                    continue;
                }
                // Half-written or invalid content is skipped; the next valid write comes through.
                let Ok(wf) = parse(&text) else { continue };
                g.last = text;
                let _ = app.emit("file-changed", Changed { path: path.to_string_lossy().into_owned(), wf });
            }
        });
        FileWatch { cur, w: Mutex::new(w), dir: Mutex::new(None) }
    }

    /// Switch to a new current file whose content (as the app knows it) is `text`.
    pub fn follow(&self, path: &Path, text: String) {
        {
            let mut g = self.cur.lock().unwrap();
            g.path = Some(path.to_path_buf());
            g.last = text;
        }
        let dir = path.parent().map(Path::to_path_buf);
        let mut old = self.dir.lock().unwrap();
        if *old == dir {
            return;
        }
        if let Some(w) = self.w.lock().unwrap().as_mut() {
            if let Some(o) = old.as_ref() {
                let _ = w.unwatch(o);
            }
            if let Some(d) = dir.as_ref() {
                let _ = w.watch(d, RecursiveMode::NonRecursive);
            }
        }
        *old = dir;
    }

    pub fn wrote(&self, text: String) {
        self.cur.lock().unwrap().last = text;
    }
}

/// Watches `<home>/inbox` for edits the AI sent through MCP and hands them to the UI as `ai-request`.
pub fn start_inbox(app: AppHandle, home: PathBuf) {
    let dir = home.join("inbox");
    let _ = std::fs::create_dir_all(&dir);
    // Requests left over from an earlier session are stale: their senders have given up.
    let _ = noth_core::live::take_requests(&home);
    std::thread::spawn(move || {
        let (tx, rx) = mpsc::channel::<notify::Result<notify::Event>>();
        let Ok(mut w) = notify::recommended_watcher(tx) else { return };
        if w.watch(&dir, RecursiveMode::NonRecursive).is_err() {
            return;
        }
        loop {
            let Ok(_) = rx.recv() else { return };
            while rx.recv_timeout(Duration::from_millis(30)).is_ok() {}
            for r in noth_core::live::take_requests(&home) {
                let _ = app.emit("ai-request", r);
            }
        }
    });
}
