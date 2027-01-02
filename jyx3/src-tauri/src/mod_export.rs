//! Native save-file dialog + streaming portable `.jyx3mod.json` export.
//!
//! Large MODs (hundreds of MB of custom assets across 1,000+ files) used to be read into JS via
//! JSON `number[]`, base64-encoded into a single V8 string, and serialized via `JSON.stringify`,
//! hitting V8's ~512 MiB string ceiling (OOM). This module streams each asset directly from disk
//! through a small base64 buffer into a `BufWriter` targeting a temp file, then atomically renames
//! it to the user-chosen destination.

use crate::is_safe_asset_rel_path;
use crate::path_guard::{self, Access, PathGuard, Purpose};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

const CHUNK_RAW_BYTES: usize = 49_152; // Multiple of 3 (48 KiB) for chunked base64 streaming
const WRITER_CAPACITY: usize = 256 * 1024;
const MAX_GLTF_PARSE_BYTES: u64 = 16 * 1024 * 1024;
const BASE64_TABLE: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Tracks absolute destination paths explicitly picked by the user via a native save dialog.
/// Prevents arbitrary file overwrites from page/MOD scripts.
#[derive(Default)]
pub struct ExportTargetRegistry {
    allowed: Mutex<HashSet<PathBuf>>,
}

impl ExportTargetRegistry {
    pub fn allow(&self, path: PathBuf) {
        if let Ok(mut set) = self.allowed.lock() {
            set.insert(path);
        }
    }

    pub fn take(&self, path: &Path) -> bool {
        self.allowed
            .lock()
            .map(|mut set| set.remove(path))
            .unwrap_or(false)
    }
}

/// Tracks absolute source paths explicitly picked by the user via a native open dialog.
/// Prevents arbitrary disk reads from page/MOD scripts.
#[derive(Default)]
pub struct ImportSourceRegistry {
    allowed: Mutex<HashSet<PathBuf>>,
}

impl ImportSourceRegistry {
    pub fn allow(&self, path: PathBuf) {
        if let Ok(mut set) = self.allowed.lock() {
            set.insert(path);
        }
    }

    pub fn take(&self, path: &Path) -> bool {
        self.allowed
            .lock()
            .map(|mut set| set.remove(path))
            .unwrap_or(false)
    }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportPortableModResponse {
    pub base_json: String,
    pub staging_id: String,
    pub asset_count: usize,
    pub total_bytes: u64,
    pub rejected: Vec<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ImportProgressPayload {
    bytes_read: u64,
    total_bytes: u64,
    asset_count: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPortableModRequest {
    pub project_path: Option<String>,
    pub output_path: String,
    pub base_json: String,
    pub asset_paths: Vec<String>,
    #[serde(default)]
    pub inline_fallback_assets: HashMap<String, String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportPortableModResponse {
    pub output_path: String,
    pub bundled_count: usize,
    pub total_bytes: u64,
    pub missing: Vec<String>,
}

#[derive(Serialize, Clone)]
struct ExportProgressPayload {
    done: usize,
    total: usize,
}

fn guess_mime(rel: &str) -> &'static str {
    let lower = rel.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".glb") {
        "model/gltf-binary"
    } else if lower.ends_with(".gltf") {
        "model/gltf+json"
    } else if lower.ends_with(".bin") {
        "application/octet-stream"
    } else if lower.ends_with(".mp3") {
        "audio/mpeg"
    } else if lower.ends_with(".wav") {
        "audio/wav"
    } else if lower.ends_with(".ogg") {
        "audio/ogg"
    } else if lower.ends_with(".webm") {
        "video/webm"
    } else if lower.ends_with(".mp4") {
        "video/mp4"
    } else if lower.ends_with(".json") {
        "application/json"
    } else {
        "application/octet-stream"
    }
}

fn encode_base64_chunk(input: &[u8], out: &mut Vec<u8>) {
    out.clear();
    out.reserve(((input.len() + 2) / 3) * 4);
    let mut i = 0;
    while i + 2 < input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(BASE64_TABLE[((n >> 18) & 63) as usize]);
        out.push(BASE64_TABLE[((n >> 12) & 63) as usize]);
        out.push(BASE64_TABLE[((n >> 6) & 63) as usize]);
        out.push(BASE64_TABLE[(n & 63) as usize]);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(BASE64_TABLE[((n >> 18) & 63) as usize]);
        out.push(BASE64_TABLE[((n >> 12) & 63) as usize]);
        out.push(b'=');
        out.push(b'=');
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(BASE64_TABLE[((n >> 18) & 63) as usize]);
        out.push(BASE64_TABLE[((n >> 12) & 63) as usize]);
        out.push(BASE64_TABLE[((n >> 6) & 63) as usize]);
        out.push(b'=');
    }
}

fn parse_gltf_deps(gltf_bytes: &[u8], gltf_path: &str) -> Vec<String> {
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(gltf_bytes) else {
        return Vec::new();
    };
    let dir = match gltf_path.rfind('/') {
        Some(idx) => &gltf_path[..=idx],
        None => "",
    };
    let mut deps = Vec::new();
    for field in ["buffers", "images"] {
        let Some(arr) = val.get(field).and_then(|v| v.as_array()) else {
            continue;
        };
        for item in arr {
            let Some(uri) = item.get("uri").and_then(|v| v.as_str()) else {
                continue;
            };
            if uri.is_empty() || uri.starts_with('/') || uri.contains(':') {
                continue;
            }
            let joined = format!("{dir}{uri}");
            let joined_norm = joined.replace('\\', "/");
            let mut parts: Vec<&str> = Vec::new();
            for seg in joined_norm.split('/') {
                if seg.is_empty() || seg == "." {
                    continue;
                }
                if seg == ".." {
                    parts.pop();
                } else {
                    parts.push(seg);
                }
            }
            let norm = parts.join("/");
            if norm.starts_with("assets/") && is_safe_asset_rel_path(&norm) {
                deps.push(norm);
            }
        }
    }
    deps
}

fn parse_scene_meta_sidecar_deps(meta_bytes: &[u8]) -> Vec<String> {
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(meta_bytes) else {
        return Vec::new();
    };
    let mut deps = Vec::new();
    let mut push_url = |raw: Option<&str>| {
        let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
            return;
        };
        if s.starts_with('/')
            || s.starts_with("http://")
            || s.starts_with("https://")
            || s.starts_with("data:")
            || s.starts_with("blob:")
        {
            return;
        }
        let no_hash = s.split('#').next().unwrap_or(s);
        let no_query = no_hash.split('?').next().unwrap_or(no_hash);
        if let Some(rel) = normalize_asset_rel(no_query) {
            deps.push(rel);
        }
    };
    if let Some(splat) = val.get("terrainSplat") {
        if let Some(urls) = splat.get("splatUrls").and_then(|v| v.as_array()) {
            for item in urls {
                push_url(item.as_str());
            }
        }
        if let Some(layers) = splat.get("layers").and_then(|v| v.as_array()) {
            for layer in layers {
                push_url(layer.get("url").and_then(|v| v.as_str()));
            }
        }
    }
    if let Some(skybox) = val.get("skybox") {
        if let Some(obj) = skybox.as_object() {
            for v in obj.values() {
                push_url(v.as_str());
            }
        } else if let Some(arr) = skybox.as_array() {
            for v in arr {
                push_url(v.as_str());
            }
        }
    }
    deps
}

fn glb_sidecar_candidates(rel: &str) -> Vec<String> {
    let lower = rel.to_ascii_lowercase();
    if !lower.ends_with(".glb") {
        return Vec::new();
    }
    let base = &rel[..rel.len() - 4];
    vec![format!("{base}.meta.json"), format!("{base}.terrain-v1.bin")]
}

fn normalize_asset_rel(raw: &str) -> Option<String> {
    let norm = raw.replace('\\', "/");
    let trimmed = norm.trim_start_matches("./");
    if is_safe_asset_rel_path(trimmed) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

fn strip_closing_brace(base_json: &str) -> Result<&str, String> {
    let trimmed = base_json.trim_end();
    trimmed
        .strip_suffix('}')
        .map(|s| s.trim_end())
        .ok_or_else(|| "base_json must be a JSON object ending with '}'".to_string())
}

struct StreamingExportSession {
    writer: BufWriter<File>,
    tmp_path: PathBuf,
    output_path: PathBuf,
    bundled_count: usize,
    total_bytes: u64,
    raw_buf: Vec<u8>,
    b64_buf: Vec<u8>,
}

/// Active chunked streaming export sessions for non-`disk-path` MOD bindings (`fs-handle` /
/// `browser-idb`), so assets stream one at a time from JS into Rust without buffering the full
/// package in memory.
#[derive(Default)]
pub struct StreamingExportSessions {
    next_id: AtomicU64,
    sessions: Mutex<HashMap<String, StreamingExportSession>>,
}

#[cfg(target_os = "windows")]
fn main_window_hwnd(app: &AppHandle) -> isize {
    app.get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize)
        .unwrap_or(0)
}

#[cfg(not(target_os = "windows"))]
fn main_window_hwnd(_app: &AppHandle) -> isize {
    0
}

async fn run_on_sta_thread<T: Send + 'static>(
    f: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        {
            const COINIT_APARTMENTTHREADED: u32 = 0x2;
            const COINIT_DISABLE_OLE1DDE: u32 = 0x4;

            #[link(name = "ole32")]
            extern "system" {
                fn CoInitializeEx(pv_reserved: *mut std::ffi::c_void, dw_co_init: u32) -> i32;
                fn CoUninitialize();
            }

            let handle = std::thread::spawn(move || unsafe {
                let hr = CoInitializeEx(
                    std::ptr::null_mut(),
                    COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE,
                );
                let result = f();
                if hr == 0 || hr == 1 {
                    CoUninitialize();
                }
                result
            });
            handle
                .join()
                .map_err(|_| "原生对话框线程异常终止".to_string())
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(f())
        }
    })
    .await
    .map_err(|e| format!("对话框任务异常: {e}"))?
}

fn rename_temp_to_output(tmp_path: &Path, output_path: &Path) -> Result<u64, String> {
    let mut last_err = None;
    for attempt in 0..5 {
        if output_path.exists() {
            let _ = fs::remove_file(output_path);
        }
        match fs::rename(tmp_path, output_path) {
            Ok(()) => {
                last_err = None;
                break;
            }
            Err(e) => {
                last_err = Some(e);
                if attempt < 4 {
                    std::thread::sleep(std::time::Duration::from_millis(50));
                }
            }
        }
    }
    if let Some(e) = last_err {
        let _ = fs::remove_file(tmp_path);
        return Err(format!("保存最终文件失败: {e}"));
    }
    let meta = fs::metadata(output_path)
        .map_err(|e| format!("导出后校验文件失败: {e}"))?;
    if !meta.is_file() || meta.len() == 0 {
        return Err("导出文件为空或未能成功落盘".to_string());
    }
    Ok(meta.len())
}

fn write_base64_asset_entry(
    writer: &mut BufWriter<File>,
    bundled_count: &mut usize,
    total_bytes: &mut u64,
    rel: &str,
    mime: &str,
    bytes: &[u8],
    b64_buf: &mut Vec<u8>,
) -> Result<(), String> {
    if *bundled_count == 0 {
        writer
            .write_all(b",\n  \"bundledAssets\": {\n")
            .map_err(|e| format!("写入失败: {e}"))?;
    } else {
        writer
            .write_all(b",\n")
            .map_err(|e| format!("写入失败: {e}"))?;
    }
    let escaped_key = serde_json::to_string(rel).map_err(|e| format!("序列化键名失败: {e}"))?;
    writer
        .write_all(b"    ")
        .and_then(|_| writer.write_all(escaped_key.as_bytes()))
        .and_then(|_| writer.write_all(b": \"data:"))
        .and_then(|_| writer.write_all(mime.as_bytes()))
        .and_then(|_| writer.write_all(b";base64,"))
        .map_err(|e| format!("写入失败: {e}"))?;
    for chunk in bytes.chunks(CHUNK_RAW_BYTES) {
        encode_base64_chunk(chunk, b64_buf);
        writer
            .write_all(b64_buf)
            .map_err(|e| format!("写入失败: {e}"))?;
    }
    writer
        .write_all(b"\"")
        .map_err(|e| format!("写入失败: {e}"))?;
    *total_bytes += bytes.len() as u64;
    *bundled_count += 1;
    Ok(())
}

fn temp_path_for(output_path: &Path) -> PathBuf {
    let mut s = output_path.as_os_str().to_os_string();
    s.push(".tmp");
    PathBuf::from(s)
}

fn save_exported_file_impl(output_path: &Path, data: &[u8]) -> Result<u64, String> {
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建目标目录: {e}"))?;
    }
    let tmp_path = temp_path_for(output_path);
    let write_res = (|| -> Result<(), String> {
        let file = File::create(&tmp_path).map_err(|e| format!("无法创建导出文件: {e}"))?;
        let mut writer = BufWriter::with_capacity(WRITER_CAPACITY, file);
        writer
            .write_all(data)
            .map_err(|e| format!("写入导出文件失败: {e}"))?;
        writer
            .flush()
            .map_err(|e| format!("刷新导出缓冲区失败: {e}"))?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    let written_len = if data.is_empty() {
        // Allow genuinely empty files (e.g. empty CSV) without failing the > 0 guard.
        if output_path.exists() {
            let _ = fs::remove_file(output_path);
        }
        fs::rename(&tmp_path, output_path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("保存最终文件失败: {e}")
        })?;
        fs::metadata(output_path)
            .map_err(|e| format!("导出后校验文件失败: {e}"))?
            .len()
    } else {
        rename_temp_to_output(&tmp_path, output_path)?
    };
    if written_len != data.len() as u64 {
        return Err(format!(
            "导出文件大小校验不一致：期望 {} 字节，实际 {} 字节",
            data.len(),
            written_len
        ));
    }
    Ok(written_len)
}

