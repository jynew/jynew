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

#[derive(Serialize)]
struct AssetFileInfo {
    path: String,
    size_bytes: u64,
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

    fn collect_subdir_files(
        dir: &PathBuf,
        rel_prefix: &str,
        ext: &str,
        recursive: bool,
        out: &mut HashMap<String, String>,
    ) {
        if let Ok(entries) = fs::read_dir(dir) {
            for ent in entries.flatten() {
                let p = ent.path();
                let fname = ent.file_name().to_string_lossy().to_string();
                if p.is_dir() {
                    if recursive {
                        collect_subdir_files(&p, &format!("{rel_prefix}/{fname}"), ext, true, out);
                    }
                } else if p.is_file() && fname.ends_with(ext) {
                    if let Ok(content) = fs::read_to_string(&p) {
                        out.insert(format!("{rel_prefix}/{fname}"), content);
                    }
                }
            }
        }
    }

    for (sub, ext, recursive) in [
        ("data", ".json", false),
        ("scenes", ".scene.json", false),
        ("events", ".event.json", false),
        ("scripts", ".ts", true),
    ] {
        let sub_dir = root.join(sub);
        if sub_dir.exists() && sub_dir.is_dir() {
            collect_subdir_files(&sub_dir, sub, ext, recursive, &mut files);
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
        fn prune_subdir_files(
            dir: &PathBuf,
            rel_prefix: &str,
            ext: &str,
            recursive: bool,
            written: &HashSet<String>,
        ) {
            if let Ok(entries) = fs::read_dir(dir) {
                for ent in entries.flatten() {
                    let p = ent.path();
                    let fname = ent.file_name().to_string_lossy().to_string();
                    if p.is_dir() {
                        if recursive {
                            prune_subdir_files(&p, &format!("{rel_prefix}/{fname}"), ext, true, written);
                        }
                    } else if p.is_file() && fname.ends_with(ext) {
                        let rel = format!("{rel_prefix}/{fname}");
                        if !written.contains(&rel) {
                            let _ = fs::remove_file(&p);
                        }
                    }
                }
            }
        }

        for (sub, ext, recursive) in [
            ("scenes", ".scene.json", false),
            ("events", ".event.json", false),
            ("scripts", ".ts", true),
        ] {
            let sub_dir = root.join(sub);
            if sub_dir.exists() && sub_dir.is_dir() {
                prune_subdir_files(&sub_dir, sub, ext, recursive, &written_keys);
            }
        }
    }

    Ok(())
}

fn is_safe_asset_rel_path(rel: &str) -> bool {
    if !is_safe_rel_path(rel) {
        return false;
    }
    let norm = rel.replace('\\', "/");
    let trimmed = norm.trim_start_matches("./");
    trimmed.starts_with("assets/")
}

fn is_model_asset_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".glb")
        || lower.ends_with(".gltf")
        || lower.ends_with(".fbx")
        || lower.ends_with(".obj")
}

fn is_supported_asset_file(name: &str) -> bool {
    if is_model_asset_file(name) {
        return true;
    }
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".png")
        || lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".webp")
        || lower.ends_with(".svg")
        || lower.ends_with(".mp3")
        || lower.ends_with(".wav")
        || lower.ends_with(".ogg")
}

fn collect_model_assets_recursive(
    abs_root: &Path,
    dir: &Path,
    out: &mut Vec<AssetFileInfo>,
) -> Result<(), String> {
    if !dir.exists() || !dir.is_dir() {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        if p.is_dir() {
            collect_model_assets_recursive(abs_root, &p, out)?;
        } else if p.is_file() {
            let fname = entry.file_name().to_string_lossy().to_string();
            let rel = p
                .strip_prefix(abs_root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let is_models_dir = rel.to_ascii_lowercase().starts_with("assets/models/");
            let keep = if is_models_dir {
                is_model_asset_file(&fname)
            } else {
                is_supported_asset_file(&fname)
            };
            if keep {
                let size_bytes = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                out.push(AssetFileInfo {
                    path: rel,
                    size_bytes,
                });
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn write_mod_project_asset(
    project_path: String,
    rel_path: String,
    data: Vec<u8>,
) -> Result<u64, String> {
    let norm = rel_path.replace('\\', "/");
    let trimmed = norm.trim_start_matches("./").to_string();
    if !is_safe_asset_rel_path(&trimmed) {
        return Err(format!("Unsafe asset path: {trimmed}"));
    }
    let root = PathBuf::from(&project_path);
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let target = root.join(&trimmed);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let len = data.len() as u64;
    fs::write(&target, data).map_err(|e| e.to_string())?;
    Ok(len)
}

#[tauri::command]
fn read_mod_project_asset(project_path: String, rel_path: String) -> Result<Vec<u8>, String> {
    let norm = rel_path.replace('\\', "/");
    let trimmed = norm.trim_start_matches("./").to_string();
    if !is_safe_asset_rel_path(&trimmed) {
        return Err(format!("Unsafe asset path: {trimmed}"));
    }
    let target = PathBuf::from(&project_path).join(&trimmed);
    fs::read(&target).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_mod_project_assets(project_path: String) -> Result<Vec<AssetFileInfo>, String> {
    let root = PathBuf::from(&project_path);
    let assets_dir = root.join("assets");
    let mut out = Vec::new();
    collect_model_assets_recursive(&root, &assets_dir, &mut out)?;
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

#[tauri::command]
fn delete_mod_project_asset(project_path: String, rel_path: String) -> Result<(), String> {
    let norm = rel_path.replace('\\', "/");
    let trimmed = norm.trim_start_matches("./").to_string();
    if !is_safe_asset_rel_path(&trimmed) {
        return Err(format!("Unsafe asset path: {trimmed}"));
    }
    let target = PathBuf::from(&project_path).join(&trimmed);
    if target.exists() && target.is_file() {
        fs::remove_file(&target).map_err(|e| e.to_string())?;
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

#[tauri::command]
fn open_project_dir_in_explorer(project_path: String) -> Result<String, String> {
    let raw = PathBuf::from(&project_path);
    if !raw.exists() {
        return Err(format!("Project path does not exist: {}", raw.display()));
    }
    let dir = if raw.is_file() {
        raw.parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| format!("Unable to resolve parent directory: {}", raw.display()))?
    } else {
        raw
    };
    if !dir.is_dir() {
        return Err(format!("Target is not a directory: {}", dir.display()));
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn read_workspace_state(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    let file = base.join("workspace-state.json");
    if !file.exists() {
        return Ok("{}".to_string());
    }
    fs::read_to_string(file).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_workspace_state(app: AppHandle, payload: String) -> Result<(), String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    let file = base.join("workspace-state.json");
    fs::write(file, payload).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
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
            delete_mod_project_dir,
            write_mod_project_asset,
            read_mod_project_asset,
            list_mod_project_assets,
            delete_mod_project_asset,
            open_project_dir_in_explorer,
            read_workspace_state,
            write_workspace_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running JYX3 tauri application");
}
