//! Desktop display mode: fullscreen, borderless window or windowed with a chosen size.
//!
//! The choice is stored in `app_data_dir()/display-settings.json` and re-applied when the
//! app starts, before the page has loaded, so the window opens in the mode the player left
//! it in. Mobile builds have no window to change: the commands report `supported: false`.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
#[cfg(desktop)]
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use tauri::{AppHandle, Manager, Runtime};

const SETTINGS_FILE: &str = "display-settings.json";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DisplayMode {
    /// OS fullscreen of the current monitor.
    Fullscreen,
    /// Undecorated window covering the whole monitor (alt-tab friendly).
    Borderless,
    /// Normal decorated window.
    #[default]
    Windowed,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplaySettings {
    #[serde(default)]
    pub mode: DisplayMode,
    /// Physical inner width of the windowed mode; `None` keeps the default window size.
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayState {
    supported: bool,
    settings: DisplaySettings,
    /// Window sizes (physical pixels) that fit the current monitor, largest last.
    resolutions: Vec<[u32; 2]>,
    /// Current monitor size in physical pixels.
    monitor: Option<[u32; 2]>,
}

const COMMON_RESOLUTIONS: &[[u32; 2]] = &[
    [1280, 720],
    [1280, 800],
    [1366, 768],
    [1440, 900],
    [1600, 900],
    [1680, 1050],
    [1920, 1080],
    [1920, 1200],
    [2560, 1440],
    [2560, 1600],
    [3200, 1800],
    [3840, 2160],
];

/// Smallest logical size the game UI lays out in (matches `minWidth` / `minHeight` in
/// `tauri.conf.json`).
const MIN_LOGICAL: [f64; 2] = [960.0, 640.0];

/// Sizes that fit inside the monitor (leaving room for window borders and title bar) and stay
/// above the window's minimum logical size at the monitor's scale factor.
pub fn fitting_resolutions(monitor: [u32; 2], scale: f64) -> Vec<[u32; 2]> {
    let scale = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    let max_w = monitor[0].saturating_sub(16);
    let max_h = monitor[1].saturating_sub(48);
    COMMON_RESOLUTIONS
        .iter()
        .copied()
        .filter(|[w, h]| *w <= max_w && *h <= max_h)
        .filter(|[w, h]| *w as f64 / scale >= MIN_LOGICAL[0] && *h as f64 / scale >= MIN_LOGICAL[1])
        .collect()
}

/// Keeps only a size pair that is complete and plausible.
pub fn sanitize(settings: DisplaySettings) -> DisplaySettings {
    let size = match (settings.width, settings.height) {
        (Some(w), Some(h)) if (640..=16384).contains(&w) && (480..=16384).contains(&h) => {
            (Some(w), Some(h))
        }
        _ => (None, None),
    };
    DisplaySettings {
        mode: settings.mode,
        width: size.0,
        height: size.1,
    }
}

fn settings_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create {}: {e}", dir.display()))?;
    Ok(dir.join(SETTINGS_FILE))
}

pub fn parse_settings(raw: &str) -> Option<DisplaySettings> {
    let trimmed = raw.trim_start_matches('\u{feff}');
    serde_json::from_str::<DisplaySettings>(trimmed)
        .ok()
        .map(sanitize)
}

pub fn load<R: Runtime>(app: &AppHandle<R>) -> DisplaySettings {
    settings_path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|raw| parse_settings(&raw))
        .unwrap_or_default()
}

