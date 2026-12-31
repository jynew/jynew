use crate::path_guard::PathGuard;
use crate::{is_safe_rel_path, mod_export, sanitize_id};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use zip::ZipArchive;

const MEDIA_PACKS_ROOT_DIR: &str = "mod-media-packs";
const MANIFEST_FILE_NAME: &str = "manifest.json";

fn default_source_imported() -> String {
    "imported".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPackInfo {
    pub pack_id: String,
    pub label: Option<String>,
    pub file_count: usize,
    pub total_bytes: u64,
    pub imported_at: String,
    #[serde(default = "default_source_imported")]
    pub source: String,
    #[serde(default)]
    pub archive_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPackDeclInput {
    pub id: String,
    pub label: Option<String>,
    pub filenames: Option<Vec<String>>,
}

#[derive(Debug, Clone)]
struct AutoMountedZipPack {
    info: MediaPackInfo,
    zip_path: PathBuf,
    /// Maps normalized relative path (with single common root dir unwrapped) -> raw ZIP entry name.
    entries: HashMap<String, String>,
}

#[derive(Default)]
pub struct AutoMountedMediaPacks(Mutex<HashMap<String, HashMap<String, AutoMountedZipPack>>>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPackImportResult {
    pub ok: bool,
    pub cancelled: bool,
    pub info: Option<MediaPackInfo>,
    pub error: Option<String>,
}

fn is_supported_media_pack_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".png")
        || lower.ends_with(".webp")
        || lower.ends_with(".gif")
        || lower.ends_with(".bmp")
        || lower.ends_with(".svg")
        || lower.ends_with(".mp3")
        || lower.ends_with(".wav")
        || lower.ends_with(".ogg")
        || lower.ends_with(".m4a")
        || lower.ends_with(".flac")
        || lower.ends_with(".mp4")
        || lower.ends_with(".webm")
}

fn should_skip_entry(name: &str) -> bool {
    name.starts_with('.') || name == "__MACOSX" || name.eq_ignore_ascii_case("thumbs.db")
}

pub(crate) fn media_pack_dir_for(
    app: &AppHandle,
    mod_id: &str,
    pack_id: &str,
) -> Result<PathBuf, String> {
    let safe_mod = sanitize_id(mod_id)?;
    let safe_pack = sanitize_id(pack_id)?;
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    Ok(base.join(MEDIA_PACKS_ROOT_DIR).join(safe_mod).join(safe_pack))
}

fn now_iso_like() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

fn collect_pack_files_recursive(root: &Path, cur: &Path, out: &mut Vec<(String, u64)>) {
    let Ok(entries) = fs::read_dir(cur) else {
        return;
    };
    for ent in entries.flatten() {
        let path = ent.path();
        let name = ent.file_name().to_string_lossy().to_string();
        if should_skip_entry(&name) || name == MANIFEST_FILE_NAME {
            continue;
        }
        if path.is_dir() {
            collect_pack_files_recursive(root, &path, out);
        } else if path.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                if is_safe_rel_path(&rel_str) {
                    let size = ent.metadata().map(|m| m.len()).unwrap_or(0);
                    out.push((rel_str, size));
                }
            }
        }
    }
}

/// If a directory contains a single subdirectory and zero media files at root
/// (common when zipping `media_pack0/123.jpg`), unwrap into that inner directory.
fn unwrap_single_root_dir(dir: &Path) -> PathBuf {
    let mut cur = dir.to_path_buf();
    for _ in 0..3 {
        let Ok(entries) = fs::read_dir(&cur) else {
            break;
        };
        let mut dirs = Vec::new();
        let mut files = 0usize;
        for ent in entries.flatten() {
            let name = ent.file_name().to_string_lossy().to_string();
            if should_skip_entry(&name) {
                continue;
            }
            let p = ent.path();
            if p.is_dir() {
                dirs.push(p);
            } else if p.is_file() {
                files += 1;
            }
        }
        if files == 0 && dirs.len() == 1 {
            cur = dirs.remove(0);
        } else {
            break;
        }
    }
    cur
}

