//! Image models (stable-diffusion.cpp): catalog, sizes, and the sd-server request/job JSON.
use super::catalog::{Fit, RAM_RESERVE_GB};
use super::pins::{Pin, DECISIONS};
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};

/// One image model: every file it needs, pinned. Roles: diffusion, llm (text encoder), llm_vision, vae.
pub struct ImageEntry {
    pub id: &'static str,
    pub name: &'static str,
    /// Memory while making a 1080p image (weights + working space), in GB.
    pub mem_gb: f64,
    pub files: &'static [(&'static str, Pin)],
    /// Largest image it draws well, in pixels (2K needs ≥ 3,686,400).
    pub max_px: u64,
    pub steps: u32,
    pub guidance: f64,
    /// Uses "what to avoid" (negative prompt).
    pub negative: bool,
}

impl ImageEntry {
    pub fn download_bytes(&self) -> u64 {
        self.files.iter().map(|f| f.1.size).sum()
    }
    pub fn file(&self, role: &str) -> Option<&Pin> {
        self.files.iter().find(|f| f.0 == role).map(|f| &f.1)
    }
}

macro_rules! hf {
    ($repo:literal, $file:literal, $sha:literal, $size:literal) => {
        Pin { url: concat!("https://huggingface.co/", $repo, "/resolve/main/", $file), sha256: $sha, size: $size }
    };
}

pub const IMAGE_ENTRIES: &[ImageEntry] = &[
    ImageEntry {
        id: "flux2-klein-4b", name: "FLUX.2 klein 4B", mem_gb: 6.0, max_px: 2_100_000, steps: 4, guidance: 1.0, negative: false,
        files: &[
            ("diffusion", hf!("leejet/FLUX.2-klein-4B-GGUF", "flux-2-klein-4b-Q4_0.gguf", "d1023499ef3f2f82ff7c50e6778495195c1b6cc34835741778868428111f9ff4", 2460378560)),
            ("llm", hf!("unsloth/Qwen3-4B-GGUF", "Qwen3-4B-Q4_K_M.gguf", "f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a", 2497281312)),
            ("vae", hf!("Comfy-Org/Flux-2-Klein-4B", "split_files/vae/flux2-vae.safetensors", "868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3", 336211292)),
        ],
    },
    ImageEntry {
        id: "z-image-turbo", name: "Z-Image Turbo", mem_gb: 10.5, max_px: 2_100_000, steps: 8, guidance: 1.0, negative: false,
        files: &[
            ("diffusion", hf!("leejet/Z-Image-Turbo-GGUF", "z_image_turbo-Q8_0.gguf", "df1c5baa86d1398c979495a6072dbcee79444fdb884a2445582ba0769c44e9a1", 6577440704)),
            ("llm", DECISIONS),
            ("vae", hf!("Comfy-Org/z_image_turbo", "split_files/vae/ae.safetensors", "afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38", 335304388)),
        ],
    },
    ImageEntry {
        id: "qwen-image-2.1", name: "Qwen-Image 2.1", mem_gb: 14.0, max_px: 4_200_000, steps: 20, guidance: 6.0, negative: true,
        files: &[
            ("diffusion", hf!("leejet/Qwen-Image-2.1-GGUF", "qwen_image_2.1-Q6_K.gguf", "1c51d1a8e6cf2b215719dea0c4f0f4cbfff9214a1c7571e57913f57d6a9c3c12", 5996851232)),
            ("llm", hf!("Qwen/Qwen3-VL-8B-Instruct-GGUF", "Qwen3VL-8B-Instruct-Q4_K_M.gguf", "67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2", 5027784800)),
            ("llm_vision", hf!("Qwen/Qwen3-VL-8B-Instruct-GGUF", "mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf", "c6ba85508d82f42590e6eb77d5340369ab6fecf107a7561d809523d8aa5f3bfd", 752289728)),
            ("vae", hf!("Comfy-Org/Qwen-Image-2.1", "vae/qwen_image_2.1_vae_bf16.safetensors", "bb21f7473051e1ac368515dd3f2e15cd44d7a11748ee8823e1ddca3e4876b7c9", 675509688)),
        ],
    },
];

pub fn image_entry(id: &str) -> Option<&'static ImageEntry> {
    IMAGE_ENTRIES.iter().find(|e| e.id == id)
}

/// Fast: fits in VRAM. Fits: weights can wait in RAM (sd-server offloads), keeping room for Windows.
pub fn image_fit(e: &ImageEntry, ram_gb: f64, vram_gb: Option<f64>) -> Fit {
    let v = vram_gb.unwrap_or(0.0);
    if v > 0.0 && e.mem_gb <= v {
        Fit::Fast
    } else if e.mem_gb <= ram_gb - RAM_RESERVE_GB + v {
        Fit::Fits
    } else {
        Fit::TooBig
    }
}

/// Every image model with its fit; one is recommended: the largest that runs fast, else the largest that fits.
pub fn image_recommend(ram_gb: f64, vram_gb: Option<f64>) -> Vec<(&'static str, Fit, bool)> {
    let fits: Vec<(&ImageEntry, Fit)> = IMAGE_ENTRIES.iter().map(|e| (e, image_fit(e, ram_gb, vram_gb))).collect();
    let largest = |want: Fit| fits.iter().filter(|(_, f)| *f == want).max_by(|a, b| a.0.mem_gb.total_cmp(&b.0.mem_gb)).map(|(e, _)| e.id);
    let best = largest(Fit::Fast).or_else(|| largest(Fit::Fits));
    fits.iter().map(|(e, f)| (e.id, *f, Some(e.id) == best)).collect()
}

