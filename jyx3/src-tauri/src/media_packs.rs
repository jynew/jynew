use crate::{is_safe_rel_path, mod_export, sanitize_id};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const MEDIA_PACKS_ROOT_DIR: &str = "mod-media-packs";
const MANIFEST_FILE_NAME: &str = "manifest.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPackInfo {
    pub pack_id: String,
    pub label: Option<String>,
    pub file_count: usize,
    pub total_bytes: u64,
    pub imported_at: String,
}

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

    #[cfg(target_os = "windows")]
    {
        // Windows 10/11 includes bsdtar (tar.exe) which extracts .zip natively at high speed.
        let tar_out = std::process::Command::new("tar.exe")
            .arg("-xf")
            .arg(zip_path)
            .arg("-C")
            .arg(extract_dir)
            .output();
        if let Ok(out) = tar_out {
            if out.status.success() {
                return Ok(());
            }
        }
        // Fallback to PowerShell Expand-Archive
        let ps = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force",
                "--",
            ])
            .arg(zip_path)
            .arg(extract_dir)
            .output()
            .map_err(|e| format!("调用解压程序失败: {e}"))?;
        if ps.status.success() {
            return Ok(());
        }
        let stderr = String::from_utf8_lossy(&ps.stderr);
        return Err(format!("解压 ZIP 失败（请确认是标准 .zip 文件）：{}", stderr.trim()));
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(out) = std::process::Command::new("unzip")
            .arg("-oq")
            .arg(zip_path)
            .arg("-d")
            .arg(extract_dir)
            .output()
        {
            if out.status.success() {
                return Ok(());
            }
        }
        let tar_out = std::process::Command::new("tar")
            .arg("-xf")
            .arg(zip_path)
            .arg("-C")
            .arg(extract_dir)
            .output()
            .map_err(|e| format!("调用解压程序失败: {e}"))?;
        if tar_out.status.success() {
            return Ok(());
        }
        let stderr = String::from_utf8_lossy(&tar_out.stderr);
        Err(format!("解压 ZIP 失败: {}", stderr.trim()))
    }
}

fn read_pack_info_from_dir(pack_id: &str, dir: &Path) -> Option<MediaPackInfo> {
    if !dir.is_dir() {
        return None;
    }
    let manifest_path = dir.join(MANIFEST_FILE_NAME);
    if let Ok(text) = fs::read_to_string(&manifest_path) {
        if let Ok(info) = serde_json::from_str::<MediaPackInfo>(&text) {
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
    })
}

#[tauri::command]
pub async fn media_pack_list(app: AppHandle, mod_id: String) -> Result<Vec<MediaPackInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_mod = sanitize_id(&mod_id)?;
        let base = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join(MEDIA_PACKS_ROOT_DIR)
            .join(safe_mod);
        if !base.is_dir() {
            return Ok(Vec::new());
        }
        let mut out = Vec::new();
        if let Ok(entries) = fs::read_dir(&base) {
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
        out.sort_by(|a, b| a.pack_id.cmp(&b.pack_id));
        Ok(out)
    })
    .await
    .map_err(|e| format!("任务执行异常: {e}"))?
}

#[tauri::command]
pub async fn media_pack_list_files(
    app: AppHandle,
    mod_id: String,
    pack_id: String,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = media_pack_dir_for(&app, &mod_id, &pack_id)?;
        if !dir.is_dir() {
            return Ok(Vec::new());
        }
        let mut files = Vec::new();
        collect_pack_files_recursive(&dir, &dir, &mut files);
        files.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(files.into_iter().map(|(p, _)| p).collect())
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