fn filter_for_export_name(default_name: &str) -> (Vec<(&'static str, &'static str)>, &'static str, bool) {
    let lower = default_name.to_ascii_lowercase();
    if lower.ends_with(".jyx3mod.json") {
        (
            vec![
                ("JYX3 MOD (*.jyx3mod.json)", "*.jyx3mod.json"),
                ("JSON (*.json)", "*.json"),
                ("All Files (*.*)", "*.*"),
            ],
            "json",
            true,
        )
    } else if lower.ends_with(".jyx3save.json") {
        (
            vec![
                ("JYX3 Save Bundle (*.jyx3save.json)", "*.jyx3save.json"),
                ("JSON (*.json)", "*.json"),
                ("All Files (*.*)", "*.*"),
            ],
            "json",
            false,
        )
    } else if lower.ends_with(".zip") {
        (
            vec![("ZIP Archive (*.zip)", "*.zip"), ("All Files (*.*)", "*.*")],
            "zip",
            false,
        )
    } else if lower.ends_with(".csv") {
        (
            vec![("CSV (*.csv)", "*.csv"), ("All Files (*.*)", "*.*")],
            "csv",
            false,
        )
    } else if lower.ends_with(".md") {
        (
            vec![("Markdown (*.md)", "*.md"), ("All Files (*.*)", "*.*")],
            "md",
            false,
        )
    } else if lower.ends_with(".json") {
        (
            vec![("JSON (*.json)", "*.json"), ("All Files (*.*)", "*.*")],
            "json",
            false,
        )
    } else {
        (vec![("All Files (*.*)", "*.*")], "", false)
    }
}

fn ensure_default_ext(raw: String, default_ext: &str, force_jyx3mod_ext: bool) -> String {
    if force_jyx3mod_ext {
        return ensure_jyx3mod_ext(raw);
    }
    if default_ext.is_empty() {
        return raw;
    }
    let lower = raw.to_ascii_lowercase();
    let suffix = format!(".{}", default_ext.to_ascii_lowercase());
    if lower.ends_with(&suffix) {
        raw
    } else {
        format!("{raw}{suffix}")
    }
}

fn stream_export_impl<F>(
    project_root: Option<&Path>,
    output_path: &Path,
    base_json: &str,
    asset_paths: &[String],
    inline_fallback_assets: &HashMap<String, String>,
    mut on_progress: F,
) -> Result<ExportPortableModResponse, String>
where
    F: FnMut(usize, usize),
{
    let prefix = strip_closing_brace(base_json)?;
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建目标目录: {e}"))?;
    }
    let tmp_path = temp_path_for(output_path);

    let write_res = (|| -> Result<(usize, u64, Vec<String>), String> {
        let file = File::create(&tmp_path).map_err(|e| format!("无法创建导出文件: {e}"))?;
        let mut writer = BufWriter::with_capacity(WRITER_CAPACITY, file);
        writer
            .write_all(prefix.as_bytes())
            .map_err(|e| format!("写入失败: {e}"))?;

        let mut queue: VecDeque<String> = VecDeque::new();
        let mut seen: HashSet<String> = HashSet::new();
        let mut optional_paths: HashSet<String> = HashSet::new();
        for raw in asset_paths {
            if let Some(rel) = normalize_asset_rel(raw) {
                if seen.insert(rel.clone()) {
                    queue.push_back(rel);
                }
            }
        }

        let mut bundled_count = 0usize;
        let mut total_bytes = 0u64;
        let mut missing = Vec::new();
        let mut done = 0usize;
        let mut raw_buf = vec![0u8; CHUNK_RAW_BYTES];
        let mut b64_buf = Vec::with_capacity((CHUNK_RAW_BYTES / 3) * 4);
        let mut gltf_buf = Vec::new();

        while let Some(rel) = queue.pop_front() {
            let total = done + queue.len() + 1;
            if done == 0 || done % 8 == 0 {
                on_progress(done, total);
            }

            let disk_file = project_root
                .map(|r| r.join(&rel))
                .filter(|p| p.is_file());

            if let Some(path) = disk_file {
                if bundled_count == 0 {
                    writer
                        .write_all(b",\n  \"bundledAssets\": {\n")
                        .map_err(|e| format!("写入失败: {e}"))?;
                } else {
                    writer
                        .write_all(b",\n")
                        .map_err(|e| format!("写入失败: {e}"))?;
                }
                let escaped_key =
                    serde_json::to_string(&rel).map_err(|e| format!("序列化键名失败: {e}"))?;
                let mime = guess_mime(&rel);
                writer
                    .write_all(b"    ")
                    .and_then(|_| writer.write_all(escaped_key.as_bytes()))
                    .and_then(|_| writer.write_all(b": \"data:"))
                    .and_then(|_| writer.write_all(mime.as_bytes()))
                    .and_then(|_| writer.write_all(b";base64,"))
                    .map_err(|e| format!("写入失败: {e}"))?;

                let rel_lower = rel.to_ascii_lowercase();
                let is_gltf = rel_lower.ends_with(".gltf");
                let is_meta_json = rel_lower.ends_with(".meta.json");
                let is_glb = rel_lower.ends_with(".glb");
                let collect_text_deps = (is_gltf || is_meta_json)
                    && fs::metadata(&path)
                        .map(|m| m.len() <= MAX_GLTF_PARSE_BYTES)
                        .unwrap_or(false);
                if collect_text_deps {
                    gltf_buf.clear();
                }

                let mut f = File::open(&path).map_err(|e| format!("读取资源失败 {rel}: {e}"))?;
                loop {
                    let mut filled = 0usize;
                    while filled < CHUNK_RAW_BYTES {
                        let n = f
                            .read(&mut raw_buf[filled..])
                            .map_err(|e| format!("读取资源失败 {rel}: {e}"))?;
                        if n == 0 {
                            break;
                        }
                        filled += n;
                    }
                    if filled == 0 {
                        break;
                    }
                    total_bytes += filled as u64;
                    if collect_text_deps {
                        gltf_buf.extend_from_slice(&raw_buf[..filled]);
                    }
                    encode_base64_chunk(&raw_buf[..filled], &mut b64_buf);
                    writer
                        .write_all(&b64_buf)
                        .map_err(|e| format!("写入失败: {e}"))?;
                }
                writer
                    .write_all(b"\"")
                    .map_err(|e| format!("写入失败: {e}"))?;
                bundled_count += 1;

                if is_glb {
                    for dep in glb_sidecar_candidates(&rel) {
                        if seen.insert(dep.clone()) {
                            optional_paths.insert(dep.clone());
                            queue.push_back(dep);
                        }
                    }
                }
                if collect_text_deps {
                    let deps = if is_gltf {
                        parse_gltf_deps(&gltf_buf, &rel)
                    } else {
                        parse_scene_meta_sidecar_deps(&gltf_buf)
                    };
                    for dep in deps {
                        if seen.insert(dep.clone()) {
                            if is_meta_json {
                                optional_paths.insert(dep.clone());
                            }
                            queue.push_back(dep);
                        }
                    }
                }
            } else if let Some(data_url) = inline_fallback_assets.get(&rel) {
                if bundled_count == 0 {
                    writer
                        .write_all(b",\n  \"bundledAssets\": {\n")
                        .map_err(|e| format!("写入失败: {e}"))?;
                } else {
                    writer
                        .write_all(b",\n")
                        .map_err(|e| format!("写入失败: {e}"))?;
                }
                let escaped_key =
                    serde_json::to_string(&rel).map_err(|e| format!("序列化键名失败: {e}"))?;
                let escaped_val =
                    serde_json::to_string(data_url).map_err(|e| format!("序列化资源失败: {e}"))?;
                writer
                    .write_all(b"    ")
                    .and_then(|_| writer.write_all(escaped_key.as_bytes()))
                    .and_then(|_| writer.write_all(b": "))
                    .and_then(|_| writer.write_all(escaped_val.as_bytes()))
                    .map_err(|e| format!("写入失败: {e}"))?;
                total_bytes += (data_url.len() * 3 / 4) as u64;
                bundled_count += 1;
            } else if !optional_paths.contains(&rel) {
                missing.push(rel);
            }

            done += 1;
        }

        if bundled_count > 0 {
            writer
                .write_all(b"\n  }\n}\n")
                .map_err(|e| format!("写入失败: {e}"))?;
        } else {
            writer
                .write_all(b"\n}\n")
                .map_err(|e| format!("写入失败: {e}"))?;
        }
        writer.flush().map_err(|e| format!("刷新缓冲区失败: {e}"))?;
        on_progress(done, done);
        Ok((bundled_count, total_bytes, missing))
    })();

    let (bundled_count, total_bytes, missing) = match write_res {
        Ok(v) => v,
        Err(err) => {
            let _ = fs::remove_file(&tmp_path);
            return Err(err);
        }
    };

    let _ = rename_temp_to_output(&tmp_path, output_path)?;

    Ok(ExportPortableModResponse {
        output_path: path_guard::display_path(output_path),
        bundled_count,
        total_bytes,
        missing,
    })
}

fn ensure_jyx3mod_ext(raw: String) -> String {
    let lower = raw.to_ascii_lowercase();
    if lower.ends_with(".jyx3mod.json") || lower.ends_with(".json") {
        raw
    } else {
        format!("{raw}.jyx3mod.json")
    }
}

#[cfg(target_os = "windows")]
fn native_save_dialog(
    hwnd_owner: isize,
    default_name: &str,
    title: &str,
    filter_pairs: &[(&str, &str)],
    default_ext: &str,
    force_jyx3mod_ext: bool,
) -> Option<String> {
    use std::ffi::c_void;

    #[repr(C)]
    struct OpenFileNameW {
        l_struct_size: u32,
        hwnd_owner: *mut c_void,
        h_instance: *mut c_void,
        lpstr_filter: *const u16,
        lpstr_custom_filter: *mut u16,
        n_max_cust_filter: u32,
        n_filter_index: u32,
        lpstr_file: *mut u16,
        n_max_file: u32,
        lpstr_file_title: *mut u16,
        n_max_file_title: u32,
        lpstr_initial_dir: *const u16,
        lpstr_title: *const u16,
        flags: u32,
        n_file_offset: u16,
        n_file_extension: u16,
        lpstr_def_ext: *const u16,
        l_cust_data: isize,
        lpfn_hook: *mut c_void,
        lp_template_name: *const u16,
        pv_reserved: *mut c_void,
        dw_reserved: u32,
        flags_ex: u32,
    }

    #[link(name = "comdlg32")]
    extern "system" {
        fn GetSaveFileNameW(lpofn: *mut OpenFileNameW) -> i32;
    }

    const OFN_OVERWRITEPROMPT: u32 = 0x0000_0002;
    const OFN_NOCHANGEDIR: u32 = 0x0000_0008;
    const OFN_PATHMUSTEXIST: u32 = 0x0000_0800;

    let mut filter_str = String::new();
    for (label, pattern) in filter_pairs {
        filter_str.push_str(label);
        filter_str.push('\0');
        filter_str.push_str(pattern);
        filter_str.push('\0');
    }
    if filter_str.is_empty() {
        filter_str.push_str("All Files (*.*)\0*.*\0");
    }
    filter_str.push('\0');
    let filter: Vec<u16> = filter_str.encode_utf16().collect();
    let title_w: Vec<u16> = format!("{title}\0").encode_utf16().collect();
    let def_ext_w: Vec<u16> = if default_ext.is_empty() {
        Vec::new()
    } else {
        format!("{default_ext}\0").encode_utf16().collect()
    };
    let mut file_buf = vec![0u16; 4096];
    let init_name: Vec<u16> = default_name.encode_utf16().collect();
    let copy_len = init_name.len().min(file_buf.len() - 1);
    file_buf[..copy_len].copy_from_slice(&init_name[..copy_len]);

    let mut ofn = OpenFileNameW {
        l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
        hwnd_owner: hwnd_owner as *mut c_void,
        h_instance: std::ptr::null_mut(),
        lpstr_filter: filter.as_ptr(),
        lpstr_custom_filter: std::ptr::null_mut(),
        n_max_cust_filter: 0,
        n_filter_index: 1,
        lpstr_file: file_buf.as_mut_ptr(),
        n_max_file: file_buf.len() as u32,
        lpstr_file_title: std::ptr::null_mut(),
        n_max_file_title: 0,
        lpstr_initial_dir: std::ptr::null(),
        lpstr_title: title_w.as_ptr(),
        flags: OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
        n_file_offset: 0,
        n_file_extension: 0,
        lpstr_def_ext: if def_ext_w.is_empty() {
            std::ptr::null()
        } else {
            def_ext_w.as_ptr()
        },
        l_cust_data: 0,
        lpfn_hook: std::ptr::null_mut(),
        lp_template_name: std::ptr::null(),
        pv_reserved: std::ptr::null_mut(),
        dw_reserved: 0,
        flags_ex: 0,
    };

    let ok = unsafe { GetSaveFileNameW(&mut ofn) != 0 };
    if !ok {
        return None;
    }
    let nul = file_buf.iter().position(|&c| c == 0).unwrap_or(file_buf.len());
    let picked = String::from_utf16_lossy(&file_buf[..nul]).trim().to_string();
    if picked.is_empty() {
        None
    } else {
        Some(ensure_default_ext(picked, default_ext, force_jyx3mod_ext))
    }
}

#[cfg(target_os = "macos")]
fn native_save_dialog(
    _hwnd_owner: isize,
    default_name: &str,
    title: &str,
    _filter_pairs: &[(&str, &str)],
    default_ext: &str,
    force_jyx3mod_ext: bool,
) -> Option<String> {
    let esc_name = default_name.replace('\\', "\\\\").replace('"', "\\\"");
    let esc_title = title.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!(
        "POSIX path of (choose file name with prompt \"{esc_title}\" default name \"{esc_name}\")"
    );
    let out = std::process::Command::new("osascript")
        .args(["-e", &script])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let picked = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!picked.is_empty()).then(|| ensure_default_ext(picked, default_ext, force_jyx3mod_ext))
}

#[cfg(all(unix, not(target_os = "macos"), not(target_os = "android"), not(target_os = "ios")))]
fn native_save_dialog(
    _hwnd_owner: isize,
    default_name: &str,
    title: &str,
    _filter_pairs: &[(&str, &str)],
    default_ext: &str,
    force_jyx3mod_ext: bool,
) -> Option<String> {
    if let Ok(out) = std::process::Command::new("zenity")
        .args([
            "--file-selection",
            "--save",
            "--confirm-overwrite",
            &format!("--title={title}"),
            &format!("--filename={default_name}"),
        ])
        .output()
    {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return (!s.is_empty()).then(|| ensure_default_ext(s, default_ext, force_jyx3mod_ext));
        }
        return None;
    }
    let out = std::process::Command::new("kdialog")
        .args(["--getsavefilename", default_name])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!s.is_empty()).then(|| ensure_default_ext(s, default_ext, force_jyx3mod_ext))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn native_save_dialog(
    _hwnd_owner: isize,
    _default_name: &str,
    _title: &str,
    _filter_pairs: &[(&str, &str)],
    _default_ext: &str,
    _force_jyx3mod_ext: bool,
) -> Option<String> {
    None
}

