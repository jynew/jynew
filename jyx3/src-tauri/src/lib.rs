use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
struct PlatformInfo {
    os: &'static str,
    arch: &'static str,
}

fn sanitize_id(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        return Err("Invalid identifier".to_string());
    }
    Ok(cleaned)
}

fn ensure_subdir(app: &AppHandle, sub: &str) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    let dir = base.join(sub);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create dir {}: {e}", dir.display()))?;
    Ok(dir)
}

#[tauri::command]
fn get_platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

#[tauri::command]
fn list_mods(app: AppHandle) -> Result<Vec<String>, String> {
    let dir = ensure_subdir(&app, "mods")?;
    let mut out = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Ok(content) = fs::read_to_string(&path) {
                out.push(content);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
fn save_mod(app: AppHandle, mod_id: String, payload: String) -> Result<(), String> {
    let safe = sanitize_id(&mod_id)?;
    let dir = ensure_subdir(&app, "mods")?;
    let file_path = dir.join(format!("{safe}.jyx3mod.json"));
    fs::write(&file_path, payload).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_mod(app: AppHandle, mod_id: String) -> Result<(), String> {
    let safe = sanitize_id(&mod_id)?;
    let dir = ensure_subdir(&app, "mods")?;
    let file_path = dir.join(format!("{safe}.jyx3mod.json"));
    if file_path.exists() {
        fs::remove_file(&file_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn list_saves(app: AppHandle) -> Result<Vec<String>, String> {
    let dir = ensure_subdir(&app, "saves")?;
    let mut out = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Ok(content) = fs::read_to_string(&path) {
                out.push(content);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
fn save_game_slot(app: AppHandle, slot_id: String, payload: String) -> Result<(), String> {
    let safe = sanitize_id(&slot_id)?;
    let dir = ensure_subdir(&app, "saves")?;
    let file_path = dir.join(format!("{safe}.save.json"));
    fs::write(&file_path, payload).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_save_slot(app: AppHandle, slot_id: String) -> Result<(), String> {
    let safe = sanitize_id(&slot_id)?;
    let dir = ensure_subdir(&app, "saves")?;
    let file_path = dir.join(format!("{safe}.save.json"));
    if file_path.exists() {
        fs::remove_file(&file_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_platform_info,
            list_mods,
            save_mod,
            delete_mod,
            list_saves,
            save_game_slot,
            delete_save_slot
        ])
        .run(tauri::generate_context!())
        .expect("error while running JYX3 tauri application");
}