fn store<R: Runtime>(app: &AppHandle<R>, settings: &DisplaySettings) -> Result<(), String> {
    let path = settings_path(app)?;
    let raw = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(&path, raw).map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

#[cfg(target_os = "windows")]
fn restore_win32_cursor(hwnd: isize, force_arrow: bool) {
    use std::ffi::c_void;
    use std::ptr;

    const IDC_ARROW: *const u16 = 32512usize as *const u16;
    const WM_SETCURSOR: u32 = 0x0020;
    const WM_MOUSEMOVE: isize = 0x0200;
    const HTCLIENT: isize = 1;

    #[link(name = "user32")]
    extern "system" {
        fn ShowCursor(b_show: i32) -> i32;
        fn LoadCursorW(h_instance: *mut c_void, lp_cursor_name: *const u16) -> *mut c_void;
        fn SetCursor(h_cursor: *mut c_void) -> *mut c_void;
        fn GetCursor() -> *mut c_void;
        fn EnumChildWindows(
            hwnd_parent: isize,
            lp_enum_func: extern "system" fn(isize, isize) -> i32,
            l_param: isize,
        ) -> i32;
        fn SendNotifyMessageW(hwnd: isize, msg: u32, w_param: usize, l_param: isize) -> i32;
    }

    extern "system" fn nudge_child_cursor(child: isize, _l_param: isize) -> i32 {
        unsafe {
            let l_param = (WM_MOUSEMOVE << 16) | (HTCLIENT & 0xffff);
            let _ = SendNotifyMessageW(child, WM_SETCURSOR, child as usize, l_param);
        }
        1
    }

    unsafe {
        // Idempotently clamp the thread's Win32 cursor display counter to >= 0
        // without inflating it when the cursor is already visible.
        let mut count = ShowCursor(1);
        if count > 0 {
            ShowCursor(0);
        } else {
            let mut guard = 0;
            while count < 0 && guard < 16 {
                count = ShowCursor(1);
                guard += 1;
            }
        }
        if force_arrow || GetCursor().is_null() {
            let arrow = LoadCursorW(ptr::null_mut(), IDC_ARROW);
            if !arrow.is_null() {
                SetCursor(arrow);
            }
        }
        if hwnd != 0 {
            let l_param = (WM_MOUSEMOVE << 16) | (HTCLIENT & 0xffff);
            let _ = SendNotifyMessageW(hwnd, WM_SETCURSOR, hwnd as usize, l_param);
            EnumChildWindows(hwnd, nudge_child_cursor, 0);
        }
    }
}

#[cfg(desktop)]
pub fn ensure_cursor_visible<R: Runtime>(app: &AppHandle<R>, force_arrow: bool) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.set_cursor_grab(false);
    let _ = window.set_cursor_visible(true);
    if force_arrow {
        let _ = window.set_cursor_icon(tauri::CursorIcon::Default);
    }
    #[cfg(target_os = "windows")]
    {
        let hwnd = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
        let _ = window.run_on_main_thread(move || restore_win32_cursor(hwnd, force_arrow));
    }
}

#[cfg(desktop)]
fn schedule_delayed_cursor_recovery<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(target_os = "windows")]
    {
        let handle = app.clone();
        std::thread::spawn(move || {
            for delay_ms in [400u64, 800u64] {
                std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                ensure_cursor_visible(&handle, true);
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[cfg(desktop)]
pub fn on_page_ready<R: Runtime>(app: &AppHandle<R>) {
    let saved = load(app);
    let full = matches!(saved.mode, DisplayMode::Fullscreen | DisplayMode::Borderless);
    if full {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
        }
    }
    ensure_cursor_visible(app, true);
    if full {
        schedule_delayed_cursor_recovery(app);
    }
}

#[cfg(target_os = "windows")]
fn force_win32_repaint(hwnd: isize) {
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;
    const RDW_INVALIDATE: u32 = 0x0001;
    const RDW_ERASE: u32 = 0x0004;
    const RDW_ALLCHILDREN: u32 = 0x0080;
    const RDW_UPDATENOW: u32 = 0x0100;

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(
            hwnd: isize,
            hwnd_insert_after: isize,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        fn RedrawWindow(
            hwnd: isize,
            lprc_update: *const std::ffi::c_void,
            hrgn_update: isize,
            flags: u32,
        ) -> i32;
    }

    if hwnd == 0 {
        return;
    }
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            0,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
        let _ = RedrawWindow(
            hwnd,
            std::ptr::null(),
            0,
            RDW_INVALIDATE | RDW_ERASE | RDW_UPDATENOW | RDW_ALLCHILDREN,
        );
    }
}

#[cfg(desktop)]
static RESIZE_REPAINT_GEN: AtomicU64 = AtomicU64::new(0);
#[cfg(desktop)]
static RESIZE_WORKER_ACTIVE: AtomicBool = AtomicBool::new(false);

#[cfg(desktop)]
fn trigger_resize_refresh<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        #[cfg(target_os = "windows")]
        {
            let hwnd = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
            let _ = window.run_on_main_thread(move || force_win32_repaint(hwnd));
        }
        let _ = window.eval("window.dispatchEvent(new Event('jyx3-native-resize'));");
    }
}