#[cfg(target_os = "windows")]
const CLSID_FILE_OPEN_DIALOG_GUID: [u8; 16] = [
    0x9C, 0x5A, 0x1C, 0xDC, 0x8A, 0xE8, 0xDE, 0x4D, 0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7,
];
#[cfg(target_os = "windows")]
const IID_I_FILE_OPEN_DIALOG_GUID: [u8; 16] = [
    0x88, 0x72, 0x7C, 0xD5, 0xAD, 0xD4, 0x68, 0x47, 0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60,
];

#[cfg(target_os = "windows")]
fn native_pick_folder_dialog(hwnd_owner: isize, title: &str) -> Option<String> {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    fn guid_from_le_bytes(b: [u8; 16]) -> Guid {
        Guid {
            data1: u32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            data2: u16::from_le_bytes([b[4], b[5]]),
            data3: u16::from_le_bytes([b[6], b[7]]),
            data4: [b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]],
        }
    }

    #[repr(C)]
    struct ComObject {
        vtable: *const *const c_void,
    }

    const CLSCTX_INPROC_SERVER: u32 = 0x1;
    const FOS_PICKFOLDERS: u32 = 0x0000_0020;
    const FOS_FORCEFILESYSTEM: u32 = 0x0000_0040;
    const FOS_PATHMUSTEXIST: u32 = 0x0000_0800;
    const SIGDN_FILESYSPATH: u32 = 0x8005_8000;

    #[link(name = "ole32")]
    extern "system" {
        fn CoCreateInstance(
            rclsid: *const Guid,
            p_unk_outer: *mut c_void,
            dw_cls_context: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
        fn CoTaskMemFree(pv: *mut c_void);
    }

    type ReleaseFn = unsafe extern "system" fn(*mut ComObject) -> u32;
    type ShowFn = unsafe extern "system" fn(*mut ComObject, *mut c_void) -> i32;
    type GetOptionsFn = unsafe extern "system" fn(*mut ComObject, *mut u32) -> i32;
    type SetOptionsFn = unsafe extern "system" fn(*mut ComObject, u32) -> i32;
    type SetTitleFn = unsafe extern "system" fn(*mut ComObject, *const u16) -> i32;
    type GetResultFn = unsafe extern "system" fn(*mut ComObject, *mut *mut ComObject) -> i32;
    type GetDisplayNameFn = unsafe extern "system" fn(*mut ComObject, u32, *mut *mut u16) -> i32;

    unsafe {
        let clsid = guid_from_le_bytes(CLSID_FILE_OPEN_DIALOG_GUID);
        let iid = guid_from_le_bytes(IID_I_FILE_OPEN_DIALOG_GUID);
        let mut raw_dialog: *mut c_void = ptr::null_mut();
        let hr = CoCreateInstance(&clsid, ptr::null_mut(), CLSCTX_INPROC_SERVER, &iid, &mut raw_dialog);
        if hr < 0 || raw_dialog.is_null() {
            return None;
        }
        let dialog = raw_dialog as *mut ComObject;
        let vt = (*dialog).vtable;
        let release_dialog: ReleaseFn = std::mem::transmute(*vt.add(2));
        let show: ShowFn = std::mem::transmute(*vt.add(3));
        let set_options: SetOptionsFn = std::mem::transmute(*vt.add(9));
        let get_options: GetOptionsFn = std::mem::transmute(*vt.add(10));
        let set_title: SetTitleFn = std::mem::transmute(*vt.add(17));
        let get_result: GetResultFn = std::mem::transmute(*vt.add(20));

        let mut result_path: Option<String> = None;
        let mut opts = 0u32;
        let _ = get_options(dialog, &mut opts);
        let _ = set_options(dialog, opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
        let title_w: Vec<u16> = format!("{title}\0").encode_utf16().collect();
        let _ = set_title(dialog, title_w.as_ptr());

        if show(dialog, hwnd_owner as *mut c_void) >= 0 {
            let mut item: *mut ComObject = ptr::null_mut();
            if get_result(dialog, &mut item) >= 0 && !item.is_null() {
                let ivt = (*item).vtable;
                let release_item: ReleaseFn = std::mem::transmute(*ivt.add(2));
                let get_display_name: GetDisplayNameFn = std::mem::transmute(*ivt.add(5));
                let mut name_ptr: *mut u16 = ptr::null_mut();
                if get_display_name(item, SIGDN_FILESYSPATH, &mut name_ptr) >= 0 && !name_ptr.is_null() {
                    let mut len = 0usize;
                    while *name_ptr.add(len) != 0 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(name_ptr, len);
                    let picked = String::from_utf16_lossy(slice).trim().to_string();
                    CoTaskMemFree(name_ptr as *mut c_void);
                    if !picked.is_empty() {
                        result_path = Some(picked);
                    }
                }
                release_item(item);
            }
        }
        release_dialog(dialog);
        result_path
    }
}

#[cfg(target_os = "macos")]
fn native_pick_folder_dialog(_hwnd_owner: isize, title: &str) -> Option<String> {
    let esc_title = title.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!("POSIX path of (choose folder with prompt \"{esc_title}\")");
    let out = std::process::Command::new("osascript")
        .args(["-e", &script])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!s.is_empty()).then_some(s)
}

#[cfg(all(unix, not(target_os = "macos"), not(target_os = "android"), not(target_os = "ios")))]
fn native_pick_folder_dialog(_hwnd_owner: isize, title: &str) -> Option<String> {
    if let Ok(out) = std::process::Command::new("zenity")
        .args(["--file-selection", "--directory", &format!("--title={title}")])
        .output()
    {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return (!s.is_empty()).then_some(s);
        }
        return None;
    }
    let out = std::process::Command::new("kdialog")
        .args(["--getexistingdirectory", "."])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!s.is_empty()).then_some(s)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn native_pick_folder_dialog(_hwnd_owner: isize, _title: &str) -> Option<String> {
    None
}

#[cfg(target_os = "windows")]
fn native_open_file_dialog(
    hwnd_owner: isize,
    title: &str,
    filter_pairs: &[(&str, &str)],
) -> Option<String> {
    use std::ffi::c_void;

    #[repr(C)]
    struct OpenFileNameW {
        l_struct_size: u32,
        hwnd_owner: *mut c_void,
        h_instance: *mut c_void,
        lpstr_filter: *const u16,
        lpstr_custom_filter: *mut u16,
        n_max_cust_filter: u32,
        n_filter_index: u32,
        lpstr_file: *mut u16,
        n_max_file: u32,
        lpstr_file_title: *mut u16,
        n_max_file_title: u32,
        lpstr_initial_dir: *const u16,
        lpstr_title: *const u16,
        flags: u32,
        n_file_offset: u16,
        n_file_extension: u16,
        lpstr_def_ext: *const u16,
        l_cust_data: isize,
        lpfn_hook: *mut c_void,
        lp_template_name: *const u16,
        pv_reserved: *mut c_void,
        dw_reserved: u32,
        flags_ex: u32,
    }

    #[link(name = "comdlg32")]
    extern "system" {
        fn GetOpenFileNameW(lpofn: *mut OpenFileNameW) -> i32;
    }

    const OFN_FILEMUSTEXIST: u32 = 0x0000_1000;
    const OFN_PATHMUSTEXIST: u32 = 0x0000_0800;
    const OFN_NOCHANGEDIR: u32 = 0x0000_0008;

    let mut filter_str = String::new();
    for (label, pattern) in filter_pairs {
        filter_str.push_str(label);
        filter_str.push('\0');
        filter_str.push_str(pattern);
        filter_str.push('\0');
    }
    if filter_str.is_empty() {
        filter_str.push_str("All Files (*.*)\0*.*\0");
    }
    filter_str.push('\0');
    let filter: Vec<u16> = filter_str.encode_utf16().collect();
    let title_w: Vec<u16> = format!("{title}\0").encode_utf16().collect();
    let mut file_buf = vec![0u16; 4096];

    let mut ofn = OpenFileNameW {
        l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
        hwnd_owner: hwnd_owner as *mut c_void,
        h_instance: std::ptr::null_mut(),
        lpstr_filter: filter.as_ptr(),
        lpstr_custom_filter: std::ptr::null_mut(),
        n_max_cust_filter: 0,
        n_filter_index: 1,
        lpstr_file: file_buf.as_mut_ptr(),
        n_max_file: file_buf.len() as u32,
        lpstr_file_title: std::ptr::null_mut(),
        n_max_file_title: 0,
        lpstr_initial_dir: std::ptr::null(),
        lpstr_title: title_w.as_ptr(),
        flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
        n_file_offset: 0,
        n_file_extension: 0,
        lpstr_def_ext: std::ptr::null(),
        l_cust_data: 0,
        lpfn_hook: std::ptr::null_mut(),
        lp_template_name: std::ptr::null(),
        pv_reserved: std::ptr::null_mut(),
        dw_reserved: 0,
        flags_ex: 0,
    };

    let ok = unsafe { GetOpenFileNameW(&mut ofn) != 0 };
    if !ok {
        return None;
    }
    let nul = file_buf.iter().position(|&c| c == 0).unwrap_or(file_buf.len());
    let picked = String::from_utf16_lossy(&file_buf[..nul]).trim().to_string();
    (!picked.is_empty()).then_some(picked)
}

#[cfg(target_os = "macos")]
fn native_open_file_dialog(
    _hwnd_owner: isize,
    title: &str,
    _filter_pairs: &[(&str, &str)],
) -> Option<String> {
    let esc_title = title.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!("POSIX path of (choose file with prompt \"{esc_title}\" of type {{\"json\", \"zip\", \"7z\"}})");
    let out = std::process::Command::new("osascript")
        .args(["-e", &script])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!s.is_empty()).then_some(s)
}