fn copy_media_tree(src_root: &Path, src_cur: &Path, dst_root: &Path) -> Result<(usize, u64), String> {
    let mut count = 0usize;
    let mut total_bytes = 0u64;
    let entries = fs::read_dir(src_cur).map_err(|e| format!("无法读取目录 {}: {e}", src_cur.display()))?;
    for ent in entries.flatten() {
        let name = ent.file_name().to_string_lossy().to_string();
        if should_skip_entry(&name) {
            continue;
        }
        let path = ent.path();
        // Never follow symlinks outside source
        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            let (c, b) = copy_media_tree(src_root, &path, dst_root)?;
            count += c;
            total_bytes += b;
        } else if meta.is_file() && is_supported_media_pack_file(&name) {
            let Ok(rel) = path.strip_prefix(src_root) else {
                continue;
            };
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if !is_safe_rel_path(&rel_str) {
                continue;
            }
            let target = dst_root.join(rel);
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
            }
            fs::copy(&path, &target).map_err(|e| format!("复制文件失败 {}: {e}", path.display()))?;
            count += 1;
            total_bytes += meta.len();
        }
    }
    Ok((count, total_bytes))
}

fn install_pack_from_dir(
    dest_dir: &Path,
    src_dir: &Path,
    pack_id: &str,
    label: Option<String>,
) -> Result<MediaPackInfo, String> {
    let effective_src = unwrap_single_root_dir(src_dir);
    let staging = dest_dir.with_extension(format!("tmp_{}", now_iso_like()));
    if staging.exists() {
        let _ = fs::remove_dir_all(&staging);
    }
    fs::create_dir_all(&staging).map_err(|e| format!("创建临时目录失败: {e}"))?;

    let copy_res = copy_media_tree(&effective_src, &effective_src, &staging);
    let (file_count, total_bytes) = match copy_res {
        Ok(v) => v,
        Err(e) => {
            let _ = fs::remove_dir_all(&staging);
            return Err(e);
        }
    };
    if file_count == 0 {
        let _ = fs::remove_dir_all(&staging);
        return Err("所选目录或压缩包内未找到可用的图片/音频文件（支持 .jpg/.png/.webp/.mp3/.wav/.ogg）".to_string());
    }

    let info = MediaPackInfo {
        pack_id: pack_id.to_string(),
        label,
        file_count,
        total_bytes,
        imported_at: now_iso_like(),
        source: "imported".to_string(),
        archive_path: None,
    };
    let manifest_json = serde_json::to_string_pretty(&info).map_err(|e| e.to_string())?;
    fs::write(staging.join(MANIFEST_FILE_NAME), manifest_json)
        .map_err(|e| format!("写入数据包清单失败: {e}"))?;

    if let Some(parent) = dest_dir.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建数据包父目录失败: {e}"))?;
    }
    if dest_dir.exists() {
        fs::remove_dir_all(dest_dir).map_err(|e| format!("清理旧数据包失败: {e}"))?;
    }
    fs::rename(&staging, dest_dir).map_err(|e| {
        let _ = fs::remove_dir_all(&staging);
        format!("写入数据包目录失败: {e}")
    })?;
    Ok(info)
}

fn extract_zip_to_dir(zip_path: &Path, extract_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(extract_dir).map_err(|e| format!("创建解压临时目录失败: {e}"))?;
    let file = File::open(zip_path).map_err(|e| format!("打开 ZIP 失败: {e}"))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("解析 ZIP 失败（请确认是标准 .zip 文件）: {e}"))?;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("读取 ZIP 条目失败: {e}"))?;
        let raw_name = entry.name().replace('\\', "/");
        if entry.is_dir() || raw_name.ends_with('/') {
            continue;
        }
        let segments: Vec<&str> = raw_name.split('/').filter(|s| !s.is_empty()).collect();
        if segments.is_empty() || segments.iter().any(|s| should_skip_entry(s)) {
            continue;
        }
        let rel = segments.join("/");
        if !is_safe_rel_path(&rel) {
            continue;
        }
        let Some(fname) = segments.last() else {
            continue;
        };
        if !is_supported_media_pack_file(fname) {
            continue;
        }
        let target = extract_dir.join(&rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建解压子目录失败: {e}"))?;
        }
        let mut out = File::create(&target).map_err(|e| format!("写入解压文件失败: {e}"))?;
        io::copy(&mut entry, &mut out).map_err(|e| format!("解压文件内容失败: {e}"))?;
    }
    Ok(())
}

