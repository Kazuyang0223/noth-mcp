//! Watches `<root>/projects/*/log.jsonl` and emits `graph-changed` to the UI (debounced 50 ms).
use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone)]
struct Changed {
    project: String,
    seq: u64,
    by: String,
}

fn last_event(log: &Path) -> Option<(u64, String)> {
    let s = std::fs::read_to_string(log).ok()?;
    let line = s.lines().rev().find(|l| !l.trim().is_empty())?;
    let v: serde_json::Value = serde_json::from_str(line).ok()?;
    // Report the actor of the last non-sys event in the final batch when possible.
    let by = s
        .lines()
        .rev()
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
        .take(50)
        .find(|e| e["by"] != "sys")
        .and_then(|e| e["by"].as_str().map(String::from))
        .unwrap_or_else(|| "sys".into());
    Some((v["seq"].as_u64()?, by))
}

pub fn start(app: AppHandle, root: PathBuf) {
    std::thread::spawn(move || {
        let (tx, rx) = mpsc::channel();
        let Ok(mut w) = notify::recommended_watcher(tx) else { return };
        if w.watch(&root, RecursiveMode::Recursive).is_err() {
            return;
        }
        loop {
            let Ok(first) = rx.recv() else { return };
            let mut dirty: HashSet<String> = HashSet::new();
            let mut take = |ev: notify::Result<notify::Event>| {
                if let Ok(ev) = ev {
                    for p in ev.paths {
                        if p.file_name().map(|n| n == "log.jsonl").unwrap_or(false) {
                            if let Some(id) = p.parent().and_then(|d| d.file_name()) {
                                dirty.insert(id.to_string_lossy().into_owned());
                            }
                        }
                    }
                }
            };
            take(first);
            while let Ok(ev) = rx.recv_timeout(Duration::from_millis(50)) {
                take(ev);
            }
            for project in dirty {
                if let Some((seq, by)) = last_event(&root.join(&project).join("log.jsonl")) {
                    let _ = app.emit("graph-changed", Changed { project, seq, by });
                }
            }
        }
    });
}
