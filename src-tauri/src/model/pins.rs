//! Exactly what is downloaded. Pinned by SHA-256 so a changed file is never used.
use super::state::Backend;

pub struct Pin {
    pub url: &'static str,
    pub sha256: &'static str,
    pub size: u64,
}

#[cfg(test)]
const REL: &str = "https://github.com/ggml-org/llama.cpp/releases/download/b12919/";

/// llama.cpp b12919, Windows x64 CPU build.
pub const LLAMA_CPU: Pin = Pin {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12919/llama-b12919-bin-win-cpu-x64.zip",
    sha256: "c096f968acf46d457e881bef2854d6b694e8c44eb006faabbfd03d47964464e5",
    size: 25_555_958,
};

/// llama.cpp b12919, Vulkan build (any GPU: NVIDIA, AMD, Intel).
pub const LLAMA_VULKAN: Pin = Pin {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12919/llama-b12919-bin-win-vulkan-x64.zip",
    sha256: "1089e2e53fdfd988fc3c1705d40980aab0b86b936a646506efab13463dee887c",
    size: 38_084_977,
};

/// llama.cpp b12919, CUDA 12.4 build (NVIDIA; works with older drivers than 13.x) + its CUDA runtime DLLs.
pub const LLAMA_CUDA: Pin = Pin {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12919/llama-b12919-bin-win-cuda-12.4-x64.zip",
    sha256: "97af3eac1448a59862cf9138bff59ed681e8ddc8dca057e49d6f0e473e7a2f7b",
    size: 375_041_980,
};
pub const CUDART: Pin = Pin {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12919/cudart-llama-bin-win-cuda-12.4-x64.zip",
    sha256: "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6",
    size: 391_443_627,
};

pub fn runtime(b: Backend) -> Vec<&'static Pin> {
    match b {
        Backend::Cpu => vec![&LLAMA_CPU],
        Backend::Vulkan => vec![&LLAMA_VULKAN],
        Backend::Cuda => vec![&LLAMA_CUDA, &CUDART],
    }
}

#[cfg(test)]
const SD_REL: &str = "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1171-f93d45b/";

/// stable-diffusion.cpp master-1171-f93d45b (sd-server + sd-cli), Windows x64 builds.
pub const SD_CPU: Pin = Pin {
    url: "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1171-f93d45b/sd-master-f93d45b-bin-win-cpu-x64.zip",
    sha256: "edd4cd388e2d18eddfdd8f04b911342b998f2f388fccf83cab26b9e8827ec28c",
    size: 19_101_774,
};
pub const SD_VULKAN: Pin = Pin {
    url: "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1171-f93d45b/sd-master-f93d45b-bin-win-vulkan-x64.zip",
    sha256: "9373dc79588d8c251dd7d775ec2b75008515f354b4de836b33b64bf3848f3a96",
    size: 31_139_756,
};
/// CUDA 12 build. Its CUDA runtime DLLs are the same ones the LLM runtime uses (CUDART), so those are reused.
pub const SD_CUDA: Pin = Pin {
    url: "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1171-f93d45b/sd-master-f93d45b-bin-win-cuda12-x64.zip",
    sha256: "ff5876bcec5b19f5c61033a18ff2395a681cb785f01ee6ee1246453f3d7a6692",
    size: 428_255_380,
};

/// The image runtime. CUDA also needs CUDART, unless the LLM's CUDA runtime is already installed (then its DLLs are copied).
pub fn sd_runtime(b: Backend) -> Vec<&'static Pin> {
    match b {
        Backend::Cpu => vec![&SD_CPU],
        Backend::Vulkan => vec![&SD_VULKAN],
        Backend::Cuda => vec![&SD_CUDA, &CUDART],
    }
}

/// Real-ESRGAN x4 (BSD-3), for 4K.
pub const UPSCALER: Pin = Pin {
    url: "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth",
    sha256: "4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1",
    size: 67_040_989,
};

/// The Decisions model: Qwen3-4B-Instruct-2507, Q4_K_M (Apache-2.0). About 4.5 GB of RAM while loaded.
pub const DECISIONS: Pin = Pin {
    url: "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
    sha256: "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597",
    size: 2_497_281_120,
};

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn runtime_urls_are_one_release() {
        for b in [Backend::Cpu, Backend::Vulkan, Backend::Cuda] {
            for p in runtime(b) {
                assert!(p.url.starts_with(REL), "{}", p.url);
                assert_eq!(p.sha256.len(), 64);
            }
        }
    }

    #[test]
    fn sd_runtime_urls_are_one_release() {
        for b in [Backend::Cpu, Backend::Vulkan, Backend::Cuda] {
            let pins = sd_runtime(b);
            assert!(pins[0].url.starts_with(SD_REL), "{}", pins[0].url);
            assert!(pins.iter().all(|p| p.sha256.len() == 64));
        }
        // CUDA needs the CUDA runtime DLLs (the same file the LLM runtime uses).
        assert_eq!(sd_runtime(Backend::Cuda)[1].url, CUDART.url);
        assert!(UPSCALER.url.ends_with("RealESRGAN_x4plus.pth"));
    }
}
