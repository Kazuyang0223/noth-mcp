//! Which local LLMs can be installed, the exact files (pinned by SHA-256), and which ones fit a PC.
use super::pins::Pin;
use serde::Serialize;

pub struct Entry {
    pub id: &'static str,
    pub name: &'static str,
    /// Memory it needs while loaded (weights + vision part + a working context), in GB.
    pub mem_gb: f64,
    pub vision: bool,
    /// Reasoning can be switched ON/OFF.
    pub think: bool,
    pub tools: bool,
    pub model: Pin,
    pub mmproj: Option<Pin>,
}

impl Entry {
    pub fn download_bytes(&self) -> u64 {
        self.model.size + self.mmproj.as_ref().map_or(0, |p| p.size)
    }
}


macro_rules! pin {
    ($repo:literal, $file:literal, $sha:literal, $size:literal) => {
        Pin { url: concat!("https://huggingface.co/unsloth/", $repo, "/resolve/main/", $file), sha256: $sha, size: $size }
    };
}

pub const ENTRIES: &[Entry] = &[
    Entry {
        id: "qwen3.5-4b", name: "Qwen3.5 4B", mem_gb: 4.4, vision: true, think: true, tools: true,
        model: pin!("Qwen3.5-4B-GGUF", "Qwen3.5-4B-Q4_K_M.gguf", "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4", 2740937888),
        mmproj: Some(pin!("Qwen3.5-4B-GGUF", "mmproj-F16.gguf", "cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864", 672423616)),
    },
    Entry {
        id: "gemma4-e4b", name: "Gemma 4 E4B", mem_gb: 7.0, vision: true, think: false, tools: true,
        model: pin!("gemma-4-E4B-it-GGUF", "gemma-4-E4B-it-Q4_K_M.gguf", "85a896a047553e842f25297ee5b031d64ff30147d9c4af17b1e4b394cd1fab87", 4977171584),
        mmproj: Some(pin!("gemma-4-E4B-it-GGUF", "mmproj-F16.gguf", "ddf46c21d7078e95338cfc22306b19b276a29a5ad089023449dd54d4b6170a51", 990372672)),
    },
    Entry {
        id: "qwen3.5-9b", name: "Qwen3.5 9B", mem_gb: 7.6, vision: true, think: true, tools: true,
        model: pin!("Qwen3.5-9B-GGUF", "Qwen3.5-9B-Q4_K_M.gguf", "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8", 5680522464),
        mmproj: Some(pin!("Qwen3.5-9B-GGUF", "mmproj-F16.gguf", "f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f", 918166080)),
    },
    Entry {
        id: "gemma4-12b", name: "Gemma 4 12B", mem_gb: 8.3, vision: true, think: false, tools: true,
        model: pin!("gemma-4-12b-it-GGUF", "gemma-4-12b-it-Q4_K_M.gguf", "0a270ec9fe6b34f4a0d33992b6135117b484ebc4766ab76b51d4ae8c457e4c42", 7121861440),
        mmproj: Some(pin!("gemma-4-12b-it-GGUF", "mmproj-F16.gguf", "91f086971e56d7a7d8d39e271873fccdb49541bd259d6e02c401a4f1cb7a219e", 175115840)),
    },
    Entry {
        id: "ministral3-14b", name: "Ministral 3 14B", mem_gb: 10.1, vision: true, think: false, tools: true,
        model: pin!("Ministral-3-14B-Instruct-2512-GGUF", "Ministral-3-14B-Instruct-2512-Q4_K_M.gguf", "76ce697c065f2e40f1e8e958118b02cab38e2c10a6015f7d7908036a292dc8c8", 8239067840),
        mmproj: Some(pin!("Ministral-3-14B-Instruct-2512-GGUF", "mmproj-F16.gguf", "b0d2d17d39fa1fff5c1177b672c351cac55fb15b9794f03a8a551df185bffc10", 878053536)),
    },
    Entry {
        id: "qwen3.6-27b", name: "Qwen3.6 27B", mem_gb: 18.7, vision: true, think: true, tools: true,
        model: pin!("Qwen3.6-27B-GGUF", "Qwen3.6-27B-Q4_K_M.gguf", "5ed60d0af4650a854b1755bd392f9aef4872643dc25a254bc68043fa638392a0", 16817244384),
        mmproj: Some(pin!("Qwen3.6-27B-GGUF", "mmproj-F16.gguf", "eacf610d1ee4bd5ed0197a0777dd8f4fceb8eefa27009067c7d496cb68fbde45", 927607360)),
    },
    Entry {
        id: "gemma4-26b-a4b", name: "Gemma 4 26B A4B", mem_gb: 19.2, vision: true, think: false, tools: true,
        model: pin!("gemma-4-26B-A4B-it-GGUF", "gemma-4-26B-A4B-it-UD-Q4_K_M.gguf", "f2c28b3dc4776931ac6f879e11f203dec637ea0f14267a86ec8f6165f63f293f", 16947541728),
        mmproj: Some(pin!("gemma-4-26B-A4B-it-GGUF", "mmproj-F16.gguf", "418a6d8723067cd712235facbbc5cba6c8fbbd413fc1292d2aace5a027d5a42f", 1193058784)),
    },
    Entry {
        id: "qwen3.6-35b-a3b", name: "Qwen3.6 35B A3B", mem_gb: 24.0, vision: true, think: true, tools: true,
        model: pin!("Qwen3.6-35B-A3B-GGUF", "Qwen3.6-35B-A3B-UD-Q4_K_M.gguf", "ac0e2c1189e055faa36eff361580e79c5bd6f8e76bffb4ce547f167d53e31a61", 22134528992),
        mmproj: Some(pin!("Qwen3.6-35B-A3B-GGUF", "mmproj-F16.gguf", "8971ee4f331ff0a4c609374f32984b3d4e6dc086c0aa35f1d637fad1829e887f", 899283680)),
    },
];

