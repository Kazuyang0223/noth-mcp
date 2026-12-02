//! Exactly what "Install" downloads. Pinned by SHA-256 so a changed file is never used.
pub struct Pin {
    pub url: &'static str,
    pub sha256: &'static str,
    pub size: u64,
}

/// llama.cpp b12919, Windows x64 CPU build (llama-server and its DLLs are extracted).
pub const LLAMA: Pin = Pin {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12919/llama-b12919-bin-win-cpu-x64.zip",
    sha256: "c096f968acf46d457e881bef2854d6b694e8c44eb006faabbfd03d47964464e5",
    size: 25_555_958,
};

/// Qwen3-4B-Instruct-2507, Q4_K_M (Apache-2.0). Runs in about 4.5 GB of RAM.
pub const MODEL: Pin = Pin {
    url: "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
    sha256: "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597",
    size: 2_497_281_120,
};
