//! Tauri commands: open/save workflow files. Validation and writing live in noth-core.
use crate::watcher::FileWatch;
use noth_core::file::{self, is_untitled, load, new_untitled, save, save_checked, set_current, state, Saved};
use noth_core::model::Workflow;
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::State;

type R<T> = Result<T, String>;
fn e<E: std::fmt::Display>(x: E) -> String {
    x.to_string()
}

pub struct Home(pub PathBuf);

#[derive(Serialize)]
pub struct Opened {
    path: String,
    wf: Workflow,
    untitled: bool,
    recent: Vec<String>,
}

fn opened(home: &Path, fw: &FileWatch, path: &Path) -> R<Opened> {
    let text = file::read_retry(path).map_err(|x| format!("{}: {x}", path.display()))?;
    let wf = noth_core::validate::parse(&text).map_err(e)?;
    let st = set_current(home, path).map_err(e)?;
    fw.follow(path, text);
    Ok(Opened {
        path: path.to_string_lossy().into_owned(),
        wf,
        untitled: is_untitled(home, path),
        recent: st.recent.iter().map(|p| p.to_string_lossy().into_owned()).collect(),
    })
}

/// Opens the last file if it still loads, otherwise a new untitled one. Stale untitled buffers are removed.
#[tauri::command]
pub async fn wf_boot(h: State<'_, Home>, fw: State<'_, FileWatch>) -> R<Opened> {
    let cur = state(&h.0).current.filter(|p| load(p).is_ok());
    if let Ok(rd) = std::fs::read_dir(h.0.join("untitled")) {
        for f in rd.flatten() {
            if Some(f.path()) != cur {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }
    let p = match cur {
        Some(p) => p,
        None => new_untitled(&h.0).map_err(e)?,
    };
    opened(&h.0, &fw, &p)
}

#[tauri::command]
pub async fn wf_new(h: State<'_, Home>, fw: State<'_, FileWatch>) -> R<Opened> {
    let p = new_untitled(&h.0).map_err(e)?;
    opened(&h.0, &fw, &p)
}

#[tauri::command]
pub async fn wf_open(h: State<'_, Home>, fw: State<'_, FileWatch>, path: String) -> R<Opened> {
    opened(&h.0, &fw, Path::new(&path))
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SaveRes {
    Saved(Workflow),
    /// The file changed on disk (the AI wrote it) since the app last saw it: nothing was written.
    /// The UI merges this version in and saves again.
    Conflict(Workflow),
}

#[tauri::command]
pub async fn wf_save(fw: State<'_, FileWatch>, path: String, mut wf: Workflow) -> R<SaveRes> {
    let expected = fw.cur.lock().unwrap().last.clone();
    match save_checked(Path::new(&path), &mut wf, &expected).map_err(e)? {
        Saved::Ok(text) => {
            fw.wrote(text);
            Ok(SaveRes::Saved(wf))
        }
        Saved::Conflict(disk) => {
            let theirs = noth_core::validate::parse(&disk).map_err(e)?;
            fw.wrote(disk);
            Ok(SaveRes::Conflict(theirs))
        }
    }
}

#[tauri::command]
pub async fn wf_save_as(h: State<'_, Home>, fw: State<'_, FileWatch>, from: String, to: String, mut wf: Workflow) -> R<Opened> {
    let to = PathBuf::from(to);
    save(&to, &mut wf).map_err(e)?;
    let from = PathBuf::from(from);
    if is_untitled(&h.0, &from) && from != to {
        let _ = std::fs::remove_file(&from);
    }
    opened(&h.0, &fw, &to)
}

/// Throws away an untitled buffer (no-op for real files).
#[tauri::command]
pub async fn wf_discard(h: State<'_, Home>, path: String) -> R<()> {
    let p = PathBuf::from(path);
    if is_untitled(&h.0, &p) {
        let _ = std::fs::remove_file(p);
    }
    Ok(())
}

#[tauri::command]
pub async fn mcp_path() -> R<String> {
    let exe = std::env::current_exe().map_err(e)?;
    let name = if cfg!(windows) { "noth-mcp.exe" } else { "noth-mcp" };
    Ok(exe.parent().unwrap().join(name).to_string_lossy().into_owned())
}

/// Publish what the screen shows, for the MCP server (`get` reads it; edits are sent back as requests).
#[tauri::command]
pub async fn wf_live(h: State<'_, Home>, path: String, untitled: bool, dirty: bool, selected: Vec<String>, wf: Workflow) -> R<()> {
    noth_core::live::write_live(&h.0, &noth_core::live::Live::now(path, untitled, dirty, selected, wf)).map_err(e)
}

#[derive(Serialize)]
pub struct Applied {
    wf: Workflow,
    result: serde_json::Value,
}

/// Apply an AI edit (`put` / `del`, same rules as MCP on files) to the on-screen workflow.
#[tauri::command]
pub async fn wf_apply(mut wf: Workflow, op: String, args: serde_json::Value) -> R<Applied> {
    let result = match op.as_str() {
        "put" => {
            let req: noth_core::edit::PutReq = serde_json::from_value(args).map_err(e)?;
            serde_json::json!({ "ids": noth_core::edit::put(&mut wf, req).map_err(e)? })
        }
        "del" => {
            let ids: Vec<String> = serde_json::from_value(args["ids"].clone()).map_err(e)?;
            serde_json::json!({ "removed": noth_core::edit::del(&mut wf, &ids).map_err(e)? })
        }
        other => return Err(format!("unknown edit {other}")),
    };
    Ok(Applied { wf, result })
}

#[tauri::command]
pub async fn wf_reply(h: State<'_, Home>, id: String, ok: Option<serde_json::Value>, err: Option<String>) -> R<()> {
    noth_core::live::write_reply(&h.0, &id, match err {
        Some(x) => Err(x),
        None => Ok(ok.unwrap_or(serde_json::Value::Null)),
    })
    .map_err(e)
}

/// Likely mistakes in the on-screen workflow (same as MCP `get {as:"check"}`), for NOTH Chat.
#[tauri::command]
pub async fn wf_check(wf: Workflow) -> Vec<noth_core::check::Issue> {
    noth_core::check::check(&wf)
}