#[cfg(all(unix, not(target_os = "macos"), not(target_os = "android"), not(target_os = "ios")))]
fn native_open_file_dialog(
    _hwnd_owner: isize,
    title: &str,
    _filter_pairs: &[(&str, &str)],
) -> Option<String> {
    if let Ok(out) = std::process::Command::new("zenity")
        .args([
            "--file-selection",
            &format!("--title={title}"),
            "--file-filter=JYX3 MOD / Archive (*.json *.zip *.7z) | *.json *.zip *.7z",
        ])
        .output()
    {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return (!s.is_empty()).then_some(s);
        }
        return None;
    }
    let out = std::process::Command::new("kdialog")
        .args(["--getopenfilename", ".", "*.json *.zip *.7z|JYX3 MOD / Archive Files"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!s.is_empty()).then_some(s)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn native_open_file_dialog(
    _hwnd_owner: isize,
    _title: &str,
    _filter_pairs: &[(&str, &str)],
) -> Option<String> {
    None
}

// ------------------------------------------------------------ Streaming Portable MOD Import

const IMPORT_READER_CAPACITY: usize = 256 * 1024;
const MAX_IMPORT_BASE_JSON_BYTES: usize = 128 * 1024 * 1024;
const MAX_IMPORT_ARRAY_JSON_BYTES: u64 = 64 * 1024 * 1024;
const IMPORT_STAGING_PREFIX: &str = "_staging_";

static NEXT_IMPORT_STAGING_ID: AtomicU64 = AtomicU64::new(1);

struct ByteStreamReader<R: Read> {
    reader: BufReader<R>,
    buf: Vec<u8>,
    pos: usize,
    len: usize,
    bytes_read: u64,
}

impl<R: Read> ByteStreamReader<R> {
    fn new(inner: R) -> Self {
        Self {
            reader: BufReader::with_capacity(IMPORT_READER_CAPACITY, inner),
            buf: vec![0u8; IMPORT_READER_CAPACITY],
            pos: 0,
            len: 0,
            bytes_read: 0,
        }
    }

    fn fill(&mut self) -> Result<bool, String> {
        if self.pos < self.len {
            return Ok(true);
        }
        self.pos = 0;
        self.len = self
            .reader
            .read(&mut self.buf)
            .map_err(|e| format!("读取导入文件失败: {e}"))?;
        Ok(self.len > 0)
    }

    fn peek(&mut self) -> Result<Option<u8>, String> {
        if !self.fill()? {
            return Ok(None);
        }
        Ok(Some(self.buf[self.pos]))
    }

    fn next_byte(&mut self) -> Result<Option<u8>, String> {
        if !self.fill()? {
            return Ok(None);
        }
        let b = self.buf[self.pos];
        self.pos += 1;
        self.bytes_read += 1;
        Ok(Some(b))
    }

    fn expect_byte(&mut self, ctx: &str) -> Result<u8, String> {
        self.next_byte()?
            .ok_or_else(|| format!("JSON 意外结束：{ctx}"))
    }

    fn skip_ws(&mut self) -> Result<Option<u8>, String> {
        while let Some(b) = self.peek()? {
            if matches!(b, b' ' | b'\t' | b'\r' | b'\n') {
                self.pos += 1;
                self.bytes_read += 1;
            } else {
                return Ok(Some(b));
            }
        }
        Ok(None)
    }

    fn read_json_string_raw(&mut self, out: &mut Vec<u8>, max_len: usize) -> Result<(), String> {
        let first = self.expect_byte("期待字符串起始引号")?;
        if first != b'"' {
            return Err(format!("期待字符串起始引号 '\"'，实际读到 byte={first}"));
        }
        out.push(b'"');
        let mut escaped = false;
        loop {
            if !self.fill()? {
                return Err("JSON 字符串未闭合".to_string());
            }
            let start = self.pos;
            while self.pos < self.len {
                let b = self.buf[self.pos];
                self.pos += 1;
                self.bytes_read += 1;
                if escaped {
                    escaped = false;
                    continue;
                }
                if b == b'\\' {
                    escaped = true;
                } else if b == b'"' {
                    let slice = &self.buf[start..self.pos];
                    if out.len() + slice.len() > max_len {
                        return Err("JSON 字段超出内存安全上限".to_string());
                    }
                    out.extend_from_slice(slice);
                    return Ok(());
                }
            }
            let slice = &self.buf[start..self.len];
            if out.len() + slice.len() > max_len {
                return Err("JSON 字段超出内存安全上限".to_string());
            }
            out.extend_from_slice(slice);
        }
    }

    fn read_json_string_decoded(&mut self, max_raw_len: usize) -> Result<String, String> {
        let mut raw = Vec::with_capacity(64);
        self.read_json_string_raw(&mut raw, max_raw_len)?;
        serde_json::from_slice::<String>(&raw).map_err(|e| format!("解析 JSON 字符串失败: {e}"))
    }

    fn skip_json_string(&mut self) -> Result<(), String> {
        let first = self.expect_byte("期待字符串起始引号")?;
        if first != b'"' {
            return Err(format!("期待字符串起始引号 '\"'，实际读到 byte={first}"));
        }
        let mut escaped = false;
        loop {
            if !self.fill()? {
                return Err("JSON 字符串未闭合".to_string());
            }
            while self.pos < self.len {
                let b = self.buf[self.pos];
                self.pos += 1;
                self.bytes_read += 1;
                if escaped {
                    escaped = false;
                } else if b == b'\\' {
                    escaped = true;
                } else if b == b'"' {
                    return Ok(());
                }
            }
        }
    }

    fn skip_json_value(&mut self) -> Result<(), String> {
        let Some(first) = self.skip_ws()? else {
            return Err("JSON 意外结束：期待值".to_string());
        };
        if first == b'"' {
            return self.skip_json_string();
        }
        if first == b'{' || first == b'[' {
            let mut stack: Vec<u8> = vec![first];
            self.pos += 1;
            self.bytes_read += 1;
            let mut in_str = false;
            let mut escaped = false;
            while let Some(&top) = stack.last() {
                if !self.fill()? {
                    return Err("JSON 嵌套结构未闭合".to_string());
                }
                while self.pos < self.len {
                    let b = self.buf[self.pos];
                    self.pos += 1;
                    self.bytes_read += 1;
                    if in_str {
                        if escaped {
                            escaped = false;
                        } else if b == b'\\' {
                            escaped = true;
                        } else if b == b'"' {
                            in_str = false;
                        }
                        continue;
                    }
                    match b {
                        b'"' => in_str = true,
                        b'{' | b'[' => stack.push(b),
                        b'}' if top == b'{' => {
                            stack.pop();
                            break;
                        }
                        b']' if top == b'[' => {
                            stack.pop();
                            break;
                        }
                        b'}' | b']' => return Err("JSON 括号不匹配".to_string()),
                        _ => {}
                    }
                }
            }
            return Ok(());
        }
        // Primitive literal (number / true / false / null)
        while let Some(b) = self.peek()? {
            if matches!(b, b',' | b'}' | b']' | b' ' | b'\t' | b'\r' | b'\n') {
                break;
            }
            self.pos += 1;
            self.bytes_read += 1;
        }
        Ok(())
    }

    fn copy_json_value_raw(&mut self, out: &mut Vec<u8>, max_len: usize) -> Result<(), String> {
        let Some(first) = self.skip_ws()? else {
            return Err("JSON 意外结束：期待值".to_string());
        };
        if first == b'"' {
            return self.read_json_string_raw(out, max_len);
        }
        if first == b'{' || first == b'[' {
            let mut stack: Vec<u8> = vec![first];
            self.pos += 1;
            self.bytes_read += 1;
            if out.len() + 1 > max_len {
                return Err("JSON 基础数据超出内存安全上限".to_string());
            }
            out.push(first);
            let mut in_str = false;
            let mut escaped = false;
            while let Some(&top) = stack.last() {
                if !self.fill()? {
                    return Err("JSON 嵌套结构未闭合".to_string());
                }
                let start = self.pos;
                let mut closed = false;
                while self.pos < self.len {
                    let b = self.buf[self.pos];
                    self.pos += 1;
                    self.bytes_read += 1;
                    if in_str {
                        if escaped {
                            escaped = false;
                        } else if b == b'\\' {
                            escaped = true;
                        } else if b == b'"' {
                            in_str = false;
                        }
                        continue;
                    }
                    match b {
                        b'"' => in_str = true,
                        b'{' | b'[' => {
                            stack.push(b);
                            let slice = &self.buf[start..self.pos];
                            if out.len() + slice.len() > max_len {
                                return Err("JSON 基础数据超出内存安全上限".to_string());
                            }
                            out.extend_from_slice(slice);
                            closed = true;
                            break;
                        }
                        b'}' if top == b'{' => {
                            stack.pop();
                            let slice = &self.buf[start..self.pos];
                            if out.len() + slice.len() > max_len {
                                return Err("JSON 基础数据超出内存安全上限".to_string());
                            }
                            out.extend_from_slice(slice);
                            closed = true;
                            break;
                        }
                        b']' if top == b'[' => {
                            stack.pop();
                            let slice = &self.buf[start..self.pos];
                            if out.len() + slice.len() > max_len {
                                return Err("JSON 基础数据超出内存安全上限".to_string());
                            }
                            out.extend_from_slice(slice);
                            closed = true;
                            break;
                        }
                        b'}' | b']' => return Err("JSON 括号不匹配".to_string()),
                        _ => {}
                    }
                }
                if !closed {
                    let slice = &self.buf[start..self.len];
                    if out.len() + slice.len() > max_len {
                        return Err("JSON 基础数据超出内存安全上限".to_string());
                    }
                    out.extend_from_slice(slice);
                }
            }
            return Ok(());
        }
        // Primitive literal
        let mut saw_any = false;
        while let Some(b) = self.peek()? {
            if matches!(b, b',' | b'}' | b']' | b' ' | b'\t' | b'\r' | b'\n') {
                break;
            }
            if out.len() + 1 > max_len {
                return Err("JSON 基础数据超出内存安全上限".to_string());
            }
            out.push(b);
            self.pos += 1;
            self.bytes_read += 1;
            saw_any = true;
        }
        if !saw_any {
            return Err("JSON 语法错误：无效的值".to_string());
        }
        Ok(())
    }
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

struct StreamingBase64Decoder {
    quad: [u8; 4],
    qlen: usize,
    pad: usize,
    out_buf: Vec<u8>,
    written: u64,
}

impl StreamingBase64Decoder {
    fn new() -> Self {
        Self {
            quad: [0; 4],
            qlen: 0,
            pad: 0,
            out_buf: Vec::with_capacity(64 * 1024),
            written: 0,
        }
    }

    fn flush_quad(&mut self, writer: &mut BufWriter<File>) -> Result<(), String> {
        let a = self.quad[0];
        let b = self.quad[1];
        let c = self.quad[2];
        let d = self.quad[3];
        self.out_buf.push((a << 2) | (b >> 4));
        if self.pad < 2 {
            self.out_buf.push(((b & 0x0f) << 4) | (c >> 2));
        }
        if self.pad == 0 {
            self.out_buf.push(((c & 0x03) << 6) | d);
        }
        self.qlen = 0;
        self.pad = 0;
        if self.out_buf.len() >= 48 * 1024 {
            writer
                .write_all(&self.out_buf)
                .map_err(|e| format!("写入解包资源失败: {e}"))?;
            self.written += self.out_buf.len() as u64;
            self.out_buf.clear();
        }
        Ok(())
    }

    fn push_byte(&mut self, b: u8, writer: &mut BufWriter<File>) -> Result<(), String> {
        if let Some(v) = b64_val(b) {
            self.quad[self.qlen] = v;
            self.qlen += 1;
            if self.qlen == 4 {
                self.flush_quad(writer)?;
            }
        } else if b == b'=' {
            self.quad[self.qlen] = 0;
            self.qlen += 1;
            self.pad += 1;
            if self.qlen == 4 {
                self.flush_quad(writer)?;
            }
        }
        Ok(())
    }

    fn finish(&mut self, writer: &mut BufWriter<File>) -> Result<u64, String> {
        if self.qlen >= 2 {
            while self.qlen < 4 {
                self.quad[self.qlen] = 0;
                self.qlen += 1;
                self.pad += 1;
            }
            self.flush_quad(writer)?;
        }
        if !self.out_buf.is_empty() {
            writer
                .write_all(&self.out_buf)
                .map_err(|e| format!("写入解包资源失败: {e}"))?;
            self.written += self.out_buf.len() as u64;
            self.out_buf.clear();
        }
        writer
            .flush()
            .map_err(|e| format!("刷新解包资源缓冲区失败: {e}"))?;
        Ok(self.written)
    }
}

fn stream_decode_data_url_to_file<R: Read>(
    stream: &mut ByteStreamReader<R>,
    dest_path: &Path,
) -> Result<Option<u64>, String> {
    let first = stream.expect_byte("期待 data URL 起始引号")?;
    if first != b'"' {
        return Err("期待 data URL 字符串".to_string());
    }
    // Read header up to first comma (e.g. `data:image/png;base64,`).
    let mut header = Vec::with_capacity(64);
    let mut escaped = false;
    loop {
        let Some(b) = stream.next_byte()? else {
            return Err("data URL 字符串未闭合".to_string());
        };
        if escaped {
            escaped = false;
            header.push(b);
            continue;
        }
        if b == b'\\' {
            escaped = true;
            continue;
        }
        if b == b'"' {
            return Ok(None);
        }
        if b == b',' {
            break;
        }
        header.push(b);
        if header.len() > 256 {
            // Not a valid data URL header; consume remainder of string safely.
            loop {
                let Some(cb) = stream.next_byte()? else {
                    return Err("JSON 字符串未闭合".to_string());
                };
                if cb == b'\\' {
                    let _ = stream.next_byte()?;
                } else if cb == b'"' {
                    return Ok(None);
                }
            }
        }
    }
    let header_str = String::from_utf8_lossy(&header);
    let is_valid_b64 = header_str.starts_with("data:")
        && header_str.to_ascii_lowercase().contains(";base64");
    if !is_valid_b64 {
        loop {
            let Some(cb) = stream.next_byte()? else {
                return Err("JSON 字符串未闭合".to_string());
            };
            if cb == b'\\' {
                let _ = stream.next_byte()?;
            } else if cb == b'"' {
                return Ok(None);
            }
        }
    }

    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建资源目录: {e}"))?;
    }
    let file = File::create(dest_path).map_err(|e| format!("无法创建解包资源文件: {e}"))?;
    let mut writer = BufWriter::with_capacity(64 * 1024, file);
    let mut decoder = StreamingBase64Decoder::new();
    let mut esc = false;
    loop {
        let Some(b) = stream.next_byte()? else {
            drop(writer);
            let _ = fs::remove_file(dest_path);
            return Err("bundledAssets base64 字符串未闭合".to_string());
        };
        if esc {
            esc = false;
            // Ignore harmless JSON escapes (e.g. `\/`) while feeding decoded char.
            let real = match b {
                b'/' => b'/',
                b'\\' => b'\\',
                b'"' => b'"',
                b'n' => b'\n',
                b'r' => b'\r',
                b't' => b'\t',
                _ => b,
            };
            decoder.push_byte(real, &mut writer)?;
            continue;
        }
        if b == b'\\' {
            esc = true;
        } else if b == b'"' {
            break;
        } else {
            decoder.push_byte(b, &mut writer)?;
        }
    }
    let written = decoder.finish(&mut writer)?;
    Ok(Some(written))
}

fn stream_import_portable_mod_impl<F>(
    input_path: &Path,
    staging_dir: &Path,
    mut on_progress: F,
) -> Result<(String, usize, u64, Vec<String>), String>
where
    F: FnMut(u64, u64, usize),
{
    let total_file_bytes = fs::metadata(input_path)
        .map_err(|e| format!("无法读取文件信息: {e}"))?
        .len();
    let file = File::open(input_path).map_err(|e| format!("无法打开导入文件: {e}"))?;
    let mut stream = ByteStreamReader::new(file);

    // Skip optional UTF-8 BOM (0xEF 0xBB 0xBF)
    if stream.peek()? == Some(0xEF) {
        let b1 = stream.next_byte()?;
        let b2 = stream.next_byte()?;
        let b3 = stream.next_byte()?;
        if (b1, b2, b3) != (Some(0xEF), Some(0xBB), Some(0xBF)) {
            return Err("无效的 UTF-8 字节序列".to_string());
        }
    }

    let Some(first) = stream.skip_ws()? else {
        return Err("文件为空，不是有效的 JSON".to_string());
    };

    // Compatibility: plain array JSON (e.g. subscription list).
    if first == b'[' {
        if total_file_bytes > MAX_IMPORT_ARRAY_JSON_BYTES {
            return Err("数组 JSON 文件过大，无法导入".to_string());
        }
        let raw = fs::read_to_string(input_path).map_err(|e| format!("读取 JSON 失败: {e}"))?;
        let trimmed = raw.trim_start_matches('\u{feff}').to_string();
        on_progress(total_file_bytes, total_file_bytes, 0);
        return Ok((trimmed, 0, 0, Vec::new()));
    }

    if first != b'{' {
        return Err("文件不是合法的 JSON 对象".to_string());
    }
    let _ = stream.next_byte()?;

    let mut base_out: Vec<u8> = Vec::with_capacity(64 * 1024);
    base_out.push(b'{');
    let mut has_base_field = false;
    let mut asset_count = 0usize;
    let mut total_asset_bytes = 0u64;
    let mut rejected: Vec<String> = Vec::new();
    let mut last_report_bytes = 0u64;

    loop {
        let Some(ch) = stream.skip_ws()? else {
            return Err("JSON 对象未闭合".to_string());
        };
        if ch == b'}' {
            let _ = stream.next_byte()?;
            break;
        }
        if ch != b'"' {
            return Err(format!("期待顶层 JSON 字段名，实际读到 byte={ch}"));
        }
        let key = stream.read_json_string_decoded(4096)?;
        let Some(colon) = stream.skip_ws()? else {
            return Err("JSON 意外结束：期待冒号".to_string());
        };
        if colon != b':' {
            return Err(format!("期待冒号 ':'，实际读到 byte={colon}"));
        }
        let _ = stream.next_byte()?;

        if key == "bundledAssets" {
            let Some(vstart) = stream.skip_ws()? else {
                return Err("bundledAssets 缺少值".to_string());
            };
            if vstart == b'{' {
                let _ = stream.next_byte()?;
                loop {
                    let Some(ach) = stream.skip_ws()? else {
                        return Err("bundledAssets 对象未闭合".to_string());
                    };
                    if ach == b'}' {
                        let _ = stream.next_byte()?;
                        break;
                    }
                    if ach != b'"' {
                        return Err(format!("bundledAssets 期待资源路径字符串，实际读到 byte={ach}"));
                    }
                    let rel_raw = stream.read_json_string_decoded(8192)?;
                    let Some(acolon) = stream.skip_ws()? else {
                        return Err("bundledAssets 期待冒号".to_string());
                    };
                    if acolon != b':' {
                        return Err(format!("bundledAssets 期待冒号 ':'，实际读到 byte={acolon}"));
                    }
                    let _ = stream.next_byte()?;
                    let Some(aval_first) = stream.skip_ws()? else {
                        return Err("bundledAssets 缺少资源值".to_string());
                    };

                    if let Some(norm_rel) = normalize_asset_rel(&rel_raw) {
                        if aval_first == b'"' {
                            let dest = staging_dir.join(&norm_rel);
                            match stream_decode_data_url_to_file(&mut stream, &dest)? {
                                Some(sz) => {
                                    asset_count += 1;
                                    total_asset_bytes += sz;
                                }
                                None => {
                                    rejected.push(rel_raw);
                                }
                            }
                        } else {
                            stream.skip_json_value()?;
                            rejected.push(rel_raw);
                        }
                    } else {
                        stream.skip_json_value()?;
                        rejected.push(rel_raw);
                    }

                    if stream.bytes_read.saturating_sub(last_report_bytes) >= 2 * 1024 * 1024
                        || asset_count % 16 == 0
                    {
                        last_report_bytes = stream.bytes_read;
                        on_progress(stream.bytes_read, total_file_bytes, asset_count);
                    }

                    let Some(asep) = stream.skip_ws()? else {
                        return Err("bundledAssets 对象未闭合".to_string());
                    };
                    if asep == b',' {
                        let _ = stream.next_byte()?;
                        continue;
                    } else if asep == b'}' {
                        let _ = stream.next_byte()?;
                        break;
                    } else {
                        return Err(format!("bundledAssets 期待 ',' 或 '}}'，实际读到 byte={asep}"));
                    }
                }
            } else {
                // e.g. null
                stream.skip_json_value()?;
            }
        } else {
            if has_base_field {
                base_out.push(b',');
            }
            let escaped_key = serde_json::to_string(&key).map_err(|e| format!("序列化键名失败: {e}"))?;
            if base_out.len() + escaped_key.len() + 1 > MAX_IMPORT_BASE_JSON_BYTES {
                return Err("JSON 基础数据超出内存安全上限".to_string());
            }
            base_out.extend_from_slice(escaped_key.as_bytes());
            base_out.push(b':');
            stream.copy_json_value_raw(&mut base_out, MAX_IMPORT_BASE_JSON_BYTES)?;
            has_base_field = true;
        }

        let Some(sep) = stream.skip_ws()? else {
            return Err("JSON 对象未闭合".to_string());
        };
        if sep == b',' {
            let _ = stream.next_byte()?;
            continue;
        } else if sep == b'}' {
            let _ = stream.next_byte()?;
            break;
        } else {
            return Err(format!("JSON 顶层期待 ',' 或 '}}'，实际读到 byte={sep}"));
        }
    }
    base_out.push(b'}');
    let base_json =
        String::from_utf8(base_out).map_err(|e| format!("基础 JSON 不是有效 UTF-8: {e}"))?;
    on_progress(total_file_bytes, total_file_bytes, asset_count);
    Ok((base_json, asset_count, total_asset_bytes, rejected))
}

fn is_safe_staging_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn copy_dir_recursive_merge(src: &Path, dst: &Path) -> Result<usize, String> {
    if !src.is_dir() {
        return Ok(0);
    }
    fs::create_dir_all(dst).map_err(|e| format!("创建目标目录失败 {}: {e}", dst.display()))?;
    let mut moved = 0usize;
    for ent in fs::read_dir(src).map_err(|e| format!("读取暂存目录失败: {e}"))? {
        let ent = ent.map_err(|e| format!("读取暂存条目失败: {e}"))?;
        let sp = ent.path();
        let dp = dst.join(ent.file_name());
        if sp.is_dir() {
            moved += copy_dir_recursive_merge(&sp, &dp)?;
        } else if sp.is_file() {
            if let Some(parent) = dp.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
            }
            if dp.exists() {
                let _ = fs::remove_file(&dp);
            }
            if fs::rename(&sp, &dp).is_err() {
                fs::copy(&sp, &dp).map_err(|e| format!("复制资源失败 {}: {e}", dp.display()))?;
                let _ = fs::remove_file(&sp);
            }
            moved += 1;
        }
    }
    Ok(moved)
}

