use super::image::image_entry;
use super::imagegen::*;
use super::install::{self, Job};
use super::pins;
use super::state::{self, Backend};
use std::fs;

#[test]
fn sd_args_pick_files_and_offload() {
    let dir = std::path::Path::new("C:/m/models/qwen-image-2.1");
    let q = image_entry("qwen-image-2.1").unwrap();
    let a = sd_args(dir, q, 4321, Backend::Cuda, Some(24.0));
    let s = a.join(" ");
    assert!(s.contains("--listen-port 4321"), "{s}");
    assert!(s.contains("--diffusion-model C:/m/models/qwen-image-2.1\\diffusion.gguf") || s.contains("--diffusion-model C:/m/models/qwen-image-2.1/diffusion.gguf"), "{s}");
    assert!(s.contains("--llm_vision") && s.contains("--vae") && s.contains("vae.safetensors"), "{s}");
    assert!(!s.contains("--offload-to-cpu"), "fits in 24 GB VRAM: {s}");
    assert!(sd_args(dir, q, 1, Backend::Cuda, Some(8.0)).contains(&"--offload-to-cpu".to_string()));
    assert!(sd_args(dir, q, 1, Backend::Vulkan, None).contains(&"--offload-to-cpu".to_string()));
    assert!(!sd_args(dir, q, 1, Backend::Cpu, None).contains(&"--offload-to-cpu".to_string()));
    let k = image_entry("flux2-klein-4b").unwrap();
    assert!(!sd_args(dir, k, 1, Backend::Cpu, None).join(" ").contains("--llm_vision"));
}

#[test]
fn image_install_reuses_llm_cuda_dlls() {
    let d = tempfile::tempdir().unwrap();
    let root = d.path();
    let k = image_entry("flux2-klein-4b").unwrap();
    let full = Job { image: Some(k), sd: Some(install::sd_plan(root, Backend::Cuda)), ..Job::none() };
    assert_eq!(full.total(), pins::SD_CUDA.size + pins::CUDART.size + k.download_bytes());
    // LLM CUDA runtime already there: its DLLs are copied, not downloaded
    let rt = state::runtime_dir(root, Backend::Cuda);
    fs::create_dir_all(&rt).unwrap();
    for f in ["cudart64_12.dll", "cublas64_12.dll", "cublasLt64_12.dll"] {
        fs::write(rt.join(f), "x").unwrap();
    }
    let reuse = Job { image: Some(k), sd: Some(install::sd_plan(root, Backend::Cuda)), ..Job::none() };
    assert_eq!(reuse.total(), pins::SD_CUDA.size + k.download_bytes());
    let up = Job { upscaler: true, ..Job::none() };
    assert_eq!(up.total(), pins::UPSCALER.size);
}

#[test]
fn tmp_trim_deletes_oldest() {
    let d = tempfile::tempdir().unwrap();
    let t = state::images_tmp(d.path());
    fs::create_dir_all(&t).unwrap();
    for (i, n) in [("1-0.png", 400), ("2-0.png", 400), ("3-0.png", 400)] {
        fs::write(t.join(i), vec![0u8; n]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    tmp_trim(d.path(), 900);
    let mut left: Vec<String> = fs::read_dir(&t).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    left.sort();
    assert_eq!(left, vec!["2-0.png", "3-0.png"]);
    tmp_clear(d.path());
    assert_eq!(fs::read_dir(&t).map(|r| r.count()).unwrap_or(0), 0);
}

#[test]
fn image_file_names_by_role() {
    let k = image_entry("flux2-klein-4b").unwrap();
    let dir = std::path::Path::new("x");
    let names: Vec<String> = k.files.iter().map(|(r, p)| image_file(dir, r, p).file_name().unwrap().to_string_lossy().into_owned()).collect();
    assert_eq!(names, vec!["diffusion.gguf", "llm.gguf", "vae.safetensors"]);
}

#[test]
fn big_generated_images_can_be_read() {
    let d = tempfile::tempdir().unwrap();
    let t = state::images_tmp(d.path());
    fs::create_dir_all(&t).unwrap();
    let p = t.join("big.png");
    let f = fs::File::create(&p).unwrap();
    f.set_len(crate::attach::MAX_BYTES + 10).unwrap();
    assert!(crate::attach::read(&p).is_err());
    assert_eq!(crate::attach::read_limit(&p, None).unwrap().kind, "image");
}
