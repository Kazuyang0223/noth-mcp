//! Files attached in the chats or to a Run node: text is read, PDF/Word text is extracted, images become data URLs.
use serde::Serialize;
use std::path::Path;

pub const MAX_BYTES: u64 = 20 * 1024 * 1024;
pub const MAX_CHARS: usize = 60_000;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Att {
    pub name: String,
    /// "text" | "image"
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
}

fn cut(mut s: String) -> String {
    if s.chars().count() > MAX_CHARS {
        s = s.chars().take(MAX_CHARS).collect();
        s.push_str("\n[... cut: the file is longer than this]");
    }
    s
}

/// The text of a .docx: paragraphs from word/document.xml.
fn docx_text(path: &Path) -> Result<String, String> {
    let f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut z = zip::ZipArchive::new(f).map_err(|_| "not a Word file".to_string())?;
    let mut xml = String::new();
    std::io::Read::read_to_string(&mut z.by_name("word/document.xml").map_err(|_| "not a Word file".to_string())?, &mut xml)
        .map_err(|e| e.to_string())?;
    let xml = xml.replace("</w:p>", "\n").replace("<w:tab/>", "\t").replace("<w:br/>", "\n");
    let mut out = String::new();
    let mut in_tag = false;
    for c in xml.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            c if !in_tag => out.push(c),
            _ => {}
        }
    }
    Ok(out.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&"))
}

pub fn read(path: &Path) -> Result<Att, String> {
    read_limit(path, Some(MAX_BYTES))
}

/// Like `read`, with the size limit chosen by the caller (None: no limit, for images NOTH made itself).
pub fn read_limit(path: &Path, max: Option<u64>) -> Result<Att, String> {
    use base64::Engine;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let len = std::fs::metadata(path).map_err(|e| format!("{name}: {e}"))?.len();
    if max.is_some_and(|m| len > m) {
        return Err(format!("{name} is too large (over 20 MB)"));
    }
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let text = |t: String| Ok(Att { name: name.clone(), kind: "text".into(), text: Some(cut(t)), data_url: None });
    let mime = match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    };
    if let Some(mime) = mime {
        let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Ok(Att { name, kind: "image".into(), text: None, data_url: Some(format!("data:{mime};base64,{b64}")) });
    }
    match ext.as_str() {
        "pdf" => text(pdf_extract::extract_text(path).map_err(|e| format!("{name}: could not read the PDF ({e})"))?),
        "docx" => text(docx_text(path).map_err(|e| format!("{name}: {e}"))?),
        _ => {
            let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
            let zeros = bytes.iter().take(8192).filter(|b| **b == 0).count();
            if zeros > 0 && std::str::from_utf8(&bytes).is_err() || zeros > 2 {
                return Err(format!("{name}: this kind of file cannot be read (text, PDF, Word and images can)"));
            }
            text(String::from_utf8_lossy(&bytes).into_owned())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn tmp(name: &str, bytes: &[u8]) -> (tempfile::TempDir, std::path::PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join(name);
        std::fs::write(&p, bytes).unwrap();
        (d, p)
    }

    #[test]
    fn attach_txt() {
        let (_d, p) = tmp("notes.md", "# Hi\nhello".as_bytes());
        let a = read(&p).unwrap();
        assert_eq!(a, Att { name: "notes.md".into(), kind: "text".into(), text: Some("# Hi\nhello".into()), data_url: None });
    }

    #[test]
    fn attach_docx() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.docx");
        let f = std::fs::File::create(&p).unwrap();
        let mut z = zip::ZipWriter::new(f);
        z.start_file("word/document.xml", zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(br#"<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:p><w:r><w:t>Tom &amp; Jerry</w:t></w:r></w:p></w:body></w:document>"#).unwrap();
        z.finish().unwrap();
        let a = read(&p).unwrap();
        assert_eq!(a.kind, "text");
        assert_eq!(a.text.unwrap().trim(), "Hello\nTom & Jerry");
    }

    /// A tiny valid PDF with one line of text.
    fn pdf() -> Vec<u8> {
        let stream = "BT /F1 24 Tf 72 720 Td (hello pdf) Tj ET";
        let objs = [
            "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>".to_string(),
            format!("<< /Length {} >>\nstream\n{stream}\nendstream", stream.len()),
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string(),
        ];
        let mut out = b"%PDF-1.4\n".to_vec();
        let mut offs = vec![];
        for (i, o) in objs.iter().enumerate() {
            offs.push(out.len());
            out.extend(format!("{} 0 obj\n{o}\nendobj\n", i + 1).as_bytes());
        }
        let xref = out.len();
        out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1).as_bytes());
        for o in offs {
            out.extend(format!("{o:010} 00000 n \n").as_bytes());
        }
        out.extend(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objs.len() + 1).as_bytes());
        out
    }

    #[test]
    fn attach_pdf() {
        let (_d, p) = tmp("a.pdf", &pdf());
        let a = read(&p).unwrap();
        assert!(a.text.unwrap().contains("hello pdf"));
    }

    #[test]
    fn attach_png() {
        let (_d, p) = tmp("pic.PNG", &[0x89, b'P', b'N', b'G']);
        let a = read(&p).unwrap();
        assert_eq!(a.kind, "image");
        assert!(a.data_url.unwrap().starts_with("data:image/png;base64,"));
    }

    #[test]
    fn attach_too_big() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("big.txt");
        let f = std::fs::File::create(&p).unwrap();
        f.set_len(MAX_BYTES + 1).unwrap();
        assert!(read(&p).unwrap_err().contains("too large"));
    }

    #[test]
    fn long_text_is_cut_with_note() {
        let (_d, p) = tmp("long.txt", "a".repeat(MAX_CHARS + 10).as_bytes());
        let t = read(&p).unwrap().text.unwrap();
        assert!(t.len() < MAX_CHARS + 200 && t.contains("cut"));
    }

    #[test]
    fn binary_refused() {
        let (_d, p) = tmp("x.bin", &[0u8, 1, 2, 0, 0, 0, 3, 0]);
        assert!(read(&p).is_err());
    }
}
