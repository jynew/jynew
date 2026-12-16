use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
struct PlatformInfo {
    os: &'static str,
    arch: &'static str,
}

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
    is_dir: bool,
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

fn is_safe_rel_path(rel: &str) -> bool {
    if rel.is_empty() || rel.contains('\0') {
        return false;
    }
    let p = Path::new(rel);
    if p.is_absolute() {
        return false;
    }
    p.components().all(|c| matches!(c, Component::Normal(_)))
}

#[tauri::command]
fn get_default_projects_dir(app: AppHandle) -> Result<String, String> {
    let dir = ensure_subdir(&app, "projects")?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn list_dir_entries(dir_path: String) -> Result<Vec<DirEntryInfo>, String> {
    let dir = PathBuf::from(&dir_path);
    if !dir.exists() || !dir.is_dir() {
        return Err(format!("Directory does not exist: {}", dir.display()));
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let is_dir = p.is_dir();
        out.push(DirEntryInfo {
            name,
            path: p.to_string_lossy().to_string(),
            is_dir,
        });
    }
    Ok(out)
}

#[tauri::command]
fn read_mod_project_dir(project_path: String) -> Result<HashMap<String, String>, String> {
    let root = PathBuf::from(&project_path);
    if !root.exists() {
        return Err(format!("Project path does not exist: {}", root.display()));
    }
    let mut files = HashMap::new();
    if root.is_file() {
        let name = root
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "mod.jyx3mod.json".to_string());
        let content = fs::read_to_string(&root).map_err(|e| e.to_string())?;
        files.insert(name, content);
        return Ok(files);
    }

    for rel in [
        ".jyx3-project.json",
        "mod.manifest.json",
        "AGENTS.md",
        "ai/ai-context.json",
    ] {
        let p = root.join(rel);
        if p.exists() && p.is_file() {
            if let Ok(content) = fs::read_to_string(&p) {
                files.insert(rel.to_string(), content);
            }
        }
    }

    for (sub, ext) in [
        ("data", ".json"),
        ("scenes", ".scene.json"),
        ("events", ".event.json"),
        ("scripts", ".lua"),
    ] {
        let sub_dir = root.join(sub);
        if sub_dir.exists() && sub_dir.is_dir() {
            if let Ok(entries) = fs::read_dir(&sub_dir) {
                for ent in entries.flatten() {
                    let p = ent.path();
                    if p.is_file() {
                        let fname = ent.file_name().to_string_lossy().to_string();
                        if fname.ends_with(ext) {
                            if let Ok(content) = fs::read_to_string(&p) {
                                files.insert(format!("{sub}/{fname}"), content);
                            }
                        }
                    }
                }
            }
        }
    }

    if !files.contains_key("mod.manifest.json") {
        if let Ok(entries) = fs::read_dir(&root) {
            for ent in entries.flatten() {
                let p = ent.path();
                if p.is_file() {
                    let fname = ent.file_name().to_string_lossy().to_string();
                    if fname.ends_with(".json")
                        && fname != ".jyx3-project.json"
                        && fname != "catalog.json"
                    {
                        if let Ok(content) = fs::read_to_string(&p) {
                            files.insert(fname, content);
                        }
                    }
                }
            }
        }
    }

    Ok(files)
}

#[tauri::command]
fn write_mod_project_dir(
    project_path: String,
    files: HashMap<String, String>,
    prune_stale: bool,
) -> Result<(), String> {
    let root = PathBuf::from(&project_path);
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;

    let mut written_keys: HashSet<String> = HashSet::new();
    for (raw_key, content) in files {
        let norm = raw_key.replace('\\', "/");
        let trimmed = norm.trim_start_matches("./").to_string();
        if !is_safe_rel_path(&trimmed) {
            return Err(format!("Unsafe relative path: {trimmed}"));
        }
        let target = root.join(&trimmed);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&target, content).map_err(|e| e.to_string())?;
        written_keys.insert(trimmed);
    }

    if prune_stale {
        for (sub, ext) in [
            ("scenes", ".scene.json"),
            ("events", ".event.json"),
            ("scripts", ".lua"),
        ] {
            let sub_dir = root.join(sub);
            if sub_dir.exists() && sub_dir.is_dir() {
                if let Ok(entries) = fs::read_dir(&sub_dir) {
                    for ent in entries.flatten() {
                        let p = ent.path();
                        if p.is_file() {
                            let fname = ent.file_name().to_string_lossy().to_string();
                            if fname.ends_with(ext) {
                                let rel = format!("{sub}/{fname}");
                                if !written_keys.contains(&rel) {
                                    let _ = fs::remove_file(&p);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
fn delete_mod_project_dir(project_path: String) -> Result<(), String> {
    let root = PathBuf::from(&project_path);
    if !root.exists() {
        return Ok(());
    }
    if root.is_file() {
        return fs::remove_file(&root).map_err(|e| e.to_string());
    }
    let has_marker =
        root.join(".jyx3-project.json").exists() || root.join("mod.manifest.json").exists();
    if !has_marker {
        return Err(
            "Refusing to delete directory without .jyx3-project.json or mod.manifest.json"
                .to_string(),
        );
    }
    fs::remove_dir_all(&root).map_err(|e| e.to_string())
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
            delete_save_slot,
            get_default_projects_dir,
            list_dir_entries,
            read_mod_project_dir,
            write_mod_project_dir,
            delete_mod_project_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running JYX3 tauri application");
}
