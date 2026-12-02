//! Download, verify and lay out the model files in `NOTH_HOME/model/`. `ready.json` is written last.
use super::pins::{Pin, LLAMA, MODEL};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub const SERVER_EXE: &str = "llama-server.exe";
pub const MODEL_FILE: &str = "model.gguf";

pub fn dir(home: &Path) -> PathBuf {
    home.join("model")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Ready {
    /// The ON/OFF switch next to "Decisions model".
    pub on: bool,
    pub llama: String,
    pub model: String,
}

pub fn ready(dir: &Path) -> Option<Ready> {
    serde_json::from_str(&fs::read_to_string(dir.join("ready.json")).ok()?).ok()
}

pub fn installed(dir: &Path) -> bool {
    ready(dir).is_some() && dir.join(SERVER_EXE).is_file() && dir.join(MODEL_FILE).is_file()
}

pub fn set_on(dir: &Path, on: bool) -> Result<(), String> {
    let mut r = ready(dir).ok_or("the model is not installed")?;
    r.on = on;
    write_ready(dir, &r)
}

fn write_ready(dir: &Path, r: &Ready) -> Result<(), String> {
    let tmp = dir.join("ready.json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(r).unwrap()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join("ready.json")).map_err(|e| e.to_string())
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn verify(path: &Path, sha256: &str) -> bool {
    let Ok(mut f) = fs::File::open(path) else { return false };
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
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

/// Unpack llama-server.exe and the DLLs it loads.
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
    if !dir.join(SERVER_EXE).is_file() {
        return Err("llama-server.exe was not in the download".into());
    }
    Ok(())
}

/// Full install. `progress(done, total)` in bytes. On error nothing is left marked as installed.
pub fn install(dir: &Path, progress: &mut dyn FnMut(u64, u64), stop: &dyn Fn() -> bool) -> Result<(), String> {
    let _ = fs::remove_file(dir.join("ready.json"));
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let total = LLAMA.size + MODEL.size;
    let mut done = 0u64;
    let zip = dir.join("llama.zip");
    let res = (|| {
        let mut tick = |n: u64| {
            done += n;
            progress(done, total);
        };
        if verify(&zip, LLAMA.sha256) {
            tick(LLAMA.size);
        } else {
            save_checked(get(&LLAMA)?, &zip, LLAMA.sha256, &mut tick, stop)?;
        }
        unzip(&zip, dir)?;
        let model = dir.join(MODEL_FILE);
        // Keep a model left by an earlier attempt if it verifies.
        if verify(&model, MODEL.sha256) {
            tick(MODEL.size);
        } else {
            save_checked(get(&MODEL)?, &model, MODEL.sha256, &mut tick, stop)?;
        }
        Ok::<(), String>(())
    })();
    let _ = fs::remove_file(&zip);
    res?;
    write_ready(dir, &Ready { on: true, llama: LLAMA.url.into(), model: MODEL.url.into() })
}

pub fn remove(dir: &Path) -> Result<(), String> {
    let _ = fs::remove_file(dir.join("ready.json"));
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
    fn not_ready_without_marker() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(SERVER_EXE), "x").unwrap();
        fs::write(d.path().join(MODEL_FILE), "x").unwrap();
        assert!(!installed(d.path()));
        write_ready(d.path(), &Ready { on: true, llama: "a".into(), model: "b".into() }).unwrap();
        assert!(installed(d.path()));
        set_on(d.path(), false).unwrap();
        assert!(!ready(d.path()).unwrap().on);
    }

    #[test]
    fn failed_install_cleans_partial() {
        let d = tempfile::tempdir().unwrap();
        let dest = d.path().join(MODEL_FILE);
        let r = save_checked(&b"not hello"[..], &dest, HELLO, &mut |_| {}, &|| false);
        assert!(r.is_err());
        assert!(!dest.exists());
        assert!(!dest.with_extension("part").exists());
        assert!(!installed(d.path()));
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
}
