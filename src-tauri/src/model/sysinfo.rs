//! RAM and GPUs of this PC, only to pre-fill the "Add model" screen (the user can change the numbers).
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Gpu {
    pub name: String,
    /// "nvidia" | "amd" | "intel" | "other"
    pub vendor: String,
    pub vram_gb: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SysInfo {
    pub ram_gb: Option<f64>,
    pub gpus: Vec<Gpu>,
}

const SCRIPT: &str = r#"$ErrorActionPreference='SilentlyContinue'
$ram=(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
$g=Get-ItemProperty 'HKLM:\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' | ForEach-Object { @{ name=$_.DriverDesc; mem=$_.'HardwareInformation.qwMemorySize' } }
@{ ram=$ram; gpus=@($g) } | ConvertTo-Json -Depth 3 -Compress"#;

fn gb(bytes: f64) -> f64 {
    (bytes / 1_073_741_824.0 * 10.0).round() / 10.0
}

fn vendor(name: &str) -> &'static str {
    let n = name.to_lowercase();
    if n.contains("nvidia") || n.contains("geforce") || n.contains("rtx") || n.contains("quadro") {
        "nvidia"
    } else if n.contains("amd") || n.contains("radeon") {
        "amd"
    } else if n.contains("intel") || n.contains("arc") {
        "intel"
    } else {
        "other"
    }
}

/// Parse the PowerShell JSON. Virtual and basic display adapters are left out.
pub fn parse(v: &Value) -> SysInfo {
    let ram_gb = v["ram"].as_f64().map(gb);
    let mut gpus = vec![];
    for g in v["gpus"].as_array().into_iter().flatten() {
        let Some(name) = g["name"].as_str().map(str::trim).filter(|s| !s.is_empty()) else { continue };
        let low = name.to_lowercase();
        if low.contains("basic display") || low.contains("virtual") || low.contains("remote") || low.contains("parsec") {
            continue;
        }
        let vram_gb = g["mem"].as_f64().filter(|m| *m > 0.0).map(gb);
        if gpus.iter().any(|x: &Gpu| x.name == name) {
            continue;
        }
        gpus.push(Gpu { name: name.to_string(), vendor: vendor(name).into(), vram_gb });
    }
    SysInfo { ram_gb, gpus }
}

pub fn detect() -> SysInfo {
    let mut cmd = std::process::Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok().filter(|o| o.status.success());
    let v: Value = out.and_then(|o| serde_json::from_slice(&o.stdout).ok()).unwrap_or(Value::Null);
    parse(&v)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_ram_and_gpus() {
        let v = json!({"ram": 34359738368.0_f64, "gpus": [
            {"name": "NVIDIA GeForce RTX 4070", "mem": 12884901888.0_f64},
            {"name": "Microsoft Basic Display Adapter", "mem": 0},
            {"name": "Intel(R) UHD Graphics 770", "mem": null}
        ]});
        let s = parse(&v);
        assert_eq!(s.ram_gb, Some(32.0));
        assert_eq!(s.gpus.len(), 2);
        assert_eq!(s.gpus[0], Gpu { name: "NVIDIA GeForce RTX 4070".into(), vendor: "nvidia".into(), vram_gb: Some(12.0) });
        assert_eq!(s.gpus[1].vendor, "intel");
        assert_eq!(s.gpus[1].vram_gb, None);
    }

    #[test]
    fn nothing_found_is_empty() {
        assert_eq!(parse(&Value::Null), SysInfo { ram_gb: None, gpus: vec![] });
    }
}