fn index_zip_pack(
    zip_path: &Path,
    pack_id: &str,
    label: Option<String>,
) -> Option<AutoMountedZipPack> {
    let file = File::open(zip_path).ok()?;
    let mut archive = ZipArchive::new(file).ok()?;
    let mut raw_entries: Vec<(String, String, u64)> = Vec::new();
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index_raw(i) else {
            continue;
        };
        let raw_name = entry.name().to_string();
        let norm = raw_name.replace('\\', "/");
        if entry.is_dir() || norm.ends_with('/') {
            continue;
        }
        let segments: Vec<&str> = norm.split('/').filter(|s| !s.is_empty()).collect();
        if segments.is_empty() || segments.iter().any(|s| should_skip_entry(s)) {
            continue;
        }
        let Some(fname) = segments.last() else {
            continue;
        };
        if !is_supported_media_pack_file(fname) {
            continue;
        }
        let rel = segments.join("/");
        if !is_safe_rel_path(&rel) {
            continue;
        }
        raw_entries.push((rel, raw_name, entry.size()));
    }
    if raw_entries.is_empty() {
        return None;
    }

    // Unwrap up to 3 common single-root folder levels (e.g. `media_pack0/123.jpg` -> `123.jpg`).
    let mut strip_depth = 0usize;
    for _ in 0..3 {
        let mut first_dir: Option<&str> = None;
        let mut all_share = true;
        for (rel, _, _) in &raw_entries {
            let mut parts = rel.split('/');
            let first = parts.next();
            let second = parts.next();
            if second.is_none() {
                all_share = false;
                break;
            }
            if let Some(d) = first_dir {
                if first != Some(d) {
                    all_share = false;
                    break;
                }
            } else {
                first_dir = first;
            }
        }
        if all_share && first_dir.is_some() {
            strip_depth += 1;
            for (rel, _, _) in &mut raw_entries {
                if let Some(idx) = rel.find('/') {
                    *rel = rel[idx + 1..].to_string();
                }
            }
        } else {
            break;
        }
    }
    let _ = strip_depth;

    let mut entries = HashMap::with_capacity(raw_entries.len());
    let mut total_bytes = 0u64;
    for (rel, orig, sz) in raw_entries {
        if is_safe_rel_path(&rel) {
            total_bytes = total_bytes.saturating_add(sz);
            entries.insert(rel, orig);
        }
    }
    if entries.is_empty() {
        return None;
    }
    let file_count = entries.len();
    Some(AutoMountedZipPack {
        info: MediaPackInfo {
            pack_id: pack_id.to_string(),
            label,
            file_count,
            total_bytes,
            imported_at: String::new(),
            source: "auto".to_string(),
            archive_path: Some(zip_path.to_string_lossy().to_string()),
        },
        zip_path: zip_path.to_path_buf(),
        entries,
    })
}

pub(crate) fn read_auto_pack_entry(
    state: &AutoMountedMediaPacks,
    mod_id: &str,
    pack_id: &str,
    rel_path: &str,
) -> Option<Vec<u8>> {
    let (zip_path, entry_name) = {
        let map = state.0.lock().ok()?;
        let pack = map.get(mod_id)?.get(pack_id)?;
        let raw_name = pack.entries.get(rel_path)?;
        (pack.zip_path.clone(), raw_name.clone())
    };
    let file = File::open(&zip_path).ok()?;
    let mut archive = ZipArchive::new(file).ok()?;
    let mut entry = archive.by_name(&entry_name).ok()?;
    let mut buf = Vec::with_capacity(entry.size() as usize);
    entry.read_to_end(&mut buf).ok()?;
    Some(buf)
}

fn list_imported_packs_sync(app: &AppHandle, safe_mod: &str) -> Vec<MediaPackInfo> {
    let Ok(base) = app.path().app_data_dir() else {
        return Vec::new();
    };
    let mod_dir = base.join(MEDIA_PACKS_ROOT_DIR).join(safe_mod);
    if !mod_dir.is_dir() {
        return Vec::new();
    }
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(&mod_dir) {
        for ent in entries.flatten() {
            let path = ent.path();
            if !path.is_dir() {
                continue;
            }
            let name = ent.file_name().to_string_lossy().to_string();
            if name.contains(".tmp_") {
                continue;
            }
            if let Some(info) = read_pack_info_from_dir(&name, &path) {
                out.push(info);
            }
        }
    }
    out
}

fn merge_pack_infos(
    imported: Vec<MediaPackInfo>,
    auto_state: &AutoMountedMediaPacks,
    safe_mod: &str,
) -> Vec<MediaPackInfo> {
    let mut by_id: HashMap<String, MediaPackInfo> = HashMap::new();
    if let Ok(map) = auto_state.0.lock() {
        if let Some(mod_packs) = map.get(safe_mod) {
            for (k, pack) in mod_packs {
                by_id.insert(k.clone(), pack.info.clone());
            }
        }
    }
    // Manual imported packs always override auto-mounted packs of the same pack_id.
    for info in imported {
        by_id.insert(info.pack_id.clone(), info);
    }
    let mut out: Vec<MediaPackInfo> = by_id.into_values().collect();
    out.sort_by(|a, b| a.pack_id.cmp(&b.pack_id));
    out
}

