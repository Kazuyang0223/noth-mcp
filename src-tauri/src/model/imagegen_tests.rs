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
    fs::write(rt.join(state::SERVER_EXE), "x").unwrap();
    fs::write(rt.join(".ok"), "").unwrap();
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

/// Real run: `NOTH_IMG_HOME=<home> cargo test -p noth --lib real_image -- --ignored --nocapture`
/// (installs FLUX.2 klein 4B from files already in place, makes 2 JPGs, one 4K WebP, then cancels a job).
#[test]
#[ignore]
fn real_image_generation() {
    use super::image::ImageCfgIn;
    use super::server::Model;
    let home = std::path::PathBuf::from(std::env::var("NOTH_IMG_HOME").expect("NOTH_IMG_HOME"));
    let root = state::root(&home);
    let e = image_entry("flux2-klein-4b").unwrap();
    let job = Job { image: Some(e), sd: Some(install::sd_plan(&root, Backend::Cuda)), upscaler: true, ..Job::none() };
    println!("install total {} bytes (sd pins {})", job.total(), job.sd.as_ref().unwrap().pins.len());
    let t = std::time::Instant::now();
    install::run_job(&root, &job, &mut |_, _| {}, &|| false).unwrap();
    println!("installed in {:?}", t.elapsed());
    let mut s = state::load(&root);
    s.backend = Backend::Cuda;
    s.vram_gb = Some(12.0);
    if !s.images.contains(&e.id.to_string()) {
        s.images.push(e.id.into());
    }
    state::save(&root, &s).unwrap();
    let m = Model::new(home.clone());
    let cfg = |v: serde_json::Value| -> ImageCfgIn { serde_json::from_value(v).unwrap() };
    let log = |i: u32, n: u32, a: u32, b: u32| println!("  image {i}/{n} step {a}/{b}");
    let t = std::time::Instant::now();
    let a = m.gen_image(e.id, &cfg(serde_json::json!({"model":"flux2-klein-4b","ratio":"16:9","quality":"1080p","count":2,"format":"jpg"})), "a lighthouse at dawn, watercolor", None, true, &log).unwrap();
    println!("1080p x2 jpg in {:?}: {a:?}", t.elapsed());
    assert_eq!(a.len(), 2);
    assert_eq!(&fs::read(&a[0]).unwrap()[..2], &[0xff, 0xd8]);
    let t = std::time::Instant::now();
    let b = m.gen_image(e.id, &cfg(serde_json::json!({"model":"flux2-klein-4b","ratio":"16:9","quality":"4k","format":"webp","seed":3})), "a lighthouse at dawn, watercolor", None, true, &log).unwrap();
    println!("4K webp in {:?}: {b:?} ({} bytes)", t.elapsed(), fs::metadata(&b[0]).unwrap().len());
    assert_eq!(&fs::read(&b[0]).unwrap()[8..12], b"WEBP");
    // redraw from the first image (init image + strength)
    let img = crate::attach::read_limit(&a[0], None).unwrap().data_url.unwrap();
    let c = m.gen_image(e.id, &cfg(serde_json::json!({"model":"flux2-klein-4b","ratio":"16:9","quality":"720p","use_ref":true,"strength":0.5})), "same scene at night", Some(&img), true, &log).unwrap();
    println!("redraw: {c:?}");
    // cancel after a moment
    let m2 = m.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(4));
        m2.cancel_images();
    });
    let r = m.gen_image(e.id, &cfg(serde_json::json!({"model":"flux2-klein-4b","quality":"1080p","count":4})), "a forest", None, false, &log);
    println!("cancel -> {r:?}");
    assert_eq!(r.unwrap_err(), "cancelled");
}

#[test]
fn stop_then_rerun_still_cancels_the_old_job() {
    let d = tempfile::tempdir().unwrap();
    let m = super::server::Model::new(d.path().to_path_buf());
    let old = m.image_token();
    m.cancel_images();
    let new = m.image_token(); // a new run starts right after Stop
    assert!(old.cancelled(&m), "the job that was running is still told to stop");
    assert!(!new.cancelled(&m), "the new run is not cancelled");
}

#[test]
fn switching_backend_also_brings_the_image_runtime() {
    let d = tempfile::tempdir().unwrap();
    let root = d.path();
    let mut s = state::load(root);
    s.images = vec!["flux2-klein-4b".into()];
    state::save(root, &s).unwrap();
    let j = backend_job(root, Backend::Vulkan);
    assert_eq!(j.runtime, Some(Backend::Vulkan));
    assert_eq!(j.sd.as_ref().map(|p| p.backend), Some(Backend::Vulkan));
    s.images.clear();
    state::save(root, &s).unwrap();
    assert!(backend_job(root, Backend::Vulkan).sd.is_none());
}

#[test]
fn cuda_dlls_copied_only_from_a_finished_llm_runtime() {
    let d = tempfile::tempdir().unwrap();
    let rt = state::runtime_dir(d.path(), Backend::Cuda);
    fs::create_dir_all(&rt).unwrap();
    for f in install::CUDA_DLLS {
        fs::write(rt.join(f), "x").unwrap();
    }
    assert!(install::sd_plan(d.path(), Backend::Cuda).copy_from.is_none(), "no .ok yet: download CUDART");
    fs::write(rt.join(state::SERVER_EXE), "x").unwrap();
    fs::write(rt.join(".ok"), "").unwrap();
    assert!(install::sd_plan(d.path(), Backend::Cuda).copy_from.is_some());
}