const MAX_ARCHIVE_PROJECT_TEXT_BYTES: usize = 16 * 1024 * 1024;

fn detect_archive_kind(path: &Path) -> Result<Option<&'static str>, String> {
    let mut f = File::open(path).map_err(|e| format!("无法打开导入文件: {e}"))?;
    let mut head = [0u8; 6];
    let n = f.read(&mut head).map_err(|e| format!("读取文件头失败: {e}"))?;
    if n >= 6 && head == [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C] {
        return Ok(Some("7z"));
    }
    if n >= 4 && head[0] == 0x50 && head[1] == 0x4B && matches!(head[2], 0x03 | 0x05 | 0x07) {
        return Ok(Some("zip"));
    }
    let lower = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if lower.ends_with(".7z") {
        return Ok(Some("7z"));
    }
    if lower.ends_with(".zip") {
        return Ok(Some("zip"));
    }
    Ok(None)
}

fn sanitize_archive_entry_path(raw: &str) -> Option<String> {
    let norm = raw.replace('\\', "/");
    let trimmed = norm.trim_start_matches('/');
    if trimmed.is_empty() || trimmed.ends_with('/') {
        return None;
    }
    let mut clean: Vec<&str> = Vec::new();
    for seg in trimmed.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." || seg.contains(':') {
            return None;
        }
        clean.push(seg);
    }
    if clean.is_empty() {
        return None;
    }
    let joined = clean.join("/");
    let lower = joined.to_ascii_lowercase();
    if lower.starts_with("__macosx/")
        || lower.contains("/__macosx/")
        || lower == ".ds_store"
        || lower.ends_with("/.ds_store")
        || lower == "thumbs.db"
        || lower.ends_with("/thumbs.db")
        || lower.starts_with(".git/")
        || lower.contains("/.git/")
    {
        return None;
    }
    Some(joined)
}

enum ArchiveModLayout {
    ProjectDir { root_prefix: String },
    SingleJson { root_prefix: String, json_entry: String },
}

fn detect_archive_layout(entries: &[String]) -> Option<ArchiveModLayout> {
    let mut manifests: Vec<&String> = entries
        .iter()
        .filter(|name| {
            let segs: Vec<&str> = name.split('/').collect();
            segs.len() <= 3
                && segs
                    .last()
                    .map(|s| s.eq_ignore_ascii_case("mod.manifest.json"))
                    .unwrap_or(false)
        })
        .collect();
    manifests.sort_by_key(|n| n.split('/').count());
    if let Some(m) = manifests.first() {
        let root_prefix = match m.rfind('/') {
            Some(i) => m[..=i].to_string(),
            None => String::new(),
        };
        return Some(ArchiveModLayout::ProjectDir { root_prefix });
    }

    let mut jsons: Vec<&String> = entries
        .iter()
        .filter(|name| {
            let segs: Vec<&str> = name.split('/').collect();
            if segs.len() > 3 {
                return false;
            }
            let lower = segs.last().copied().unwrap_or("").to_ascii_lowercase();
            lower.ends_with(".jyx3mod.json") || lower == "mod.json" || lower == "catalog.json"
        })
        .collect();
    jsons.sort_by_key(|n| {
        let l = n.to_ascii_lowercase();
        let rank = if l.ends_with(".jyx3mod.json") {
            0usize
        } else if l.ends_with("mod.json") {
            1usize
        } else {
            2usize
        };
        (rank, n.split('/').count())
    });
    if let Some(picked) = jsons.first() {
        let root_prefix = match picked.rfind('/') {
            Some(i) => picked[..=i].to_string(),
            None => String::new(),
        };
        return Some(ArchiveModLayout::SingleJson {
            root_prefix,
            json_entry: (*picked).clone(),
        });
    }
    None
}

fn decode_archive_text(bytes: &[u8]) -> String {
    let body = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    String::from_utf8_lossy(body).into_owned()
}

fn stream_import_archive_mod_impl<F>(
    input_path: &Path,
    kind: &str,
    staging_dir: &Path,
    mut on_progress: F,
) -> Result<(String, usize, u64, Vec<String>), String>
where
    F: FnMut(u64, u64, usize),
{
    let total_file_bytes = fs::metadata(input_path)
        .map_err(|e| format!("无法读取压缩包信息: {e}"))?
        .len()
        .max(1);

    // Pass 1: enumerate sanitized entry names to determine layout (multi-file project vs single JSON)
    let mut entry_names: Vec<String> = Vec::new();
    if kind == "zip" {
        let file = File::open(input_path).map_err(|e| format!("无法打开 ZIP 文件: {e}"))?;
        let mut archive =
            zip::ZipArchive::new(file).map_err(|e| format!("ZIP 文件损坏或格式不受支持: {e}"))?;
        for i in 0..archive.len() {
            let entry = archive
                .by_index_raw(i)
                .map_err(|e| format!("读取 ZIP 目录项失败: {e}"))?;
            if entry.is_dir() {
                continue;
            }
            if let Some(clean) = sanitize_archive_entry_path(entry.name()) {
                entry_names.push(clean);
            }
        }
    } else {
        let file = File::open(input_path).map_err(|e| format!("无法打开 7z 文件: {e}"))?;
        let mut reader = BufReader::new(file);
        let archive = sevenz_rust::Archive::read(&mut reader, total_file_bytes, &[])
            .map_err(|e| format!("7z 文件损坏、加密或格式不受支持: {e}"))?;
        for entry in &archive.files {
            if entry.is_directory() {
                continue;
            }
            if let Some(clean) = sanitize_archive_entry_path(entry.name()) {
                entry_names.push(clean);
            }
        }
    }

    let Some(layout) = detect_archive_layout(&entry_names) else {
        return Err(
            "压缩包中未找到可识别的 JYX3 MOD（需要包含 mod.manifest.json、.jyx3mod.json 或 catalog.json）"
                .to_string(),
        );
    };

    fs::create_dir_all(staging_dir).map_err(|e| format!("创建暂存目录失败: {e}"))?;
    let mut project_files: HashMap<String, String> = HashMap::new();
    let mut asset_paths: Vec<String> = Vec::new();
    let mut asset_count = 0usize;
    let mut total_asset_bytes = 0u64;
    let mut rejected: Vec<String> = Vec::new();
    let mut processed_entries = 0u64;
    let total_entries = entry_names.len().max(1) as u64;
    let tmp_single_json = staging_dir.join("_archive_single_mod.json");

    let mut handle_entry = |clean: String, reader: &mut dyn Read| -> Result<(), String> {
        processed_entries += 1;
        let root_prefix = match &layout {
            ArchiveModLayout::ProjectDir { root_prefix } => root_prefix.as_str(),
            ArchiveModLayout::SingleJson { root_prefix, .. } => root_prefix.as_str(),
        };
        if !root_prefix.is_empty() && !clean.starts_with(root_prefix) {
            return Ok(());
        }
        let rel = &clean[root_prefix.len()..];
        if rel.is_empty() {
            return Ok(());
        }

        match &layout {
            ArchiveModLayout::SingleJson { json_entry, .. } => {
                if clean == *json_entry {
                    let mut out = BufWriter::with_capacity(
                        WRITER_CAPACITY,
                        File::create(&tmp_single_json)
                            .map_err(|e| format!("创建临时 JSON 失败: {e}"))?,
                    );
                    std::io::copy(reader, &mut out)
                        .map_err(|e| format!("解压 MOD JSON 失败: {e}"))?;
                    out.flush().map_err(|e| format!("写入临时 JSON 失败: {e}"))?;
                    return Ok(());
                }
                if rel.to_ascii_lowercase().starts_with("assets/") {
                    let norm_rel = format!("assets/{}", &rel[7..]);
                    let Some(norm) = sanitize_archive_entry_path(&norm_rel).filter(|p| is_safe_asset_rel_path(p)) else {
                        rejected.push(rel.to_string());
                        return Ok(());
                    };
                    let dest = staging_dir.join(&norm);
                    if let Some(parent) = dest.parent() {
                        fs::create_dir_all(parent)
                            .map_err(|e| format!("创建暂存资源目录失败: {e}"))?;
                    }
                    let mut out = BufWriter::with_capacity(
                        WRITER_CAPACITY,
                        File::create(&dest).map_err(|e| format!("创建暂存资源失败: {e}"))?,
                    );
                    let written = std::io::copy(reader, &mut out)
                        .map_err(|e| format!("解压资源 {norm} 失败: {e}"))?;
                    out.flush().map_err(|e| format!("写入资源 {norm} 失败: {e}"))?;
                    asset_count += 1;
                    total_asset_bytes += written;
                    asset_paths.push(norm);
                }
            }
            ArchiveModLayout::ProjectDir { .. } => {
                if rel.to_ascii_lowercase().starts_with("assets/") {
                    let norm_rel = format!("assets/{}", &rel[7..]);
                    let Some(norm) = sanitize_archive_entry_path(&norm_rel).filter(|p| is_safe_asset_rel_path(p)) else {
                        rejected.push(rel.to_string());
                        return Ok(());
                    };
                    let dest = staging_dir.join(&norm);
                    if let Some(parent) = dest.parent() {
                        fs::create_dir_all(parent)
                            .map_err(|e| format!("创建暂存资源目录失败: {e}"))?;
                    }
                    let mut out = BufWriter::with_capacity(
                        WRITER_CAPACITY,
                        File::create(&dest).map_err(|e| format!("创建暂存资源失败: {e}"))?,
                    );
                    let written = std::io::copy(reader, &mut out)
                        .map_err(|e| format!("解压资源 {norm} 失败: {e}"))?;
                    out.flush().map_err(|e| format!("写入资源 {norm} 失败: {e}"))?;
                    asset_count += 1;
                    total_asset_bytes += written;
                    asset_paths.push(norm);
                } else {
                    let mut buf = Vec::new();
                    let mut limited = reader.take((MAX_ARCHIVE_PROJECT_TEXT_BYTES + 1) as u64);
                    limited
                        .read_to_end(&mut buf)
                        .map_err(|e| format!("读取工程文件 {rel} 失败: {e}"))?;
                    if buf.len() > MAX_ARCHIVE_PROJECT_TEXT_BYTES {
                        rejected.push(rel.to_string());
                    } else {
                        let lower_rel = rel.to_ascii_lowercase();
                        let key = if lower_rel == "mod.manifest.json" {
                            "mod.manifest.json".to_string()
                        } else if lower_rel == ".jyx3-project.json" {
                            ".jyx3-project.json".to_string()
                        } else {
                            rel.to_string()
                        };
                        project_files.insert(key, decode_archive_text(&buf));
                    }
                }
            }
        }

        if processed_entries % 12 == 0 || asset_count % 16 == 0 {
            let est_bytes = (total_file_bytes * processed_entries) / total_entries;
            on_progress(est_bytes.min(total_file_bytes), total_file_bytes, asset_count);
        }
        Ok(())
    };

    if kind == "zip" {
        let file = File::open(input_path).map_err(|e| format!("无法打开 ZIP 文件: {e}"))?;
        let mut archive =
            zip::ZipArchive::new(file).map_err(|e| format!("ZIP 文件解析失败: {e}"))?;
        for i in 0..archive.len() {
            let mut entry = archive
                .by_index(i)
                .map_err(|e| format!("读取 ZIP 条目失败: {e}"))?;
            if entry.is_dir() {
                continue;
            }
            let Some(clean) = sanitize_archive_entry_path(entry.name()) else {
                continue;
            };
            handle_entry(clean, &mut entry)?;
        }
    } else {
        let mut sz = sevenz_rust::SevenZReader::open(input_path, sevenz_rust::Password::empty())
            .map_err(|e| format!("打开 7z 压缩包失败（不支持加密 7z）: {e}"))?;
        let mut inner_err: Option<String> = None;
        let res = sz.for_each_entries(|entry, reader| {
            if entry.is_directory() {
                return Ok(true);
            }
            let Some(clean) = sanitize_archive_entry_path(entry.name()) else {
                let _ = std::io::copy(reader, &mut std::io::sink());
                return Ok(true);
            };
            if let Err(err) = handle_entry(clean, reader) {
                inner_err = Some(err);
                return Ok(false);
            }
            Ok(true)
        });
        if let Some(err) = inner_err {
            return Err(err);
        }
        res.map_err(|e| format!("解压 7z 压缩包失败: {e}"))?;
    }

    match layout {
        ArchiveModLayout::SingleJson { .. } => {
            if !tmp_single_json.is_file() {
                return Err("压缩包内的 MOD JSON 文件提取失败".to_string());
            }
            let inner = stream_import_portable_mod_impl(
                &tmp_single_json,
                staging_dir,
                |b, t, c| on_progress(b, t, asset_count + c),
            );
            let _ = fs::remove_file(&tmp_single_json);
            let (base_json, inner_count, inner_bytes, mut inner_rejected) = inner?;
            rejected.append(&mut inner_rejected);
            Ok((
                base_json,
                asset_count + inner_count,
                total_asset_bytes + inner_bytes,
                rejected,
            ))
        }
        ArchiveModLayout::ProjectDir { .. } => {
            let envelope = serde_json::json!({
                "__jyx3ProjectFiles": true,
                "files": project_files,
                "assetPaths": asset_paths,
            });
            let base_json = serde_json::to_string(&envelope)
                .map_err(|e| format!("序列化压缩包工程失败: {e}"))?;
            on_progress(total_file_bytes, total_file_bytes, asset_count);
            Ok((base_json, asset_count, total_asset_bytes, rejected))
        }
    }
}

