#[cfg(target_os = "android")]
mod android_immersive;
mod ai_http;
mod display_mode;
mod media_packs;
mod mod_export;
mod path_guard;
mod steam_workshop;

use path_guard::{Access, PathGuard, Purpose};

use serde::Serialize;
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use tauri::http::{Method, Response, StatusCode};
use tauri::{AppHandle, Assets, Manager, RunEvent, Runtime, State};
use tauri_plugin_opener::OpenerExt;
use tauri::utils::assets::{AssetKey, AssetsIter, CspHash};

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

pub(crate) fn sanitize_id(raw: &str) -> Result<String, String> {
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

/// Folder of the 2.0 saves, under the Steam Auto-Cloud root the 1.x (Unity) build already
/// uses: `%USERPROFILE%\AppData\LocalLow\jynew\` (Unity: LocalLow\<company>\<product>).
/// One Steam cloud rule (root WinAppDataLocalLow, subdirectory `jynew`) covers both.
#[cfg_attr(not(windows), allow(dead_code))]
const CLOUD_SAVE_SUBDIR: [&str; 3] = ["jynew", "v2.0", "saves"];

/// Sibling folder for MOD persistent key-value storage (`sdk.storage`).
/// Kept outside `saves/` so `list_saves` never reads it while Steam Auto-Cloud
/// (`LocalLow\jynew\`) still syncs it.
#[cfg_attr(not(windows), allow(dead_code))]
const CLOUD_MOD_STORAGE_SUBDIR: [&str; 3] = ["jynew", "v2.0", "mod-storage"];

/// `LocalLow` next to `%LOCALAPPDATA%` (Windows has no environment variable for it).
#[cfg(windows)]
fn local_low_dir() -> Option<PathBuf> {
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    let low = local.parent()?.join("LocalLow");
    low.is_dir().then_some(low)
}

/// Saves live where Steam Auto-Cloud syncs them on Windows, elsewhere in the app data
/// folder. Saves written before the move (app data `saves/`) are copied over once; the
/// old files stay as they are.
fn saves_dir(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        static LEGACY_SAVES_MIGRATED: std::sync::Once = std::sync::Once::new();
        if let Some(low) = local_low_dir() {
            let dir = CLOUD_SAVE_SUBDIR.iter().fold(low, |p, s| p.join(s));
            fs::create_dir_all(&dir)
                .map_err(|e| format!("Failed to create dir {}: {e}", dir.display()))?;
            let marker = dir.join(".legacy_migrated");
            if !marker.exists() {
                if let Ok(base) = app.path().app_data_dir() {
                    LEGACY_SAVES_MIGRATED.call_once(|| {
                        copy_missing_saves(&base.join("saves"), &dir);
                        let _ = fs::write(&marker, b"1");
                    });
                }
            }
            return Ok(dir);
        }
    }
    ensure_subdir(app, "saves")
}

fn mod_storage_dir(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        if let Some(low) = local_low_dir() {
            let dir = CLOUD_MOD_STORAGE_SUBDIR.iter().fold(low, |p, s| p.join(s));
            fs::create_dir_all(&dir)
                .map_err(|e| format!("Failed to create dir {}: {e}", dir.display()))?;
            return Ok(dir);
        }
    }
    ensure_subdir(app, "mod-storage")
}

fn mod_storage_file_path(dir: &Path, mod_id: &str) -> Result<PathBuf, String> {
    let safe = sanitize_id(mod_id)?;
    Ok(dir.join(format!("{safe}.storage.json")))
}

pub(crate) fn mod_assets_root(app: &AppHandle) -> Result<PathBuf, String> {
    ensure_subdir(app, "mod-assets")
}

pub(crate) fn mod_assets_dir_for(app: &AppHandle, mod_id: &str) -> Result<PathBuf, String> {
    let safe = sanitize_id(mod_id)?;
    Ok(mod_assets_root(app)?.join(safe))
}

fn dir_has_files(dir: &Path) -> bool {
    let Ok(rd) = fs::read_dir(dir) else {
        return false;
    };
    for ent in rd.flatten() {
        let p = ent.path();
        if p.is_file() {
            return true;
        }
        if p.is_dir() && dir_has_files(&p) {
            return true;
        }
    }
    false
}

fn write_file_atomic(target: &Path, payload: &str) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static TMP_SEQ: AtomicU64 = AtomicU64::new(1);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let file_name = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "save.json".to_string());
    let tmp = target.with_file_name(format!("{file_name}.{pid}.{seq}.tmp"));
    fs::write(&tmp, payload).map_err(|e| e.to_string())?;
    match fs::rename(&tmp, target) {
        Ok(()) => Ok(()),
        Err(err) => {
            // Brief retry on transient Windows file-lock conflicts before giving up (never truncate target blindly first).
            let mut last_err = err;
            for _ in 0..3 {
                std::thread::sleep(std::time::Duration::from_millis(15));
                match fs::rename(&tmp, target) {
                    Ok(()) => return Ok(()),
                    Err(e) => last_err = e,
                }
            }
            let _ = fs::remove_file(&tmp);
            Err(last_err.to_string())
        }
    }
}

/// Copies `*.save.json` files from `from` that `to` does not have yet.
#[cfg_attr(not(windows), allow(dead_code))]
fn copy_missing_saves(from: &Path, to: &Path) {
    let Ok(entries) = fs::read_dir(from) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name() else {
            continue;
        };
        if !name.to_string_lossy().ends_with(".save.json") || !path.is_file() {
            continue;
        }
        let target = to.join(name);
        if !target.exists() {
            let _ = fs::copy(&path, &target);
        }
    }
}