pub fn entry(id: &str) -> Option<&'static Entry> {
    ENTRIES.iter().find(|e| e.id == id)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Fit {
    /// Fits in VRAM: runs on the GPU.
    Fast,
    /// Fits in RAM, leaving room for Windows and other apps.
    Fits,
    TooBig,
}

/// Room kept free for Windows and other apps.
pub const RAM_RESERVE_GB: f64 = 3.0;

pub fn fit(e: &Entry, ram_gb: f64, vram_gb: Option<f64>) -> Fit {
    if vram_gb.is_some_and(|v| e.mem_gb <= v) {
        Fit::Fast
    } else if e.mem_gb <= ram_gb - RAM_RESERVE_GB {
        Fit::Fits
    } else {
        Fit::TooBig
    }
}

/// Every model with its fit, plus which ones are recommended (the two largest that fit).
pub fn recommend(ram_gb: f64, vram_gb: Option<f64>) -> Vec<(&'static str, Fit, bool)> {
    let fits: Vec<(&Entry, Fit)> = ENTRIES.iter().map(|e| (e, fit(e, ram_gb, vram_gb))).collect();
    let mut ok: Vec<&Entry> = fits.iter().filter(|(_, f)| *f != Fit::TooBig).map(|(e, _)| *e).collect();
    ok.sort_by(|a, b| b.mem_gb.partial_cmp(&a.mem_gb).unwrap());
    let best: Vec<&str> = ok.iter().take(2).map(|e| e.id).collect();
    fits.into_iter().map(|(e, f)| (e.id, f, best.contains(&e.id))).collect()
}


#[cfg(test)]
mod tests {
    use super::*;

    fn get(v: &[(&str, Fit, bool)], id: &str) -> (Fit, bool) {
        let x = v.iter().find(|x| x.0 == id).unwrap();
        (x.1, x.2)
    }

    #[test]
    fn recommend_8gb_cpu() {
        let r = recommend(8.0, None);
        assert_eq!(get(&r, "qwen3.5-4b"), (Fit::Fits, true));
        assert_eq!(get(&r, "qwen3.6-35b-a3b").0, Fit::TooBig);
        assert!(r.iter().filter(|x| x.2).all(|x| entry(x.0).unwrap().mem_gb <= 5.0));
    }

    #[test]
    fn recommend_vram_fast() {
        let r = recommend(16.0, Some(12.0));
        assert_eq!(get(&r, "ministral3-14b").0, Fit::Fast);
        assert_eq!(get(&r, "qwen3.6-27b").0, Fit::TooBig);
        assert_eq!(r.iter().filter(|x| x.2).count(), 2);
    }

    #[test]
    fn recommend_32gb() {
        let r = recommend(32.0, None);
        assert_eq!(get(&r, "qwen3.6-35b-a3b"), (Fit::Fits, true));
    }

    #[test]
    fn ids_unique_and_hashes_look_right() {
        let mut ids: Vec<_> = ENTRIES.iter().map(|e| e.id).collect();
        ids.dedup();
        assert_eq!(ids.len(), ENTRIES.len());
        for e in ENTRIES {
            assert_eq!(e.model.sha256.len(), 64, "{}", e.id);
            assert!(e.model.url.ends_with(".gguf"));
        }
    }
}
