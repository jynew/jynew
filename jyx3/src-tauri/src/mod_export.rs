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
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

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
    let tmp_path = {
        let mut s = output_path.as_os_str().to_os_string();
        s.push(".tmp");
        PathBuf::from(s)
    };

    let write_res = (|| -> Result<(usize, u64, Vec<String>), String> {
        let file = File::create(&tmp_path).map_err(|e| format!("无法创建导出文件: {e}"))?;
        let mut writer = BufWriter::with_capacity(WRITER_CAPACITY, file);
        writer
            .write_all(prefix.as_bytes())
            .map_err(|e| format!("写入失败: {e}"))?;

        let mut queue: VecDeque<String> = VecDeque::new();
        let mut seen: HashSet<String> = HashSet::new();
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

                let is_gltf = rel.to_ascii_lowercase().ends_with(".gltf");
                let collect_gltf = is_gltf
                    && fs::metadata(&path)
                        .map(|m| m.len() <= MAX_GLTF_PARSE_BYTES)
                        .unwrap_or(false);
                if collect_gltf {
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
                    if collect_gltf {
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

                if collect_gltf {
                    for dep in parse_gltf_deps(&gltf_buf, &rel) {
                        if seen.insert(dep.clone()) {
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
            } else {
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

    if output_path.exists() {
        let _ = fs::remove_file(output_path);
    }
    fs::rename(&tmp_path, output_path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("保存最终文件失败: {e}")
    })?;

    Ok(ExportPortableModResponse {
        output_path: output_path.to_string_lossy().to_string(),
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
fn native_save_dialog(default_name: &str) -> Option<String> {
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

    let filter: Vec<u16> = "JYX3 MOD (*.jyx3mod.json)\0*.jyx3mod.json\0JSON (*.json)\0*.json\0All Files (*.*)\0*.*\0\0"
        .encode_utf16()
        .collect();
    let title: Vec<u16> = "选择 MOD 导出保存路径\0".encode_utf16().collect();
    let def_ext: Vec<u16> = "json\0".encode_utf16().collect();
    let mut file_buf = vec![0u16; 4096];
    let init_name: Vec<u16> = default_name.encode_utf16().collect();
    let copy_len = init_name.len().min(file_buf.len() - 1);
    file_buf[..copy_len].copy_from_slice(&init_name[..copy_len]);

    let mut ofn = OpenFileNameW {
        l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
        hwnd_owner: std::ptr::null_mut(),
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
        lpstr_title: title.as_ptr(),
        flags: OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
        n_file_offset: 0,
        n_file_extension: 0,
        lpstr_def_ext: def_ext.as_ptr(),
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
        Some(ensure_jyx3mod_ext(picked))
    }
}

#[cfg(target_os = "macos")]
fn native_save_dialog(default_name: &str) -> Option<String> {
    let esc = default_name.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!(
        "POSIX path of (choose file name with prompt \"选择 MOD 导出保存路径\" default name \"{esc}\")"
    );
    let out = std::process::Command::new("osascript")
        .args(["-e", &script])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let picked = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!picked.is_empty()).then(|| ensure_jyx3mod_ext(picked))
}

#[cfg(all(unix, not(target_os = "macos"), not(target_os = "android"), not(target_os = "ios")))]
fn native_save_dialog(default_name: &str) -> Option<String> {
    if let Ok(out) = std::process::Command::new("zenity")
        .args([
            "--file-selection",
            "--save",
            "--confirm-overwrite",
            "--title=选择 MOD 导出保存路径",
            &format!("--filename={default_name}"),
        ])
        .output()
    {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return (!s.is_empty()).then(|| ensure_jyx3mod_ext(s));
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
    (!s.is_empty()).then(|| ensure_jyx3mod_ext(s))
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn native_save_dialog(_default_name: &str) -> Option<String> {
    None
}

#[tauri::command]
pub async fn pick_export_file_path(
    registry: State<'_, ExportTargetRegistry>,
    default_name: String,
) -> Result<Option<String>, String> {
    let clean_name = default_name
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'))
        .collect::<String>();
    let safe_name = if clean_name.trim().is_empty() {
        "jyx3-mod.jyx3mod.json".to_string()
    } else {
        clean_name
    };
    let picked = tauri::async_runtime::spawn_blocking(move || native_save_dialog(&safe_name))
        .await
        .map_err(|e| format!("保存对话框异常: {e}"))?;
    let Some(raw_path) = picked else {
        return Ok(None);
    };
    let resolved = path_guard::resolve_target(&raw_path)?;
    registry.allow(resolved);
    Ok(Some(raw_path))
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
}