/// Debounced Win32 + WebView2 repaint hook for OS window resize / DPI changes.
/// Keeps the WebGL canvas in sync when `--disable-direct-composition` is active.
#[cfg(desktop)]
pub fn on_window_resized<R: Runtime>(app: &AppHandle<R>) {
    RESIZE_REPAINT_GEN.fetch_add(1, Ordering::SeqCst);
    if RESIZE_WORKER_ACTIVE.swap(true, Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || loop {
        let seen = RESIZE_REPAINT_GEN.load(Ordering::SeqCst);
        std::thread::sleep(std::time::Duration::from_millis(55));
        if RESIZE_REPAINT_GEN.load(Ordering::SeqCst) != seen {
            continue;
        }
        trigger_resize_refresh(&handle);
        std::thread::sleep(std::time::Duration::from_millis(140));
        if RESIZE_REPAINT_GEN.load(Ordering::SeqCst) != seen {
            continue;
        }
        trigger_resize_refresh(&handle);
        RESIZE_WORKER_ACTIVE.store(false, Ordering::SeqCst);
        if RESIZE_REPAINT_GEN.load(Ordering::SeqCst) == seen {
            break;
        }
        if RESIZE_WORKER_ACTIVE.swap(true, Ordering::SeqCst) {
            break;
        }
    });
}

