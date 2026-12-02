//! What NOTH currently shows, shared with the MCP server through files under `<home>`:
//! - `live.json`: the open workflow as on screen (unsaved edits included), its path and the selection.
//! - `inbox/<id>.json`: an edit the AI wants applied to the screen; the app applies it as an unsaved, undoable edit.
//! - `outbox/<id>.json`: the app's reply to that edit.
use crate::file::{atomic_write, read_retry};
use crate::model::Workflow;
use crate::{NothError, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// The app rewrites `live.json` at least this often while it is open.
pub const FRESH_MS: u64 = 6000;

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Live {
    /// When the app wrote this (ms since epoch).
    pub t: u64,
    pub path: String,
    #[serde(default)]
    pub untitled: bool,
    /// The screen has changes that are not saved to `path`.
    #[serde(default)]
    pub dirty: bool,
    /// Selected node / edge / frame ids.
    #[serde(default)]
    pub selected: Vec<String>,
    pub wf: Workflow,
}

impl Live {
    pub fn now(path: String, untitled: bool, dirty: bool, selected: Vec<String>, wf: Workflow) -> Live {
        Live { t: now_ms(), path, untitled, dirty, selected, wf }
    }
    /// The app is open and showing this.
    pub fn fresh(&self) -> bool {
        now_ms().saturating_sub(self.t) < FRESH_MS
    }
}

pub fn write_live(home: &Path, l: &Live) -> Result<()> {
    atomic_write(&home.join("live.json"), &serde_json::to_string(l)?)
}

pub fn read_live(home: &Path) -> Option<Live> {
    serde_json::from_str(&read_retry(&home.join("live.json")).ok()?).ok()
}

pub fn clear_live(home: &Path) {
    let _ = std::fs::remove_file(home.join("live.json"));
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Request {
    pub id: String,
    /// "put" or "del"
    pub op: String,
    pub args: Value,
}

/// Queue an edit for the app. Returns the request id.
pub fn send_request(home: &Path, op: &str, args: Value) -> Result<String> {
    let id = format!("{}-{}", now_ms(), std::process::id());
    let r = Request { id: id.clone(), op: op.into(), args };
    atomic_write(&home.join("inbox").join(format!("{id}.json")), &serde_json::to_string(&r)?)?;
    Ok(id)
}

/// Take (and remove) every queued request, oldest first. Used by the app.
pub fn take_requests(home: &Path) -> Vec<Request> {
    let dir = home.join("inbox");
    let Ok(rd) = std::fs::read_dir(&dir) else { return vec![] };
    let mut files: Vec<_> = rd.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
    files.sort();
    let mut out = vec![];
    for p in files {
        if let Ok(s) = read_retry(&p) {
            if let Ok(r) = serde_json::from_str::<Request>(&s) {
                out.push(r);
            }
        }
        let _ = std::fs::remove_file(&p);
    }
    out
}

/// The app's answer to request `id`.
pub fn write_reply(home: &Path, id: &str, r: std::result::Result<Value, String>) -> Result<()> {
    let v = match r {
        Ok(ok) => serde_json::json!({ "ok": ok }),
        Err(err) => serde_json::json!({ "err": err }),
    };
    atomic_write(&home.join("outbox").join(format!("{id}.json")), &v.to_string())
}

/// Wait for the app's answer. A request the app never picked up is withdrawn.
pub fn wait_reply(home: &Path, id: &str, timeout: Duration) -> Result<Value> {
    let p = home.join("outbox").join(format!("{id}.json"));
    let start = Instant::now();
    while start.elapsed() < timeout {
        if let Ok(s) = read_retry(&p) {
            let _ = std::fs::remove_file(&p);
            let v: Value = serde_json::from_str(&s)?;
            if let Some(e) = v.get("err").and_then(|e| e.as_str()) {
                return Err(NothError::Invalid(e.to_string()));
            }
            return Ok(v.get("ok").cloned().unwrap_or(Value::Null));
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    let _ = std::fs::remove_file(home.join("inbox").join(format!("{id}.json")));
    Err(NothError::Io("NOTH did not answer (is it still open?)".into()))
}
