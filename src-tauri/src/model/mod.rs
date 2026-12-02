//! Local Decisions model: install, ON/OFF, and answering questions with llama.cpp.
pub mod decide;
pub mod install;
pub mod pins;
pub mod server;

use decide::Opt;
use serde::Serialize;
use server::Model;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Instant;
use tauri::{AppHandle, Emitter, State};

type R<T> = Result<T, String>;

#[derive(Serialize, Clone)]
pub struct Progress {
    done: u64,
    total: u64,
}

#[derive(Serialize)]
pub struct Status {
    installed: bool,
    on: bool,
    installing: Option<Progress>,
}

#[tauri::command]
pub fn model_status(m: State<'_, Arc<Model>>) -> Status {
    let dir = m.dir();
    Status {
        installed: install::installed(&dir),
        on: install::ready(&dir).is_some_and(|r| r.on),
        installing: m.installing.lock().unwrap().map(|(done, total)| Progress { done, total }),
    }
}

#[derive(Serialize, Clone)]
struct Done {
    ok: bool,
    err: Option<String>,
}

/// Starts the download in the background: `model-progress` while it runs, then `model-done`.
#[tauri::command]
pub fn model_install(app: AppHandle, m: State<'_, Arc<Model>>) -> R<()> {
    {
        let mut g = m.installing.lock().unwrap();
        if g.is_some() {
            return Ok(());
        }
        *g = Some((0, pins::LLAMA.size + pins::MODEL.size));
    }
    m.cancel.store(false, Ordering::SeqCst);
    let m = m.inner().clone();
    std::thread::spawn(move || {
        m.stop();
        let mut last = Instant::now();
        let res = install::install(
            &m.dir(),
            &mut |done, total| {
                *m.installing.lock().unwrap() = Some((done, total));
                if last.elapsed().as_millis() >= 250 || done == total {
                    last = Instant::now();
                    let _ = app.emit("model-progress", Progress { done, total });
                }
            },
            &|| m.cancel.load(Ordering::SeqCst),
        );
        *m.installing.lock().unwrap() = None;
        let _ = app.emit("model-done", Done { ok: res.is_ok(), err: res.err() });
    });
    Ok(())
}

#[tauri::command]
pub fn model_cancel(m: State<'_, Arc<Model>>) {
    m.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn model_remove(m: State<'_, Arc<Model>>) -> R<()> {
    m.stop();
    install::remove(&m.dir())
}

#[tauri::command]
pub fn model_set_on(m: State<'_, Arc<Model>>, on: bool) -> R<()> {
    install::set_on(&m.dir(), on)?;
    if !on {
        m.stop();
    }
    Ok(())
}

/// Probability of each option (same order). One question at a time.
#[tauri::command]
pub async fn model_decide(m: State<'_, Arc<Model>>, state: String, question: String, options: Vec<Opt>) -> R<Vec<f64>> {
    let m = m.inner().clone();
    tauri::async_runtime::spawn_blocking(move || m.decide(&state, &question, &options)).await.map_err(|e| e.to_string())?
}
