//! Download, verify (SHA-256) and lay out runtimes and models. A `.ok` marker is written last.
use super::pins::{self, Pin};
use super::state::{self, Backend, MMPROJ_FILE, MODEL_FILE, SERVER_EXE};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::Path;

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn verify(path: &Path, sha256: &str) -> bool {
    let Ok(mut f) = fs::File::open(path) else { return false };
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        match f.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => h.update(&buf[..n]),
            Err(_) => return false,
        }
    }
    hex(&h.finalize()) == sha256
}

/// Copy `r` into `dest` through `dest.part`, hashing as it goes. The file appears only if the hash matches.
pub fn save_checked(mut r: impl Read, dest: &Path, sha256: &str, progress: &mut dyn FnMut(u64), stop: &dyn Fn() -> bool) -> Result<(), String> {
    let part = dest.with_extension("part");
    let res = (|| {
        let mut f = fs::File::create(&part).map_err(|e| e.to_string())?;
        let mut h = Sha256::new();
        let mut buf = vec![0u8; 1 << 16];
        loop {
            if stop() {
                return Err("cancelled".to_string());
            }
            let n = r.read(&mut buf).map_err(|e| format!("download failed: {e}"))?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
            f.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            progress(n as u64);
        }
        f.flush().map_err(|e| e.to_string())?;
        drop(f);
        if hex(&h.finalize()) != sha256 {
            return Err(format!("{}: the downloaded file is not the expected one", dest.display()));
        }
        fs::rename(&part, dest).map_err(|e| e.to_string())
    })();
    if res.is_err() {
        let _ = fs::remove_file(&part);
    }
    res
}

fn get(pin: &Pin) -> Result<Box<dyn Read + Send>, String> {
    let resp = ureq::get(pin.url).call().map_err(|e| format!("download failed: {e}"))?;
    Ok(Box::new(resp.into_reader()))
}

/// Download one pinned file to `dest` unless it is already there and verified.
fn fetch(pin: &Pin, dest: &Path, tick: &mut dyn FnMut(u64), stop: &dyn Fn() -> bool) -> Result<(), String> {
    if verify(dest, pin.sha256) {
        tick(pin.size);
        return Ok(());
    }
    save_checked(get(pin)?, dest, pin.sha256, tick, stop)
}

/// Unpack llama-server.exe and the DLLs it loads (top-level files only).
fn unzip(zip: &Path, dir: &Path) -> Result<(), String> {
    let f = fs::File::open(zip).map_err(|e| e.to_string())?;
    let mut a = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
    for i in 0..a.len() {
        let mut e = a.by_index(i).map_err(|e| e.to_string())?;
        let name = e.name().to_string();
        if name.contains('/') || name.contains('\\') || !(name == SERVER_EXE || name.ends_with(".dll")) {
            continue;
        }
        let mut out = fs::File::create(dir.join(&name)).map_err(|e| e.to_string())?;
        std::io::copy(&mut e, &mut out).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// What one install job downloads.
pub struct Job {
    pub runtime: Option<Backend>,
    /// (model dir id, model file, vision file)
    pub model: Option<(String, &'static Pin, Option<&'static Pin>)>,
}

impl Job {
    pub fn total(&self) -> u64 {
        let rt: u64 = self.runtime.map_or(0, |b| pins::runtime(b).iter().map(|p| p.size).sum());
        let m = self.model.as_ref().map_or(0, |(_, m, v)| m.size + v.map_or(0, |p| p.size));
        rt + m
    }
}

pub fn run_job(root: &Path, job: &Job, progress: &mut dyn FnMut(u64, u64), stop: &dyn Fn() -> bool) -> Result<(), String> {
    let total = job.total();
    let mut done = 0u64;
    let mut tick = |n: u64| {
        done += n;
        progress(done, total);
    };
    if let Some(b) = job.runtime {
        let dir = state::runtime_dir(root, b);
        let _ = fs::remove_file(dir.join(".ok"));
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        for (i, p) in pins::runtime(b).into_iter().enumerate() {
            let zip = dir.join(format!("download{i}.zip"));
            let r = fetch(p, &zip, &mut tick, stop).and_then(|_| unzip(&zip, &dir));
            let _ = fs::remove_file(&zip);
            r?;
        }
        if !dir.join(SERVER_EXE).is_file() {
            return Err("llama-server.exe was not in the download".into());
        }
        fs::write(dir.join(".ok"), "").map_err(|e| e.to_string())?;
    }
    if let Some((id, m, v)) = &job.model {
        let dir = state::model_dir(root, id);
        let _ = fs::remove_file(dir.join(".ok"));
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        fetch(m, &dir.join(MODEL_FILE), &mut tick, stop)?;
        if let Some(v) = v {
            fetch(v, &dir.join(MMPROJ_FILE), &mut tick, stop)?;
        }
        fs::write(dir.join(".ok"), "").map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn remove_dir(dir: &Path) -> Result<(), String> {
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// sha256("hello")
    const HELLO: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    #[test]
    fn verify_sha() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("f");
        fs::write(&p, "hello").unwrap();
        assert!(verify(&p, HELLO));
        fs::write(&p, "hellp").unwrap();
        assert!(!verify(&p, HELLO));
    }

    #[test]
    fn failed_download_cleans_partial() {
        let d = tempfile::tempdir().unwrap();
        let dest = d.path().join(MODEL_FILE);
        assert!(save_checked(&b"not hello"[..], &dest, HELLO, &mut |_| {}, &|| false).is_err());
        assert!(!dest.exists() && !dest.with_extension("part").exists());
    }

    #[test]
    fn good_download_lands() {
        let d = tempfile::tempdir().unwrap();
        let dest = d.path().join("f.bin");
        let mut seen = 0;
        save_checked(&b"hello"[..], &dest, HELLO, &mut |n| seen += n, &|| false).unwrap();
        assert_eq!(fs::read_to_string(&dest).unwrap(), "hello");
        assert_eq!(seen, 5);
    }

    #[test]
    fn cancel_stops_and_cleans() {
        let d = tempfile::tempdir().unwrap();
        let dest = d.path().join("f.bin");
        assert!(save_checked(&b"hello"[..], &dest, HELLO, &mut |_| {}, &|| true).is_err());
        assert!(!dest.exists() && !dest.with_extension("part").exists());
    }

    #[test]
    fn job_total_counts_runtime_and_model() {
        let j = Job { runtime: Some(Backend::Cuda), model: Some(("decisions".into(), &pins::DECISIONS, None)) };
        assert_eq!(j.total(), pins::LLAMA_CUDA.size + pins::CUDART.size + pins::DECISIONS.size);
    }
}