fn read_pack_info_from_dir(pack_id: &str, dir: &Path) -> Option<MediaPackInfo> {
    if !dir.is_dir() {
        return None;
    }
    let manifest_path = dir.join(MANIFEST_FILE_NAME);
    if let Ok(text) = fs::read_to_string(&manifest_path) {
        if let Ok(mut info) = serde_json::from_str::<MediaPackInfo>(&text) {
            info.source = "imported".to_string();
            return Some(info);
        }
    }
    let mut files = Vec::new();
    collect_pack_files_recursive(dir, dir, &mut files);
    if files.is_empty() {
        return None;
    }
    let total_bytes: u64 = files.iter().map(|(_, sz)| *sz).sum();
    Some(MediaPackInfo {
        pack_id: pack_id.to_string(),
        label: None,
        file_count: files.len(),
        total_bytes,
        imported_at: String::new(),
        source: "imported".to_string(),
        archive_path: None,
    })
}

#[tauri::command]
pub async fn media_pack_sync_auto_mounts(
    app: AppHandle,
    state: State<'_, AutoMountedMediaPacks>,
    guard: State<'_, PathGuard>,
    mod_id: String,
    search_dirs: Vec<String>,
    decls: Option<Vec<MediaPackDeclInput>>,
) -> Result<Vec<MediaPackInfo>, String> {
    let safe_mod = sanitize_id(&mod_id)?;
    let mut authorized_dirs = Vec::new();
    for raw in search_dirs {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(dir) = guard.check_authorized_read(trimmed) {
            if dir.is_dir() && !authorized_dirs.contains(&dir) {
                authorized_dirs.push(dir);
            }
        }
    }
    let decl_list = decls.unwrap_or_default();
    let mounted = tauri::async_runtime::spawn_blocking(move || {
        let mut discovered: HashMap<String, AutoMountedZipPack> = HashMap::new();
        for dir in &authorized_dirs {
            // 1. Explicit declarations first
            for decl in &decl_list {
                let Ok(safe_pack) = sanitize_id(&decl.id) else {
                    continue;
                };
                if discovered.contains_key(&safe_pack) {
                    continue;
                }
                let candidates: Vec<String> = match &decl.filenames {
                    Some(list) if !list.is_empty() => list.clone(),
                    _ => vec![format!("{}.zip", decl.id.trim())],
                };
                for fname in candidates {
                    if !is_safe_rel_path(&fname) {
                        continue;
                    }
                    let zp = dir.join(&fname);
                    if zp.is_file() {
                        if let Some(pack) = index_zip_pack(&zp, &safe_pack, decl.label.clone()) {
                            discovered.insert(safe_pack.clone(), pack);
                            break;
                        }
                    }
                }
            }
            // 2. Generic `media_pack*.zip` auto-discovery
            let Ok(rd) = fs::read_dir(dir) else {
                continue;
            };
            for ent in rd.flatten() {
                let path = ent.path();
                if !path.is_file() {
                    continue;
                }
                let fname = ent.file_name().to_string_lossy().to_string();
                let lower = fname.to_ascii_lowercase();
                if !lower.starts_with("media_pack") || !lower.ends_with(".zip") {
                    continue;
                }
                let stem = &fname[..fname.len() - 4];
                let Ok(safe_pack) = sanitize_id(stem) else {
                    continue;
                };
                if discovered.contains_key(&safe_pack) {
                    continue;
                }
                let decl_label = decl_list
                    .iter()
                    .find(|d| sanitize_id(&d.id).ok().as_deref() == Some(safe_pack.as_str()))
                    .and_then(|d| d.label.clone());
                if let Some(pack) = index_zip_pack(&path, &safe_pack, decl_label) {
                    discovered.insert(safe_pack, pack);
                }
            }
        }
        discovered
    })
    .await
    .map_err(|e| format!("扫描扩展数据包异常: {e}"))?;

    if let Ok(mut map) = state.0.lock() {
        if mounted.is_empty() {
            map.remove(&safe_mod);
        } else {
            map.insert(safe_mod.clone(), mounted);
        }
    }
    let imported = list_imported_packs_sync(&app, &safe_mod);
    Ok(merge_pack_infos(imported, &state, &safe_mod))
}

