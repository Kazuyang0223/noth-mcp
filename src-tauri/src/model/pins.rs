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
}
