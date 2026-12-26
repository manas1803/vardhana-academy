use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    io::Write,
    path::{Path, PathBuf},
};
use tauri::Manager;

#[tauri::command]
pub async fn save_excel(app: tauri::AppHandle, file_name: String, encoded: String) -> Result<String, String> {
    let Some(stem) = file_name.strip_suffix(".xlsx") else { return Err("Invalid workbook".into()) };
    if stem.is_empty() || stem.len()>160 || !stem.bytes().all(|c|c.is_ascii_alphanumeric() || c==b' ' || c==b'-') {
        return Err("Invalid workbook name".into());
    }
    let bytes = STANDARD.decode(encoded).map_err(|e|e.to_string())?;
    if !bytes.starts_with(b"PK\x03\x04") { return Err("Invalid workbook data".into()); }
    let path = app.path().download_dir().map_err(|e|e.to_string())?.join(file_name);
    let mut file = std::fs::File::create_new(&path).map_err(|e|e.to_string())?;
    file.write_all(&bytes).map_err(|e|e.to_string())?;
    Ok(path.display().to_string())
}

fn save_pair(
    root: &Path,
    names: &[String; 2],
    contents: &[String; 2],
) -> Result<[PathBuf; 2], String> {
    if names[0] == names[1]
        || names.iter().any(|s| {
            !s.ends_with(".pdf")
                || s.len() > 240
                || s.contains(['/', '\\', ':', '<', '>', '"', '|', '?', '*'])
                || s.chars().any(char::is_control)
        })
    {
        return Err("Invalid PDF filename".into());
    }
    for data in contents {
        if data.len() > 16_000_000 || !data.starts_with("JVBERi0") {
            return Err("Invalid PDF data".into());
        }
    }
    let mut folder = root.join("Vardhana documents");
    for n in 1..=1000 {
        match std::fs::create_dir(&folder) {
            Ok(()) => {
                let paths = [folder.join(&names[0]), folder.join(&names[1])];
                let mut created = 0;
                let result: Result<(), String> = (|| {
                    for (data, path) in contents.iter().zip(&paths) {
                        let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
                        let mut f = std::fs::File::create_new(path).map_err(|e| e.to_string())?;
                        created += 1;
                        f.write_all(&bytes).map_err(|e| e.to_string())?;
                    }
                    Ok(())
                })();
                if let Err(error) = result {
                    for p in &paths[..created] {
                        let _ = std::fs::remove_file(p);
                    }
                    let _ = std::fs::remove_dir(&folder);
                    return Err(error);
                }
                return Ok(paths);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                folder = root.join(format!("Vardhana documents ({n})"))
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Choose a different download location".into())
}

#[cfg(windows)]
fn copy_files(window: &tauri::WebviewWindow, paths: &[PathBuf; 2]) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::{
        Foundation::GlobalFree,
        System::{DataExchange::*, Memory::*},
    };
    let Ok(hwnd) = window.hwnd() else {
        return false;
    };
    // CF_HDROP: 20-byte DROPFILES structure followed by a double-NUL-terminated UTF-16 list.
    let mut bytes = vec![0u8; 20];
    bytes[0] = 20;
    bytes[16] = 1;
    for path in paths {
        for ch in path.as_os_str().encode_wide().chain([0]) {
            bytes.extend(ch.to_le_bytes());
        }
    }
    bytes.extend([0, 0]);
    // The clipboard owns the allocation only after SetClipboardData succeeds.
    unsafe {
        let mem = GlobalAlloc(GMEM_MOVEABLE, bytes.len());
        if mem.is_null() {
            return false;
        }
        let dest = GlobalLock(mem);
        if dest.is_null() {
            GlobalFree(mem);
            return false;
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), dest.cast(), bytes.len());
        GlobalUnlock(mem);
        if OpenClipboard(hwnd.0 as _) == 0 {
            GlobalFree(mem);
            return false;
        }
        let copied = EmptyClipboard() != 0 && !SetClipboardData(15, mem).is_null();
        CloseClipboard();
        if !copied {
            GlobalFree(mem);
        }
        copied
    }
}
#[cfg(not(windows))]
fn copy_files(_: &tauri::WebviewWindow, _: &[PathBuf; 2]) -> bool {
    false
}

#[tauri::command]
pub async fn export_documents(
    window: tauri::WebviewWindow,
    names: [String; 2],
    contents: [String; 2],
    copy: bool,
) -> Result<serde_json::Value, String> {
    let root = window.path().download_dir().map_err(|e| e.to_string())?;
    let paths = save_pair(&root, &names, &contents)?;
    let copied = copy && copy_files(&window, &paths);
    Ok(serde_json::json!({"folder":paths[0].parent(),"copied":copied}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn document_names_and_collision() {
        let root = std::env::temp_dir().join(format!("vardhana-pdf-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let names = [
            "Test 2839(19-12-2026_04-32-PM).pdf".into(),
            "Test _MemberCard_19-12-2026_04-32-PM.pdf".into(),
        ];
        let data = [
            STANDARD.encode(b"%PDF-1.7 receipt"),
            STANDARD.encode(b"%PDF-1.7 card"),
        ];
        let a = save_pair(&root, &names, &data).unwrap();
        let b = save_pair(&root, &names, &data).unwrap();
        assert_ne!(a, b);
        assert_eq!(a[0].file_name().unwrap().to_str(), Some(names[0].as_str()));
        assert_eq!(std::fs::read(&a[1]).unwrap(), b"%PDF-1.7 card");
        assert!(save_pair(&root, &["../oops.pdf".into(), names[1].clone()], &data).is_err());
        for pair in [a, b] {
            for p in &pair {
                std::fs::remove_file(p).unwrap();
            }
            std::fs::remove_dir(pair[0].parent().unwrap()).unwrap();
        }
        std::fs::remove_dir(root).unwrap();
    }
}