#[tauri::command]
pub async fn media_pack_list(
    app: AppHandle,
    state: State<'_, AutoMountedMediaPacks>,
    mod_id: String,
) -> Result<Vec<MediaPackInfo>, String> {
    let safe_mod = sanitize_id(&mod_id)?;
    let app_for_task = app.clone();
    let mod_for_task = safe_mod.clone();
    let imported = tauri::async_runtime::spawn_blocking(move || {
        list_imported_packs_sync(&app_for_task, &mod_for_task)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?;
    Ok(merge_pack_infos(imported, &state, &safe_mod))
}

#[tauri::command]
pub async fn media_pack_list_files(
    app: AppHandle,
    state: State<'_, AutoMountedMediaPacks>,
    mod_id: String,
    pack_id: String,
) -> Result<Vec<String>, String> {
    let safe_mod = sanitize_id(&mod_id)?;
    let safe_pack = sanitize_id(&pack_id)?;
    let auto_files: Option<Vec<String>> = state
        .0
        .lock()
        .ok()
        .and_then(|m| m.get(&safe_mod)?.get(&safe_pack).map(|p| p.entries.keys().cloned().collect()));
    tauri::async_runtime::spawn_blocking(move || {
        let dir = media_pack_dir_for(&app, &mod_id, &pack_id)?;
        if dir.is_dir() {
            let mut files = Vec::new();
            collect_pack_files_recursive(&dir, &dir, &mut files);
            if !files.is_empty() {
                files.sort_by(|a, b| a.0.cmp(&b.0));
                return Ok(files.into_iter().map(|(p, _)| p).collect());
            }
        }
        if let Some(mut list) = auto_files {
            list.sort();
            return Ok(list);
        }
        Ok(Vec::new())
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
pub async fn media_pack_import_folder(
    app: AppHandle,
    mod_id: String,
    pack_id: String,
    label: Option<String>,
) -> Result<MediaPackImportResult, String> {
    let title = format!("选择数据包目录（{}）", label.as_deref().unwrap_or(&pack_id));
    let picked = mod_export::pick_folder_path(&app, &title).await?;
    let Some(raw_dir) = picked else {
        return Ok(MediaPackImportResult {
            ok: false,
            cancelled: true,
            info: None,
            error: None,
        });
    };
    tauri::async_runtime::spawn_blocking(move || {
        let dest = media_pack_dir_for(&app, &mod_id, &pack_id)?;
        match install_pack_from_dir(&dest, Path::new(&raw_dir), &pack_id, label) {
            Ok(info) => Ok(MediaPackImportResult {
                ok: true,
                cancelled: false,
                info: Some(info),
                error: None,
            }),
            Err(err) => Ok(MediaPackImportResult {
                ok: false,
                cancelled: false,
                info: None,
                error: Some(err),
            }),
        }
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
pub async fn media_pack_import_zip(
    app: AppHandle,
    mod_id: String,
    pack_id: String,
    label: Option<String>,
) -> Result<MediaPackImportResult, String> {
    let title = format!("选择数据包 ZIP（{}）", label.as_deref().unwrap_or(&pack_id));
    let picked = mod_export::pick_zip_file_path(&app, &title).await?;
    let Some(raw_zip) = picked else {
        return Ok(MediaPackImportResult {
            ok: false,
            cancelled: true,
            info: None,
            error: None,
        });
    };
    tauri::async_runtime::spawn_blocking(move || {
        let dest = media_pack_dir_for(&app, &mod_id, &pack_id)?;
        let extract_dir = dest.with_extension(format!("extract_{}", now_iso_like()));
        let result = (|| -> Result<MediaPackInfo, String> {
            extract_zip_to_dir(Path::new(&raw_zip), &extract_dir)?;
            install_pack_from_dir(&dest, &extract_dir, &pack_id, label)
        })();
        let _ = fs::remove_dir_all(&extract_dir);
        match result {
            Ok(info) => Ok(MediaPackImportResult {
                ok: true,
                cancelled: false,
                info: Some(info),
                error: None,
            }),
            Err(err) => Ok(MediaPackImportResult {
                ok: false,
                cancelled: false,
                info: None,
                error: Some(err),
            }),
        }
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
pub async fn media_pack_remove(
    app: AppHandle,
    mod_id: String,
    pack_id: String,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dest = media_pack_dir_for(&app, &mod_id, &pack_id)?;
        if !dest.exists() {
            return Ok(false);
        }
        fs::remove_dir_all(&dest).map_err(|e| format!("移除数据包失败: {e}"))?;
        Ok(true)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
pub fn open_external_url(app: AppHandle, url: String) -> Result<bool, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err(format!("仅允许打开 http/https 外部链接: {trimmed}"));
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("无法打开外部链接 {trimmed}: {e}"))?;
    Ok(true)
}