/// The node settings as the UI sends them (same names as the saved file).
#[derive(Debug, Clone, Deserialize)]
pub struct ImageCfgIn {
    #[serde(default)]
    pub model: String,
    #[serde(default = "d_ratio")]
    pub ratio: String,
    #[serde(default = "d_quality")]
    pub quality: String,
    #[serde(default = "d_count")]
    pub count: u8,
    #[serde(default = "d_format")]
    pub format: String,
    #[serde(default)]
    pub jpeg_quality: Option<u8>,
    #[serde(default)]
    pub seed: Option<i64>,
    #[serde(default)]
    pub negative: Option<String>,
    #[serde(default)]
    pub use_ref: Option<bool>,
    #[serde(default)]
    pub strength: Option<f64>,
    #[serde(default)]
    pub steps: Option<u32>,
    #[serde(default)]
    pub guidance: Option<f64>,
}
fn d_ratio() -> String { "1:1".into() }
fn d_quality() -> String { "1080p".into() }
fn d_count() -> u8 { 1 }
fn d_format() -> String { "png".into() }

/// The size the model draws at; `upscale` = then ×4 with ESRGAN (4K).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub width: u32,
    pub height: u32,
    pub upscale: bool,
}

pub fn size(ratio: &str, quality: &str, max_px: u64) -> Result<Size, String> {
    let (a, b) = match ratio {
        "1:1" => (1.0, 1.0),
        "4:3" => (4.0, 3.0),
        "3:4" => (3.0, 4.0),
        "3:2" => (3.0, 2.0),
        "2:3" => (2.0, 3.0),
        "16:9" => (16.0, 9.0),
        "9:16" => (9.0, 16.0),
        "21:9" => (21.0, 9.0),
        _ => return Err(format!("unknown ratio {ratio}")),
    };
    let (area, upscale): (f64, bool) = match quality {
        "720p" => (1280.0 * 720.0, false),
        "1080p" => (1920.0 * 1080.0, false),
        "2k" => (2560.0 * 1440.0, false),
        // drawn at a quarter of 4K, then ESRGAN ×4
        "4k" => (3840.0 * 2160.0 / 16.0, true),
        _ => return Err(format!("unknown quality {quality}")),
    };
    if area > max_px as f64 * 1.02 {
        return Err("this model cannot draw that size (choose 1080p or 4K)".into());
    }
    let r16 = |x: f64| ((x / 16.0).round() as u32).max(1) * 16;
    let w = (area * a / b).sqrt();
    Ok(Size { width: r16(w), height: r16(w * b / a), upscale })
}

/// The sd-server `img_gen` request. `image` = a data URL to redraw from (only used when the node asks for it).
pub fn request(c: &ImageCfgIn, e: &ImageEntry, s: &Size, prompt: &str, image: Option<&str>) -> Value {
    let format = if s.upscale { "png" } else if c.format == "jpg" { "jpeg" } else { c.format.as_str() };
    let mut v = json!({
        "prompt": prompt,
        "width": s.width,
        "height": s.height,
        "batch_count": c.count.clamp(1, 4),
        "seed": c.seed.unwrap_or(-1),
        "sample_params": {
            "sample_steps": c.steps.unwrap_or(e.steps),
            "guidance": { "txt_cfg": c.guidance.unwrap_or(e.guidance) },
        },
        "output_format": format,
        "output_compression": c.jpeg_quality.unwrap_or(90).clamp(1, 100),
        "vae_tiling_params": { "enabled": (s.width as u64 * s.height as u64) > 2_200_000 },
    });
    if e.negative {
        if let Some(n) = c.negative.as_deref().filter(|n| !n.trim().is_empty()) {
            v["negative_prompt"] = json!(n);
        }
    }
    if c.use_ref == Some(true) {
        if let Some(img) = image {
            v["init_image"] = json!(img);
            v["strength"] = json!(c.strength.unwrap_or(0.6).clamp(0.0, 1.0));
        }
    }
    v
}

#[derive(Debug, Clone, PartialEq)]
pub enum JobState {
    /// image: which image (1-based), step/steps: sampling progress (0/0 while loading or decoding).
    Running { image: u32, step: u32, steps: u32 },
    Done(Vec<Vec<u8>>),
    Failed(String),
    Cancelled,
}

pub fn parse_job(v: &Value) -> JobState {
    match v["status"].as_str().unwrap_or("") {
        "completed" => {
            let mut imgs: Vec<(u64, Vec<u8>)> = v["result"]["images"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|x| {
                    let b = base64::engine::general_purpose::STANDARD.decode(x["b64_json"].as_str()?).ok()?;
                    Some((x["index"].as_u64().unwrap_or(0), b))
                })
                .collect();
            imgs.sort_by_key(|x| x.0);
            JobState::Done(imgs.into_iter().map(|x| x.1).collect())
        }
        "failed" => JobState::Failed(v["error"]["message"].as_str().unwrap_or("image generation failed").to_string()),
        "cancelled" => JobState::Cancelled,
        _ => {
            let p = &v["progress"];
            let sampling = p["unit"].as_str() == Some("steps");
            let n = |k: &str| p[k].as_u64().unwrap_or(0) as u32;
            JobState::Running {
                image: n("pass").max(1),
                step: if sampling { n("completed") } else { 0 },
                steps: if sampling { n("total") } else { 0 },
            }
        }
    }
}
