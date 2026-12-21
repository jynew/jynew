//! Desktop display mode: fullscreen, borderless window or windowed with a chosen size.
//!
//! The choice is stored in `app_data_dir()/display-settings.json` and re-applied when the
//! app starts, before the page has loaded, so the window opens in the mode the player left
//! it in. Mobile builds have no window to change: the commands report `supported: false`.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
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

/// Sizes that fit inside the monitor (leaving room for the title bar) and stay above the
/// window's minimum logical size at the monitor's scale factor.
pub fn fitting_resolutions(monitor: [u32; 2], scale: f64) -> Vec<[u32; 2]> {
    let scale = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    COMMON_RESOLUTIONS
        .iter()
        .copied()
        .filter(|[w, h]| *w <= monitor[0] && *h < monitor[1])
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

pub fn load<R: Runtime>(app: &AppHandle<R>) -> DisplaySettings {
    settings_path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str::<DisplaySettings>(&raw).ok())
        .map(sanitize)
        .unwrap_or_default()
}

fn store<R: Runtime>(app: &AppHandle<R>, settings: &DisplaySettings) -> Result<(), String> {
    let path = settings_path(app)?;
    let raw = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(&path, raw).map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

#[cfg(desktop)]
pub fn apply<R: Runtime>(app: &AppHandle<R>, settings: &DisplaySettings) -> Result<(), String> {
    use tauri::{PhysicalPosition, PhysicalSize};
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    let err = |e: tauri::Error| e.to_string();
    match settings.mode {
        DisplayMode::Fullscreen => {
            window.set_decorations(true).map_err(err)?;
            window.set_fullscreen(true).map_err(err)?;
        }
        DisplayMode::Borderless => {
            window.set_fullscreen(false).map_err(err)?;
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize().map_err(err)?;
            }
            window.set_decorations(false).map_err(err)?;
            if let Some(monitor) = window.current_monitor().map_err(err)? {
                let pos = monitor.position();
                let size = monitor.size();
                window
                    .set_position(PhysicalPosition::new(pos.x, pos.y))
                    .map_err(err)?;
                window
                    .set_size(PhysicalSize::new(size.width, size.height))
                    .map_err(err)?;
            } else {
                window.maximize().map_err(err)?;
            }
        }
        DisplayMode::Windowed => {
            window.set_fullscreen(false).map_err(err)?;
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize().map_err(err)?;
            }
            window.set_decorations(true).map_err(err)?;
            if let (Some(w), Some(h)) = (settings.width, settings.height) {
                window.set_size(PhysicalSize::new(w, h)).map_err(err)?;
            } else {
                window
                    .set_size(tauri::LogicalSize::new(1366.0, 840.0))
                    .map_err(err)?;
            }
            window.center().map_err(err)?;
        }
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
}
