//! Local models: the Decisions model and Local LLMs, one shared llama.cpp runtime (CPU / Vulkan / CUDA),
//! one model loaded at a time, one queue for every question.
pub mod catalog;
pub mod chat;
pub mod decide;
pub mod image;
#[cfg(test)]
mod image_tests;
pub mod imagegen;
#[cfg(test)]
mod imagegen_tests;
pub mod install;
pub mod pins;
pub mod queue;
pub mod server;
pub mod state;
pub mod sysinfo;

use decide::Opt;
use install::Job;
use serde::Serialize;
use server::{Installing, Model};
use state::Backend;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Instant;
use tauri::{AppHandle, Emitter, State};

type R<T> = Result<T, String>;

#[derive(Serialize, Clone)]
pub struct Progress {
    what: String,
    done: u64,
    total: u64,
}

#[derive(Serialize, Clone)]
struct Done {
    what: String,
    ok: bool,
    err: Option<String>,
}

/// Run one download job in the background: `model-progress` while it runs, then `model-done`.
/// One job at a time.
fn start_job(app: AppHandle, m: &Arc<Model>, what: String, job: Job, after: impl FnOnce(&Model) -> R<()> + Send + 'static) -> R<()> {
    {
        let mut g = m.installing.lock().unwrap();
        if g.is_some() {
            return Err("another download is running".into());
        }
        *g = Some(Installing { what: what.clone(), done: 0, total: job.total() });
    }
    m.cancel.store(false, Ordering::SeqCst);
    let m = m.clone();
    std::thread::spawn(move || {
        let mut last = Instant::now();
        let mut res = install::run_job(
            &m.root(),
            &job,
            &mut |done, total| {
                *m.installing.lock().unwrap() = Some(Installing { what: what.clone(), done, total });
                if last.elapsed().as_millis() >= 250 || done == total {
                    last = Instant::now();
                    let _ = app.emit("model-progress", Progress { what: what.clone(), done, total });
                }
            },
            &|| m.cancel.load(Ordering::SeqCst),
        );
        if res.is_ok() {
            res = after(&m);
        }
        *m.installing.lock().unwrap() = None;
        let _ = app.emit("model-done", Done { what, ok: res.is_ok(), err: res.err() });
    });
    Ok(())
}

fn installing(m: &Model, what: &str) -> Option<Progress> {
    m.installing.lock().unwrap().as_ref().filter(|i| i.what == what).map(|i| Progress { what: i.what.clone(), done: i.done, total: i.total })
}

fn runtime_job(m: &Model) -> Option<Backend> {
    let s = state::load(&m.root());
    (!state::runtime_ready(&m.root(), s.backend)).then_some(s.backend)
}

// ---- Decisions model ----

#[derive(Serialize)]
pub struct Status {
    installed: bool,
    on: bool,
    installing: Option<Progress>,
}

#[tauri::command]
pub fn model_status(m: State<'_, Arc<Model>>) -> Status {
    let root = m.root();
    let s = state::load(&root);
    Status {
        installed: state::model_ready(&root, state::DECISIONS) && state::runtime_ready(&root, s.backend),
        on: s.decisions_on,
        installing: installing(&m, "decisions"),
    }
}

#[tauri::command]
pub fn model_install(app: AppHandle, m: State<'_, Arc<Model>>) -> R<()> {
    let job = Job { runtime: runtime_job(&m), model: Some((state::DECISIONS.into(), &pins::DECISIONS, None)), ..Job::none() };
    start_job(app, m.inner(), "decisions".into(), job, |m| {
        let mut s = state::load(&m.root());
        s.decisions_on = true;
        state::save(&m.root(), &s)
    })
}

#[tauri::command]
pub fn model_cancel(m: State<'_, Arc<Model>>) {
    m.cancel.store(true, Ordering::SeqCst);
}

