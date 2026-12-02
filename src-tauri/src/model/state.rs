//! What is installed and switched on, plus the on-disk layout under `NOTH_HOME/model/`:
//!   runtime/<backend>/llama-server.exe   one llama.cpp build per backend
//!   models/<id>/model.gguf (+ mmproj.gguf) "decisions" or a catalog id
//!   sd-runtime/<backend>/sd-server.exe   stable-diffusion.cpp build (image models)
//!   models/<image id>/diffusion.gguf, llm.gguf, vae.safetensors …
//!   upscalers/RealESRGAN_x4plus.pth      for 4K
//!   images-tmp/                           generated images (cleared at start and exit)
//!   state.json
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const SERVER_EXE: &str = "llama-server.exe";
pub const MODEL_FILE: &str = "model.gguf";
pub const MMPROJ_FILE: &str = "mmproj.gguf";
pub const DECISIONS: &str = "decisions";
pub const SD_SERVER_EXE: &str = "sd-server.exe";
pub const SD_CLI_EXE: &str = "sd-cli.exe";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Backend {
    #[default]
    Cpu,
    Vulkan,
    Cuda,
}

impl Backend {
    pub fn name(self) -> &'static str {
        match self {
            Backend::Cpu => "cpu",
            Backend::Vulkan => "vulkan",
            Backend::Cuda => "cuda",
        }
    }
    pub fn gpu(self) -> bool {
        self != Backend::Cpu
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub backend: Backend,
    /// The Decisions model switch.
    pub decisions_on: bool,
    /// The Local LLM switch.
    pub llm_on: bool,
    /// Installed Local LLM ids (catalog ids), in install order.
    pub installed: Vec<String>,
    /// Installed image model ids.
    pub images: Vec<String>,
    /// The image generation switch.
    pub image_on: bool,
    /// VRAM the user entered on the Add-model screen (decides whether image weights wait in RAM).
    pub vram_gb: Option<f64>,
}

impl Default for State {
    fn default() -> State {
        State { backend: Backend::Cpu, decisions_on: true, llm_on: true, installed: vec![], images: vec![], image_on: true, vram_gb: None }
    }
}

pub fn root(home: &Path) -> PathBuf {
    home.join("model")
}
pub fn runtime_dir(root: &Path, b: Backend) -> PathBuf {
    root.join("runtime").join(b.name())
}
pub fn model_dir(root: &Path, id: &str) -> PathBuf {
    root.join("models").join(id)
}

pub fn sd_runtime_dir(root: &Path, b: Backend) -> PathBuf {
    root.join("sd-runtime").join(b.name())
}
pub fn sd_runtime_ready(root: &Path, b: Backend) -> bool {
    let d = sd_runtime_dir(root, b);
    d.join(SD_SERVER_EXE).is_file() && d.join(SD_CLI_EXE).is_file() && d.join(".ok").is_file()
}
pub fn image_ready(root: &Path, id: &str) -> bool {
    model_dir(root, id).join(".ok").is_file()
}
pub fn upscaler_path(root: &Path) -> PathBuf {
    root.join("upscalers").join("RealESRGAN_x4plus.pth")
}
pub fn images_tmp(root: &Path) -> PathBuf {
    root.join("images-tmp")
}

pub fn runtime_ready(root: &Path, b: Backend) -> bool {
    runtime_dir(root, b).join(SERVER_EXE).is_file() && runtime_dir(root, b).join(".ok").is_file()
}
pub fn model_ready(root: &Path, id: &str) -> bool {
    model_dir(root, id).join(".ok").is_file() && model_dir(root, id).join(MODEL_FILE).is_file()
}

pub fn load(root: &Path) -> State {
    fs::read_to_string(root.join("state.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn save(root: &Path, s: &State) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let tmp = root.join("state.json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(s).unwrap()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, root.join("state.json")).map_err(|e| e.to_string())
}

/// NOTH 0.3 kept everything flat in `model/` with `ready.json`. Move it into the new layout (no re-download).
pub fn migrate_v03(root: &Path) -> Result<bool, String> {
    let ready = root.join("ready.json");
    let Ok(text) = fs::read_to_string(&ready) else { return Ok(false) };
    let on = serde_json::from_str::<serde_json::Value>(&text).ok().and_then(|v| v["on"].as_bool()).unwrap_or(true);
    let rt = runtime_dir(root, Backend::Cpu);
    let md = model_dir(root, DECISIONS);
    fs::create_dir_all(&rt).map_err(|e| e.to_string())?;
    fs::create_dir_all(&md).map_err(|e| e.to_string())?;
    for f in fs::read_dir(root).map_err(|e| e.to_string())?.flatten() {
        let name = f.file_name().to_string_lossy().into_owned();
        if name == SERVER_EXE || name.ends_with(".dll") {
            fs::rename(f.path(), rt.join(&name)).map_err(|e| e.to_string())?;
        }
    }
    if root.join(MODEL_FILE).is_file() {
        fs::rename(root.join(MODEL_FILE), md.join(MODEL_FILE)).map_err(|e| e.to_string())?;
        fs::write(md.join(".ok"), "").map_err(|e| e.to_string())?;
    }
    if rt.join(SERVER_EXE).is_file() {
        fs::write(rt.join(".ok"), "").map_err(|e| e.to_string())?;
    }
    let mut s = load(root);
    s.decisions_on = on;
    save(root, &s)?;
    fs::remove_file(&ready).map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrate_v03_layout() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        fs::write(r.join(SERVER_EXE), "exe").unwrap();
        fs::write(r.join("ggml.dll"), "dll").unwrap();
        fs::write(r.join(MODEL_FILE), "gguf").unwrap();
        fs::write(r.join("ready.json"), r#"{"on":false,"llama":"x","model":"y"}"#).unwrap();
        assert!(migrate_v03(r).unwrap());
        assert!(runtime_ready(r, Backend::Cpu));
        assert!(runtime_dir(r, Backend::Cpu).join("ggml.dll").is_file());
        assert!(model_ready(r, DECISIONS));
        assert!(!load(r).decisions_on);
        assert!(!r.join("ready.json").exists());
        assert!(!migrate_v03(r).unwrap(), "runs once");
    }

    #[test]
    fn state_defaults_and_roundtrip() {
        let d = tempfile::tempdir().unwrap();
        let mut s = load(d.path());
        assert_eq!(s.backend, Backend::Cpu);
        s.backend = Backend::Cuda;
        s.installed.push("qwen3.5-4b".into());
        save(d.path(), &s).unwrap();
        let t = load(d.path());
        assert_eq!(t.backend, Backend::Cuda);
        assert_eq!(t.installed, vec!["qwen3.5-4b".to_string()]);
    }
}