#[cfg(desktop)]
fn schedule_delayed_repaint<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(target_os = "windows")]
    {
        let handle = app.clone();
        std::thread::spawn(move || {
            for delay_ms in [120u64, 300u64] {
                std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                if let Some(window) = handle.get_webview_window("main") {
                    let hwnd = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
                    let _ = window.run_on_main_thread(move || force_win32_repaint(hwnd));
                }
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[cfg(desktop)]
pub fn apply<R: Runtime>(app: &AppHandle<R>, settings: &DisplaySettings) -> Result<(), String> {
    use tauri::{PhysicalPosition, PhysicalSize};
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let err = |e: tauri::Error| e.to_string();
    let cur_full = window.is_fullscreen().unwrap_or(false);
    let cur_max = window.is_maximized().unwrap_or(false);
    let cur_dec = window.is_decorated().unwrap_or(true);
    let cur_res = window.is_resizable().unwrap_or(true);
    match settings.mode {
        DisplayMode::Fullscreen => {
            if !cur_res {
                window.set_resizable(true).map_err(err)?;
            }
            if !cur_dec {
                let _ = window.set_shadow(true);
                window.set_decorations(true).map_err(err)?;
            }
            if !cur_full {
                window.set_fullscreen(true).map_err(err)?;
            }
        }
        DisplayMode::Borderless => {
            if cur_full {
                window.set_fullscreen(false).map_err(err)?;
            }
            if cur_max {
                window.unmaximize().map_err(err)?;
            }
            // Disable shadow & resizing before removing decorations so tao does not
            // apply client insets (MARKER_UNDECORATED_SHADOW) or spawn drag-resize borders.
            if cur_dec || cur_res || cur_full {
                let _ = window.set_shadow(false);
            }
            if cur_res {
                window.set_resizable(false).map_err(err)?;
            }
            if cur_dec {
                window.set_decorations(false).map_err(err)?;
            }
            if let Some(monitor) = window.current_monitor().map_err(err)? {
                let pos = monitor.position();
                let size = monitor.size();
                window
                    .set_position(PhysicalPosition::new(pos.x, pos.y))
                    .map_err(err)?;
                window
                    .set_size(PhysicalSize::new(size.width, size.height))
                    .map_err(err)?;
            } else if !cur_max {
                window.maximize().map_err(err)?;
            }
        }
        DisplayMode::Windowed => {
            if cur_full {
                window.set_fullscreen(false).map_err(err)?;
            }
            if cur_max {
                window.unmaximize().map_err(err)?;
            }
            if !cur_dec || cur_full {
                let _ = window.set_shadow(true);
            }
            if !cur_res {
                window.set_resizable(true).map_err(err)?;
            }
            if !cur_dec {
                window.set_decorations(true).map_err(err)?;
            }
            let target_size = if let (Some(mut w), Some(mut h)) = (settings.width, settings.height) {
                if let Some(monitor) = window.current_monitor().ok().flatten() {
                    let max_w = monitor.size().width.saturating_sub(16);
                    let max_h = monitor.size().height.saturating_sub(48);
                    w = w.min(max_w.max(640));
                    h = h.min(max_h.max(480));
                }
                tauri::Size::Physical(PhysicalSize::new(w, h))
            } else {
                tauri::Size::Logical(tauri::LogicalSize::new(1366.0, 840.0))
            };
            window.set_size(target_size).map_err(err)?;
            window.center().map_err(err)?;
        }
    }
    let _ = window.set_focus();
    #[cfg(target_os = "windows")]
    {
        let hwnd = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
        force_win32_repaint(hwnd);
        schedule_delayed_repaint(app);
    }
    ensure_cursor_visible(app, true);
    if matches!(settings.mode, DisplayMode::Fullscreen | DisplayMode::Borderless) {
        schedule_delayed_cursor_recovery(app);
    }
    Ok(())
}

#[cfg(mobile)]
pub fn apply<R: Runtime>(_app: &AppHandle<R>, _settings: &DisplaySettings) -> Result<(), String> {
    Err("Display modes are only available on desktop".to_string())
}

fn state<R: Runtime>(app: &AppHandle<R>) -> DisplayState {
    #[cfg(desktop)]
    {
        let monitor = app
            .get_webview_window("main")
            .and_then(|w| w.current_monitor().ok().flatten());
        let (size, scale) = monitor
            .map(|m| ([m.size().width, m.size().height], m.scale_factor()))
            .map_or((None, 1.0), |(s, f)| (Some(s), f));
        DisplayState {
            supported: true,
            settings: load(app),
            resolutions: size.map(|s| fitting_resolutions(s, scale)).unwrap_or_default(),
            monitor: size,
        }
    }
    #[cfg(mobile)]
    {
        DisplayState {
            supported: false,
            settings: load(app),
            resolutions: Vec::new(),
            monitor: None,
        }
    }
}

#[tauri::command]
pub fn get_display_settings(app: AppHandle) -> DisplayState {
    state(&app)
}

#[tauri::command]
pub fn set_display_settings(app: AppHandle, settings: DisplaySettings) -> Result<DisplayState, String> {
    let settings = sanitize(settings);
    apply(&app, &settings)?;
    store(&app, &settings)?;
    Ok(state(&app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolutions_fit_the_monitor_and_minimum_size() {
        let list = fitting_resolutions([1920, 1080], 1.0);
        assert!(list.contains(&[1600, 900]));
        assert!(!list.contains(&[1920, 1080]), "no room for the title bar");
        assert!(!list.iter().any(|[w, _]| *w > 1920));
        // At 150% scaling 1280x720 would be smaller than the 960x640 logical minimum.
        let scaled = fitting_resolutions([2560, 1440], 1.5);
        assert!(!scaled.contains(&[1280, 720]));
        assert!(scaled.contains(&[1920, 1080]));
    }

    #[test]
    fn settings_parse_and_sanitize() {
        let parsed: DisplaySettings =
            serde_json::from_str(r#"{"mode":"borderless","width":1600,"height":900}"#).unwrap();
        assert_eq!(parsed.mode, DisplayMode::Borderless);
        assert_eq!(sanitize(parsed).width, Some(1600));
        let half = sanitize(DisplaySettings { mode: DisplayMode::Windowed, width: Some(1600), height: None });
        assert_eq!((half.width, half.height), (None, None));
        let empty: DisplaySettings = serde_json::from_str("{}").unwrap();
        assert_eq!(empty.mode, DisplayMode::Windowed);
    }

    #[test]
    fn parse_settings_handles_utf8_bom_and_invalid_json() {
        let bom = parse_settings("\u{feff}{\"mode\":\"fullscreen\"}").unwrap();
        assert_eq!(bom.mode, DisplayMode::Fullscreen);
        assert_eq!(bom.width, None);
        assert_eq!(bom.height, None);
        assert!(parse_settings("not valid json").is_none());
    }
}