#[tauri::command]
fn get_platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn detect_os_locale() -> Option<String> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserDefaultLocaleName(lp_locale_name: *mut u16, cch_locale_name: i32) -> i32;
    }
    let mut buf = [0u16; 85];
    let len = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
    if len > 1 {
        let slice = &buf[..(len as usize - 1)];
        let name = String::from_utf16_lossy(slice).trim().to_string();
        if !name.is_empty() {
            return Some(name);
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn detect_os_locale() -> Option<String> {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() && trimmed != "C" && trimmed != "POSIX" {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

#[tauri::command]
fn get_system_locale() -> Option<String> {
    detect_os_locale()
}

#[tauri::command]
async fn list_mods(app: AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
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
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn save_mod(app: AppHandle, mod_id: String, payload: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe = sanitize_id(&mod_id)?;
        let dir = ensure_subdir(&app, "mods")?;
        let file_path = dir.join(format!("{safe}.jyx3mod.json"));
        fs::write(&file_path, payload).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn delete_mod(app: AppHandle, mod_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe = sanitize_id(&mod_id)?;
        let dir = ensure_subdir(&app, "mods")?;
        let file_path = dir.join(format!("{safe}.jyx3mod.json"));
        if file_path.exists() {
            fs::remove_file(&file_path).map_err(|e| e.to_string())?;
        }
        if let Ok(assets_dir) = mod_assets_dir_for(&app, &mod_id) {
            if assets_dir.exists() {
                let _ = fs::remove_dir_all(&assets_dir);
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn has_staged_mod_assets(app: AppHandle, mod_id: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let assets_dir = mod_assets_dir_for(&app, &mod_id)?.join("assets");
        Ok(assets_dir.is_dir() && dir_has_files(&assets_dir))
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn read_staged_mod_asset(
    app: AppHandle,
    mod_id: String,
    rel_path: String,
) -> Result<Option<Vec<u8>>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let norm = rel_path.replace('\\', "/");
        let clean = norm.trim_start_matches("./");
        if !is_safe_asset_rel_path(clean) {
            return Err("Invalid asset path".to_string());
        }
        let target = mod_assets_dir_for(&app, &mod_id)?.join(clean);
        if !target.is_file() {
            return Ok(None);
        }
        let bytes = fs::read(&target).map_err(|e| e.to_string())?;
        Ok(Some(bytes))
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn delete_staged_mod_assets(app: AppHandle, mod_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let assets_dir = mod_assets_dir_for(&app, &mod_id)?;
        if assets_dir.exists() {
            fs::remove_dir_all(&assets_dir).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn list_saves(app: AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = saves_dir(&app)?;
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
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn save_game_slot(app: AppHandle, slot_id: String, payload: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe = sanitize_id(&slot_id)?;
        let dir = saves_dir(&app)?;
        let file_path = dir.join(format!("{safe}.save.json"));
        write_file_atomic(&file_path, &payload)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn delete_save_slot(app: AppHandle, slot_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe = sanitize_id(&slot_id)?;
        let dir = saves_dir(&app)?;
        let file_path = dir.join(format!("{safe}.save.json"));
        if file_path.exists() {
            fs::remove_file(&file_path).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn read_mod_storage(app: AppHandle, mod_id: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = mod_storage_dir(&app)?;
        let file_path = mod_storage_file_path(&dir, &mod_id)?;
        if !file_path.exists() {
            return Ok(None);
        }
        let content = fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
        Ok(Some(content))
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn write_mod_storage(app: AppHandle, mod_id: String, payload: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = mod_storage_dir(&app)?;
        let file_path = mod_storage_file_path(&dir, &mod_id)?;
        write_file_atomic(&file_path, &payload)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[derive(Serialize)]
struct V1SaveInfo {
    /// Path below `LocalLow/jynew`, with `/`.
    path: String,
    modified_ms: u64,
}

const MAX_V1_SAVE_BYTES: u64 = 64 * 1024 * 1024;

/// `LocalLow/jynew`, where the 1.x (Unity) builds kept their saves.
fn v1_saves_root() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        return local_low_dir()
            .map(|low| low.join(CLOUD_SAVE_SUBDIR[0]))
            .filter(|dir| dir.is_dir());
    }
    #[cfg(not(windows))]
    None
}

/// `*.dat` files at `<game>/` and `<game>/<mod>/` below `root`, without the 2.0 folder.
fn collect_v1_saves(root: &Path) -> Vec<V1SaveInfo> {
    let children = |dir: &Path| -> Vec<PathBuf> {
        fs::read_dir(dir)
            .map(|entries| entries.flatten().map(|e| e.path()).collect())
            .unwrap_or_default()
    };
    let mut out = Vec::new();
    let mut dirs = Vec::new();
    for game in children(root) {
        if game.is_dir() && game.file_name().is_some_and(|n| n != CLOUD_SAVE_SUBDIR[1]) {
            dirs.extend(children(&game).into_iter().filter(|p| {
                p.is_dir()
                    && !p
                        .file_name()
                        .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("mods"))
            }));
            dirs.push(game);
        }
    }
    for path in dirs.iter().flat_map(|dir| children(dir)) {
        if path.extension().and_then(|e| e.to_str()) != Some("dat") {
            continue;
        }
        let (Ok(meta), Ok(rel)) = (fs::metadata(&path), path.strip_prefix(root)) else {
            continue;
        };
        if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_V1_SAVE_BYTES {
            continue;
        }
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as u64);
        out.push(V1SaveInfo {
            path: rel.to_string_lossy().replace('\\', "/"),
            modified_ms,
        });
    }
    out
}

const MAX_CREATE_TEAM_DEBUG_BYTES: u64 = 256 * 1024;
const CREATE_TEAM_DEBUG_FILENAME: &str = "CreateTeamDebug.txt";

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct CreateTeamDebugFile {
    text: String,
    source_path: String,
}

fn find_create_team_debug_in_dirs(
    mod_id: &str,
    dirs: &[PathBuf],
) -> Result<Option<CreateTeamDebugFile>, String> {
    let safe_mod = sanitize_id(mod_id).ok();
    for dir in dirs {
        if !dir.is_dir() {
            continue;
        }
        let mut candidates: Vec<PathBuf> = Vec::with_capacity(2);
        if let Some(ref safe) = safe_mod {
            candidates.push(dir.join(format!("{safe}.{CREATE_TEAM_DEBUG_FILENAME}")));
        }
        candidates.push(dir.join(CREATE_TEAM_DEBUG_FILENAME));
        for file in candidates {
            if !file.is_file() {
                continue;
            }
            let len = fs::metadata(&file)
                .map_err(|e| format!("Failed to stat {}: {e}", file.display()))?
                .len();
            if len > MAX_CREATE_TEAM_DEBUG_BYTES {
                return Err(format!(
                    "CreateTeamDebug.txt too large ({len} bytes > {MAX_CREATE_TEAM_DEBUG_BYTES})"
                ));
            }
            let text = fs::read_to_string(&file)
                .map_err(|e| format!("Failed to read {}: {e}", file.display()))?;
            return Ok(Some(CreateTeamDebugFile {
                text,
                source_path: file.to_string_lossy().into_owned(),
            }));
        }
    }
    Ok(None)
}

#[tauri::command]
async fn read_create_team_debug(
    app: AppHandle,
    guard: State<'_, PathGuard>,
    mod_id: String,
    project_path: Option<String>,
) -> Result<Option<CreateTeamDebugFile>, String> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(raw_proj) = project_path {
        let trimmed = raw_proj.trim();
        if !trimmed.is_empty() {
            if let Ok(auth_path) = guard.check_authorized_read(trimmed) {
                dirs.push(auth_path);
            }
        }
    }
    if let Ok(sd) = saves_dir(&app) {
        dirs.push(sd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.to_path_buf());
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        dirs.push(cwd);
    }
    tauri::async_runtime::spawn_blocking(move || find_create_team_debug_in_dirs(&mod_id, &dirs))
        .await
        .map_err(|e| format!("任务执行异常: {e}"))?
}

/// Saves of the 1.x game on this computer. Read-only: the old files are never changed.
#[tauri::command]
async fn list_v1_saves() -> Vec<V1SaveInfo> {
    tauri::async_runtime::spawn_blocking(|| {
        v1_saves_root().map_or_else(Vec::new, |root| collect_v1_saves(&root))
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn read_v1_save(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !is_safe_rel_path(&path) || !path.ends_with(".dat") {
            return Err("Invalid save path".to_string());
        }
        let file = v1_saves_root().ok_or("No 1.x saves")?.join(&path);
        if fs::metadata(&file).map_err(|e| e.to_string())?.len() > MAX_V1_SAVE_BYTES {
            return Err("Save file too large".to_string());
        }
        // Encrypted files of the oldest builds are not UTF-8; the caller reports them.
        let bytes = fs::read(&file).map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

pub(crate) fn is_safe_rel_path(rel: &str) -> bool {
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
async fn list_dir_entries(app: AppHandle, dir_path: String) -> Result<Vec<DirEntryInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&dir_path, Access::Read, Purpose::BrowseProjects)?;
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
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn read_mod_project_dir(
    app: AppHandle,
    project_path: String,
) -> Result<HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Read, Purpose::ReadProject)?;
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
            ("locales", ".json", false),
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
            const MAX_FALLBACK_JSON_BYTES: u64 = 32 * 1024 * 1024;
            let entries: Vec<_> = fs::read_dir(&root)
                .ok()
                .map(|rd| rd.flatten().collect())
                .unwrap_or_default();
            let has_legacy_ab = entries.iter().any(|ent| {
                let p = ent.path();
                if !p.is_file() {
                    return false;
                }
                let lower = ent.file_name().to_string_lossy().to_ascii_lowercase();
                lower.ends_with("_mod") || lower.ends_with("_maps")
            });
            if !has_legacy_ab {
                for ent in entries {
                    let p = ent.path();
                    if p.is_file() {
                        let fname = ent.file_name().to_string_lossy().to_string();
                        if fname.ends_with(".json")
                            && fname != ".jyx3-project.json"
                            && fname != "catalog.json"
                        {
                            if let Ok(meta) = fs::metadata(&p) {
                                if meta.len() > MAX_FALLBACK_JSON_BYTES {
                                    continue;
                                }
                            }
                            if let Ok(content) = fs::read_to_string(&p) {
                                files.insert(fname, content);
                            }
                        }
                    }
                }
            }
        }

        Ok(files)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

/// On case-insensitive systems a rewritten file keeps its old casing on disk.
fn prune_key(key: &str) -> String {
    if cfg!(any(windows, target_os = "macos")) {
        key.to_lowercase()
    } else {
        key.to_string()
    }
}

/// True when the path is a file, or a directory holding anything besides VCS/OS metadata.
/// Keep the ignore list in sync with `isProjectDirContent` in `modProjectFormat.ts`.
fn has_project_dir_content(root: &PathBuf) -> Result<bool, String> {
    if !root.exists() {
        return Ok(false);
    }
    if !root.is_dir() {
        return Ok(true);
    }
    for ent in fs::read_dir(root).map_err(|e| e.to_string())? {
        let name = ent.map_err(|e| e.to_string())?.file_name();
        let lower = name.to_string_lossy().to_lowercase();
        if ![".git", ".ds_store", "desktop.ini", "thumbs.db"].contains(&lower.as_str()) {
            return Ok(true);
        }
    }
    Ok(false)
}

#[tauri::command]
async fn write_mod_project_dir(
    app: AppHandle,
    project_path: String,
    files: HashMap<String, String>,
    prune_stale: bool,
    must_be_empty: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Write, Purpose::WriteProject)?;
        write_mod_project_dir_unchecked(project_path, files, prune_stale, must_be_empty)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

/// Writes a project directory. Callers must have passed the path through `PathGuard`.
fn write_mod_project_dir_unchecked(
    project_path: String,
    files: HashMap<String, String>,
    prune_stale: bool,
    must_be_empty: Option<bool>,
) -> Result<(), String> {
    let root = PathBuf::from(&project_path);
    if must_be_empty.unwrap_or(false) && has_project_dir_content(&root)? {
        return Err(format!("PROJECT_DIR_NOT_EMPTY: {project_path}"));
    }
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;

    let mut written_keys: HashSet<String> = HashSet::new();
    for (raw_key, content) in files {
        let norm = raw_key.replace('\\', "/");
        let trimmed = norm.trim_start_matches("./").to_string();
        if !is_safe_rel_path(&trimmed) {
            return Err(format!("Unsafe relative path: {trimmed}"));
        }
        let target = root.join(&trimmed);
        let existing_bytes = if target.is_file() { fs::read(&target).ok() } else { None };
        let existing_is_crlf = existing_bytes
            .as_deref()
            .is_some_and(|b| b.windows(2).any(|w| w == b"\r\n"));
        let unchanged = existing_bytes.as_deref().is_some_and(|b| {
            if b == content.as_bytes() {
                return true;
            }
            // Treat pure CRLF vs LF differences as unchanged so Windows Git checkouts aren't
            // dirtied on every STUDIO save when a file wasn't actually edited.
            if existing_is_crlf && !content.contains('\r') {
                if let Ok(existing_str) = std::str::from_utf8(b) {
                    return existing_str.replace("\r\n", "\n") == content;
                }
            }
            false
        });
        if !unchanged {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let out_content = if existing_is_crlf && !content.contains('\r') {
                std::borrow::Cow::Owned(content.replace('\n', "\r\n"))
            } else {
                std::borrow::Cow::Borrowed(content.as_str())
            };
            fs::write(&target, out_content.as_bytes()).map_err(|e| e.to_string())?;
        }
        written_keys.insert(prune_key(&trimmed));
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
                        if !written.contains(&prune_key(&rel)) {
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

pub(crate) fn normalize_safe_rel_path(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.contains('\0') {
        return None;
    }
    let replaced = raw.replace('\\', "/");
    if replaced.starts_with('/') {
        return None;
    }
    let mut stack: Vec<&str> = Vec::new();
    for seg in replaced.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            stack.pop()?;
            continue;
        }
        if seg.contains(':') {
            return None;
        }
        stack.push(seg);
    }
    if stack.is_empty() {
        return None;
    }
    let normalized = stack.join("/");
    is_safe_rel_path(&normalized).then_some(normalized)
}

pub(crate) fn normalize_safe_asset_rel_path(raw: &str) -> Option<String> {
    let normalized = normalize_safe_rel_path(raw)?;
    is_safe_asset_rel_path(&normalized).then_some(normalized)
}

pub(crate) fn is_safe_asset_rel_path(rel: &str) -> bool {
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
        || lower.ends_with(".mp4")
        || lower.ends_with(".webm")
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
async fn write_mod_project_asset(
    app: AppHandle,
    project_path: String,
    rel_path: String,
    data: Vec<u8>,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Write, Purpose::WriteProject)?;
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
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn read_mod_project_asset(
    app: AppHandle,
    project_path: String,
    rel_path: String,
) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Read, Purpose::ReadProject)?;
        let norm = rel_path.replace('\\', "/");
        let trimmed = norm.trim_start_matches("./").to_string();
        if !is_safe_asset_rel_path(&trimmed) {
            return Err(format!("Unsafe asset path: {trimmed}"));
        }
        let target = PathBuf::from(&project_path).join(&trimmed);
        fs::read(&target).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn list_mod_project_assets(
    app: AppHandle,
    project_path: String,
) -> Result<Vec<AssetFileInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Read, Purpose::ReadProject)?;
        let root = PathBuf::from(&project_path);
        let assets_dir = root.join("assets");
        let mut out = Vec::new();
        collect_model_assets_recursive(&root, &assets_dir, &mut out)?;
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn delete_mod_project_asset(
    app: AppHandle,
    project_path: String,
    rel_path: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Write, Purpose::DeleteProject)?;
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
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn delete_mod_project_dir(app: AppHandle, project_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Write, Purpose::DeleteProject)?;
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
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

fn open_path_in_file_manager(target: &Path, reveal_file: bool) -> Result<String, String> {
    if !target.exists() {
        return Err(format!("Target path does not exist: {}", target.display()));
    }
    #[cfg(target_os = "windows")]
    {
        if reveal_file && target.is_file() {
            let arg = format!("/select,{}", target.display());
            std::process::Command::new("explorer")
                .arg(arg)
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        } else {
            let dir = if target.is_file() {
                target.parent().unwrap_or(target)
            } else {
                target
            };
            std::process::Command::new("explorer")
                .arg(dir)
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        }
    }
    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if reveal_file && target.is_file() {
            cmd.arg("-R").arg(target);
        } else {
            let dir = if target.is_file() {
                target.parent().unwrap_or(target)
            } else {
                target
            };
            cmd.arg(dir);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if target.is_file() {
            target.parent().unwrap_or(target)
        } else {
            target
        };
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }
    Ok(target.to_string_lossy().to_string())
}

fn open_dir_in_file_manager(dir: &Path) -> Result<String, String> {
    if !dir.is_dir() {
        return Err(format!("Target is not a directory: {}", dir.display()));
    }
    open_path_in_file_manager(dir, false)
}

fn validate_project_excel_rel_path(rel_path: &str) -> Result<PathBuf, String> {
    let norm = rel_path.replace('\\', "/");
    let trimmed = norm.trim_start_matches('/');
    if !trimmed.starts_with("excel/") || !trimmed.to_ascii_lowercase().ends_with(".xlsx") {
        return Err(format!("Invalid Excel relative path (must be excel/*.xlsx): {rel_path}"));
    }
    let mut out = PathBuf::new();
    for seg in trimmed.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(format!("Unsafe path segment in Excel path: {rel_path}"));
        }
        out.push(seg);
    }
    Ok(out)
}

fn collect_excel_files_recursive(base: &Path, cur: &Path, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(cur) else {
        return;
    };
    for ent in entries.flatten() {
        let path = ent.path();
        let name = ent.file_name().to_string_lossy().to_string();
        if name.starts_with("~$") || name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            collect_excel_files_recursive(base, &path, out);
        } else if name.to_ascii_lowercase().ends_with(".xlsx") {
            if let Ok(rel) = path.strip_prefix(base) {
                out.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
    }
}

#[tauri::command]
async fn list_mod_project_excel_files(
    app: AppHandle,
    project_path: String,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Read, Purpose::ReadProject)?;
        let root = PathBuf::from(&project_path);
        let excel_dir = root.join("excel");
        if !excel_dir.is_dir() {
            return Ok(Vec::new());
        }
        let mut out = Vec::new();
        collect_excel_files_recursive(&root, &excel_dir, &mut out);
        out.sort();
        Ok(out)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn read_mod_project_excel_file(
    app: AppHandle,
    project_path: String,
    rel_path: String,
) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Read, Purpose::ReadProject)?;
        let rel = validate_project_excel_rel_path(&rel_path)?;
        let full = PathBuf::from(&project_path).join(rel);
        fs::read(&full).map_err(|e| format!("Failed to read {}: {e}", full.display()))
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn write_mod_project_excel_file(
    app: AppHandle,
    project_path: String,
    rel_path: String,
    data: Vec<u8>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Write, Purpose::WriteProject)?;
        let rel = validate_project_excel_rel_path(&rel_path)?;
        let full = PathBuf::from(&project_path).join(rel);
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed to create dir: {e}"))?;
        }
        fs::write(&full, &data).map_err(|e| format!("Failed to write {}: {e}", full.display()))?;
        Ok(full.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn open_saves_dir(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = saves_dir(&app)?;
        open_dir_in_file_manager(&dir)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
fn exit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
async fn open_project_dir_in_explorer(
    app: AppHandle,
    project_path: String,
    sub_path: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<PathGuard>();
        guard.check(&project_path, Access::Read, Purpose::OpenInFileManager)?;
        let raw = PathBuf::from(&project_path);
        if !raw.exists() {
            return Err(format!("Project path does not exist: {}", raw.display()));
        }
        let base_dir = if raw.is_file() {
            raw.parent()
                .map(Path::to_path_buf)
                .ok_or_else(|| format!("Unable to resolve parent directory: {}", raw.display()))?
        } else {
            raw
        };
        if let Some(sub) = sub_path.filter(|s| !s.trim().is_empty()) {
            let mut safe_rel = PathBuf::new();
            for seg in sub.replace('\\', "/").trim_start_matches('/').split('/') {
                if seg.is_empty() || seg == "." {
                    continue;
                }
                if seg == ".." {
                    return Err(format!("Unsafe sub_path: {sub}"));
                }
                safe_rel.push(seg);
            }
            let mut target = base_dir.join(safe_rel);
            while !target.exists() && target != base_dir {
                if let Some(parent) = target.parent() {
                    target = parent.to_path_buf();
                } else {
                    break;
                }
            }
            return open_path_in_file_manager(&target, true);
        }
        open_dir_in_file_manager(&base_dir)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn read_workspace_state(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?;
        let file = base.join("workspace-state.json");
        if !file.exists() {
            return Ok("{}".to_string());
        }
        fs::read_to_string(file).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
async fn write_workspace_state(app: AppHandle, payload: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?;
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        let file = base.join("workspace-state.json");
        fs::write(file, payload).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
fn steam_workshop_status(
    custom_workshop_dir: Option<String>,
) -> steam_workshop::SteamWorkshopStatus {
    steam_workshop::get_status(custom_workshop_dir.as_deref())
}

#[tauri::command]
fn steam_workshop_reconnect(
    custom_workshop_dir: Option<String>,
) -> steam_workshop::SteamWorkshopStatus {
    steam_workshop::reconnect(custom_workshop_dir.as_deref())
}

#[tauri::command]
async fn steam_lobby_request(
    request: steam_workshop::SteamLobbyRequest,
) -> Result<serde_json::Value, String> {
    steam_workshop::lobby_request(request).await
}

#[tauri::command]
async fn steam_workshop_sync(
    options: Option<steam_workshop::SteamWorkshopSyncOptions>,
) -> steam_workshop::SteamWorkshopSyncResponse {
    steam_workshop::sync_workshop(options.unwrap_or_default()).await
}

#[tauri::command]
async fn steam_workshop_query(
    options: Option<steam_workshop::SteamWorkshopQueryOptions>,
) -> steam_workshop::SteamWorkshopQueryResponse {
    steam_workshop::query_workshop(options.unwrap_or_default()).await
}

fn parse_workshop_id(raw: &str) -> Result<u64, String> {
    raw.trim()
        .parse::<u64>()
        .ok()
        .filter(|id| *id != 0)
        .ok_or_else(|| format!("invalid Steam Workshop id: {raw}"))
}

#[tauri::command]
fn steam_workshop_vote(
    published_file_id: String,
    vote_up: bool,
) -> Result<steam_workshop::SteamWorkshopActionResult, String> {
    Ok(steam_workshop::vote_item(parse_workshop_id(&published_file_id)?, vote_up))
}

#[tauri::command]
fn steam_workshop_favorite(
    published_file_id: String,
    favorite: bool,
) -> Result<steam_workshop::SteamWorkshopActionResult, String> {
    Ok(steam_workshop::favorite_item(parse_workshop_id(&published_file_id)?, favorite))
}

#[tauri::command]
fn steam_workshop_item_states(
    published_file_ids: Vec<String>,
) -> Vec<steam_workshop::SteamWorkshopItemState> {
    let ids: Vec<u64> = published_file_ids
        .iter()
        .filter_map(|raw| parse_workshop_id(raw).ok())
        .take(200)
        .collect();
    steam_workshop::item_states(&ids)
}

#[tauri::command]
async fn steam_workshop_subscribe(
    published_file_id: String,
) -> Result<steam_workshop::SteamWorkshopActionResult, String> {
    let id = published_file_id
        .trim()
        .parse::<u64>()
        .map_err(|_| format!("无效的 Steam 创意工坊 ID: {published_file_id}"))?;
    // Waits for Steam's answer: keep it off the main thread.
    tauri::async_runtime::spawn_blocking(move || steam_workshop::global_steam_manager().subscribe_item(id))
        .await
        .map_err(|e| format!("订阅任务异常: {e}"))
}

#[tauri::command]
async fn steam_workshop_unsubscribe(
    published_file_id: String,
) -> Result<steam_workshop::SteamWorkshopActionResult, String> {
    let id = published_file_id
        .trim()
        .parse::<u64>()
        .map_err(|_| format!("无效的 Steam 创意工坊 ID: {published_file_id}"))?;
    // Waits for Steam's answer: keep it off the main thread.
    tauri::async_runtime::spawn_blocking(move || steam_workshop::global_steam_manager().unsubscribe_item(id))
        .await
        .map_err(|e| format!("订阅任务异常: {e}"))
}

#[tauri::command]
fn steam_workshop_download(
    published_file_id: String,
) -> Result<steam_workshop::SteamWorkshopActionResult, String> {
    let id = published_file_id
        .trim()
        .parse::<u64>()
        .map_err(|_| format!("无效的 Steam 创意工坊 ID: {published_file_id}"))?;
    Ok(steam_workshop::global_steam_manager().download_item(id))
}

#[tauri::command]
fn steam_workshop_read_project_meta(
    guard: State<'_, PathGuard>,
    project_path: String,
) -> Option<steam_workshop::SteamPublishMeta> {
    guard
        .check(&project_path, Access::Read, Purpose::WorkshopPublish)
        .ok()?;
    steam_workshop::read_project_publish_meta(&project_path)
}

#[tauri::command]
fn steam_workshop_start_publish(
    guard: State<'_, PathGuard>,
    request: steam_workshop::SteamPublishRequest,
) -> Result<steam_workshop::SteamPublishProgress, String> {
    guard.check(&request.project_path, Access::Read, Purpose::WorkshopPublish)?;
    if let Some(preview) = request.preview_image_path.as_deref() {
        if std::path::Path::new(preview.trim()).is_absolute() {
            guard.check(preview, Access::Read, Purpose::WorkshopPublish)?;
        }
    }
    // Uploading publishes files under the user's Steam account: confirm every time natively,
    // so a script cannot publish a folder silently.
    if !guard.confirm_workshop_upload(request.project_path.trim(), request.title.trim()) {
        return Err("PUBLISH_NOT_CONFIRMED".to_string());
    }
    steam_workshop::start_publish_project(request)
}

#[tauri::command]
fn steam_workshop_publish_progress(
    job_id: String,
) -> Option<steam_workshop::SteamPublishProgress> {
    steam_workshop::get_publish_progress(&job_id)
}

#[tauri::command]
fn steam_workshop_update_item(
    guard: State<'_, PathGuard>,
    request: steam_workshop::SteamUpdateItemRequest,
) -> Result<steam_workshop::SteamPublishProgress, String> {
    if let Some(proj) = request
        .project_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        guard.check(proj, Access::Read, Purpose::WorkshopPublish)?;
    }
    if let Some(preview) = request
        .preview_image_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if std::path::Path::new(preview).is_absolute() {
            guard.check(preview, Access::Read, Purpose::WorkshopPublish)?;
        } else if request
            .project_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .is_none()
        {
            return Err("预览图相对路径需要关联本地工程目录，或请填写绝对路径".to_string());
        }
    }
    let display_title = request
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(request.published_file_id.trim());
    if !guard.confirm_workshop_update(request.published_file_id.trim(), display_title) {
        return Err("UPDATE_NOT_CONFIRMED".to_string());
    }
    steam_workshop::start_update_workshop_item(request)
}

#[tauri::command]
async fn steam_workshop_delete_item(
    guard: State<'_, PathGuard>,
    published_file_id: String,
    title: String,
) -> Result<steam_workshop::SteamWorkshopActionResult, String> {
    let clean_id = published_file_id.trim().to_string();
    let id = clean_id
        .parse::<u64>()
        .map_err(|_| format!("无效的 Steam 创意工坊 ID: {clean_id}"))?;
    let display_title = if title.trim().is_empty() {
        clean_id.clone()
    } else {
        title.trim().to_string()
    };
    if !guard.confirm_workshop_delete(&clean_id, &display_title) {
        return Err("DELETE_NOT_CONFIRMED".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || steam_workshop::delete_workshop_item(id))
        .await
        .map_err(|e| format!("删除任务异常: {e}"))?
}

#[tauri::command]
fn steam_open_url(app: AppHandle, url: String, prefer_overlay: Option<bool>) -> Result<bool, String> {
    let trimmed = url.trim();
    if !steam_workshop::is_allowed_external_url(trimmed) {
        return Err(format!("拒绝打开未授权外部链接: {trimmed}"));
    }
    if prefer_overlay.unwrap_or(false) && trimmed.starts_with("https://") {
        let mgr = steam_workshop::global_steam_manager();
        mgr.ensure_initialized(false);
        if mgr.try_open_in_overlay(trimmed) {
            return Ok(true);
        }
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("无法打开链接 {trimmed}: {e}"))?;
    Ok(true)
}

struct DiskDirAssets<R: Runtime> {
    root_dir: PathBuf,
    fallback: Box<dyn Assets<R>>,
}

impl<R: Runtime> DiskDirAssets<R> {
    fn new(root_dir: PathBuf, fallback: Box<dyn Assets<R>>) -> Self {
        Self { root_dir, fallback }
    }
}

impl<R: Runtime> Assets<R> for DiskDirAssets<R> {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        let raw_rel = key.as_ref().trim_start_matches('/');
        if raw_rel.is_empty() {
            let idx = self.root_dir.join("index.html");
            return fs::read(&idx)
                .ok()
                .map(Cow::Owned)
                .or_else(|| self.fallback.get(key));
        }
        let decoded = percent_decode_utf8(raw_rel).unwrap_or_else(|_| raw_rel.to_string());
        let Some(rel) = normalize_safe_rel_path(&decoded) else {
            return None;
        };
        let target = self.root_dir.join(&rel);
        if target.is_file() {
            return fs::read(&target).ok().map(Cow::Owned);
        }
        if rel == "index.html" {
            return self.fallback.get(key);
        }
        None
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(std::iter::empty())
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.fallback.csp_hashes(html_path)
    }
}

fn find_external_www_dir() -> Option<PathBuf> {
    if let Ok(env_dir) = std::env::var("JYX3_WWW_DIR") {
        let p = PathBuf::from(env_dir.trim());
        if p.join("index.html").is_file() {
            return Some(p);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            for candidate in [parent.join("www"), parent.join("dist")] {
                if candidate.join("index.html").is_file() {
                    return Some(candidate);
                }
            }
            // macOS .app bundle: Contents/MacOS/<exe> with game files in Contents/Resources/www.
            #[cfg(target_os = "macos")]
            {
                if let Some(candidate) = parent.parent().map(|c| c.join("Resources").join("www")) {
                    if candidate.join("index.html").is_file() {
                        return Some(candidate.canonicalize().unwrap_or(candidate));
                    }
                }
            }
        }
    }
    None
}

fn find_www_dir_for_fallback() -> Option<PathBuf> {
    if let Some(dir) = find_external_www_dir() {
        return Some(dir);
    }
    if let Ok(cwd) = std::env::current_dir() {
        for candidate in [cwd.join("dist"), cwd.join("..").join("dist"), cwd.join("public")] {
            if candidate.join("assets").is_dir() {
                return Some(candidate);
            }
        }
    }
    None
}

struct AppWwwDir(Option<PathBuf>);
struct AppDataDirState(Option<PathBuf>);

fn decode_base64url_utf8(token: &str) -> Result<String, String> {
    if token.is_empty() {
        return Err("empty token".to_string());
    }
    let val_of = |b: u8| -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'-' | b'+' => Some(62),
            b'_' | b'/' => Some(63),
            _ => None,
        }
    };
    let clean = token.trim_end_matches('=');
    let mut out: Vec<u8> = Vec::with_capacity((clean.len() * 3) / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in clean.bytes() {
        let v = val_of(b).ok_or_else(|| "invalid base64url byte".to_string())?;
        buf = (buf << 6) | (v as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    String::from_utf8(out).map_err(|_| "invalid utf-8 in token".to_string())
}

fn percent_decode_utf8(raw: &str) -> Result<String, String> {
    let bytes = raw.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    let hex_val = |b: u8| -> Option<u8> {
        match b {
            b'0'..=b'9' => Some(b - b'0'),
            b'a'..=b'f' => Some(b - b'a' + 10),
            b'A'..=b'F' => Some(b - b'A' + 10),
            _ => None,
        }
    };
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("incomplete percent escape".to_string());
            }
            let hi = hex_val(bytes[i + 1]).ok_or_else(|| "invalid percent hex".to_string())?;
            let lo = hex_val(bytes[i + 2]).ok_or_else(|| "invalid percent hex".to_string())?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "invalid utf-8 in path".to_string())
}

fn guess_asset_mime(rel_path: &str) -> &'static str {
    let lower = rel_path.to_ascii_lowercase();
    if lower.ends_with(".glb") {
        "model/gltf-binary"
    } else if lower.ends_with(".gltf") {
        "model/gltf+json"
    } else if lower.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if lower.ends_with(".bin") {
        "application/octet-stream"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".mp3") {
        "audio/mpeg"
    } else if lower.ends_with(".wav") {
        "audio/wav"
    } else if lower.ends_with(".ogg") {
        "audio/ogg"
    } else if lower.ends_with(".m4a") {
        "audio/mp4"
    } else if lower.ends_with(".mp4") {
        "video/mp4"
    } else if lower.ends_with(".webm") {
        "video/webm"
    } else if lower.ends_with(".woff2") {
        "font/woff2"
    } else if lower.ends_with(".woff") {
        "font/woff"
    } else if lower.ends_with(".ttf") {
        "font/ttf"
    } else if lower.ends_with(".otf") {
        "font/otf"
    } else {
        "application/octet-stream"
    }
}

fn parse_byte_range(header: &str, total: usize) -> Option<(usize, usize)> {
    let raw = header.trim();
    let spec = raw.strip_prefix("bytes=")?;
    // Only single-range requests are required for media streaming.
    if spec.contains(',') {
        return None;
    }
    let (start_s, end_s) = spec.split_once('-')?;
    let start_s = start_s.trim();
    let end_s = end_s.trim();
    if total == 0 {
        return None;
    }
    if start_s.is_empty() {
        let suffix: usize = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let len = suffix.min(total);
        return Some((total - len, total - 1));
    }
    let start: usize = start_s.parse().ok()?;
    if start >= total {
        return None;
    }
    if end_s.is_empty() {
        return Some((start, total - 1));
    }
    let end: usize = end_s.parse().ok()?;
    if end < start {
        return None;
    }
    Some((start, end.min(total - 1)))
}

fn build_protocol_asset_response(
    bytes: Vec<u8>,
    mime: &'static str,
    range_header: Option<&str>,
    is_head: bool,
) -> Response<Vec<u8>> {
    let empty_cors = |status: StatusCode| -> Response<Vec<u8>> {
        Response::builder()
            .status(status)
            .header("Access-Control-Allow-Origin", "*")
            .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
            .header("Access-Control-Allow-Headers", "*")
            .header(
                "Access-Control-Expose-Headers",
                "Content-Range, Accept-Ranges, Content-Length",
            )
            .body(Vec::new())
            .unwrap_or_else(|_| Response::new(Vec::new()))
    };
    let total = bytes.len();
    if let Some(range_raw) = range_header {
        match parse_byte_range(range_raw, total) {
            Some((start, end)) => {
                let len = end - start + 1;
                let body = if is_head {
                    Vec::new()
                } else {
                    bytes[start..=end].to_vec()
                };
                return Response::builder()
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header("Content-Type", mime)
                    .header("Accept-Ranges", "bytes")
                    .header("Content-Range", format!("bytes {start}-{end}/{total}"))
                    .header("Content-Length", len.to_string())
                    .header("Access-Control-Allow-Origin", "*")
                    .header(
                        "Access-Control-Expose-Headers",
                        "Content-Range, Accept-Ranges, Content-Length",
                    )
                    .header("Cache-Control", "no-store, no-cache, must-revalidate")
                    .body(body)
                    .unwrap_or_else(|_| empty_cors(StatusCode::INTERNAL_SERVER_ERROR));
            }
            None => {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header("Content-Range", format!("bytes */{total}"))
                    .header("Accept-Ranges", "bytes")
                    .header("Access-Control-Allow-Origin", "*")
                    .header(
                        "Access-Control-Expose-Headers",
                        "Content-Range, Accept-Ranges, Content-Length",
                    )
                    .body(Vec::new())
                    .unwrap_or_else(|_| empty_cors(StatusCode::RANGE_NOT_SATISFIABLE));
            }
        }
    }
    let body = if is_head { Vec::new() } else { bytes };
    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", total.to_string())
        .header("Access-Control-Allow-Origin", "*")
        .header(
            "Access-Control-Expose-Headers",
            "Content-Range, Accept-Ranges, Content-Length",
        )
        .header("Cache-Control", "no-store, no-cache, must-revalidate")
        .body(body)
        .unwrap_or_else(|_| empty_cors(StatusCode::INTERNAL_SERVER_ERROR))
}

fn resolve_mod_protocol_asset(
    guard: &PathGuard,
    app_www: Option<&Path>,
    app_data_dir: Option<&Path>,
    auto_packs: Option<&media_packs::AutoMountedMediaPacks>,
    raw_req_path: &str,
) -> Result<(Vec<u8>, &'static str), (u16, &'static str)> {
    let trimmed_req = raw_req_path.trim_start_matches('/');
    let (token, encoded_rel) = trimmed_req
        .split_once('/')
        .ok_or((400u16, "invalid-request"))?;
    if token.is_empty() || encoded_rel.is_empty() {
        return Err((400, "invalid-request"));
    }
    let rel_decoded = percent_decode_utf8(encoded_rel).map_err(|_| (400u16, "invalid-encoding"))?;

    // Optional imported or auto-mounted media pack assets (`pack~<modId>~<packId>/<relPath>`)
    if let Some(pack_token) = token.strip_prefix("pack~") {
        let (raw_mod_id, raw_pack_id) = pack_token
            .split_once('~')
            .ok_or((400u16, "invalid-pack-token"))?;
        let safe_mod = sanitize_id(raw_mod_id).map_err(|_| (400u16, "invalid-pack-mod-id"))?;
        let safe_pack = sanitize_id(raw_pack_id).map_err(|_| (400u16, "invalid-pack-id"))?;
        let rel_path = normalize_safe_rel_path(&rel_decoded).ok_or((400u16, "invalid-path"))?;
        if let Some(data_dir) = app_data_dir {
            let target = data_dir
                .join("mod-media-packs")
                .join(&safe_mod)
                .join(&safe_pack)
                .join(&rel_path);
            if target.is_file() {
                let bytes = fs::read(&target).map_err(|_| (404u16, "read-failed"))?;
                return Ok((bytes, guess_asset_mime(&rel_path)));
            }
        }
        if let Some(packs) = auto_packs {
            if let Some(bytes) =
                media_packs::read_auto_pack_entry(packs, &safe_mod, &safe_pack, &rel_path)
            {
                return Ok((bytes, guess_asset_mime(&rel_path)));
            }
        }
        return Err((404, "not-found"));
    }

    let rel_path = normalize_safe_asset_rel_path(&rel_decoded).ok_or((400u16, "invalid-path"))?;

    if let Some(raw_mod_id) = token.strip_prefix("staged~") {
        let safe_id = sanitize_id(raw_mod_id).map_err(|_| (400u16, "invalid-mod-id"))?;
        if let Some(data_dir) = app_data_dir {
            let target = data_dir.join("mod-assets").join(&safe_id).join(&rel_path);
            if target.is_file() {
                let bytes = fs::read(&target).map_err(|_| (404u16, "read-failed"))?;
                return Ok((bytes, guess_asset_mime(&rel_path)));
            }
        }
        if let Some(www) = app_www {
            let fallback = www.join(&rel_path);
            if fallback.is_file() {
                let bytes = fs::read(&fallback).map_err(|_| (404u16, "read-failed"))?;
                return Ok((bytes, guess_asset_mime(&rel_path)));
            }
        }
        return Err((404, "not-found"));
    }

    let project_path = decode_base64url_utf8(token).map_err(|_| (400u16, "invalid-project-token"))?;
    let project_root = guard
        .check_authorized_read(&project_path)
        .map_err(|_| (403u16, "unauthorized-path"))?;

    let p1 = project_root.join(&rel_path);
    if p1.is_file() {
        let bytes = fs::read(&p1).map_err(|_| (404u16, "read-failed"))?;
        return Ok((bytes, guess_asset_mime(&rel_path)));
    }
    if let Some(www) = app_www {
        let p2 = www.join(&rel_path);
        if p2.is_file() {
            let bytes = fs::read(&p2).map_err(|_| (404u16, "read-failed"))?;
            return Ok((bytes, guess_asset_mime(&rel_path)));
        }
    }
    Err((404, "not-found"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();

    let www_dir = find_external_www_dir();
    let www_dir_for_state = www_dir.clone().or_else(find_www_dir_for_fallback);
    if let Some(www_dir) = www_dir {
        let dummy_root = www_dir.clone();
        let placeholder: Box<dyn Assets<_>> =
            Box::new(tauri::utils::assets::EmbeddedAssets::new(
                tauri::utils::assets::phf::Map::new(),
                &[],
                tauri::utils::assets::phf::Map::new(),
            ));
        let prev = context.set_assets(placeholder);
        context.set_assets(Box::new(DiskDirAssets::new(dummy_root, prev)));
    }

    let builder = tauri::Builder::default();
    #[cfg(all(desktop, feature = "local-bundle"))]
    let builder = builder.append_invoke_initialization_script(
        "Object.defineProperty(window, '__JYX3_STEAM_LOBBIES__', { value: true });",
    );
    #[cfg(desktop)]
    let builder = builder.on_page_load(|webview, payload| {
        if webview.label() == "main"
            && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
        {
            display_mode::on_page_ready(webview.app_handle());
        }
    });
    let app = builder
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("jyx3mod", |ctx, request| {
            let empty_cors = |status: StatusCode, err_code: Option<&'static str>| -> Response<Vec<u8>> {
                let mut builder = Response::builder()
                    .status(status)
                    .header("Access-Control-Allow-Origin", "*")
                    .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
                    .header("Access-Control-Allow-Headers", "*")
                    .header(
                        "Access-Control-Expose-Headers",
                        "Content-Range, Accept-Ranges, Content-Length, X-Jyx3-Error",
                    );
                if let Some(code) = err_code {
                    builder = builder.header("X-Jyx3-Error", code);
                }
                builder
                    .body(Vec::new())
                    .unwrap_or_else(|_| Response::new(Vec::new()))
            };

            if *request.method() == Method::OPTIONS {
                return empty_cors(StatusCode::OK, None);
            }
            if *request.method() != Method::GET && *request.method() != Method::HEAD {
                return empty_cors(StatusCode::METHOD_NOT_ALLOWED, Some("method-not-allowed"));
            }

            let guard = ctx.app_handle().state::<PathGuard>();
            let app_www = ctx.app_handle().state::<AppWwwDir>();
            let app_data = ctx.app_handle().state::<AppDataDirState>();
            let auto_packs = ctx.app_handle().state::<media_packs::AutoMountedMediaPacks>();
            match resolve_mod_protocol_asset(
                &guard,
                app_www.0.as_deref(),
                app_data.0.as_deref(),
                Some(&auto_packs),
                request.uri().path(),
            ) {
                Ok((bytes, mime)) => {
                    let range_hdr = request
                        .headers()
                        .get("range")
                        .and_then(|v| v.to_str().ok());
                    build_protocol_asset_response(
                        bytes,
                        mime,
                        range_hdr,
                        *request.method() == Method::HEAD,
                    )
                }
                Err((code, reason)) => {
                    let status = StatusCode::from_u16(code).unwrap_or(StatusCode::NOT_FOUND);
                    empty_cors(status, Some(reason))
                }
            }
        })
        .setup(move |app| {
            // Try initializing Steamworks lazily without blocking if Steam is not running
            let _ = steam_workshop::global_steam_manager().ensure_initialized(false);
            let data_dir = app.path().app_data_dir()?;
            app.manage(AppDataDirState(Some(data_dir.clone())));
            app.manage(PathGuard::with_dynamic_read_only_roots(
                data_dir,
                steam_workshop::workshop_content_dirs(),
                Arc::new(steam_workshop::workshop_content_dirs),
            ));
            app.manage(AppWwwDir(www_dir_for_state));
            app.manage(ai_http::AiHttpState::default());
            app.manage(mod_export::ExportTargetRegistry::default());
            app.manage(mod_export::ImportSourceRegistry::default());
            app.manage(mod_export::StreamingExportSessions::default());
            app.manage(media_packs::AutoMountedMediaPacks::default());
            // Re-open in the display mode the player chose last time (desktop only).
            #[cfg(desktop)]
            {
                let saved = display_mode::load(app.handle());
                if saved != display_mode::DisplaySettings::default() {
                    if let Err(e) = display_mode::apply(app.handle(), &saved) {
                        eprintln!("[display] failed to restore display mode: {e}");
                    }
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_platform_info,
            get_system_locale,
            display_mode::get_display_settings,
            display_mode::set_display_settings,
            list_mods,
            save_mod,
            delete_mod,
            has_staged_mod_assets,
            read_staged_mod_asset,
            delete_staged_mod_assets,
            list_saves,
            list_v1_saves,
            read_v1_save,
            read_create_team_debug,
            save_game_slot,
            delete_save_slot,
            read_mod_storage,
            write_mod_storage,
            get_default_projects_dir,
            list_dir_entries,
            read_mod_project_dir,
            write_mod_project_dir,
            delete_mod_project_dir,
            write_mod_project_asset,
            read_mod_project_asset,
            list_mod_project_assets,
            delete_mod_project_asset,
            list_mod_project_excel_files,
            read_mod_project_excel_file,
            write_mod_project_excel_file,
            open_saves_dir,
            exit_app,
            open_project_dir_in_explorer,
            read_workspace_state,
            write_workspace_state,
            mod_export::pick_project_directory,
            mod_export::pick_workshop_upload_file,
            mod_export::pick_export_file_path,
            mod_export::save_exported_file,
            mod_export::export_portable_mod_file,
            mod_export::export_portable_mod_begin,
            mod_export::export_portable_mod_append_asset,
            mod_export::export_portable_mod_finish,
            mod_export::export_portable_mod_abort,
            mod_export::pick_import_mod_file,
            mod_export::import_portable_mod_file,
            mod_export::commit_imported_mod_assets,
            mod_export::load_portable_mod_from_path,
            mod_export::discard_imported_mod_assets,
            steam_workshop_status,
            steam_workshop_reconnect,
            steam_lobby_request,
            steam_workshop_sync,
            steam_workshop_query,
            steam_workshop_vote,
            steam_workshop_favorite,
            steam_workshop_item_states,
            steam_workshop_subscribe,
            steam_workshop_unsubscribe,
            steam_workshop_download,
            steam_workshop_read_project_meta,
            steam_workshop_start_publish,
            steam_workshop_publish_progress,
            steam_workshop_update_item,
            steam_workshop_delete_item,
            steam_open_url,
            ai_http::ai_http_request,
            ai_http::ai_http_cancel,
            media_packs::media_pack_list,
            media_packs::media_pack_sync_auto_mounts,
            media_packs::media_pack_list_files,
            media_packs::media_pack_import_folder,
            media_packs::media_pack_import_zip,
            media_packs::media_pack_remove,
            media_packs::open_external_url
        ])
        .build(context)
        .expect("error while building JYX3 tauri application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "android")]
        match &event {
            RunEvent::Ready
            | RunEvent::Resumed
            | RunEvent::WindowEvent {
                event: tauri::WindowEvent::Focused(true),
                ..
            } => android_immersive::apply(app_handle),
            _ => {}
        }
        #[cfg(desktop)]
        match &event {
            RunEvent::Ready => display_mode::ensure_cursor_visible(app_handle, true),
            RunEvent::WindowEvent {
                event: tauri::WindowEvent::Focused(true),
                ..
            } => display_mode::ensure_cursor_visible(app_handle, false),
            RunEvent::WindowEvent {
                event:
                    tauri::WindowEvent::Resized(_)
                    | tauri::WindowEvent::ScaleFactorChanged { .. },
                ..
            } => display_mode::on_window_resized(app_handle),
            _ => {}
        }
        if let RunEvent::Exit = event {
            steam_workshop::global_steam_manager().shutdown();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn earlier_saves_are_copied_once_without_overwriting() {
        let root = std::env::temp_dir().join(format!("jyx3-saves-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let (old, new) = (root.join("old"), root.join("new"));
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&new).unwrap();
        fs::write(old.join("a__1.save.json"), "old-a").unwrap();
        fs::write(old.join("b__1.save.json"), "old-b").unwrap();
        fs::write(old.join("notes.txt"), "x").unwrap();
        fs::write(new.join("b__1.save.json"), "new-b").unwrap();

        copy_missing_saves(&old, &new);
        assert_eq!(fs::read_to_string(new.join("a__1.save.json")).unwrap(), "old-a");
        assert_eq!(fs::read_to_string(new.join("b__1.save.json")).unwrap(), "new-b");
        assert!(!new.join("notes.txt").exists());
        assert!(old.join("a__1.save.json").exists());
        copy_missing_saves(&root.join("missing"), &new);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn v1_saves_are_found_per_game_and_mod_folder() {
        let root = std::env::temp_dir().join(format!("jyx3-v1-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for dir in ["game/jy_ry/deep", "game/mods", "v2.0/saves"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        for file in [
            "game/archive_0.dat",
            "game/jy_ry/zhoumu.dat",
            "game/jy_ry/deep/archive_0.dat",
            "game/jy_ry/Player.log",
            "game/mods/legacy.dat",
            "v2.0/saves/archive_0.dat",
        ] {
            fs::write(root.join(file), "{}").unwrap();
        }
        let mut found: Vec<String> = collect_v1_saves(&root).into_iter().map(|f| f.path).collect();
        found.sort();
        assert_eq!(found, ["game/archive_0.dat", "game/jy_ry/zhoumu.dat"]);
        assert!(tauri::async_runtime::block_on(read_v1_save("../secret.dat".into())).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn create_team_debug_follows_priority_and_rejects_oversize() {
        let root = std::env::temp_dir().join(format!("jyx3-ctd-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let proj = root.join("proj");
        let saves = root.join("saves");
        let exe = root.join("exe");
        for d in [&proj, &saves, &exe] {
            fs::create_dir_all(d).unwrap();
        }
        assert!(find_create_team_debug_in_dirs("my_mod", &[proj.clone(), saves.clone(), exe.clone()])
            .unwrap()
            .is_none());

        fs::write(exe.join("CreateTeamDebug.txt"), "silver=1").unwrap();
        let r1 = find_create_team_debug_in_dirs("my_mod", &[proj.clone(), saves.clone(), exe.clone()])
            .unwrap()
            .unwrap();
        assert_eq!(r1.text, "silver=1");

        fs::write(saves.join("CreateTeamDebug.txt"), "silver=2").unwrap();
        let r2 = find_create_team_debug_in_dirs("my_mod", &[proj.clone(), saves.clone(), exe.clone()])
            .unwrap()
            .unwrap();
        assert_eq!(r2.text, "silver=2");

        fs::write(saves.join("my_mod.CreateTeamDebug.txt"), "silver=3").unwrap();
        let r3 = find_create_team_debug_in_dirs("my_mod", &[proj.clone(), saves.clone(), exe.clone()])
            .unwrap()
            .unwrap();
        assert_eq!(r3.text, "silver=3");

        fs::write(proj.join("CreateTeamDebug.txt"), "silver=4").unwrap();
        let r4 = find_create_team_debug_in_dirs("my_mod", &[proj.clone(), saves.clone(), exe.clone()])
            .unwrap()
            .unwrap();
        assert_eq!(r4.text, "silver=4");

        let huge = "a".repeat((MAX_CREATE_TEAM_DEBUG_BYTES as usize) + 1);
        fs::write(proj.join("CreateTeamDebug.txt"), huge).unwrap();
        assert!(find_create_team_debug_in_dirs("my_mod", &[proj]).is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn creating_a_project_never_touches_a_directory_with_content() {
        let root = std::env::temp_dir().join(format!("jyx3-create-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let create = |dir: &PathBuf| {
            let files = HashMap::from([("scripts/index.ts".to_string(), "new".to_string())]);
            write_mod_project_dir_unchecked(dir.to_string_lossy().to_string(), files, false, Some(true))
        };

        let repo = root.join("repo");
        fs::create_dir_all(repo.join("scripts")).unwrap();
        fs::write(repo.join("scripts/index.ts"), "mine").unwrap();
        assert!(create(&repo).unwrap_err().starts_with("PROJECT_DIR_NOT_EMPTY"));
        assert_eq!(fs::read_to_string(repo.join("scripts/index.ts")).unwrap(), "mine");

        let git_only = root.join("git-only");
        fs::create_dir_all(git_only.join(".git")).unwrap();
        assert!(create(&git_only).is_ok());
        assert!(create(&root.join("missing")).is_ok());
        let _ = fs::remove_dir_all(&root);
    }

    fn encode_b64url(s: &str) -> String {
        const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        let bytes = s.as_bytes();
        let mut out = String::new();
        let mut i = 0;
        while i < bytes.len() {
            let b0 = bytes[i];
            let b1 = if i + 1 < bytes.len() { bytes[i + 1] } else { 0 };
            let b2 = if i + 2 < bytes.len() { bytes[i + 2] } else { 0 };
            out.push(TABLE[(b0 >> 2) as usize] as char);
            out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
            if i + 1 < bytes.len() {
                out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
            }
            if i + 2 < bytes.len() {
                out.push(TABLE[(b2 & 0x3f) as usize] as char);
            }
            i += 3;
        }
        out
    }

    #[test]
    fn mod_protocol_serves_tier1_and_falls_back_to_www_shared_pool() {
        let root = std::env::temp_dir().join(format!("jyx3-proto-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let data_dir = root.join("appdata");
        let proj = data_dir.join("projects").join("jyx2-ws");
        let www = root.join("www");

        fs::create_dir_all(proj.join("assets/jyx2-3d/scenes/jyx2")).unwrap();
        fs::write(proj.join("assets/jyx2-3d/scenes/jyx2/00_hufeiju.glb"), b"GLB_LOCAL").unwrap();
        fs::create_dir_all(www.join("assets/jyx2-3d/shared/mesh")).unwrap();
        fs::write(www.join("assets/jyx2-3d/shared/mesh/abc.bin"), b"SHARED_MESH").unwrap();

        let guard = PathGuard::new(data_dir.clone(), vec![]);
        let tok = encode_b64url(&proj.to_string_lossy());

        let (b1, m1) = resolve_mod_protocol_asset(
            &guard,
            Some(&www),
            Some(&data_dir),
            None,
            &format!("/{tok}/assets/jyx2-3d/scenes/jyx2/00_hufeiju.glb"),
        )
        .unwrap();
        assert_eq!(b1, b"GLB_LOCAL");
        assert_eq!(m1, "model/gltf-binary");

        let (b2, m2) = resolve_mod_protocol_asset(
            &guard,
            Some(&www),
            Some(&data_dir),
            None,
            &format!("/{tok}/assets/jyx2-3d/shared/mesh/abc.bin"),
        )
        .unwrap();
        assert_eq!(b2, b"SHARED_MESH");
        assert_eq!(m2, "application/octet-stream");

        let (b2_rel, m2_rel) = resolve_mod_protocol_asset(
            &guard,
            Some(&www),
            Some(&data_dir),
            None,
            &format!("/{tok}/assets/jyx2-3d/scenes/jyx2/../../shared/mesh/abc.bin"),
        )
        .unwrap();
        assert_eq!(b2_rel, b"SHARED_MESH");
        assert_eq!(m2_rel, "application/octet-stream");

        let staged_dir = data_dir.join("mod-assets").join("demo-mod").join("assets/audio");
        fs::create_dir_all(&staged_dir).unwrap();
        fs::write(staged_dir.join("ok.wav"), b"RIFF_WAV").unwrap();
        let (b3, m3) = resolve_mod_protocol_asset(
            &guard,
            Some(&www),
            Some(&data_dir),
            None,
            "/staged~demo-mod/assets/audio/ok.wav",
        )
        .unwrap();
        assert_eq!(b3, b"RIFF_WAV");
        assert_eq!(m3, "audio/wav");

        assert_eq!(
            resolve_mod_protocol_asset(
                &guard,
                Some(&www),
                Some(&data_dir),
                None,
                &format!("/{tok}/assets/missing.png")
            ),
            Err((404, "not-found"))
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mod_protocol_rejects_traversal_non_assets_and_unauthorized_paths() {
        let root = std::env::temp_dir().join(format!("jyx3-proto-sec-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let data_dir = root.join("appdata");
        let proj = data_dir.join("projects").join("mod1");
        let unauth = root.join("secret");
        fs::create_dir_all(proj.join("assets")).unwrap();
        fs::create_dir_all(unauth.join("assets")).unwrap();
        fs::write(proj.join("mod.manifest.json"), b"{}").unwrap();
        fs::write(unauth.join("assets/s.png"), b"SECRET").unwrap();

        let guard = PathGuard::new(data_dir.clone(), vec![]);
        let tok = encode_b64url(&proj.to_string_lossy());
        let bad_tok = encode_b64url(&unauth.to_string_lossy());

        assert_eq!(
            resolve_mod_protocol_asset(&guard, None, Some(&data_dir), None, &format!("/{tok}/mod.manifest.json")),
            Err((400, "invalid-path"))
        );
        assert_eq!(
            resolve_mod_protocol_asset(&guard, None, Some(&data_dir), None, &format!("/{tok}/assets/../mod.manifest.json")),
            Err((400, "invalid-path"))
        );
        assert_eq!(
            resolve_mod_protocol_asset(&guard, None, Some(&data_dir), None, &format!("/{tok}/assets/../../secret.txt")),
            Err((400, "invalid-path"))
        );
        assert_eq!(
            resolve_mod_protocol_asset(&guard, None, Some(&data_dir), None, &format!("/{bad_tok}/assets/s.png")),
            Err((403, "unauthorized-path"))
        );
        assert_eq!(
            resolve_mod_protocol_asset(&guard, None, Some(&data_dir), None, "/staged~../evil/assets/s.png"),
            Err((400, "invalid-path"))
        );
        assert_eq!(
            resolve_mod_protocol_asset(&guard, None, Some(&data_dir), None, "/staged~../assets/s.png"),
            Err((400, "invalid-mod-id"))
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mod_storage_writes_atomically_outside_saves_dir() {
        let root = std::env::temp_dir().join(format!("jyx3-mod-storage-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let saves = root.join("v2.0").join("saves");
        let mod_storage = root.join("v2.0").join("mod-storage");
        fs::create_dir_all(&saves).unwrap();

        let target = mod_storage_file_path(&mod_storage, "jy_ry-v2").unwrap();
        assert_eq!(target.file_name().unwrap(), "jy_ry-v2.storage.json");
        assert!(!target.starts_with(&saves));
        assert!(mod_storage_file_path(&mod_storage, "../..").is_err());

        write_file_atomic(&target, "{\"GLOBAL_ZHOU_MU\":2}").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "{\"GLOBAL_ZHOU_MU\":2}");
        assert!(!target.with_extension("json.tmp").exists());
        assert_eq!(fs::read_dir(&saves).unwrap().count(), 0);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn write_mod_project_dir_skips_unchanged_files_and_prunes_stale() {
        let root = std::env::temp_dir().join(format!("jyx3-write-diff-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let mut files = HashMap::new();
        files.insert("mod.manifest.json".to_string(), "{\"v\":1}".to_string());
        files.insert("scripts/keep.ts".to_string(), "export const a = 1;".to_string());
        files.insert("scripts/stale.ts".to_string(), "export const s = 0;".to_string());
        write_mod_project_dir_unchecked(root.to_string_lossy().to_string(), files, false, Some(true)).unwrap();

        let keep_path = root.join("scripts/keep.ts");
        let stale_path = root.join("scripts/stale.ts");
        assert!(keep_path.exists() && stale_path.exists());
        let old_mtime = fs::metadata(&keep_path).unwrap().modified().unwrap();

        std::thread::sleep(std::time::Duration::from_millis(50));
        let mut next = HashMap::new();
        next.insert("mod.manifest.json".to_string(), "{\"v\":2}".to_string());
        next.insert("scripts/keep.ts".to_string(), "export const a = 1;".to_string());
        write_mod_project_dir_unchecked(root.to_string_lossy().to_string(), next, true, None).unwrap();

        assert_eq!(fs::read_to_string(root.join("mod.manifest.json")).unwrap(), "{\"v\":2}");
        assert_eq!(fs::metadata(&keep_path).unwrap().modified().unwrap(), old_mtime);
        assert!(!stale_path.exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn write_mod_project_dir_skips_unchanged_crlf_and_preserves_crlf_on_edit() {
        let root = std::env::temp_dir().join(format!("jyx3-write-crlf-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let keep_path = root.join("mod.manifest.json");
        let edit_path = root.join("edited.json");
        fs::write(&keep_path, "{\r\n  \"a\": 1\r\n}").unwrap();
        fs::write(&edit_path, "{\r\n  \"b\": 1\r\n}").unwrap();
        let old_mtime = fs::metadata(&keep_path).unwrap().modified().unwrap();

        std::thread::sleep(std::time::Duration::from_millis(50));
        let mut next = HashMap::new();
        next.insert("mod.manifest.json".to_string(), "{\n  \"a\": 1\n}".to_string());
        next.insert("edited.json".to_string(), "{\n  \"b\": 2\n}".to_string());
        write_mod_project_dir_unchecked(root.to_string_lossy().to_string(), next, false, None).unwrap();

        assert_eq!(fs::metadata(&keep_path).unwrap().modified().unwrap(), old_mtime);
        assert_eq!(fs::read_to_string(&keep_path).unwrap(), "{\r\n  \"a\": 1\r\n}");
        assert_eq!(fs::read_to_string(&edit_path).unwrap(), "{\r\n  \"b\": 2\r\n}");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn protocol_asset_response_supports_http_range_requests() {
        let data = b"0123456789abcdef".to_vec();

        let full = build_protocol_asset_response(data.clone(), "video/mp4", None, false);
        assert_eq!(full.status(), StatusCode::OK);
        assert_eq!(full.headers().get("accept-ranges").unwrap(), "bytes");
        assert_eq!(full.headers().get("content-length").unwrap(), "16");
        assert_eq!(full.body(), &data);

        let partial = build_protocol_asset_response(data.clone(), "video/mp4", Some("bytes=2-5"), false);
        assert_eq!(partial.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(partial.headers().get("content-range").unwrap(), "bytes 2-5/16");
        assert_eq!(partial.headers().get("content-length").unwrap(), "4");
        assert_eq!(partial.body(), b"2345");

        let open_end = build_protocol_asset_response(data.clone(), "video/mp4", Some("bytes=10-"), false);
        assert_eq!(open_end.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(open_end.headers().get("content-range").unwrap(), "bytes 10-15/16");
        assert_eq!(open_end.body(), b"abcdef");

        let suffix = build_protocol_asset_response(data.clone(), "video/mp4", Some("bytes=-4"), false);
        assert_eq!(suffix.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(suffix.headers().get("content-range").unwrap(), "bytes 12-15/16");
        assert_eq!(suffix.body(), b"cdef");

        let head = build_protocol_asset_response(data.clone(), "video/mp4", Some("bytes=0-3"), true);
        assert_eq!(head.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(head.headers().get("content-length").unwrap(), "4");
        assert!(head.body().is_empty());

        let oob = build_protocol_asset_response(data, "video/mp4", Some("bytes=20-30"), false);
        assert_eq!(oob.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(oob.headers().get("content-range").unwrap(), "bytes */16");
    }
}