#[tauri::command]
pub async fn pick_import_mod_file(
    app: AppHandle,
    registry: State<'_, ImportSourceRegistry>,
) -> Result<Option<String>, String> {
    let hwnd = main_window_hwnd(&app);
    let picked = run_on_sta_thread(move || {
        native_open_file_dialog(
            hwnd,
            "选择要导入的 MOD / 压缩包文件",
            &[
                (
                    "JYX3 MOD / Archive (*.jyx3mod.json;*.json;*.zip;*.7z)",
                    "*.jyx3mod.json;*.json;*.zip;*.7z",
                ),
                ("MOD Archive (*.zip;*.7z)", "*.zip;*.7z"),
                ("JYX3 MOD (*.jyx3mod.json;*.json)", "*.jyx3mod.json;*.json"),
                ("All Files (*.*)", "*.*"),
            ],
        )
    })
    .await?;
    let Some(raw_path) = picked else {
        return Ok(None);
    };
    let resolved = path_guard::resolve_target(&raw_path)?;
    if !resolved.is_file() {
        return Err("所选文件不存在".to_string());
    }
    let clean = path_guard::display_path(&resolved);
    registry.allow(resolved);
    Ok(Some(clean))
}

#[tauri::command]
pub async fn import_portable_mod_file(
    app: AppHandle,
    registry: State<'_, ImportSourceRegistry>,
    file_path: String,
) -> Result<ImportPortableModResponse, String> {
    let resolved = path_guard::resolve_target(&file_path)?;
    if !registry.take(&resolved) {
        return Err("导入文件路径未经打开对话框授权".to_string());
    }
    let staging_id = format!(
        "imp_{}_{}",
        std::process::id(),
        NEXT_IMPORT_STAGING_ID.fetch_add(1, Ordering::Relaxed)
    );
    let staging_root = crate::mod_assets_root(&app)?.join(format!("{IMPORT_STAGING_PREFIX}{staging_id}"));
    let staging_for_task = staging_root.clone();
    let app_for_emit = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let emit_progress = |bytes_read: u64, total_bytes: u64, asset_count: usize| {
            let _ = app_for_emit.emit(
                "mod-import-progress",
                ImportProgressPayload {
                    bytes_read,
                    total_bytes,
                    asset_count,
                },
            );
        };
        if let Some(kind) = detect_archive_kind(&resolved)? {
            stream_import_archive_mod_impl(&resolved, kind, &staging_for_task, emit_progress)
        } else {
            stream_import_portable_mod_impl(&resolved, &staging_for_task, emit_progress)
        }
    })
    .await
    .map_err(|e| format!("流式导入任务异常: {e}"))?;

    match result {
        Ok((base_json, asset_count, total_bytes, rejected)) => Ok(ImportPortableModResponse {
            base_json,
            staging_id,
            asset_count,
            total_bytes,
            rejected,
        }),
        Err(err) => {
            if staging_root.exists() {
                let _ = fs::remove_dir_all(&staging_root);
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn commit_imported_mod_assets(
    app: AppHandle,
    staging_id: String,
    mod_id: String,
    target_project_path: Option<String>,
) -> Result<usize, String> {
    if !is_safe_staging_id(&staging_id) {
        return Err("非法暂存标识".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let staging_root =
            crate::mod_assets_root(&app)?.join(format!("{IMPORT_STAGING_PREFIX}{staging_id}"));
        let staging_assets = staging_root.join("assets");
        if !staging_assets.is_dir() {
            if staging_root.exists() {
                let _ = fs::remove_dir_all(&staging_root);
            }
            return Ok(0);
        }

        let moved = if let Some(project_path) = target_project_path.filter(|s| !s.trim().is_empty()) {
            let guard = app.state::<PathGuard>();
            let proj_root = guard.check(&project_path, Access::Write, Purpose::WriteProject)?;
            copy_dir_recursive_merge(&staging_assets, &proj_root.join("assets"))?
        } else {
            let mod_dir = crate::mod_assets_dir_for(&app, &mod_id)?;
            let target_assets = mod_dir.join("assets");
            fs::create_dir_all(&mod_dir).map_err(|e| format!("创建 MOD 资源目录失败: {e}"))?;
            if target_assets.exists() {
                let _ = fs::remove_dir_all(&target_assets);
            }
            if fs::rename(&staging_assets, &target_assets).is_ok() {
                fn count_files(d: &Path) -> usize {
                    let Ok(rd) = fs::read_dir(d) else { return 0; };
                    rd.flatten()
                        .map(|e| {
                            let p = e.path();
                            if p.is_dir() { count_files(&p) } else if p.is_file() { 1 } else { 0 }
                        })
                        .sum()
                }
                count_files(&target_assets)
            } else {
                copy_dir_recursive_merge(&staging_assets, &target_assets)?
            }
        };

        let _ = fs::remove_dir_all(&staging_root);
        Ok(moved)
    })
    .await
    .map_err(|e| format!("提交导入资源任务异常: {e}"))?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadPortableModFromPathResponse {
    pub base_json: String,
    pub mod_id: String,
    pub asset_count: usize,
    pub total_bytes: u64,
    pub rejected: Vec<String>,
}

fn extract_mod_id_from_base_json(base_json: &str, fallback_path: &Path) -> String {
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(base_json) {
        if let Some(id) = val
            .get("meta")
            .and_then(|m| m.get("id"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return id.to_string();
        }
        if val.get("__jyx3ProjectFiles").and_then(|v| v.as_bool()) == Some(true) {
            if let Some(manifest_raw) = val
                .get("files")
                .and_then(|f| f.get("mod.manifest.json"))
                .and_then(|v| v.as_str())
            {
                if let Ok(mval) = serde_json::from_str::<serde_json::Value>(manifest_raw) {
                    if let Some(id) = mval
                        .get("meta")
                        .and_then(|m| m.get("id"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        return id.to_string();
                    }
                }
            }
        }
    }
    fallback_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .map(|s| s.strip_suffix(".jyx3mod").unwrap_or(&s).to_string())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "mod".to_string())
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveCacheMarker {
    source_path: String,
    file_size: u64,
    mtime_ms: u64,
    mod_id: String,
    asset_count: usize,
    total_bytes: u64,
    base_json: String,
}

fn file_fingerprint(path: &Path) -> (String, u64, u64) {
    let canonical = fs::canonicalize(path)
        .unwrap_or_else(|_| path.to_path_buf())
        .to_string_lossy()
        .to_string();
    let meta = fs::metadata(path).ok();
    let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let mtime_ms = meta
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    (canonical, size, mtime_ms)
}

#[tauri::command]
pub async fn load_portable_mod_from_path(
    app: AppHandle,
    file_path: String,
) -> Result<LoadPortableModFromPathResponse, String> {
    let guard = app.state::<PathGuard>();
    let resolved = guard.check(&file_path, Access::Read, Purpose::ReadProject)?;
    if !resolved.is_file() {
        return Err("指定的 MOD 文件不存在".to_string());
    }
    let staging_id = format!(
        "load_{}_{}",
        std::process::id(),
        NEXT_IMPORT_STAGING_ID.fetch_add(1, Ordering::Relaxed)
    );
    let staging_root =
        crate::mod_assets_root(&app)?.join(format!("{IMPORT_STAGING_PREFIX}{staging_id}"));
    let staging_for_task = staging_root.clone();
    let app_for_commit = app.clone();
    let resolved_for_task = resolved.clone();

    let result = tauri::async_runtime::spawn_blocking(move || -> Result<LoadPortableModFromPathResponse, String> {
        let archive_kind = detect_archive_kind(&resolved_for_task)?;
        let cache_key_hash = if archive_kind.is_some() {
            let (canon, size, mtime_ms) = file_fingerprint(&resolved_for_task);
            let mut h: u64 = 0xcbf29ce484222325;
            for b in canon.as_bytes() {
                h ^= *b as u64;
                h = h.wrapping_mul(0x100000001b3);
            }
            let cache_file = crate::mod_assets_root(&app_for_commit)?
                .join(format!(".archive-cache-{h:016x}.json"));
            if let Ok(raw) = fs::read_to_string(&cache_file) {
                if let Ok(marker) = serde_json::from_str::<ArchiveCacheMarker>(&raw) {
                    if marker.source_path == canon
                        && marker.file_size == size
                        && marker.mtime_ms == mtime_ms
                    {
                        let mod_assets_ok = marker.asset_count == 0
                            || crate::mod_assets_dir_for(&app_for_commit, &marker.mod_id)
                                .map(|d| d.join("assets").is_dir())
                                .unwrap_or(false);
                        if mod_assets_ok {
                            return Ok(LoadPortableModFromPathResponse {
                                base_json: marker.base_json,
                                mod_id: marker.mod_id,
                                asset_count: marker.asset_count,
                                total_bytes: marker.total_bytes,
                                rejected: Vec::new(),
                            });
                        }
                    }
                }
            }
            Some((cache_file, canon, size, mtime_ms))
        } else {
            None
        };

        let (base_json, asset_count, total_bytes, rejected) = if let Some(kind) = archive_kind {
            stream_import_archive_mod_impl(&resolved_for_task, kind, &staging_for_task, |_r, _t, _c| {})?
        } else {
            stream_import_portable_mod_impl(&resolved_for_task, &staging_for_task, |_r, _t, _c| {})?
        };
        let mod_id = extract_mod_id_from_base_json(&base_json, &resolved_for_task);
        let staging_assets = staging_for_task.join("assets");
        if asset_count > 0 && staging_assets.is_dir() {
            let mod_dir = crate::mod_assets_dir_for(&app_for_commit, &mod_id)?;
            let target_assets = mod_dir.join("assets");
            fs::create_dir_all(&mod_dir).map_err(|e| format!("创建 MOD 资源目录失败: {e}"))?;
            if target_assets.exists() {
                let _ = fs::remove_dir_all(&target_assets);
            }
            if fs::rename(&staging_assets, &target_assets).is_err() {
                copy_dir_recursive_merge(&staging_assets, &target_assets)?;
            }
        }
        let _ = fs::remove_dir_all(&staging_for_task);
        if let Some((cache_file, source_path, file_size, mtime_ms)) = cache_key_hash {
            if let Some(parent) = cache_file.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let marker = ArchiveCacheMarker {
                source_path,
                file_size,
                mtime_ms,
                mod_id: mod_id.clone(),
                asset_count,
                total_bytes,
                base_json: base_json.clone(),
            };
            if let Ok(json_str) = serde_json::to_string(&marker) {
                let _ = fs::write(&cache_file, json_str);
            }
        }
        Ok(LoadPortableModFromPathResponse {
            base_json,
            mod_id,
            asset_count,
            total_bytes,
            rejected,
        })
    })
    .await
    .map_err(|e| format!("流式加载任务异常: {e}"))?;

    if result.is_err() && staging_root.exists() {
        let _ = fs::remove_dir_all(&staging_root);
    }
    result
}

#[tauri::command]
pub async fn discard_imported_mod_assets(
    app: AppHandle,
    staging_id: String,
) -> Result<(), String> {
    if !is_safe_staging_id(&staging_id) {
        return Ok(());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let staging_root =
            crate::mod_assets_root(&app)?.join(format!("{IMPORT_STAGING_PREFIX}{staging_id}"));
        if staging_root.exists() {
            let _ = fs::remove_dir_all(&staging_root);
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("清理导入暂存任务异常: {e}"))?
}

fn sanitize_dialog_file_name(default_name: &str) -> String {
    let clean_name = default_name
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'))
        .collect::<String>();
    if clean_name.trim().is_empty() {
        "jyx3-mod.jyx3mod.json".to_string()
    } else {
        clean_name
    }
}

#[tauri::command]
pub async fn pick_project_directory(
    app: AppHandle,
    title: Option<String>,
) -> Result<Option<String>, String> {
    let hwnd = main_window_hwnd(&app);
    let dialog_title = title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "选择本地 MOD 工程文件夹".to_string());
    let picked = run_on_sta_thread(move || native_pick_folder_dialog(hwnd, &dialog_title)).await?;
    let Some(raw_path) = picked else {
        return Ok(None);
    };
    let resolved = app.state::<PathGuard>().authorize_user_picked_dir(&raw_path)?;
    Ok(Some(path_guard::display_path(&resolved)))
}

#[tauri::command]
pub async fn pick_workshop_upload_file(
    app: AppHandle,
    title: Option<String>,
) -> Result<Option<String>, String> {
    let hwnd = main_window_hwnd(&app);
    let dialog_title = title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "选择要上传到创意工坊的 JSON / ZIP 文件".to_string());
    let picked = run_on_sta_thread(move || {
        native_open_file_dialog(
            hwnd,
            &dialog_title,
            &[
                (
                    "JYX3 MOD / ZIP (*.jyx3mod.json;*.json;*.zip)",
                    "*.jyx3mod.json;*.json;*.zip",
                ),
                ("JYX3 MOD (*.jyx3mod.json;*.json)", "*.jyx3mod.json;*.json"),
                ("ZIP Archive (*.zip)", "*.zip"),
                ("All Files (*.*)", "*.*"),
            ],
        )
    })
    .await?;
    let Some(raw_path) = picked else {
        return Ok(None);
    };
    let resolved = path_guard::resolve_target(&raw_path)?;
    if !resolved.is_file() {
        return Err("所选文件不存在".to_string());
    }
    if let Some(parent) = resolved.parent() {
        let _ = app
            .state::<PathGuard>()
            .authorize_user_picked_dir(&path_guard::display_path(parent));
    }
    Ok(Some(path_guard::display_path(&resolved)))
}

#[tauri::command]
pub async fn pick_export_file_path(
    app: AppHandle,
    registry: State<'_, ExportTargetRegistry>,
    default_name: String,
) -> Result<Option<String>, String> {
    let safe_name = sanitize_dialog_file_name(&default_name);
    let hwnd = main_window_hwnd(&app);
    let (filters, def_ext, force_jyx3mod) = filter_for_export_name(&safe_name);
    let picked = run_on_sta_thread(move || {
        native_save_dialog(
            hwnd,
            &safe_name,
            "选择 MOD 导出保存路径",
            &filters,
            def_ext,
            force_jyx3mod,
        )
    })
    .await?;
    let Some(raw_path) = picked else {
        return Ok(None);
    };
    let resolved = path_guard::resolve_target(&raw_path)?;
    let clean = path_guard::display_path(&resolved);
    registry.allow(resolved);
    Ok(Some(clean))
}

pub(crate) async fn pick_folder_path(
    app: &AppHandle,
    title: &str,
) -> Result<Option<String>, String> {
    let hwnd = main_window_hwnd(app);
    let t = title.to_string();
    run_on_sta_thread(move || native_pick_folder_dialog(hwnd, &t)).await
}

pub(crate) async fn pick_zip_file_path(
    app: &AppHandle,
    title: &str,
) -> Result<Option<String>, String> {
    let hwnd = main_window_hwnd(app);
    let t = title.to_string();
    run_on_sta_thread(move || {
        native_open_file_dialog(
            hwnd,
            &t,
            &[
                ("ZIP Archive (*.zip)", "*.zip"),
                ("All Files (*.*)", "*.*"),
            ],
        )
    })
    .await
}

#[tauri::command]
pub async fn save_exported_file(
    app: AppHandle,
    default_name: String,
    data: Vec<u8>,
) -> Result<Option<String>, String> {
    let safe_name = sanitize_dialog_file_name(&default_name);
    let hwnd = main_window_hwnd(&app);
    let (filters, def_ext, force_jyx3mod) = filter_for_export_name(&safe_name);
    let picked = run_on_sta_thread(move || {
        native_save_dialog(
            hwnd,
            &safe_name,
            "选择导出文件保存路径",
            &filters,
            def_ext,
            force_jyx3mod,
        )
    })
    .await?;
    let Some(raw_path) = picked else {
        return Ok(None);
    };
    let resolved = path_guard::resolve_target(&raw_path)?;
    let out_display = path_guard::display_path(&resolved);
    tauri::async_runtime::spawn_blocking(move || {
        save_exported_file_impl(&resolved, &data)?;
        Ok(Some(out_display))
    })
    .await
    .map_err(|e| format!("保存导出文件任务异常: {e}"))?
}

fn export_session_begin_impl(
    sessions: &StreamingExportSessions,
    output_path: PathBuf,
    base_json: &str,
) -> Result<String, String> {
    let prefix = strip_closing_brace(base_json)?;
    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建目标目录: {e}"))?;
    }
    let tmp_path = temp_path_for(&output_path);
    let file = File::create(&tmp_path).map_err(|e| format!("无法创建导出文件: {e}"))?;
    let mut writer = BufWriter::with_capacity(WRITER_CAPACITY, file);
    if let Err(e) = writer.write_all(prefix.as_bytes()) {
        drop(writer);
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("写入失败: {e}"));
    }
    let id = format!(
        "exp_{}_{}",
        std::process::id(),
        sessions.next_id.fetch_add(1, Ordering::Relaxed)
    );
    let session = StreamingExportSession {
        writer,
        tmp_path,
        output_path,
        bundled_count: 0,
        total_bytes: 0,
        raw_buf: Vec::new(),
        b64_buf: Vec::with_capacity((CHUNK_RAW_BYTES / 3) * 4),
    };
    sessions
        .sessions
        .lock()
        .map_err(|_| "导出会话锁异常".to_string())?
        .insert(id.clone(), session);
    Ok(id)
}

fn export_session_append_impl(
    sessions: &StreamingExportSessions,
    session_id: &str,
    rel_path: &str,
    mime_type: Option<&str>,
    bytes: &[u8],
) -> Result<(), String> {
    let rel = normalize_asset_rel(rel_path)
        .ok_or_else(|| format!("非法资源路径: {rel_path}"))?;
    let mime = mime_type
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.contains(';') && !s.contains('"') && !s.contains(','))
        .unwrap_or_else(|| guess_mime(&rel));
    let mut guard = sessions
        .sessions
        .lock()
        .map_err(|_| "导出会话锁异常".to_string())?;
    let session = guard
        .get_mut(session_id)
        .ok_or_else(|| format!("导出会话不存在: {session_id}"))?;
    let _ = &session.raw_buf;
    write_base64_asset_entry(
        &mut session.writer,
        &mut session.bundled_count,
        &mut session.total_bytes,
        &rel,
        mime,
        bytes,
        &mut session.b64_buf,
    )
}

fn export_session_finish_impl(
    sessions: &StreamingExportSessions,
    session_id: &str,
    missing: Vec<String>,
) -> Result<ExportPortableModResponse, String> {
    let mut session = sessions
        .sessions
        .lock()
        .map_err(|_| "导出会话锁异常".to_string())?
        .remove(session_id)
        .ok_or_else(|| format!("导出会话不存在: {session_id}"))?;
    let trailer = if session.bundled_count > 0 {
        &b"\n  }\n}\n"[..]
    } else {
        &b"\n}\n"[..]
    };
    if let Err(e) = session
        .writer
        .write_all(trailer)
        .and_then(|_| session.writer.flush())
    {
        drop(session.writer);
        let _ = fs::remove_file(&session.tmp_path);
        return Err(format!("写入导出结尾失败: {e}"));
    }
    drop(session.writer);
    let _ = rename_temp_to_output(&session.tmp_path, &session.output_path)?;
    Ok(ExportPortableModResponse {
        output_path: path_guard::display_path(&session.output_path),
        bundled_count: session.bundled_count,
        total_bytes: session.total_bytes,
        missing,
    })
}

fn export_session_abort_impl(sessions: &StreamingExportSessions, session_id: &str) {
    if let Ok(mut guard) = sessions.sessions.lock() {
        if let Some(session) = guard.remove(session_id) {
            drop(session.writer);
            let _ = fs::remove_file(&session.tmp_path);
        }
    }
}

#[tauri::command]
pub async fn export_portable_mod_begin(
    app: AppHandle,
    registry: State<'_, ExportTargetRegistry>,
    output_path: String,
    base_json: String,
) -> Result<String, String> {
    let out_resolved = path_guard::resolve_target(&output_path)?;
    if !registry.take(&out_resolved) {
        return Err("导出目标路径未经保存对话框授权".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<StreamingExportSessions>();
        export_session_begin_impl(&sessions, out_resolved, &base_json)
    })
    .await
    .map_err(|e| format!("初始化流式导出失败: {e}"))?
}

#[tauri::command]
pub async fn export_portable_mod_append_asset(
    app: AppHandle,
    session_id: String,
    rel_path: String,
    mime_type: Option<String>,
    bytes: Vec<u8>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<StreamingExportSessions>();
        export_session_append_impl(
            &sessions,
            &session_id,
            &rel_path,
            mime_type.as_deref(),
            &bytes,
        )
    })
    .await
    .map_err(|e| format!("追加导出资源失败: {e}"))?
}