/// Removes the runtimes too when nothing is left that needs them.
fn tidy_runtimes(m: &Model) -> R<()> {
    let root = m.root();
    let s = state::load(&root);
    if s.installed.is_empty() && !state::model_ready(&root, state::DECISIONS) {
        install::remove_dir(&root.join("runtime"))?;
    }
    if s.images.is_empty() {
        install::remove_dir(&root.join("sd-runtime"))?;
        install::remove_dir(&root.join("upscalers"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn model_remove(m: State<'_, Arc<Model>>) -> R<()> {
    m.stop();
    install::remove_dir(&state::model_dir(&m.root(), state::DECISIONS))?;
    tidy_runtimes(&m)
}

#[tauri::command]
pub fn model_set_on(m: State<'_, Arc<Model>>, on: bool) -> R<()> {
    let mut s = state::load(&m.root());
    s.decisions_on = on;
    state::save(&m.root(), &s)?;
    if !on {
        m.stop();
    }
    Ok(())
}

/// Probability of each option (same order). `keep`: more questions are about to follow.
#[tauri::command]
pub async fn model_decide(m: State<'_, Arc<Model>>, state: String, question: String, options: Vec<Opt>, keep: Option<bool>) -> R<Vec<f64>> {
    let m = m.inner().clone();
    tauri::async_runtime::spawn_blocking(move || m.decide(&state, &question, &options, keep.unwrap_or(false))).await.map_err(|e| e.to_string())?
}

// ---- Local LLMs ----

#[tauri::command]
pub async fn sys_info() -> sysinfo::SysInfo {
    tauri::async_runtime::spawn_blocking(sysinfo::detect).await.unwrap_or(sysinfo::SysInfo { ram_gb: None, gpus: vec![] })
}

#[derive(Serialize)]
pub struct CatalogRow {
    id: &'static str,
    name: &'static str,
    download_gb: f64,
    mem_gb: f64,
    vision: bool,
    think: bool,
    tools: bool,
    installed: bool,
    /// For the RAM / VRAM the user entered.
    fit: catalog::Fit,
    recommended: bool,
}

#[tauri::command]
pub fn llm_catalog(m: State<'_, Arc<Model>>, ram_gb: Option<f64>, vram_gb: Option<f64>) -> Vec<CatalogRow> {
    let root = m.root();
    let s = state::load(&root);
    let rec = catalog::recommend(ram_gb.unwrap_or(0.0), vram_gb);
    catalog::ENTRIES
        .iter()
        .zip(rec)
        .map(|(e, (_, fit, recommended))| CatalogRow {
            id: e.id,
            name: e.name,
            download_gb: (e.download_bytes() as f64 / 1_073_741_824.0 * 10.0).round() / 10.0,
            mem_gb: e.mem_gb,
            vision: e.vision,
            think: e.think,
            tools: e.tools,
            installed: s.installed.iter().any(|x| x == e.id) && state::model_ready(&root, e.id),
            fit,
            recommended,
        })
        .collect()
}

#[derive(Serialize)]
pub struct LlmStatus {
    on: bool,
    installed: Vec<String>,
    backend: Backend,
    runtime_ready: bool,
    installing: Option<Progress>,
}

/// A download job for a Local LLM (not the Decisions model, not a Gen Image model).
pub(crate) fn is_llm_job(what: &str) -> bool {
    what != "decisions" && !what.starts_with("image:")
}

#[tauri::command]
pub fn llm_status(m: State<'_, Arc<Model>>) -> LlmStatus {
    let root = m.root();
    let s = state::load(&root);
    let what = m.installing.lock().unwrap().as_ref().map(|i| i.what.clone()).filter(|w| is_llm_job(w));
    LlmStatus {
        on: s.llm_on,
        installed: s.installed.iter().filter(|id| state::model_ready(&root, id)).cloned().collect(),
        backend: s.backend,
        runtime_ready: state::runtime_ready(&root, s.backend),
        installing: what.and_then(|w| installing(&m, &w)),
    }
}

/// Install a catalog model. `backend` (chosen on the Add-model screen) becomes the shared runtime.
#[tauri::command]
pub fn llm_install(app: AppHandle, m: State<'_, Arc<Model>>, id: String, backend: Backend) -> R<()> {
    let e = catalog::entry(&id).ok_or_else(|| format!("unknown model {id}"))?;
    let root = m.root();
    let mut s = state::load(&root);
    if s.backend != backend {
        m.stop();
        s.backend = backend;
        state::save(&root, &s)?;
    }
    let job = Job { runtime: runtime_job(&m), model: Some((id.clone(), &e.model, e.mmproj.as_ref())), ..Job::none() };
    start_job(app, m.inner(), id.clone(), job, move |m| {
        let mut s = state::load(&m.root());
        if !s.installed.contains(&id) {
            s.installed.push(id);
        }
        s.llm_on = true;
        state::save(&m.root(), &s)
    })
}

#[tauri::command]
pub fn llm_remove(m: State<'_, Arc<Model>>, id: String) -> R<()> {
    m.stop();
    let root = m.root();
    install::remove_dir(&state::model_dir(&root, &id))?;
    let mut s = state::load(&root);
    s.installed.retain(|x| x != &id);
    state::save(&root, &s)?;
    tidy_runtimes(&m)
}

#[tauri::command]
pub fn llm_set_on(m: State<'_, Arc<Model>>, on: bool) -> R<()> {
    let mut s = state::load(&m.root());
    s.llm_on = on;
    state::save(&m.root(), &s)?;
    if !on {
        m.stop();
    }
    Ok(())
}

/// Switch CPU / Vulkan / CUDA. Downloads that runtime if needed (the old one is kept).
#[tauri::command]
pub fn runtime_set(app: AppHandle, m: State<'_, Arc<Model>>, backend: Backend) -> R<()> {
    m.stop();
    let root = m.root();
    let mut s = state::load(&root);
    s.backend = backend;
    state::save(&root, &s)?;
    let job = imagegen::backend_job(&root, backend);
    if job.runtime.is_none() && job.sd.is_none() {
        return Ok(());
    }
    start_job(app, m.inner(), format!("runtime-{}", backend.name()), job, |_| Ok(()))
}

#[derive(Clone, Serialize)]
struct Delta {
    id: String,
    r: String,
    c: String,
}

/// One chat turn with a Local LLM (LLM nodes and NOTH Chat). Waits its turn in the shared queue.
/// With `stream_id`, each new piece of reasoning/answer is sent as an "llm-delta" event while it is written.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn llm_chat(
    app: AppHandle,
    m: State<'_, Arc<Model>>,
    model: String,
    messages: Vec<serde_json::Value>,
    think: Option<bool>,
    tools: Option<Vec<serde_json::Value>>,
    keep: Option<bool>,
    stream_id: Option<String>,
) -> R<chat::Reply> {
    let m = m.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let on = |r: &str, c: &str| {
            if let Some(id) = &stream_id {
                let _ = app.emit("llm-delta", Delta { id: id.clone(), r: r.to_string(), c: c.to_string() });
            }
        };
        m.chat(&model, &messages, think, &tools.unwrap_or_default(), keep.unwrap_or(false), &on)
    })
        .await
        .map_err(|e| e.to_string())?
}

/// Read an attached file (text, PDF, Word, image). Images NOTH made itself have no size limit.
#[tauri::command]
pub async fn read_attachment(m: State<'_, Arc<Model>>, path: String) -> R<crate::attach::Att> {
    let tmp = state::images_tmp(&m.root());
    tauri::async_runtime::spawn_blocking(move || {
        let p = std::path::Path::new(&path);
        let ours = p.canonicalize().ok().zip(tmp.canonicalize().ok()).is_some_and(|(a, b)| a.starts_with(b));
        if ours { crate::attach::read_limit(p, None) } else { crate::attach::read(p) }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---- Image models (Gen Image) ----

#[derive(Serialize)]
pub struct ImageRow {
    id: &'static str,
    name: &'static str,
    download_gb: f64,
    mem_gb: f64,
    installed: bool,
    fit: catalog::Fit,
    recommended: bool,
    /// Uses "what to avoid".
    negative: bool,
    /// Largest size in pixels (2K needs 3,686,400).
    max_px: u64,
}

#[tauri::command]
pub fn image_catalog(m: State<'_, Arc<Model>>, ram_gb: Option<f64>, vram_gb: Option<f64>) -> Vec<ImageRow> {
    let root = m.root();
    let s = state::load(&root);
    let rec = image::image_recommend(ram_gb.unwrap_or(0.0), vram_gb);
    image::IMAGE_ENTRIES
        .iter()
        .zip(rec)
        .map(|(e, (_, fit, recommended))| ImageRow {
            id: e.id,
            name: e.name,
            download_gb: (e.download_bytes() as f64 / 1_073_741_824.0 * 10.0).round() / 10.0,
            mem_gb: e.mem_gb,
            installed: s.images.iter().any(|x| x == e.id) && state::image_ready(&root, e.id),
            fit,
            recommended,
            negative: e.negative,
            max_px: e.max_px,
        })
        .collect()
}

#[derive(Serialize)]
pub struct ImageStatus {
    on: bool,
    installed: Vec<String>,
    runtime_ready: bool,
    upscaler_ready: bool,
    installing: Option<Progress>,
}

#[tauri::command]
pub fn image_status(m: State<'_, Arc<Model>>) -> ImageStatus {
    let root = m.root();
    let s = state::load(&root);
    let what = m.installing.lock().unwrap().as_ref().map(|i| i.what.clone()).filter(|w| w.starts_with("image:"));
    ImageStatus {
        on: s.image_on,
        installed: s.images.iter().filter(|id| state::image_ready(&root, id)).cloned().collect(),
        runtime_ready: state::sd_runtime_ready(&root, s.backend),
        upscaler_ready: state::upscaler_path(&root).is_file(),
        installing: what.and_then(|w| installing(&m, &w)),
    }
}

/// Bytes an image install would download now (runtime as needed + the model), for the confirm.
#[tauri::command]
pub fn image_install_size(m: State<'_, Arc<Model>>, id: String, backend: Backend) -> R<u64> {
    let e = image::image_entry(&id).ok_or_else(|| format!("unknown image model {id}"))?;
    let root = m.root();
    let sd = (!state::sd_runtime_ready(&root, backend)).then(|| install::sd_plan(&root, backend));
    Ok(Job { sd, image: Some(e), ..Job::none() }.total())
}

/// Install an image model (and the image runtime for `backend` if needed). Progress events use `image:<id>`.
#[tauri::command]
pub fn image_install(app: AppHandle, m: State<'_, Arc<Model>>, id: String, backend: Backend, vram_gb: Option<f64>) -> R<()> {
    let e = image::image_entry(&id).ok_or_else(|| format!("unknown image model {id}"))?;
    let root = m.root();
    let mut s = state::load(&root);
    if s.backend != backend {
        m.stop();
        s.backend = backend;
    }
    if vram_gb.is_some() {
        s.vram_gb = vram_gb;
    }
    state::save(&root, &s)?;
    let sd = (!state::sd_runtime_ready(&root, backend)).then(|| install::sd_plan(&root, backend));
    start_job(app, m.inner(), format!("image:{id}"), Job { sd, image: Some(e), ..Job::none() }, move |m| {
        let mut s = state::load(&m.root());
        if !s.images.contains(&id) {
            s.images.push(id);
        }
        s.image_on = true;
        state::save(&m.root(), &s)
    })
}

/// Download the 4K upscaler (about 64 MB).
#[tauri::command]
pub fn upscaler_install(app: AppHandle, m: State<'_, Arc<Model>>) -> R<()> {
    start_job(app, m.inner(), "image:upscaler".into(), Job { upscaler: true, ..Job::none() }, |_| Ok(()))
}

#[tauri::command]
pub fn image_remove(m: State<'_, Arc<Model>>, id: String) -> R<()> {
    m.stop();
    let root = m.root();
    install::remove_dir(&state::model_dir(&root, &id))?;
    let mut s = state::load(&root);
    s.images.retain(|x| x != &id);
    state::save(&root, &s)?;
    tidy_runtimes(&m)
}

#[tauri::command]
pub fn image_set_on(m: State<'_, Arc<Model>>, on: bool) -> R<()> {
    let mut s = state::load(&m.root());
    s.image_on = on;
    state::save(&m.root(), &s)?;
    if !on {
        m.stop();
    }
    Ok(())
}

#[derive(Clone, Serialize)]
struct ImageProgress {
    node: String,
    image: u32,
    count: u32,
    step: u32,
    steps: u32,
}

/// Make a Gen Image node's images. `image`: a picture to redraw from (a data URL or a file path), when the node asks for it.
/// Sends "image-progress" while it works; returns the image files (in the temp folder).
#[tauri::command]
pub async fn image_gen(app: AppHandle, m: State<'_, Arc<Model>>, node: String, cfg: image::ImageCfgIn, prompt: String, image: Option<String>, keep: Option<bool>) -> R<Vec<String>> {
    let m = m.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let init = match image {
            Some(d) if d.starts_with("data:") => Some(d),
            Some(p) => crate::attach::read_limit(std::path::Path::new(&p), None)?.data_url,
            None => None,
        };
        let on = |image: u32, count: u32, step: u32, steps: u32| {
            let _ = app.emit("image-progress", ImageProgress { node: node.clone(), image, count, step, steps });
        };
        let id = cfg.model.clone();
        m.gen_image(&id, &cfg, &prompt, init.as_deref(), keep.unwrap_or(false), &on)
            .map(|v| v.into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// ■ Stop: cancel the image being made.
#[tauri::command]
pub fn image_cancel(m: State<'_, Arc<Model>>) {
    m.cancel_images();
}

/// Write a code file the AI wrote to where the user chose.
#[tauri::command]
pub fn save_text(to: String, text: String) -> R<()> {
    std::fs::write(&to, text).map_err(|e| e.to_string())
}

/// Copy a generated image to where the user chose.
#[tauri::command]
pub fn save_file(from: String, to: String) -> R<()> {
    std::fs::copy(&from, &to).map(|_| ()).map_err(|e| e.to_string())
}

/// Copy several images into a folder, keeping their names (a number is added if a name is taken).
#[tauri::command]
pub fn save_files(from: Vec<String>, dir: String) -> R<u32> {
    let dir = std::path::Path::new(&dir);
    let mut n = 0;
    for f in from {
        let src = std::path::Path::new(&f);
        let name = src.file_name().ok_or("bad file")?.to_string_lossy().into_owned();
        let (stem, ext) = name.rsplit_once('.').unwrap_or((name.as_str(), ""));
        let mut dest = dir.join(&name);
        let mut i = 1;
        while dest.exists() {
            dest = dir.join(format!("{stem} ({i}).{ext}"));
            i += 1;
        }
        std::fs::copy(src, &dest).map_err(|e| e.to_string())?;
        n += 1;
    }
    Ok(n)
}