#[tauri::command]
pub async fn export_portable_mod_finish(
    app: AppHandle,
    session_id: String,
    missing: Vec<String>,
) -> Result<ExportPortableModResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<StreamingExportSessions>();
        export_session_finish_impl(&sessions, &session_id, missing)
    })
    .await
    .map_err(|e| format!("完成流式导出失败: {e}"))?
}

#[tauri::command]
pub async fn export_portable_mod_abort(
    app: AppHandle,
    session_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<StreamingExportSessions>();
        export_session_abort_impl(&sessions, &session_id);
        Ok(())
    })
    .await
    .map_err(|e| format!("取消流式导出失败: {e}"))?
}

#[tauri::command]
pub async fn export_portable_mod_file(
    app: AppHandle,
    guard: State<'_, PathGuard>,
    registry: State<'_, ExportTargetRegistry>,
    req: ExportPortableModRequest,
) -> Result<ExportPortableModResponse, String> {
    let out_resolved = path_guard::resolve_target(&req.output_path)?;
    if !registry.take(&out_resolved) {
        return Err("导出目标路径未经保存对话框授权".to_string());
    }
    let project_root = match req.project_path.as_deref() {
        Some(p) if !p.trim().is_empty() => {
            guard.check(p, Access::Read, Purpose::ReadProject)?;
            Some(PathBuf::from(p))
        }
        _ => None,
    };
    let base_json = req.base_json;
    let asset_paths = req.asset_paths;
    let inline_fallback_assets = req.inline_fallback_assets;

    tauri::async_runtime::spawn_blocking(move || {
        stream_export_impl(
            project_root.as_deref(),
            &out_resolved,
            &base_json,
            &asset_paths,
            &inline_fallback_assets,
            |done, total| {
                let _ = app.emit("mod-export-progress", ExportProgressPayload { done, total });
            },
        )
    })
    .await
    .map_err(|e| format!("流式导出任务异常: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_chunk_matches_known_vectors() {
        let mut out = Vec::new();
        for (raw, expected) in [
            (&b""[..], ""),
            (b"f", "Zg=="),
            (b"fo", "Zm8="),
            (b"foo", "Zm9v"),
            (b"foobar", "Zm9vYmFy"),
        ] {
            encode_base64_chunk(raw, &mut out);
            assert_eq!(std::str::from_utf8(&out).unwrap(), expected);
        }
    }

    #[test]
    fn stream_export_produces_valid_json_with_gltf_deps_and_missing() {
        let tmp = std::env::temp_dir().join(format!("jyx3_stream_exp_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("assets/models")).unwrap();
        let bin_bytes: Vec<u8> = (0..100_000u32).map(|i| (i % 251) as u8).collect();
        fs::write(tmp.join("assets/models/mesh.bin"), &bin_bytes).unwrap();
        let gltf = r#"{"buffers":[{"uri":"mesh.bin"}]}"#;
        fs::write(tmp.join("assets/models/scene.gltf"), gltf).unwrap();

        let out_file = tmp.join("out.jyx3mod.json");
        let base = r#"{"schemaVersion":"1.0.0","meta":{"id":"t","name":"Test"}}"#;
        let res = stream_export_impl(
            Some(&tmp),
            &out_file,
            base,
            &[
                "assets/models/scene.gltf".to_string(),
                "assets/missing.png".to_string(),
            ],
            &HashMap::new(),
            |_, _| {},
        )
        .unwrap();

        assert_eq!(res.bundled_count, 2);
        assert_eq!(res.missing, vec!["assets/missing.png"]);
        let text = fs::read_to_string(&out_file).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["meta"]["id"], "t");
        assert!(parsed["bundledAssets"]["assets/models/scene.gltf"]
            .as_str()
            .unwrap()
            .starts_with("data:model/gltf+json;base64,"));
        assert!(parsed["bundledAssets"]["assets/models/mesh.bin"]
            .as_str()
            .unwrap()
            .starts_with("data:application/octet-stream;base64,"));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn save_exported_file_writes_and_verifies_exact_bytes() {
        let tmp = std::env::temp_dir().join(format!("jyx3_save_exp_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let out = tmp.join("tables.csv");
        let payload = b"id,name\n1,test\n";
        let len = save_exported_file_impl(&out, payload).unwrap();
        assert_eq!(len, payload.len() as u64);
        assert_eq!(fs::read(&out).unwrap(), payload);
        assert!(!temp_path_for(&out).exists());
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn filter_for_save_bundle_uses_jyx3save_extension_without_forcing_jyx3mod() {
        let (filters, def_ext, force_jyx3mod) =
            filter_for_export_name("sample-saves.jyx3save.json");
        assert_eq!(def_ext, "json");
        assert!(!force_jyx3mod);
        assert_eq!(filters[0].1, "*.jyx3save.json");
    }

    #[test]
    fn streaming_export_session_writes_valid_json_and_abort_cleans_tmp() {
        let tmp = std::env::temp_dir().join(format!("jyx3_sess_exp_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let sessions = StreamingExportSessions::default();

        let out = tmp.join("stream.jyx3mod.json");
        let sid = export_session_begin_impl(
            &sessions,
            out.clone(),
            r#"{"schemaVersion":"1.0.0","meta":{"id":"s","name":"Stream"}}"#,
        )
        .unwrap();
        export_session_append_impl(
            &sessions,
            &sid,
            "assets/ui/a.png",
            Some("image/png"),
            b"PNGDATA",
        )
        .unwrap();
        let resp = export_session_finish_impl(&sessions, &sid, vec!["assets/miss.png".into()]).unwrap();
        assert_eq!(resp.bundled_count, 1);
        assert_eq!(resp.total_bytes, 7);
        assert_eq!(resp.missing, vec!["assets/miss.png"]);
        let parsed: serde_json::Value = serde_json::from_str(&fs::read_to_string(&out).unwrap()).unwrap();
        assert_eq!(parsed["meta"]["id"], "s");
        assert!(parsed["bundledAssets"]["assets/ui/a.png"]
            .as_str()
            .unwrap()
            .starts_with("data:image/png;base64,"));

        let aborted = tmp.join("aborted.jyx3mod.json");
        let sid2 = export_session_begin_impl(&sessions, aborted.clone(), r#"{"a":1}"#).unwrap();
        assert!(temp_path_for(&aborted).exists());
        export_session_abort_impl(&sessions, &sid2);
        assert!(!temp_path_for(&aborted).exists());
        assert!(!aborted.exists());
        let _ = fs::remove_dir_all(&tmp);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_com_guid_and_vtable_constants_valid() {
        assert_eq!(
            CLSID_FILE_OPEN_DIALOG_GUID,
            [0x9C, 0x5A, 0x1C, 0xDC, 0x8A, 0xE8, 0xDE, 0x4D, 0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7]
        );
        assert_eq!(
            IID_I_FILE_OPEN_DIALOG_GUID,
            [0x88, 0x72, 0x7C, 0xD5, 0xAD, 0xD4, 0x68, 0x47, 0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60]
        );
    }

    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    #[test]
    fn windows_openfilenamew_size_matches_abi() {
        #[repr(C)]
        struct Check {
            a: u32, b: *mut std::ffi::c_void, c: *mut std::ffi::c_void, d: *const u16,
            e: *mut u16, f: u32, g: u32, h: *mut u16, i: u32, j: *mut u16, k: u32,
            l: *const u16, m: *const u16, n: u32, o: u16, p: u16, q: *const u16,
            r: isize, s: *mut std::ffi::c_void, t: *const u16, u: *mut std::ffi::c_void,
            v: u32, w: u32,
        }
        assert_eq!(std::mem::size_of::<Check>(), 152);
    }

    #[test]
    #[ignore = "writes a ~500 MB temporary export of local jy_ry-v2; run explicitly with --ignored"]
    fn stream_export_streams_real_shijiu_if_present() {
        let shijiu = Path::new(r"D:\jynew\jyx3\local-mods\jy_ry-v2");
        if !shijiu.join("assets").is_dir() {
            return;
        }
        let mut assets = Vec::new();
        fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
            if let Ok(rd) = fs::read_dir(dir) {
                for ent in rd.flatten() {
                    let p = ent.path();
                    if p.is_dir() {
                        walk(root, &p, out);
                    } else if let Ok(rel) = p.strip_prefix(root) {
                        out.push(rel.to_string_lossy().replace('\\', "/"));
                    }
                }
            }
        }
        walk(shijiu, &shijiu.join("assets"), &mut assets);
        let out_file = std::env::temp_dir().join(format!("jyx3_shijiu_stream_{}.jyx3mod.json", std::process::id()));
        let res = stream_export_impl(
            Some(shijiu),
            &out_file,
            r#"{"schemaVersion":"1.0.0","meta":{"id":"jy_ry-v2","name":"诗酒芳华录"}}"#,
            &assets,
            &HashMap::new(),
            |_, _| {},
        )
        .unwrap();
        let file_len = fs::metadata(&out_file).unwrap().len();
        assert_eq!(res.bundled_count, assets.len());
        assert!(res.missing.is_empty());
        assert!(file_len > 400_000_000);
        // Verify JSON head & tail are intact without loading the whole file into memory.
        let mut f = File::open(&out_file).unwrap();
        let mut head = [0u8; 64];
        f.read_exact(&mut head).unwrap();
        assert!(String::from_utf8_lossy(&head).starts_with(r#"{"schemaVersion":"1.0.0""#));
        use std::io::{Seek, SeekFrom};
        f.seek(SeekFrom::End(-16)).unwrap();
        let mut tail = Vec::new();
        f.read_to_end(&mut tail).unwrap();
        assert!(String::from_utf8_lossy(&tail).trim_end().ends_with("}"));
        println!(
            "Shijiu stream export OK: {} assets, {} bytes raw, {} bytes output JSON",
            res.bundled_count, res.total_bytes, file_len
        );
        let _ = fs::remove_file(&out_file);
    }

    #[test]
    fn stream_import_round_trips_exported_assets_and_rejects_traversal() {
        let tmp = std::env::temp_dir().join(format!("jyx3_stream_imp_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let src = tmp.join("src");
        let staging = tmp.join("staging");
        fs::create_dir_all(src.join("assets/audio")).unwrap();
        fs::create_dir_all(src.join("assets/models")).unwrap();
        let wav_bytes: Vec<u8> = (0..150_000u32).map(|i| ((i * 37) % 256) as u8).collect();
        let bin_bytes: Vec<u8> = b"hello-mod-world!".to_vec();
        fs::write(src.join("assets/audio/gacha.wav"), &wav_bytes).unwrap();
        fs::write(src.join("assets/models/test.bin"), &bin_bytes).unwrap();

        let exported = tmp.join("pkg.jyx3mod.json");
        let base = r#"{"format":"jyx3-protected-mod/v1","protected":true,"meta":{"id":"demo","name":"示例"},"payload":"ABCDEF","nested":{"arr":[1,2,3],"s":"a\"b"}}"#;
        stream_export_impl(
            Some(&src),
            &exported,
            base,
            &[
                "assets/audio/gacha.wav".to_string(),
                "assets/models/test.bin".to_string(),
            ],
            &HashMap::new(),
            |_, _| {},
        )
        .unwrap();

        // Inject an unsafe entry and a malformed data URL to verify rejection handling.
        let mut raw = fs::read_to_string(&exported).unwrap();
        let idx = raw.rfind("\n  }").unwrap();
        raw.insert_str(
            idx,
            ",\n    \"assets/../evil.txt\": \"data:text/plain;base64,ZXZpbA==\",\n    \"assets/audio/bad.wav\": \"not-a-data-url\"",
        );
        fs::write(&exported, format!("\u{feff}{raw}")).unwrap();

        let (base_json, count, total_bytes, rejected) =
            stream_import_portable_mod_impl(&exported, &staging, |_, _, _| {}).unwrap();
        assert_eq!(count, 2);
        assert_eq!(total_bytes, (wav_bytes.len() + bin_bytes.len()) as u64);
        assert_eq!(rejected, vec!["assets/../evil.txt", "assets/audio/bad.wav"]);
        let parsed: serde_json::Value = serde_json::from_str(&base_json).unwrap();
        assert_eq!(parsed["format"], "jyx3-protected-mod/v1");
        assert_eq!(parsed["protected"], true);
        assert_eq!(parsed["meta"]["name"], "示例");
        assert_eq!(parsed["nested"]["s"], r#"a"b"#);
        assert!(parsed.get("bundledAssets").is_none());
        assert_eq!(fs::read(staging.join("assets/audio/gacha.wav")).unwrap(), wav_bytes);
        assert_eq!(fs::read(staging.join("assets/models/test.bin")).unwrap(), bin_bytes);
        assert!(!staging.join("evil.txt").exists());
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn stream_import_handles_array_json_and_null_bundled_assets() {
        let tmp = std::env::temp_dir().join(format!("jyx3_stream_imp_edge_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let arr_file = tmp.join("sources.json");
        fs::write(&arr_file, r#"[{"id":"s1","name":"Source 1"}]"#).unwrap();
        let (base_arr, cnt_arr, _, _) =
            stream_import_portable_mod_impl(&arr_file, &tmp.join("st1"), |_, _, _| {}).unwrap();
        assert_eq!(cnt_arr, 0);
        let parsed_arr: serde_json::Value = serde_json::from_str(&base_arr).unwrap();
        assert_eq!(parsed_arr[0]["id"], "s1");

        let null_file = tmp.join("null_bundle.jyx3mod.json");
        fs::write(&null_file, r#"{"meta":{"id":"m"},"bundledAssets":null,"ok":true}"#).unwrap();
        let (base_null, cnt_null, _, rej_null) =
            stream_import_portable_mod_impl(&null_file, &tmp.join("st2"), |_, _, _| {}).unwrap();
        assert_eq!(cnt_null, 0);
        assert!(rej_null.is_empty());
        let parsed_null: serde_json::Value = serde_json::from_str(&base_null).unwrap();
        assert_eq!(parsed_null["meta"]["id"], "m");
        assert_eq!(parsed_null["ok"], true);
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn stream_export_auto_bundles_glb_sidecars_and_skips_missing_optional() {
        let root = std::env::temp_dir().join(format!("jyx3-sidecar-export-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let proj = root.join("proj");
        fs::create_dir_all(proj.join("assets/scenes")).unwrap();
        fs::create_dir_all(proj.join("assets/terrain")).unwrap();
        fs::write(proj.join("assets/scenes/island.glb"), b"GLB_DATA").unwrap();
        fs::write(
            proj.join("assets/scenes/island.meta.json"),
            br#"{"terrainSplat":{"splatUrls":["assets/terrain/s0.png"],"layers":[{"url":"assets/terrain/l0.jpg"}]},"skybox":{"px":"assets/terrain/px.jpg"}}"#,
        )
        .unwrap();
        fs::write(proj.join("assets/terrain/s0.png"), b"PNG0").unwrap();
        fs::write(proj.join("assets/terrain/l0.jpg"), b"JPG0").unwrap();
        // Deliberately omit island.terrain-v1.bin and px.jpg (optional!)

        let out_path = root.join("out.jyx3mod.json");
        let resp = stream_export_impl(
            Some(&proj),
            &out_path,
            "{\"meta\":{\"id\":\"demo\"}}",
            &["assets/scenes/island.glb".to_string()],
            &HashMap::new(),
            |_, _| {},
        )
        .unwrap();
        assert_eq!(resp.bundled_count, 4);
        assert!(resp.missing.is_empty(), "missing: {:?}", resp.missing);
        let raw = fs::read_to_string(&out_path).unwrap();
        let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
        let bundled = parsed["bundledAssets"].as_object().unwrap();
        assert!(bundled.contains_key("assets/scenes/island.glb"));
        assert!(bundled.contains_key("assets/scenes/island.meta.json"));
        assert!(bundled.contains_key("assets/terrain/s0.png"));
        assert!(bundled.contains_key("assets/terrain/l0.jpg"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    #[ignore = "exports and stream-imports real local xiaoxiami-chuang-jianghu (~530 MB JSON)"]
    fn stream_export_and_import_real_xiaoxiami_if_present() {
        let xxm = Path::new(r"D:\jynew\jyx3\local-mods\xiaoxiami-chuang-jianghu");
        if !xxm.join("assets").is_dir() {
            return;
        }
        let mut assets = Vec::new();
        fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
            if let Ok(rd) = fs::read_dir(dir) {
                for ent in rd.flatten() {
                    let p = ent.path();
                    if p.is_dir() {
                        walk(root, &p, out);
                    } else if let Ok(rel) = p.strip_prefix(root) {
                        out.push(rel.to_string_lossy().replace('\\', "/"));
                    }
                }
            }
        }
        walk(xxm, &xxm.join("assets"), &mut assets);
        let tmp = std::env::temp_dir().join(format!("jyx3_xxm_rt_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let out_file = tmp.join("xxm.jyx3mod.json");
        let exp = stream_export_impl(
            Some(xxm),
            &out_file,
            r#"{"format":"jyx3-protected-mod/v1","schemaVersion":"1.0.0","protected":true,"meta":{"id":"xiaoxiami-chuang-jianghu","name":"小虾米闯江湖"},"payload":"TEST_PAYLOAD"}"#,
            &assets,
            &HashMap::new(),
            |_, _| {},
        )
        .unwrap();
        let file_len = fs::metadata(&out_file).unwrap().len();
        assert_eq!(exp.bundled_count, assets.len());
        assert!(exp.missing.is_empty());

        let staging = tmp.join("staging");
        let (base_json, imp_count, imp_bytes, rejected) =
            stream_import_portable_mod_impl(&out_file, &staging, |_, _, _| {}).unwrap();
        assert_eq!(imp_count, exp.bundled_count);
        assert_eq!(imp_bytes, exp.total_bytes);
        assert!(rejected.is_empty());
        let parsed: serde_json::Value = serde_json::from_str(&base_json).unwrap();
        assert_eq!(parsed["meta"]["id"], "xiaoxiami-chuang-jianghu");
        assert!(parsed.get("bundledAssets").is_none());
        println!(
            "Xiaoxiami stream round-trip OK: {} assets, {} raw bytes, {} JSON bytes",
            imp_count, imp_bytes, file_len
        );
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn normalizes_uppercase_assets_and_manifest_in_zip_archive() {
        use std::io::Write;
        let tmp = std::env::temp_dir().join(format!(
            "jyx3_zip_case_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&tmp).unwrap();
        let zip_path = tmp.join("case_mod.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("MyMod/Mod.Manifest.json", opts).unwrap();
            zw.write_all(
                r#"{"meta":{"id":"case_mod_1","name":"大小写测试","version":"1.0.0","author":"Tester"}}"#
                    .as_bytes(),
            )
            .unwrap();
            zw.start_file("MyMod/Assets/portraits/hero.png", opts).unwrap();
            zw.write_all(b"PNGDATA").unwrap();
            zw.finish().unwrap();
        }
        let staging = tmp.join("staging");
        let (base_json, count, _bytes, rejected) =
            stream_import_archive_mod_impl(&zip_path, "zip", &staging, |_, _, _| {}).unwrap();
        assert!(rejected.is_empty(), "rejected: {:?}", rejected);
        assert_eq!(count, 1);
        assert!(staging.join("assets").join("portraits").join("hero.png").is_file());
        let env_val: serde_json::Value = serde_json::from_str(&base_json).unwrap();
        assert!(
            env_val["files"]["mod.manifest.json"].is_string(),
            "expected lowercase mod.manifest.json key in {}",
            base_json
        );
        let _ = fs::remove_dir_all(&tmp);
    }
}
