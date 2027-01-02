use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::ffi::{c_char, c_void, CStr, CString};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex, OnceLock,
};
use std::time::Duration;

#[path = "steam_ugc_query.rs"]
mod ugc_query;
#[path = "steam_lobby.rs"]
mod lobby;
pub use lobby::{SteamLobbyRequest, lobby_request};

pub use ugc_query::{
    favorite_item, item_states, query_workshop, vote_item, SteamWorkshopItemState,
    SteamWorkshopQueryOptions, SteamWorkshopQueryResponse,
};

pub const DEFAULT_STEAM_APP_ID: u32 = 2098790;
/// Workshop tag every 2.0 item carries (same value as `JYX3_WORKSHOP_COMPAT_TAG` in
/// `src/core/store/steamWorkshop.ts`). Must be ASCII: Steam drops non-ASCII tags.
pub const WORKSHOP_COMPAT_TAG: &str = "V2.0";

/// The tag used before `V2.0`. It is never written again, so saving an item's tags
/// replaces it.
fn is_retired_compat_tag(tag: &str) -> bool {
    tag.trim().eq_ignore_ascii_case("jyx3")
}

// Steamworks EItemState bitflags
const ITEM_STATE_SUBSCRIBED: u32 = 1;
const ITEM_STATE_INSTALLED: u32 = 4;
const ITEM_STATE_NEEDS_UPDATE: u32 = 8;
const ITEM_STATE_DOWNLOADING: u32 = 16;
const ITEM_STATE_DOWNLOAD_PENDING: u32 = 32;

// Steamworks UGC Callback IDs (verified against Facepunch.Steamworks Win64 ABI)
const CALLBACK_ID_CREATE_ITEM_RESULT: i32 = 3403;
const CALLBACK_ID_SUBMIT_ITEM_UPDATE_RESULT: i32 = 3404;
const CALLBACK_ID_DELETE_ITEM_RESULT: i32 = 3417;
const CALLBACK_ID_REMOTE_STORAGE_SUBSCRIBE_RESULT: i32 = 1313;
const CALLBACK_ID_REMOTE_STORAGE_UNSUBSCRIBE_RESULT: i32 = 1315;
/// k_EResultNoConnection: the Steam client is not signed in to the Steam servers.
pub(crate) const STEAM_ERESULT_NO_CONNECTION: i32 = 3;
const SUBSCRIPTION_TIMEOUT_SECS: u64 = 20;

// EResult::k_EResultOK
const STEAM_ERESULT_OK: i32 = 1;

// EWorkshopFileType::k_EWorkshopFileTypeCommunity
const WORKSHOP_FILE_TYPE_COMMUNITY: i32 = 0;

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
struct CreateItemResultC {
    result: i32,
    published_file_id: u64,
    user_needs_to_accept_legal: bool,
}

#[cfg(not(target_os = "windows"))]
#[repr(C, packed(4))]
#[derive(Debug, Clone, Copy, Default)]
struct CreateItemResultC {
    result: i32,
    published_file_id: u64,
    user_needs_to_accept_legal: bool,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
struct SubmitItemUpdateResultC {
    result: i32,
    user_needs_to_accept_legal: bool,
    published_file_id: u64,
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
struct DeleteItemResultC {
    result: i32,
    published_file_id: u64,
}

#[cfg(not(target_os = "windows"))]
#[repr(C, packed(4))]
#[derive(Debug, Clone, Copy, Default)]
struct DeleteItemResultC {
    result: i32,
    published_file_id: u64,
}

/// RemoteStorageSubscribePublishedFileResult_t / RemoteStorageUnsubscribePublishedFileResult_t.
#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
struct SubscriptionResultC {
    result: i32,
    published_file_id: u64,
}

#[cfg(not(target_os = "windows"))]
#[repr(C, packed(4))]
#[derive(Debug, Clone, Copy, Default)]
struct SubscriptionResultC {
    result: i32,
    published_file_id: u64,
}

#[repr(C)]
struct SteamParamStringArrayC {
    strings: *const *const c_char,
    num_strings: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamPublishMeta {
    pub published_file_id: String,
    pub app_id: u32,
    pub title: Option<String>,
    pub visibility: Option<String>,
    pub tags: Option<Vec<String>>,
    pub preview_image_path: Option<String>,
    pub last_published_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamPublishRequest {
    pub project_path: String,
    pub title: String,
    pub description: String,
    pub visibility: Option<String>,
    pub tags: Vec<String>,
    pub change_note: Option<String>,
    pub preview_image_path: Option<String>,
    pub existing_published_file_id: Option<String>,
    pub mod_id: Option<String>,
    pub mod_version: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamUpdateItemRequest {
    pub published_file_id: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub visibility: Option<String>,
    pub tags: Option<Vec<String>>,
    pub preview_image_path: Option<String>,
    pub project_path: Option<String>,
    pub change_note: Option<String>,
    pub ensure_compat_tag: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamPublishProgress {
    pub job_id: String,
    pub phase: String,
    pub status_label: String,
    pub bytes_processed: u64,
    pub bytes_total: u64,
    pub published_file_id: Option<String>,
    pub workshop_url: Option<String>,
    pub needs_legal_agreement: bool,
    pub legal_agreement_url: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopStatus {
    pub app_id: u32,
    pub sdk_available: bool,
    pub sdk_connected: bool,
    pub steam_running: bool,
    pub steam_id: Option<String>,
    pub steam_path: Option<String>,
    pub workshop_dirs: Vec<String>,
    pub subscribed_count: usize,
    pub installed_count: usize,
    pub custom_workshop_dir: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopItemPayload {
    pub published_file_id: String,
    pub app_id: u32,
    pub title: String,
    pub description: String,
    pub author: String,
    pub preview_url: Option<String>,
    pub tags: Vec<String>,
    pub file_size_bytes: Option<u64>,
    pub time_created: Option<u64>,
    pub time_updated: Option<u64>,
    pub subscriptions: Option<u64>,
    pub favorited: Option<u64>,
    pub views: Option<u64>,
    pub votes_up: Option<u64>,
    pub votes_down: Option<u64>,
    /// Steam's 0..1 weighted vote score (SDK queries only).
    pub vote_score: Option<f32>,
    pub owner_steam_id: Option<String>,
    pub subscribed: bool,
    pub installed: bool,
    pub downloading: bool,
    pub download_pending: bool,
    pub needs_update: bool,
    pub download_bytes: Option<u64>,
    pub download_total_bytes: Option<u64>,
    pub install_dir: Option<String>,
    pub project_path: Option<String>,
    pub project_format: Option<String>,
    pub jyx3_mod_id: Option<String>,
    pub jyx3_mod_name: Option<String>,
    pub jyx3_mod_version: Option<String>,
    pub jyx3_mod_author: Option<String>,
    pub jyx3_mod_description: Option<String>,
    #[serde(default)]
    pub jyx3_mod_tags: Vec<String>,
    pub jyx3_mod_cover_path: Option<String>,
    pub jyx3_mod_logo_path: Option<String>,
    #[serde(default)]
    pub jyx3_mod_protected: bool,
    pub jyx3_metadata: bool,
    pub visibility: Option<String>,
    pub compatibility: String,
    pub source_origin: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopSyncResponse {
    pub status: SteamWorkshopStatus,
    pub items: Vec<SteamWorkshopItemPayload>,
    pub page: u32,
    pub has_more: bool,
    pub online_available: bool,
    pub online_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopActionResult {
    pub ok: bool,
    pub needs_steam_client: Option<bool>,
    pub open_url: Option<String>,
    pub message: Option<String>,
    /// Why an action failed, for the UI to translate: `steam-offline` (the Steam client is
    /// not signed in to the Steam servers), `timeout` or `failed`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopSyncOptions {
    pub sort: Option<String>,
    pub page: Option<u32>,
    pub search: Option<String>,
    pub include_browse: Option<bool>,
    pub custom_workshop_dir: Option<String>,
    /// Skip remote Web API hydration and return local subscribed/installed state immediately (#row353).
    #[serde(default)]
    pub local_only: Option<bool>,
}

// ---------- Dynamic Steamworks C Flat API loader ----------

type FnSteamApiInit = unsafe extern "C" fn() -> bool;
type FnSteamApiShutdown = unsafe extern "C" fn();
type FnSteamApiRunCallbacks = unsafe extern "C" fn();
type FnSteamApiIsSteamRunning = unsafe extern "C" fn() -> bool;
type FnSteamInterfaceGetter = unsafe extern "C" fn() -> *mut c_void;
type FnSteamUserGetSteamId = unsafe extern "C" fn(*mut c_void) -> u64;
type FnUgcGetNumSubscribedItems = unsafe extern "C" fn(*mut c_void) -> u32;
type FnUgcGetSubscribedItems = unsafe extern "C" fn(*mut c_void, *mut u64, u32) -> u32;
type FnUgcGetItemState = unsafe extern "C" fn(*mut c_void, u64) -> u32;
type FnUgcGetItemInstallInfo =
    unsafe extern "C" fn(*mut c_void, u64, *mut u64, *mut u8, u32, *mut u32) -> bool;
type FnUgcGetItemDownloadInfo =
    unsafe extern "C" fn(*mut c_void, u64, *mut u64, *mut u64) -> bool;
type FnUgcSubscribeItem = unsafe extern "C" fn(*mut c_void, u64) -> u64;
type FnUgcUnsubscribeItem = unsafe extern "C" fn(*mut c_void, u64) -> u64;
type FnUgcDownloadItem = unsafe extern "C" fn(*mut c_void, u64, bool) -> bool;
type FnUgcCreateItem = unsafe extern "C" fn(*mut c_void, u32, i32) -> u64;
type FnUgcStartItemUpdate = unsafe extern "C" fn(*mut c_void, u32, u64) -> u64;
type FnUgcSetItemStr = unsafe extern "C" fn(*mut c_void, u64, *const c_char) -> bool;
type FnUgcSetItemVisibility = unsafe extern "C" fn(*mut c_void, u64, i32) -> bool;
type FnUgcSetItemTags =
    unsafe extern "C" fn(*mut c_void, u64, *const SteamParamStringArrayC) -> bool;
type FnUgcAddItemKeyValueTag =
    unsafe extern "C" fn(*mut c_void, u64, *const c_char, *const c_char) -> bool;
type FnUgcSubmitItemUpdate = unsafe extern "C" fn(*mut c_void, u64, *const c_char) -> u64;
type FnUgcDeleteItem = unsafe extern "C" fn(*mut c_void, u64) -> u64;
type FnUgcGetItemUpdateProgress =
    unsafe extern "C" fn(*mut c_void, u64, *mut u64, *mut u64) -> i32;
type FnUtilsIsApiCallCompleted = unsafe extern "C" fn(*mut c_void, u64, *mut bool) -> bool;
type FnUtilsGetApiCallResult =
    unsafe extern "C" fn(*mut c_void, u64, *mut c_void, i32, i32, *mut bool) -> bool;
type FnFriendsActivateOverlayWebPage = unsafe extern "C" fn(*mut c_void, *const c_char, i32);
type FnUtilsIsOverlayEnabled = unsafe extern "C" fn(*mut c_void) -> bool;
struct SteamFlatApi {
    _lib_handle: usize,
    init: FnSteamApiInit,
    shutdown: FnSteamApiShutdown,
    run_callbacks: FnSteamApiRunCallbacks,
    is_steam_running: Option<FnSteamApiIsSteamRunning>,
    steam_ugc: Option<FnSteamInterfaceGetter>,
    steam_friends: Option<FnSteamInterfaceGetter>,
    steam_user: Option<FnSteamInterfaceGetter>,
    steam_utils: Option<FnSteamInterfaceGetter>,
    lobby: Option<lobby::LobbyApi>,
    user_get_steam_id: Option<FnSteamUserGetSteamId>,
    ugc_get_num_subscribed: Option<FnUgcGetNumSubscribedItems>,
    ugc_get_subscribed: Option<FnUgcGetSubscribedItems>,
    ugc_get_item_state: Option<FnUgcGetItemState>,
    ugc_get_item_install_info: Option<FnUgcGetItemInstallInfo>,
    ugc_get_item_download_info: Option<FnUgcGetItemDownloadInfo>,
    ugc_subscribe_item: Option<FnUgcSubscribeItem>,
    ugc_unsubscribe_item: Option<FnUgcUnsubscribeItem>,
    ugc_download_item: Option<FnUgcDownloadItem>,
    ugc_create_item: Option<FnUgcCreateItem>,
    ugc_start_item_update: Option<FnUgcStartItemUpdate>,
    ugc_set_item_title: Option<FnUgcSetItemStr>,
    ugc_set_item_description: Option<FnUgcSetItemStr>,
    ugc_set_item_visibility: Option<FnUgcSetItemVisibility>,
    ugc_set_item_tags: Option<FnUgcSetItemTags>,
    ugc_add_item_key_value_tag: Option<FnUgcAddItemKeyValueTag>,
    ugc_set_item_content: Option<FnUgcSetItemStr>,
    ugc_set_item_preview: Option<FnUgcSetItemStr>,
    ugc_set_item_metadata: Option<FnUgcSetItemStr>,
    ugc_submit_item_update: Option<FnUgcSubmitItemUpdate>,
    ugc_delete_item: Option<FnUgcDeleteItem>,
    ugc_get_item_update_progress: Option<FnUgcGetItemUpdateProgress>,
    utils_is_api_call_completed: Option<FnUtilsIsApiCallCompleted>,
    utils_get_api_call_result: Option<FnUtilsGetApiCallResult>,
    utils_is_overlay_enabled: Option<FnUtilsIsOverlayEnabled>,
    friends_open_web_page: Option<FnFriendsActivateOverlayWebPage>,
    ugc_query: Option<ugc_query::UgcQueryApi>,
}

// Safety: all access is synchronized behind a Mutex in SteamSdkManager.
unsafe impl Send for SteamFlatApi {}

#[cfg(target_os = "windows")]
mod dynlib {
    use std::ffi::{c_char, c_void};
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryW(lp_lib_file_name: *const u16) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const c_char) -> *mut c_void;
        fn FreeLibrary(h_lib_module: *mut c_void) -> i32;
    }

    #[link(name = "advapi32")]
    extern "system" {
        fn RegGetValueW(
            hkey: isize,
            lp_sub_key: *const u16,
            lp_value: *const u16,
            dw_flags: u32,
            pdw_type: *mut u32,
            pv_data: *mut c_void,
            pcb_data: *mut u32,
        ) -> i32;
    }

    const HKEY_CURRENT_USER: isize = -2147483647; // 0x80000001u32 as isize
    const RRF_RT_REG_SZ: u32 = 0x00000002;

    pub fn load_library(path: &Path) -> Option<usize> {
        let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
        wide.push(0);
        let h = unsafe { LoadLibraryW(wide.as_ptr()) };
        if h.is_null() {
            None
        } else {
            Some(h as usize)
        }
    }

    pub fn get_symbol(handle: usize, name: &str) -> Option<*mut c_void> {
        let c_name = std::ffi::CString::new(name).ok()?;
        let ptr = unsafe { GetProcAddress(handle as *mut c_void, c_name.as_ptr()) };
        if ptr.is_null() {
            None
        } else {
            Some(ptr)
        }
    }

    #[allow(dead_code)]
    pub fn free_library(handle: usize) {
        if handle != 0 {
            unsafe {
                FreeLibrary(handle as *mut c_void);
            }
        }
    }

    pub fn read_hkcu_steam_path() -> Option<String> {
        let sub_key: Vec<u16> = "Software\\Valve\\Steam\0".encode_utf16().collect();
        let value_name: Vec<u16> = "SteamPath\0".encode_utf16().collect();
        let mut buf: Vec<u16> = vec![0u16; 1024];
        let mut byte_len: u32 = (buf.len() * 2) as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                sub_key.as_ptr(),
                value_name.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                buf.as_mut_ptr() as *mut c_void,
                &mut byte_len,
            )
        };
        if status != 0 || byte_len == 0 {
            return None;
        }
        let u16_len = (byte_len as usize) / 2;
        let trimmed = buf
            .into_iter()
            .take(u16_len)
            .take_while(|&c| c != 0)
            .collect::<Vec<u16>>();
        let s = String::from_utf16_lossy(&trimmed).trim().to_string();
        if s.is_empty() {
            None
        } else {
            Some(s)
        }
    }
}

#[cfg(unix)]
mod dynlib {
    use std::ffi::{c_char, c_int, c_void, CString};
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    const RTLD_NOW: c_int = 2;

    extern "C" {
        fn dlopen(filename: *const c_char, flag: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
        #[allow(dead_code)]
        fn dlclose(handle: *mut c_void) -> c_int;
    }

    pub fn load_library(path: &Path) -> Option<usize> {
        let c_path = CString::new(path.as_os_str().as_bytes()).ok()?;
        let h = unsafe { dlopen(c_path.as_ptr(), RTLD_NOW) };
        if h.is_null() {
            None
        } else {
            Some(h as usize)
        }
    }

    pub fn get_symbol(handle: usize, name: &str) -> Option<*mut c_void> {
        let c_name = CString::new(name).ok()?;
        let ptr = unsafe { dlsym(handle as *mut c_void, c_name.as_ptr()) };
        if ptr.is_null() {
            None
        } else {
            Some(ptr)
        }
    }

    #[allow(dead_code)]
    pub fn free_library(handle: usize) {
        if handle != 0 {
            unsafe {
                dlclose(handle as *mut c_void);
            }
        }
    }

    pub fn read_hkcu_steam_path() -> Option<String> {
        None
    }
}

#[cfg(not(any(target_os = "windows", unix)))]
mod dynlib {
    use std::ffi::c_void;
    use std::path::Path;
    pub fn load_library(_path: &Path) -> Option<usize> {
        None
    }
    pub fn get_symbol(_handle: usize, _name: &str) -> Option<*mut c_void> {
        None
    }
    pub fn read_hkcu_steam_path() -> Option<String> {
        None
    }
}

unsafe fn transmute_sym<T>(handle: usize, names: &[&str]) -> Option<T> {
    for name in names {
        if let Some(ptr) = dynlib::get_symbol(handle, name) {
            return Some(std::mem::transmute_copy::<*mut c_void, T>(&ptr));
        }
    }
    None
}

impl SteamFlatApi {
    fn load() -> Option<Self> {
        let lib_names: &[&str] = if cfg!(target_os = "windows") {
            &["steam_api64.dll", "steam_api.dll"]
        } else if cfg!(target_os = "macos") {
            &["libsteam_api.dylib", "libsteam_api.bundle"]
        } else {
            &["libsteam_api.so"]
        };

        let mut candidate_dirs: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent() {
                candidate_dirs.push(parent.to_path_buf());
                candidate_dirs.push(parent.join("resources"));
            }
        }
        // Release builds load the library only from the app's own folder: the working
        // directory is whatever folder the game was started from, and a DLL planted there
        // would run inside the game.
        if cfg!(debug_assertions) {
            if let Ok(cwd) = std::env::current_dir() {
                candidate_dirs.push(cwd);
            }
        }

        let mut loaded_handle: Option<usize> = None;
        'outer: for dir in candidate_dirs {
            for name in lib_names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    if let Some(h) = dynlib::load_library(&candidate) {
                        loaded_handle = Some(h);
                        break 'outer;
                    }
                }
            }
        }

        let handle = loaded_handle?;
        unsafe {
            let init = transmute_sym::<FnSteamApiInit>(handle, &["SteamAPI_Init"])?;
            let shutdown = transmute_sym::<FnSteamApiShutdown>(handle, &["SteamAPI_Shutdown"])?;
            let run_callbacks =
                transmute_sym::<FnSteamApiRunCallbacks>(handle, &["SteamAPI_RunCallbacks"])?;
            let is_steam_running = transmute_sym::<FnSteamApiIsSteamRunning>(
                handle,
                &["SteamAPI_IsSteamRunning"],
            );
            let steam_ugc = transmute_sym::<FnSteamInterfaceGetter>(
                handle,
                &[
                    "SteamAPI_SteamUGC_v021",
                    "SteamAPI_SteamUGC_v020",
                    "SteamAPI_SteamUGC_v018",
                    "SteamAPI_SteamUGC_v017",
                    "SteamAPI_SteamUGC_v016",
                    "SteamAPI_SteamUGC_v015",
                    "SteamAPI_SteamUGC_v014",
                ],
            );
            let steam_friends = transmute_sym::<FnSteamInterfaceGetter>(
                handle,
                &["SteamAPI_SteamFriends_v018", "SteamAPI_SteamFriends_v017"],
            );
            let steam_user = transmute_sym::<FnSteamInterfaceGetter>(
                handle,
                &[
                    "SteamAPI_SteamUser_v023",
                    "SteamAPI_SteamUser_v021",
                    "SteamAPI_SteamUser_v020",
                ],
            );
            let steam_utils = transmute_sym::<FnSteamInterfaceGetter>(
                handle,
                &["SteamAPI_SteamUtils_v010", "SteamAPI_SteamUtils_v009"],
            );
            let user_get_steam_id = transmute_sym::<FnSteamUserGetSteamId>(
                handle,
                &["SteamAPI_ISteamUser_GetSteamID"],
            );
            let ugc_get_num_subscribed = transmute_sym::<FnUgcGetNumSubscribedItems>(
                handle,
                &["SteamAPI_ISteamUGC_GetNumSubscribedItems"],
            );
            let ugc_get_subscribed = transmute_sym::<FnUgcGetSubscribedItems>(
                handle,
                &["SteamAPI_ISteamUGC_GetSubscribedItems"],
            );
            let ugc_get_item_state = transmute_sym::<FnUgcGetItemState>(
                handle,
                &["SteamAPI_ISteamUGC_GetItemState"],
            );
            let ugc_get_item_install_info = transmute_sym::<FnUgcGetItemInstallInfo>(
                handle,
                &["SteamAPI_ISteamUGC_GetItemInstallInfo"],
            );
            let ugc_get_item_download_info = transmute_sym::<FnUgcGetItemDownloadInfo>(
                handle,
                &["SteamAPI_ISteamUGC_GetItemDownloadInfo"],
            );
            let ugc_subscribe_item = transmute_sym::<FnUgcSubscribeItem>(
                handle,
                &["SteamAPI_ISteamUGC_SubscribeItem"],
            );
            let ugc_unsubscribe_item = transmute_sym::<FnUgcUnsubscribeItem>(
                handle,
                &["SteamAPI_ISteamUGC_UnsubscribeItem"],
            );
            let ugc_download_item = transmute_sym::<FnUgcDownloadItem>(
                handle,
                &["SteamAPI_ISteamUGC_DownloadItem"],
            );
            let ugc_create_item = transmute_sym::<FnUgcCreateItem>(
                handle,
                &["SteamAPI_ISteamUGC_CreateItem"],
            );
            let ugc_start_item_update = transmute_sym::<FnUgcStartItemUpdate>(
                handle,
                &["SteamAPI_ISteamUGC_StartItemUpdate"],
            );
            let ugc_set_item_title = transmute_sym::<FnUgcSetItemStr>(
                handle,
                &["SteamAPI_ISteamUGC_SetItemTitle"],
            );
            let ugc_set_item_description = transmute_sym::<FnUgcSetItemStr>(
                handle,
                &["SteamAPI_ISteamUGC_SetItemDescription"],
            );
            let ugc_set_item_visibility = transmute_sym::<FnUgcSetItemVisibility>(
                handle,
                &["SteamAPI_ISteamUGC_SetItemVisibility"],
            );
            let ugc_set_item_tags = transmute_sym::<FnUgcSetItemTags>(
                handle,
                &["SteamAPI_ISteamUGC_SetItemTags"],
            );
            let ugc_add_item_key_value_tag = transmute_sym::<FnUgcAddItemKeyValueTag>(
                handle,
                &["SteamAPI_ISteamUGC_AddItemKeyValueTag"],
            );
            let ugc_set_item_content = transmute_sym::<FnUgcSetItemStr>(
                handle,
                &["SteamAPI_ISteamUGC_SetItemContent"],
            );
            let ugc_set_item_preview = transmute_sym::<FnUgcSetItemStr>(
                handle,
                &["SteamAPI_ISteamUGC_SetItemPreview"],
            );
            let ugc_set_item_metadata = transmute_sym::<FnUgcSetItemStr>(
                handle,
                &["SteamAPI_ISteamUGC_SetItemMetadata"],
            );
            let ugc_submit_item_update = transmute_sym::<FnUgcSubmitItemUpdate>(
                handle,
                &["SteamAPI_ISteamUGC_SubmitItemUpdate"],
            );
            let ugc_delete_item = transmute_sym::<FnUgcDeleteItem>(
                handle,
                &["SteamAPI_ISteamUGC_DeleteItem"],
            );
            let ugc_get_item_update_progress = transmute_sym::<FnUgcGetItemUpdateProgress>(
                handle,
                &["SteamAPI_ISteamUGC_GetItemUpdateProgress"],
            );
            let utils_is_api_call_completed = transmute_sym::<FnUtilsIsApiCallCompleted>(
                handle,
                &["SteamAPI_ISteamUtils_IsAPICallCompleted"],
            );
            let utils_get_api_call_result = transmute_sym::<FnUtilsGetApiCallResult>(
                handle,
                &["SteamAPI_ISteamUtils_GetAPICallResult"],
            );
            let friends_open_web_page = transmute_sym::<FnFriendsActivateOverlayWebPage>(
                handle,
                &["SteamAPI_ISteamFriends_ActivateGameOverlayToWebPage"],
            );
            let utils_is_overlay_enabled = transmute_sym::<FnUtilsIsOverlayEnabled>(
                handle,
                &["SteamAPI_ISteamUtils_IsOverlayEnabled"],
            );
            let ugc_query = ugc_query::UgcQueryApi::load(handle);

            Some(Self {
                _lib_handle: handle,
                init,
                shutdown,
                run_callbacks,
                is_steam_running,
                steam_ugc,
                steam_friends,
                steam_user,
                steam_utils,
                lobby: lobby::LobbyApi::load(handle),
                user_get_steam_id,
                ugc_get_num_subscribed,
                ugc_get_subscribed,
                ugc_get_item_state,
                ugc_get_item_install_info,
                ugc_get_item_download_info,
                ugc_subscribe_item,
                ugc_unsubscribe_item,
                ugc_download_item,
                ugc_create_item,
                ugc_start_item_update,
                ugc_set_item_title,
                ugc_set_item_description,
                ugc_set_item_visibility,
                ugc_set_item_tags,
                ugc_add_item_key_value_tag,
                ugc_set_item_content,
                ugc_set_item_preview,
                ugc_set_item_metadata,
                ugc_submit_item_update,
                ugc_delete_item,
                ugc_get_item_update_progress,
                utils_is_api_call_completed,
                utils_get_api_call_result,
                utils_is_overlay_enabled,
                friends_open_web_page,
                ugc_query,
            })
        }
    }
}

#[derive(Debug, Clone)]
struct SdkWorkshopItemInfo {
    file_id: u64,
    subscribed: bool,
    installed: bool,
    downloading: bool,
    download_pending: bool,
    needs_update: bool,
    install_dir: Option<String>,
    size_on_disk: Option<u64>,
    timestamp: Option<u64>,
    download_bytes: Option<u64>,
    download_total_bytes: Option<u64>,
}

struct SteamSdkInner {
    app_id: u32,
    api: Option<SteamFlatApi>,
    connected: bool,
    attempted_init: bool,
    pump_started: bool,
    current_lobby: Option<lobby::ActiveLobby>,
}

pub struct SteamSdkManager {
    inner: Arc<Mutex<SteamSdkInner>>,
    stop_flag: Arc<AtomicBool>,
}

static STEAM_MANAGER: OnceLock<SteamSdkManager> = OnceLock::new();

pub fn global_steam_manager() -> &'static SteamSdkManager {
    STEAM_MANAGER.get_or_init(SteamSdkManager::new)
}

fn resolve_steam_app_id() -> u32 {
    if let Ok(env_id) = std::env::var("JYX3_STEAM_APP_ID") {
        if let Ok(parsed) = env_id.trim().parse::<u32>() {
            if parsed > 0 {
                return parsed;
            }
        }
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.join("steam_appid.txt"));
        }
    }
    if cfg!(debug_assertions) {
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd.join("steam_appid.txt"));
        }
    }
    for path in candidates {
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(parsed) = content.trim().parse::<u32>() {
                if parsed > 0 {
                    return parsed;
                }
            }
        }
    }
    DEFAULT_STEAM_APP_ID
}

impl SteamSdkManager {
    fn new() -> Self {
        let app_id = resolve_steam_app_id();
        let api = SteamFlatApi::load();
        Self {
            inner: Arc::new(Mutex::new(SteamSdkInner {
                app_id,
                api,
                connected: false,
                attempted_init: false,
                pump_started: false,
                current_lobby: None,
            })),
            stop_flag: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn is_connected(&self) -> bool {
        self.inner.lock().map(|g| g.connected).unwrap_or(false)
    }

    pub fn app_id(&self) -> u32 {
        self.inner
            .lock()
            .map(|g| g.app_id)
            .unwrap_or(DEFAULT_STEAM_APP_ID)
    }

    pub fn ensure_initialized(&self, force_retry: bool) -> bool {
        let mut guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return false,
        };
        if guard.connected {
            // A reconnect after the Steam client quit or restarted: the old session is dead,
            // so close it and start over instead of reporting "connected" forever.
            let steam_gone = force_retry
                && guard
                    .api
                    .as_ref()
                    .and_then(|api| api.is_steam_running)
                    .map(|is_running| !unsafe { is_running() })
                    .unwrap_or(false);
            if steam_gone {
                if let Some(api) = guard.api.as_ref() {
                    unsafe {
                        (api.shutdown)();
                    }
                }
                guard.current_lobby = None;
                guard.connected = false;
            } else {
                if let Some(api) = guard.api.as_ref() {
                    unsafe {
                        (api.run_callbacks)();
                    }
                }
                return true;
            }
        }
        if guard.attempted_init && !force_retry {
            return false;
        }
        guard.attempted_init = true;

        if guard.api.is_none() {
            guard.api = SteamFlatApi::load();
        }
        let app_id = guard.app_id;
        let Some(api) = guard.api.as_ref() else {
            return false;
        };

        // Ensure Steamworks knows our AppID even when launched directly outside Steam
        let app_id_str = app_id.to_string();
        std::env::set_var("SteamAppId", &app_id_str);
        std::env::set_var("SteamGameId", &app_id_str);

        // Avoid blocking if Steam is clearly not running
        if let Some(is_running) = api.is_steam_running {
            if !unsafe { is_running() } {
                return false;
            }
        }

        let ok = unsafe { (api.init)() };
        if ok {
            guard.connected = true;
            if !guard.pump_started {
                guard.pump_started = true;
                let inner_clone = Arc::clone(&self.inner);
                let stop_clone = Arc::clone(&self.stop_flag);
                std::thread::spawn(move || {
                    while !stop_clone.load(Ordering::Relaxed) {
                        std::thread::sleep(Duration::from_millis(250));
                        if let Ok(g) = inner_clone.lock() {
                            if g.connected {
                                if let Some(api) = g.api.as_ref() {
                                    unsafe {
                                        (api.run_callbacks)();
                                    }
                                }
                            }
                        }
                    }
                });
            }
        }
        ok
    }

    pub fn shutdown(&self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Ok(mut guard) = self.inner.lock() {
            if guard.connected {
                if let Some(api) = guard.api.as_ref() {
                    unsafe {
                        (api.shutdown)();
                    }
                }
                guard.current_lobby = None;
                guard.connected = false;
            }
        }
    }

    fn sdk_snapshot(&self) -> (bool, bool, bool, Option<String>) {
        let guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return (false, false, false, None),
        };
        let sdk_available = guard.api.is_some();
        let steam_running = guard
            .api
            .as_ref()
            .and_then(|api| api.is_steam_running.map(|f| unsafe { f() }))
            .unwrap_or(false);
        let sdk_connected = guard.connected;
        let steam_id = if sdk_connected {
            guard.api.as_ref().and_then(|api| {
                let user_ptr = api.steam_user.map(|f| unsafe { f() })?;
                if user_ptr.is_null() {
                    return None;
                }
                let getter = api.user_get_steam_id?;
                let id = unsafe { getter(user_ptr) };
                if id == 0 {
                    None
                } else {
                    Some(id.to_string())
                }
            })
        } else {
            None
        };
        (sdk_available, sdk_connected, steam_running, steam_id)
    }

    fn query_subscribed_items(&self) -> Vec<SdkWorkshopItemInfo> {
        let guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return Vec::new(),
        };
        if !guard.connected {
            return Vec::new();
        }
        let Some(api) = guard.api.as_ref() else {
            return Vec::new();
        };
        unsafe {
            (api.run_callbacks)();
        }
        let Some(ugc_getter) = api.steam_ugc else {
            return Vec::new();
        };
        let ugc_ptr = unsafe { ugc_getter() };
        if ugc_ptr.is_null() {
            return Vec::new();
        }
        let (Some(get_num), Some(get_list)) = (api.ugc_get_num_subscribed, api.ugc_get_subscribed)
        else {
            return Vec::new();
        };
        let count = unsafe { get_num(ugc_ptr) }.min(MAX_SUBSCRIBED_ITEMS);
        if count == 0 {
            return Vec::new();
        }
        let mut ids = vec![0u64; count as usize];
        let actual = unsafe { get_list(ugc_ptr, ids.as_mut_ptr(), count) } as usize;
        ids.truncate(actual);

        let mut out = Vec::with_capacity(ids.len());
        for file_id in ids {
            if file_id == 0 {
                continue;
            }
            let state = api
                .ugc_get_item_state
                .map(|f| unsafe { f(ugc_ptr, file_id) })
                .unwrap_or(ITEM_STATE_SUBSCRIBED);
            let subscribed = (state & ITEM_STATE_SUBSCRIBED) != 0 || true;
            let installed = (state & ITEM_STATE_INSTALLED) != 0;
            let needs_update = (state & ITEM_STATE_NEEDS_UPDATE) != 0;
            let downloading = (state & ITEM_STATE_DOWNLOADING) != 0;
            let download_pending = (state & ITEM_STATE_DOWNLOAD_PENDING) != 0;

            let mut install_dir: Option<String> = None;
            let mut size_on_disk: Option<u64> = None;
            let mut timestamp: Option<u64> = None;
            if installed {
                if let Some(get_install) = api.ugc_get_item_install_info {
                    let mut size: u64 = 0;
                    let mut ts: u32 = 0;
                    let mut path_buf = vec![0u8; 4096];
                    let ok = unsafe {
                        get_install(
                            ugc_ptr,
                            file_id,
                            &mut size,
                            path_buf.as_mut_ptr(),
                            path_buf.len() as u32,
                            &mut ts,
                        )
                    };
                    if ok {
                        if let Ok(cstr) = CStr::from_bytes_until_nul(&path_buf) {
                            let s = cstr.to_string_lossy().trim().to_string();
                            if !s.is_empty() {
                                install_dir = Some(s);
                            }
                        }
                        if size > 0 {
                            size_on_disk = Some(size);
                        }
                        if ts > 0 {
                            timestamp = Some(ts as u64);
                        }
                    }
                }
            }

            let mut download_bytes: Option<u64> = None;
            let mut download_total_bytes: Option<u64> = None;
            if downloading || download_pending {
                if let Some(get_dl) = api.ugc_get_item_download_info {
                    let mut dl: u64 = 0;
                    let mut total: u64 = 0;
                    if unsafe { get_dl(ugc_ptr, file_id, &mut dl, &mut total) } {
                        download_bytes = Some(dl);
                        download_total_bytes = Some(total);
                    }
                }
            }

            out.push(SdkWorkshopItemInfo {
                file_id,
                subscribed,
                installed,
                downloading,
                download_pending,
                needs_update,
                install_dir,
                size_on_disk,
                timestamp,
                download_bytes,
                download_total_bytes,
            });
        }
        out
    }

    pub fn subscribe_item(&self, file_id: u64) -> SteamWorkshopActionResult {
        self.change_subscription(file_id, true)
    }

    pub fn unsubscribe_item(&self, file_id: u64) -> SteamWorkshopActionResult {
        self.change_subscription(file_id, false)
    }

    /// Subscribes or unsubscribes and waits for Steam's answer. The request alone says
    /// nothing: when the Steam client is signed out (for example after the same account
    /// signed in elsewhere) it fails with k_EResultNoConnection, and reporting success
    /// would leave the item subscribed while the UI says otherwise. Blocks for up to
    /// SUBSCRIPTION_TIMEOUT_SECS: call it off the main thread.
    fn change_subscription(&self, file_id: u64, subscribe: bool) -> SteamWorkshopActionResult {
        let page_url = Some(format!("steam://url/CommunityFilePage/{file_id}"));
        let failure = |code: &str, message: String, needs_client: bool| SteamWorkshopActionResult {
            ok: false,
            needs_steam_client: Some(needs_client),
            open_url: if needs_client { page_url.clone() } else { None },
            message: Some(message),
            code: Some(code.to_string()),
        };
        self.ensure_initialized(false);
        let api_call = {
            let guard = match self.inner.lock() {
                Ok(g) => g,
                Err(_) => return failure("failed", "无法访问 Steamworks 状态".to_string(), true),
            };
            if !guard.connected {
                return failure("needs-steam-client", "未连接到本地 Steam 客户端".to_string(), true);
            }
            let Some(api) = guard.api.as_ref() else {
                return failure("needs-steam-client", "缺少 steam_api64.dll".to_string(), true);
            };
            let ugc_ptr = api.steam_ugc.map(|f| unsafe { f() }).unwrap_or(std::ptr::null_mut());
            if ugc_ptr.is_null() {
                return failure("needs-steam-client", "Steam UGC 接口不可用".to_string(), true);
            }
            let call = if subscribe {
                api.ugc_subscribe_item.map(|f| unsafe { f(ugc_ptr, file_id) })
            } else {
                api.ugc_unsubscribe_item.map(|f| unsafe { f(ugc_ptr, file_id) })
            };
            let Some(call) = call else {
                return failure("failed", "当前 Steamworks 库不支持订阅操作".to_string(), true);
            };
            unsafe {
                (api.run_callbacks)();
            }
            call
        };
        let callback_id = if subscribe {
            CALLBACK_ID_REMOTE_STORAGE_SUBSCRIBE_RESULT
        } else {
            CALLBACK_ID_REMOTE_STORAGE_UNSUBSCRIBE_RESULT
        };
        let outcome: Result<SubscriptionResultC, String> =
            wait_for_steam_api_call(self, api_call, callback_id, None, "", SUBSCRIPTION_TIMEOUT_SECS);
        match outcome {
            Ok(res) if res.result == STEAM_ERESULT_OK => {
                if subscribe {
                    if let Ok(guard) = self.inner.lock() {
                        if let Some(api) = guard.api.as_ref() {
                            let ugc_ptr =
                                api.steam_ugc.map(|f| unsafe { f() }).unwrap_or(std::ptr::null_mut());
                            if let (false, Some(dl_fn)) = (ugc_ptr.is_null(), api.ugc_download_item) {
                                unsafe {
                                    dl_fn(ugc_ptr, file_id, true);
                                }
                            }
                        }
                    }
                }
                SteamWorkshopActionResult {
                    ok: true,
                    needs_steam_client: Some(false),
                    open_url: None,
                    message: None,
                    code: None,
                }
            }
            Ok(res) if res.result == STEAM_ERESULT_NO_CONNECTION => failure(
                "steam-offline",
                "Steam 客户端未连接到 Steam 服务器".to_string(),
                false,
            ),
            Ok(res) => failure("failed", format_steam_eresult(res.result), false),
            Err(err) => failure("timeout", err, false),
        }
    }

    pub fn download_item(&self, file_id: u64) -> SteamWorkshopActionResult {
        self.ensure_initialized(false);
        let guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => {
                return SteamWorkshopActionResult {
                    ok: false,
                    needs_steam_client: Some(true),
                    open_url: None,
                    message: Some("无法访问 Steamworks 状态".to_string()),
                    code: None,
                }
            }
        };
        if !guard.connected {
            return SteamWorkshopActionResult {
                ok: false,
                needs_steam_client: Some(true),
                open_url: Some(format!("steam://url/CommunityFilePage/{file_id}")),
                message: Some("未连接到本地 Steam 客户端".to_string()),
                code: None,
            };
        }
        if let Some(api) = guard.api.as_ref() {
            let ugc_ptr = api.steam_ugc.map(|f| unsafe { f() }).unwrap_or(std::ptr::null_mut());
            if !ugc_ptr.is_null() {
                if let Some(dl_fn) = api.ugc_download_item {
                    let ok = unsafe { dl_fn(ugc_ptr, file_id, true) };
                    unsafe {
                        (api.run_callbacks)();
                    }
                    return SteamWorkshopActionResult {
                        ok,
                        needs_steam_client: Some(false),
                        open_url: None,
                        message: Some(if ok {
                            "已触发 Steam 高优先级下载".to_string()
                        } else {
                            "触发下载失败，请检查 Steam 下载队列".to_string()
                        }),
                        code: if ok { None } else { Some("failed".to_string()) },
                    };
                }
            }
        }
        SteamWorkshopActionResult {
            ok: false,
            needs_steam_client: Some(true),
            open_url: Some(format!("steam://url/CommunityFilePage/{file_id}")),
            message: Some("无法触发下载".to_string()),
            code: None,
        }
    }

    pub fn try_open_in_overlay(&self, url: &str) -> bool {
        let guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return false,
        };
        if !guard.connected {
            return false;
        }
        let Some(api) = guard.api.as_ref() else {
            return false;
        };
        let (Some(get_friends), Some(open_web)) = (api.steam_friends, api.friends_open_web_page)
        else {
            return false;
        };
        // ActivateGameOverlayToWebPage reports nothing back. When the overlay is not drawn
        // over this window (a WebView window, or a start outside Steam) the call does
        // nothing, so the caller must open the system browser instead.
        let (Some(get_utils), Some(is_overlay_enabled)) =
            (api.steam_utils, api.utils_is_overlay_enabled)
        else {
            return false;
        };
        let utils_ptr = unsafe { get_utils() };
        if utils_ptr.is_null() || !unsafe { is_overlay_enabled(utils_ptr) } {
            return false;
        }
        let friends_ptr = unsafe { get_friends() };
        if friends_ptr.is_null() {
            return false;
        }
        let Ok(c_url) = CString::new(url) else {
            return false;
        };
        unsafe {
            open_web(friends_ptr, c_url.as_ptr(), 0);
            (api.run_callbacks)();
        }
        true
    }
}

// ---------- Local Steam Library & VDF / ACF discovery ----------

pub fn parse_library_folders_vdf(content: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for line in content.lines() {
        let tokens = extract_vdf_quoted_tokens(line);
        if tokens.len() >= 2 && tokens[0].eq_ignore_ascii_case("path") {
            let unescaped = tokens[1].replace("\\\\", "\\");
            let norm = unescaped.trim().to_string();
            if !norm.is_empty() {
                let key = norm.to_ascii_lowercase();
                if seen.insert(key) {
                    out.push(PathBuf::from(norm));
                }
            }
        }
    }
    out
}

#[derive(Debug, Clone, Default)]
pub struct AcfWorkshopItemMeta {
    #[allow(dead_code)]
    pub file_id: String,
    pub size: Option<u64>,
    pub time_updated: Option<u64>,
    pub installed: bool,
}

pub fn parse_appworkshop_acf(content: &str) -> HashMap<String, AcfWorkshopItemMeta> {
    let mut items: HashMap<String, AcfWorkshopItemMeta> = HashMap::new();
    let mut section = String::new();
    let mut current_id: Option<String> = None;
    let mut depth: i32 = 0;

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line == "{" {
            depth += 1;
            continue;
        }
        if line == "}" {
            depth -= 1;
            if depth <= 2 {
                current_id = None;
            }
            if depth <= 1 {
                section.clear();
            }
            continue;
        }
        let tokens = extract_vdf_quoted_tokens(line);
        if tokens.is_empty() {
            continue;
        }
        if depth == 1 && tokens.len() == 1 {
            section = tokens[0].clone();
            continue;
        }
        if depth == 2 && tokens.len() == 1 && tokens[0].chars().all(|c| c.is_ascii_digit()) {
            let id = tokens[0].clone();
            let entry = items.entry(id.clone()).or_insert_with(|| AcfWorkshopItemMeta {
                file_id: id.clone(),
                ..Default::default()
            });
            if section.eq_ignore_ascii_case("WorkshopItemsInstalled") {
                entry.installed = true;
            }
            current_id = Some(id);
            continue;
        }
        if depth == 3 && tokens.len() >= 2 {
            if let Some(id) = current_id.as_ref() {
                if let Some(entry) = items.get_mut(id) {
                    if tokens[0].eq_ignore_ascii_case("size") {
                        if let Ok(v) = tokens[1].parse::<u64>() {
                            entry.size = Some(v);
                        }
                    } else if tokens[0].eq_ignore_ascii_case("timeupdated") {
                        if let Ok(v) = tokens[1].parse::<u64>() {
                            entry.time_updated = Some(v);
                        }
                    }
                }
            }
        }
    }
    items
}

fn extract_vdf_quoted_tokens(line: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '"' {
            let mut val = String::new();
            while let Some(ch) = chars.next() {
                if ch == '\\' {
                    if let Some(next) = chars.next() {
                        val.push('\\');
                        val.push(next);
                    }
                } else if ch == '"' {
                    break;
                } else {
                    val.push(ch);
                }
            }
            tokens.push(val);
        }
    }
    tokens
}

fn detect_steam_root_path() -> Option<PathBuf> {
    if let Ok(env_path) = std::env::var("STEAM_PATH") {
        let p = PathBuf::from(env_path.trim());
        if p.is_dir() {
            return Some(p);
        }
    }
    if let Some(reg_path) = dynlib::read_hkcu_steam_path() {
        let p = PathBuf::from(&reg_path);
        if p.is_dir() {
            return Some(p);
        }
    }

    let candidates: Vec<PathBuf> = if cfg!(target_os = "windows") {
        vec![
            PathBuf::from(r"C:\Program Files (x86)\Steam"),
            PathBuf::from(r"C:\Program Files\Steam"),
            PathBuf::from(r"D:\Steam"),
            PathBuf::from(r"E:\Steam"),
        ]
    } else if cfg!(target_os = "macos") {
        std::env::var("HOME")
            .ok()
            .map(|h| vec![PathBuf::from(h).join("Library/Application Support/Steam")])
            .unwrap_or_default()
    } else {
        std::env::var("HOME")
            .ok()
            .map(|h| {
                let home = PathBuf::from(h);
                vec![
                    home.join(".local/share/Steam"),
                    home.join(".steam/steam"),
                    home.join(".steam/root"),
                ]
            })
            .unwrap_or_default()
    };

    candidates.into_iter().find(|p| p.is_dir())
}

/// Infers the owning Steam library root (parent of `steamapps/`) from the running executable path.
fn steam_library_from_exe_path(exe_path: &Path) -> Option<PathBuf> {
    for anc in exe_path.ancestors() {
        if anc
            .file_name()
            .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("steamapps"))
        {
            return anc.parent().map(Path::to_path_buf);
        }
    }
    None
}

fn discover_steam_workshop_dirs(
    app_id: u32,
    custom_dir: Option<&str>,
) -> (Option<PathBuf>, Vec<PathBuf>, HashMap<String, AcfWorkshopItemMeta>) {
    let steam_root = detect_steam_root_path();
    let mut library_roots: Vec<PathBuf> = Vec::new();
    let mut seen_libs: HashSet<String> = HashSet::new();

    let mut push_lib = |p: PathBuf| {
        let key = p.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
        if p.is_dir() && seen_libs.insert(key) {
            library_roots.push(p);
        }
    };

    if let Some(exe_lib) = std::env::current_exe()
        .ok()
        .and_then(|p| steam_library_from_exe_path(&p))
    {
        push_lib(exe_lib);
    }

    if let Some(root) = steam_root.clone() {
        let vdf = root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(content) = fs::read_to_string(&vdf) {
            for lib in parse_library_folders_vdf(&content) {
                push_lib(lib);
            }
        }
        push_lib(root);
    }

    let mut workshop_dirs: Vec<PathBuf> = Vec::new();
    let mut seen_ws: HashSet<String> = HashSet::new();
    let mut acf_map: HashMap<String, AcfWorkshopItemMeta> = HashMap::new();

    let mut push_ws_dir = |p: PathBuf| {
        let key = p.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
        if p.is_dir() && seen_ws.insert(key) {
            workshop_dirs.push(p);
        }
    };

    if let Some(custom) = custom_dir.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        push_ws_dir(PathBuf::from(custom));
    }
    if let Ok(env_ws) = std::env::var("JYX3_STEAM_WORKSHOP_DIR") {
        let trimmed = env_ws.trim();
        if !trimmed.is_empty() {
            push_ws_dir(PathBuf::from(trimmed));
        }
    }

    for lib in &library_roots {
        let workshop_base = lib.join("steamapps").join("workshop");
        let acf_path = workshop_base.join(format!("appworkshop_{app_id}.acf"));
        if let Ok(acf_content) = fs::read_to_string(&acf_path) {
            for (k, v) in parse_appworkshop_acf(&acf_content) {
                acf_map.entry(k).or_insert(v);
            }
        }
        let content_dir = workshop_base.join("content").join(app_id.to_string());
        if content_dir.is_dir() {
            push_ws_dir(content_dir);
        }
    }

    (steam_root, workshop_dirs, acf_map)
}

// ---------- Installed Workshop directory inspector ----------

#[derive(Debug, Clone, Default)]
pub struct InspectedWorkshopDir {
    pub compatibility: String,
    pub project_path: Option<String>,
    pub project_format: Option<String>,
    pub mod_id: Option<String>,
    pub mod_name: Option<String>,
    pub mod_version: Option<String>,
    pub mod_author: Option<String>,
    pub mod_description: Option<String>,
    pub mod_tags: Vec<String>,
    pub mod_cover_path: Option<String>,
    pub mod_logo_path: Option<String>,
    pub mod_protected: bool,
}

#[derive(Debug, Clone, Default)]
struct ParsedManifestMeta {
    mod_id: Option<String>,
    mod_name: Option<String>,
    mod_version: Option<String>,
    mod_author: Option<String>,
    mod_description: Option<String>,
    mod_tags: Vec<String>,
    mod_cover_path: Option<String>,
    mod_logo_path: Option<String>,
    mod_protected: bool,
}

fn is_protected_mod_json(json: &Value) -> bool {
    json.get("protected").and_then(|v| v.as_bool()) == Some(true)
        || json.get("format").and_then(|v| v.as_str()) == Some("jyx3-protected-mod/v1")
}

fn extract_cover_and_logo(json: &Value, project_dir: Option<&Path>) -> (Option<String>, Option<String>) {
    let meta = json.get("meta");
    let jyx2_meta = json.get("jyx2Meta");
    let non_empty = |v: Option<&Value>| {
        v.and_then(|x| x.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let raw_bg = non_empty(meta.and_then(|m| m.get("coverUrl")))
        .or_else(|| non_empty(jyx2_meta.and_then(|m| m.get("titleBgUrl"))));
    let logo = non_empty(jyx2_meta.and_then(|m| m.get("titleLogoUrl")));

    let cover = match (raw_bg, project_dir) {
        (Some(bg), Some(dir)) if bg.ends_with("-bg.png") => {
            let banner = format!("{}-banner.png", bg.trim_end_matches("-bg.png"));
            let rel = banner.trim_start_matches('/');
            if dir.join(rel).is_file() {
                Some(banner)
            } else {
                Some(bg)
            }
        }
        (other, _) => other,
    };
    (cover, logo)
}

const MAX_SUBSCRIBED_ITEMS: u32 = 4096;
const MAX_MANIFEST_READ_BYTES: u64 = 4 * 1024 * 1024;
const MAX_XML_READ_BYTES: u64 = 2 * 1024 * 1024;
const MAX_SINGLE_FILE_FULL_PARSE_BYTES: u64 = 8 * 1024 * 1024;
const LARGE_SINGLE_FILE_HEADER_BYTES: usize = 256 * 1024;

fn read_text_with_limit(path: &Path, max_bytes: u64) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > max_bytes {
        return None;
    }
    fs::read_to_string(path).ok()
}

fn parsed_meta_from_json_value(json: &Value, project_dir: Option<&Path>) -> ParsedManifestMeta {
    let meta = json.get("meta").unwrap_or(json);
    let get_str = |k: &str| {
        meta.get(k)
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let mut mod_tags: Vec<String> = Vec::new();
    if let Some(arr) = meta.get("tags").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(tag) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                if !mod_tags.iter().any(|existing| existing == tag) {
                    mod_tags.push(tag.to_string());
                }
            }
        }
    }
    let (mod_cover_path, mod_logo_path) = extract_cover_and_logo(json, project_dir);
    ParsedManifestMeta {
        mod_id: get_str("id"),
        mod_name: get_str("name"),
        mod_version: get_str("version"),
        mod_author: get_str("author"),
        mod_description: get_str("description"),
        mod_tags,
        mod_cover_path,
        mod_logo_path,
        mod_protected: is_protected_mod_json(json),
    }
}

fn read_manifest_meta(manifest_path: &Path) -> Option<ParsedManifestMeta> {
    let raw = read_text_with_limit(manifest_path, MAX_MANIFEST_READ_BYTES)?;
    let trimmed = raw.trim_start_matches('\u{feff}');
    let json: Value = serde_json::from_str(trimmed).ok()?;
    Some(parsed_meta_from_json_value(&json, manifest_path.parent()))
}

fn extract_json_object_after_key<'a>(src: &'a str, key: &str) -> Option<&'a str> {
    let bytes = src.as_bytes();
    let needle = format!("\"{key}\"");
    let mut search_from = 0usize;
    let mut depth = 0i32;
    let mut in_string = false;
    let mut escape = false;
    let mut i = 0usize;

    while i < bytes.len() {
        let b = bytes[i];
        if in_string {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        match b {
            b'"' => {
                if depth == 1 && src[i..].starts_with(&needle) {
                    let mut j = i + needle.len();
                    while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    if j < bytes.len() && bytes[j] == b':' {
                        j += 1;
                        while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                            j += 1;
                        }
                        if j < bytes.len() && bytes[j] == b'{' {
                            search_from = j;
                            break;
                        }
                    }
                }
                in_string = true;
            }
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth <= 0 {
                    return None;
                }
            }
            _ => {}
        }
        i += 1;
    }

    if search_from == 0 {
        return None;
    }
    let mut obj_depth = 0i32;
    in_string = false;
    escape = false;
    let mut k = search_from;
    while k < bytes.len() {
        let b = bytes[k];
        if in_string {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_string = false;
            }
            k += 1;
            continue;
        }
        match b {
            b'"' => in_string = true,
            b'{' => obj_depth += 1,
            b'}' => {
                obj_depth -= 1;
                if obj_depth == 0 {
                    return Some(&src[search_from..=k]);
                }
            }
            _ => {}
        }
        k += 1;
    }
    None
}

fn parse_large_single_file_mod_meta_prefix(buf: &[u8]) -> Option<ParsedManifestMeta> {
    if buf.is_empty() {
        return None;
    }
    let prefix = String::from_utf8_lossy(buf);
    let trimmed = prefix.trim_start_matches('\u{feff}');
    if !trimmed.trim_start().starts_with('{') {
        return None;
    }
    let has_protected_marker = trimmed.contains("\"jyx3-protected-mod/v1\"")
        || trimmed.contains("\"protected\":true")
        || trimmed.contains("\"protected\": true");
    let has_mod_marker = has_protected_marker
        || trimmed.contains("\"scenes\"")
        || trimmed.contains("\"startSceneId\"")
        || trimmed.contains("\"protagonistId\"")
        || trimmed.contains("\"payload\"");
    if !has_mod_marker {
        return None;
    }
    if let Some(meta_slice) = extract_json_object_after_key(trimmed, "meta") {
        if let Ok(meta_val) = serde_json::from_str::<Value>(meta_slice) {
            if meta_val.is_object() {
                let wrapped = if has_protected_marker {
                    serde_json::json!({ "meta": meta_val, "protected": true })
                } else {
                    serde_json::json!({ "meta": meta_val })
                };
                return Some(parsed_meta_from_json_value(&wrapped, None));
            }
        }
    }
    Some(ParsedManifestMeta {
        mod_protected: has_protected_marker,
        ..Default::default()
    })
}

fn read_large_single_file_mod_meta(json_path: &Path) -> Option<ParsedManifestMeta> {
    use std::io::Read;
    let fname = json_path.file_name()?.to_string_lossy().to_ascii_lowercase();
    if !fname.ends_with(".jyx3mod.json") {
        return None;
    }
    let mut file = fs::File::open(json_path).ok()?;
    let mut buf = vec![0u8; LARGE_SINGLE_FILE_HEADER_BYTES];
    let mut read_total = 0usize;
    while read_total < buf.len() {
        match file.read(&mut buf[read_total..]) {
            Ok(0) => break,
            Ok(n) => read_total += n,
            Err(_) => return None,
        }
    }
    buf.truncate(read_total);
    parse_large_single_file_mod_meta_prefix(&buf)
}

fn read_single_file_mod_meta(json_path: &Path) -> Option<ParsedManifestMeta> {
    let meta = fs::metadata(json_path).ok()?;
    if !meta.is_file() {
        return None;
    }
    if meta.len() > MAX_SINGLE_FILE_FULL_PARSE_BYTES {
        return read_large_single_file_mod_meta(json_path);
    }
    let raw = fs::read_to_string(json_path).ok()?;
    let trimmed = raw.trim_start_matches('\u{feff}');
    let json: Value = serde_json::from_str(trimmed).ok()?;
    let mod_meta = json.get("meta")?;
    if !mod_meta.is_object() {
        return None;
    }
    let is_plain_mod = json.get("scenes").map(|v| v.is_array()).unwrap_or(false);
    let is_protected_env =
        is_protected_mod_json(&json) && json.get("payload").map(|v| v.is_string()).unwrap_or(false);
    if !is_plain_mod && !is_protected_env {
        return None;
    }
    Some(parsed_meta_from_json_value(&json, None))
}

fn extract_xml_tag(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = xml.find(&open)? + open.len();
    let end = xml[start..].find(&close)? + start;
    let val = xml[start..end].trim().to_string();
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

fn decode_xml_entities(raw: &str) -> String {
    raw.replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&#xD;&#xA;", "\n")
        .replace("&#xA;", "\n")
        .replace("&#10;", "\n")
        .replace("&#13;", "")
        .replace("&amp;", "&")
}

fn extract_xml_attr(xml: &str, attr: &str) -> Option<String> {
    let needle = format!("{attr}=");
    let bytes = xml.as_bytes();
    let mut cursor = 0usize;
    while let Some(rel) = xml[cursor..].find(&needle) {
        let pos = cursor + rel;
        let prev_ok = pos == 0
            || bytes[pos - 1].is_ascii_whitespace()
            || bytes[pos - 1] == b'<';
        let after = pos + needle.len();
        if prev_ok && after < bytes.len() && (bytes[after] == b'"' || bytes[after] == b'\'') {
            let quote = bytes[after] as char;
            let val_start = after + 1;
            if let Some(end_rel) = xml[val_start..].find(quote) {
                let raw = xml[val_start..val_start + end_rel].trim();
                let decoded = decode_xml_entities(raw).trim().to_string();
                return (!decoded.is_empty()).then_some(decoded);
            }
            return None;
        }
        cursor = after;
    }
    None
}

fn is_legacy_jyx2_dir_entries(dir: &Path) -> (bool, Vec<PathBuf>) {
    let mut has_legacy_ab = false;
    let mut xml_files = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return (false, xml_files);
    };
    for ent in entries.flatten() {
        let p = ent.path();
        if !p.is_file() {
            continue;
        }
        let lower = ent.file_name().to_string_lossy().to_ascii_lowercase();
        if lower.ends_with(".xml") {
            xml_files.push(p);
        } else if lower.ends_with("_mod")
            || lower.ends_with("_maps")
            || (lower.ends_with(".manifest") && lower != "mod.manifest.json")
        {
            has_legacy_ab = true;
        }
    }
    (has_legacy_ab, xml_files)
}

fn parse_legacy_xml_meta(xml_files: &[PathBuf]) -> (bool, ParsedManifestMeta) {
    let mut matched_legacy_xml = false;
    let mut meta = ParsedManifestMeta::default();
    for xf in xml_files {
        let Some(xml) = read_text_with_limit(xf, MAX_XML_READ_BYTES) else {
            continue;
        };
        if xml.contains("<GameModInfo") || xml.contains("<ModItem") {
            matched_legacy_xml = true;
        }
        let get_field = |name: &str| extract_xml_tag(&xml, name).or_else(|| extract_xml_attr(&xml, name));
        meta.mod_name = meta.mod_name.or_else(|| get_field("Name"));
        meta.mod_id = meta.mod_id.or_else(|| get_field("Id").or_else(|| get_field("ModId")));
        meta.mod_version = meta.mod_version.or_else(|| get_field("Version"));
        meta.mod_author = meta.mod_author.or_else(|| get_field("Author"));
        meta.mod_description = meta.mod_description.or_else(|| get_field("Desc"));
        if meta.mod_name.is_some() {
            break;
        }
    }
    (matched_legacy_xml, meta)
}

pub fn inspect_workshop_install_dir(dir: &Path) -> InspectedWorkshopDir {
    if !dir.exists() || !dir.is_dir() {
        return InspectedWorkshopDir {
            compatibility: "not-installed".to_string(),
            ..Default::default()
        };
    }

    // 1. Root is a JYX3 multi-file directory project
    let root_manifest = dir.join("mod.manifest.json");
    if root_manifest.is_file() {
        let meta = read_manifest_meta(&root_manifest).unwrap_or_default();
        return InspectedWorkshopDir {
            compatibility: "jyx3-directory".to_string(),
            project_path: Some(dir.to_string_lossy().to_string()),
            project_format: Some("directory".to_string()),
            mod_id: meta.mod_id,
            mod_name: meta.mod_name,
            mod_version: meta.mod_version,
            mod_author: meta.mod_author,
            mod_description: meta.mod_description,
            mod_tags: meta.mod_tags,
            mod_cover_path: meta.mod_cover_path,
            mod_logo_path: meta.mod_logo_path,
            mod_protected: meta.mod_protected,
        };
    }

    // 2. Immediate subdirectory contains mod.manifest.json
    if let Ok(entries) = fs::read_dir(dir) {
        let mut sub_dirs: Vec<PathBuf> = Vec::new();
        let mut json_files: Vec<PathBuf> = Vec::new();
        let mut xml_files: Vec<PathBuf> = Vec::new();
        let mut has_legacy_ab = false;

        for ent in entries.flatten() {
            let p = ent.path();
            let fname = ent.file_name().to_string_lossy().to_string();
            let lower = fname.to_ascii_lowercase();
            if p.is_dir() {
                sub_dirs.push(p);
            } else if p.is_file() {
                if lower.ends_with(".json")
                    && lower != "catalog.json"
                    && lower != ".jyx3-project.json"
                    && lower != "package.json"
                {
                    json_files.push(p);
                } else if lower.ends_with(".xml") {
                    xml_files.push(p);
                } else if lower.ends_with("_mod")
                    || lower.ends_with("_maps")
                    || (lower.ends_with(".manifest") && lower != "mod.manifest.json")
                {
                    has_legacy_ab = true;
                }
            }
        }

        for sub in &sub_dirs {
            let sub_manifest = sub.join("mod.manifest.json");
            if sub_manifest.is_file() {
                let meta = read_manifest_meta(&sub_manifest).unwrap_or_default();
                return InspectedWorkshopDir {
                    compatibility: "jyx3-directory".to_string(),
                    project_path: Some(sub.to_string_lossy().to_string()),
                    project_format: Some("directory".to_string()),
                    mod_id: meta.mod_id,
                    mod_name: meta.mod_name,
                    mod_version: meta.mod_version,
                    mod_author: meta.mod_author,
                    mod_description: meta.mod_description,
                    mod_tags: meta.mod_tags,
                    mod_cover_path: meta.mod_cover_path,
                    mod_logo_path: meta.mod_logo_path,
                    mod_protected: meta.mod_protected,
                };
            }
            if let Ok(sub_ents) = fs::read_dir(sub) {
                let mut sub_pkgs: Vec<PathBuf> = sub_ents
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| {
                        p.is_file()
                            && p.file_name()
                                .map(|n| n.to_string_lossy().to_ascii_lowercase().ends_with(".jyx3mod.json"))
                                .unwrap_or(false)
                    })
                    .collect();
                sub_pkgs.sort();
                for jf in &sub_pkgs {
                    if let Some(meta) = read_single_file_mod_meta(jf) {
                        return InspectedWorkshopDir {
                            compatibility: "jyx3-single-file".to_string(),
                            project_path: Some(jf.to_string_lossy().to_string()),
                            project_format: Some("single-file".to_string()),
                            mod_id: meta.mod_id,
                            mod_name: meta.mod_name,
                            mod_version: meta.mod_version,
                            mod_author: meta.mod_author,
                            mod_description: meta.mod_description,
                            mod_tags: meta.mod_tags,
                            mod_cover_path: meta.mod_cover_path,
                            mod_logo_path: meta.mod_logo_path,
                            mod_protected: meta.mod_protected,
                        };
                    }
                }
            }
        }

        let has_jyx3_single_file_ext = json_files.iter().any(|p| {
            p.file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase().ends_with(".jyx3mod.json"))
                .unwrap_or(false)
        });
        let (matched_legacy_xml, legacy_meta) = if !xml_files.is_empty() {
            parse_legacy_xml_meta(&xml_files)
        } else {
            (false, ParsedManifestMeta::default())
        };

        // 3. Explicit legacy JYX2 Unity AssetBundle / GameModInfo XML without *.jyx3mod.json:
        // classify early so we never attempt to parse unrelated JSON files inside v1.x mods.
        if (has_legacy_ab || matched_legacy_xml) && !has_jyx3_single_file_ext {
            return InspectedWorkshopDir {
                compatibility: "legacy-jyx2".to_string(),
                project_path: None,
                project_format: None,
                mod_id: legacy_meta.mod_id,
                mod_name: legacy_meta.mod_name,
                mod_version: legacy_meta.mod_version,
                mod_author: legacy_meta.mod_author,
                mod_description: legacy_meta.mod_description,
                mod_tags: Vec::new(),
                mod_cover_path: None,
                mod_logo_path: None,
                mod_protected: false,
            };
        }

        // 4. Immediate single-file *.jyx3mod.json / ModPackage .json
        json_files.sort_by(|a, b| {
            let a_pref = a.to_string_lossy().to_ascii_lowercase().ends_with(".jyx3mod.json");
            let b_pref = b.to_string_lossy().to_ascii_lowercase().ends_with(".jyx3mod.json");
            b_pref.cmp(&a_pref).then_with(|| a.cmp(b))
        });
        for jf in &json_files {
            if let Some(meta) = read_single_file_mod_meta(jf) {
                return InspectedWorkshopDir {
                    compatibility: "jyx3-single-file".to_string(),
                    project_path: Some(jf.to_string_lossy().to_string()),
                    project_format: Some("single-file".to_string()),
                    mod_id: meta.mod_id,
                    mod_name: meta.mod_name,
                    mod_version: meta.mod_version,
                    mod_author: meta.mod_author,
                    mod_description: meta.mod_description,
                    mod_tags: meta.mod_tags,
                    mod_cover_path: meta.mod_cover_path,
                    mod_logo_path: meta.mod_logo_path,
                    mod_protected: meta.mod_protected,
                };
            }
        }

        // 5. catalog.json
        if dir.join("catalog.json").is_file() {
            return InspectedWorkshopDir {
                compatibility: "jyx3-catalog".to_string(),
                project_path: Some(dir.to_string_lossy().to_string()),
                project_format: Some("directory".to_string()),
                ..Default::default()
            };
        }

        // 6. Remaining top-level legacy XML files
        if !xml_files.is_empty() || has_legacy_ab {
            return InspectedWorkshopDir {
                compatibility: "legacy-jyx2".to_string(),
                project_path: None,
                project_format: None,
                mod_id: legacy_meta.mod_id,
                mod_name: legacy_meta.mod_name,
                mod_version: legacy_meta.mod_version,
                mod_author: legacy_meta.mod_author,
                mod_description: legacy_meta.mod_description,
                mod_tags: Vec::new(),
                mod_cover_path: None,
                mod_logo_path: None,
                mod_protected: false,
            };
        }

        // 7. Nested (1-level) legacy JYX2 Unity AssetBundle / XML directory
        for sub in &sub_dirs {
            let (sub_has_ab, sub_xmls) = is_legacy_jyx2_dir_entries(sub);
            if sub_has_ab || !sub_xmls.is_empty() {
                let (sub_matched_xml, sub_meta) = parse_legacy_xml_meta(&sub_xmls);
                if sub_has_ab || sub_matched_xml || !sub_xmls.is_empty() {
                    return InspectedWorkshopDir {
                        compatibility: "legacy-jyx2".to_string(),
                        project_path: None,
                        project_format: None,
                        mod_id: sub_meta.mod_id,
                        mod_name: sub_meta.mod_name,
                        mod_version: sub_meta.mod_version,
                        mod_author: sub_meta.mod_author,
                        mod_description: sub_meta.mod_description,
                        mod_tags: Vec::new(),
                        mod_cover_path: None,
                        mod_logo_path: None,
                        mod_protected: false,
                    };
                }
            }
        }

        // 8. ZIP MOD packages in root or 1-level wrapper subdir (#row355).
        // Skip `media_pack*.zip` sidecars so expansion packs are never mistaken for the MOD itself.
        let mut zip_candidates: Vec<PathBuf> = Vec::new();
        let collect_zips = |folder: &Path, out: &mut Vec<PathBuf>| {
            if let Ok(ents) = fs::read_dir(folder) {
                for ent in ents.flatten() {
                    let p = ent.path();
                    if !p.is_file() {
                        continue;
                    }
                    let lower = ent.file_name().to_string_lossy().to_ascii_lowercase();
                    if lower.ends_with(".zip") && !lower.starts_with("media_pack") {
                        out.push(p);
                    }
                }
            }
        };
        collect_zips(dir, &mut zip_candidates);
        for sub in &sub_dirs {
            collect_zips(sub, &mut zip_candidates);
        }
        zip_candidates.sort_by(|a, b| {
            let a_pref = a.to_string_lossy().to_ascii_lowercase().ends_with(".jyx3mod.zip");
            let b_pref = b.to_string_lossy().to_ascii_lowercase().ends_with(".jyx3mod.zip");
            b_pref.cmp(&a_pref).then_with(|| a.cmp(b))
        });
        for zp in &zip_candidates {
            if let Some(meta) = read_zip_mod_meta(zp) {
                return InspectedWorkshopDir {
                    compatibility: "jyx3-single-file".to_string(),
                    project_path: Some(zp.to_string_lossy().to_string()),
                    project_format: Some("single-file".to_string()),
                    mod_id: meta.mod_id,
                    mod_name: meta.mod_name,
                    mod_version: meta.mod_version,
                    mod_author: meta.mod_author,
                    mod_description: meta.mod_description,
                    mod_tags: meta.mod_tags,
                    mod_cover_path: None,
                    mod_logo_path: None,
                    mod_protected: meta.mod_protected,
                };
            }
        }
    }

    InspectedWorkshopDir {
        compatibility: "unknown".to_string(),
        ..Default::default()
    }
}

/// Zero-extraction central-directory inspection of a `.zip` Workshop package (#row355).
/// Recognizes multi-file projects (`mod.manifest.json`) and single-file MODs (`*.jyx3mod.json` /
/// `mod.json`) up to 2 wrapper directory levels deep while ignoring media packs / unrelated zips.
fn read_zip_mod_meta(zip_path: &Path) -> Option<ParsedManifestMeta> {
    let fname_lower = zip_path
        .file_name()?
        .to_string_lossy()
        .to_ascii_lowercase();
    if fname_lower.starts_with("media_pack") || !fname_lower.ends_with(".zip") {
        return None;
    }
    let file = fs::File::open(zip_path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;

    let mut manifest_entry: Option<(usize, usize)> = None;
    let mut single_json_entry: Option<(usize, usize, usize)> = None;
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index_raw(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let norm = entry.name().replace('\\', "/");
        let lower = norm.to_ascii_lowercase();
        if lower.contains("__macosx/") || lower.starts_with(".git/") || lower.contains("/.git/") {
            continue;
        }
        let segs: Vec<&str> = norm.trim_start_matches('/').split('/').collect();
        if segs.len() > 3 {
            continue;
        }
        let base = segs.last().copied().unwrap_or("").to_ascii_lowercase();
        if base == "mod.manifest.json" {
            let depth = segs.len();
            if manifest_entry.as_ref().map(|(d, _)| depth < *d).unwrap_or(true) {
                manifest_entry = Some((depth, i));
            }
        } else if base.ends_with(".jyx3mod.json") || base == "mod.json" {
            let rank = if base.ends_with(".jyx3mod.json") { 0 } else { 1 };
            let depth = segs.len();
            if single_json_entry
                .as_ref()
                .map(|(r, d, _)| (rank, depth) < (*r, *d))
                .unwrap_or(true)
            {
                single_json_entry = Some((rank, depth, i));
            }
        }
    }

    if let Some((_, idx)) = manifest_entry {
        use std::io::Read;
        let entry = archive.by_index(idx).ok()?;
        let mut raw = String::new();
        entry.take(2 * 1024 * 1024).read_to_string(&mut raw).ok()?;
        let trimmed = raw.trim_start_matches('\u{feff}');
        let json: Value = serde_json::from_str(trimmed).ok()?;
        return Some(parsed_meta_from_json_value(&json, None));
    }

    if let Some((_, _, idx)) = single_json_entry {
        use std::io::Read;
        let entry = archive.by_index(idx).ok()?;
        let size = entry.size();
        if size <= MAX_SINGLE_FILE_FULL_PARSE_BYTES {
            let mut raw = String::new();
            entry.take(MAX_SINGLE_FILE_FULL_PARSE_BYTES + 1).read_to_string(&mut raw).ok()?;
            let trimmed = raw.trim_start_matches('\u{feff}');
            let json: Value = serde_json::from_str(trimmed).ok()?;
            let mod_meta = json.get("meta")?;
            if !mod_meta.is_object() {
                return None;
            }
            let is_plain_mod = json.get("scenes").map(|v| v.is_array()).unwrap_or(false);
            let is_protected_env = is_protected_mod_json(&json)
                && json.get("payload").map(|v| v.is_string()).unwrap_or(false);
            if !is_plain_mod && !is_protected_env {
                return None;
            }
            return Some(parsed_meta_from_json_value(&json, None));
        } else {
            let mut buf = Vec::with_capacity(64 * 1024);
            entry.take(LARGE_SINGLE_FILE_HEADER_BYTES as u64).read_to_end(&mut buf).ok()?;
            return parse_large_single_file_mod_meta_prefix(&buf);
        }
    }
    None
}

// ---------- Steam Web API (Browse + GetPublishedFileDetails) ----------

#[derive(Debug, Clone, Default)]
struct WebPublishedFileDetail {
    #[allow(dead_code)]
    published_file_id: String,
    title: String,
    description: String,
    preview_url: Option<String>,
    file_size_bytes: Option<u64>,
    time_created: Option<u64>,
    time_updated: Option<u64>,
    subscriptions: Option<u64>,
    favorited: Option<u64>,
    views: Option<u64>,
    tags: Vec<String>,
    creator_id: Option<String>,
    author_name: Option<String>,
    votes_up: Option<u64>,
    votes_down: Option<u64>,
    vote_score: Option<f32>,
    is_jyx3_metadata: bool,
    visibility: Option<String>,
}

pub fn extract_workshop_ids_from_html(html: &str) -> Vec<String> {
    let mut ids = Vec::new();
    let mut seen = HashSet::new();
    let marker = "sharedfiles/filedetails/?id=";
    let mut cursor = 0usize;
    while let Some(rel) = html[cursor..].find(marker) {
        let start = cursor + rel + marker.len();
        let digits: String = html[start..]
            .chars()
            .take_while(|c| c.is_ascii_digit())
            .collect();
        if digits.len() >= 6 && seen.insert(digits.clone()) {
            ids.push(digits);
        }
        cursor = start;
    }
    ids
}

fn percent_encode_query(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(8))
        .user_agent("JYX3-Desktop/0.1 (SteamWorkshopClient)")
        .build()
        .map_err(|e| format!("无法创建 HTTP 客户端: {e}"))
}

/// Items per page of the Steam community browse page used by the offline (no SDK) fallback.
const WEB_BROWSE_PER_PAGE: u32 = 30;

async fn fetch_browse_workshop_ids(
    client: &reqwest::Client,
    app_id: u32,
    sort: &str,
    page: u32,
    search: Option<&str>,
    required_tags: &[String],
    trend_days: Option<u32>,
) -> Result<(Vec<String>, bool), String> {
    let browse_sort = match sort {
        "subscribers" => "totaluniquesubscribers",
        "recent" => "mostrecent",
        "toprated" => "toprated",
        "relevance" => "textsearch",
        _ => "trend",
    };
    let page_num = page.max(1);
    let mut url = format!(
        "https://steamcommunity.com/workshop/browse/?appid={app_id}&browsesort={browse_sort}&section=readytouseitems&actualsort={browse_sort}&p={page_num}&numperpage={WEB_BROWSE_PER_PAGE}"
    );
    if browse_sort == "trend" {
        let days = trend_days.filter(|d| *d > 0).unwrap_or(7);
        url.push_str(&format!("&days={days}"));
    }
    if let Some(q) = search.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        url.push_str("&searchtext=");
        url.push_str(&percent_encode_query(q));
    }
    for tag in required_tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        url.push_str("&requiredtags%5B%5D=");
        url.push_str(&percent_encode_query(tag));
    }

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("连接 Steam 创意工坊失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Steam 创意工坊返回 HTTP {}", resp.status().as_u16()));
    }
    let html = resp
        .text()
        .await
        .map_err(|e| format!("读取 Steam 创意工坊响应失败: {e}"))?;
    let ids = extract_workshop_ids_from_html(&html);
    let has_more = web_browse_has_next_page(&html, page_num, ids.len());
    Ok((ids, has_more))
}

/// A full page means there may be more; otherwise trust only an explicit `p=<next>` paging link.
fn web_browse_has_next_page(html: &str, page: u32, found: usize) -> bool {
    if found as u32 >= WEB_BROWSE_PER_PAGE {
        return true;
    }
    let next = page + 1;
    ["&p=", "?p=", "&amp;p="].iter().any(|prefix| {
        let needle = format!("{prefix}{next}");
        html.match_indices(&needle).any(|(idx, _)| {
            !html[idx + needle.len()..]
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_digit())
        })
    })
}

async fn fetch_published_file_details(
    client: &reqwest::Client,
    app_id: u32,
    ids: &[String],
) -> Result<HashMap<String, WebPublishedFileDetail>, String> {
    let mut result = HashMap::new();
    if ids.is_empty() {
        return Ok(result);
    }

    for chunk in ids.chunks(40) {
        let mut body = format!("itemcount={}", chunk.len());
        for (idx, id) in chunk.iter().enumerate() {
            body.push_str(&format!("&publishedfileids[{idx}]={id}"));
        }

        let resp = client
            .post("https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/")
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
            .map_err(|e| format!("请求 Steam Web API 失败: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Steam Web API 返回 HTTP {}", resp.status().as_u16()));
        }
        let json: Value = resp
            .json()
            .await
            .map_err(|e| format!("解析 Steam Web API 响应失败: {e}"))?;
        let Some(details) = json
            .get("response")
            .and_then(|r| r.get("publishedfiledetails"))
            .and_then(|d| d.as_array())
        else {
            continue;
        };

        for item in details {
            let Some(file_id) = item
                .get("publishedfileid")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
            else {
                continue;
            };
            let api_result = item.get("result").and_then(|v| v.as_i64()).unwrap_or(1);
            if api_result != 1 {
                continue;
            }
            let consumer_app = item.get("consumer_app_id").and_then(|v| {
                v.as_u64()
                    .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
            });
            if consumer_app.is_some_and(|c| c != app_id as u64) {
                continue;
            }
            let title = item
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let description = item
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let preview_url = item
                .get("preview_url")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let parse_u64 = |field: &str| -> Option<u64> {
                item.get(field).and_then(|v| {
                    v.as_u64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
                })
            };
            let tags = item
                .get("tags")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|t| t.get("tag").and_then(|s| s.as_str()))
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let creator_id = item
                .get("creator")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            result.insert(
                file_id.clone(),
                WebPublishedFileDetail {
                    published_file_id: file_id,
                    title,
                    description,
                    preview_url,
                    file_size_bytes: parse_u64("file_size"),
                    time_created: parse_u64("time_created"),
                    time_updated: parse_u64("time_updated"),
                    subscriptions: parse_u64("subscriptions"),
                    favorited: parse_u64("favorited"),
                    views: parse_u64("views"),
                    tags,
                    creator_id,
                    ..Default::default()
                },
            );
        }
    }
    Ok(result)
}

// ---------- URL allowlist guard ----------

pub fn is_allowed_external_url(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.starts_with("https://store.steampowered.com/")
        || trimmed.starts_with("https://steamcommunity.com/")
        || trimmed.starts_with("https://github.com/jynew/")
        || trimmed == "https://github.com/jynew"
        || trimmed.starts_with("steam://store/")
        || trimmed.starts_with("steam://url/SteamWorkshopPage/")
        || trimmed.starts_with("steam://url/CommunityFilePage/")
}

// ---------- High-level public operations ----------

/// Steam Workshop content directories for this app, granted read-only by the path guard.
pub fn workshop_content_dirs() -> Vec<PathBuf> {
    let mut dirs = discover_steam_workshop_dirs(resolve_steam_app_id(), None).1;
    let mut seen: HashSet<String> = dirs
        .iter()
        .map(|p| p.to_string_lossy().replace('\\', "/").to_ascii_lowercase())
        .collect();
    // Non-blocking supplement: if the SDK is already connected, include `<content>/<app_id>`
    // parents of installed items reported by Steamworks (no new init / network calls).
    let mgr = global_steam_manager();
    if mgr.sdk_snapshot().1 {
        for item in mgr.query_subscribed_items() {
            if let Some(install_dir) = item.install_dir {
                let p = PathBuf::from(install_dir);
                if let Some(content_parent) = p.parent() {
                    let key = content_parent
                        .to_string_lossy()
                        .replace('\\', "/")
                        .to_ascii_lowercase();
                    if content_parent.is_dir() && seen.insert(key) {
                        dirs.push(content_parent.to_path_buf());
                    }
                }
            }
        }
    }
    dirs
}

pub fn get_status(custom_workshop_dir: Option<&str>) -> SteamWorkshopStatus {
    let mgr = global_steam_manager();
    mgr.ensure_initialized(false);
    let app_id = mgr.app_id();
    let (sdk_available, sdk_connected, steam_running, steam_id) = mgr.sdk_snapshot();
    let sdk_items = mgr.query_subscribed_items();
    let (steam_root, workshop_dirs, acf_map) = discover_steam_workshop_dirs(app_id, custom_workshop_dir);

    let mut installed_ids: HashSet<String> = HashSet::new();
    for item in &sdk_items {
        if item.installed {
            installed_ids.insert(item.file_id.to_string());
        }
    }
    for dir in &workshop_dirs {
        if let Ok(entries) = fs::read_dir(dir) {
            for ent in entries.flatten() {
                if ent.path().is_dir() {
                    let name = ent.file_name().to_string_lossy().to_string();
                    if name.chars().all(|c| c.is_ascii_digit()) && !name.is_empty() {
                        installed_ids.insert(name);
                    }
                }
            }
        }
    }

    let subscribed_count = if sdk_connected {
        sdk_items.len()
    } else {
        acf_map.len().max(installed_ids.len())
    };
    let installed_count = installed_ids.len();

    let message = if sdk_connected {
        format!(
            "已直连 Steam 客户端（AppID {app_id}），已订阅 {subscribed_count} 项，本地已安装 {installed_count} 项"
        )
    } else if !sdk_available {
        format!(
            "离线/目录模式（未找到 steam_api64.dll）：已发现 {installed_count} 项本地工坊内容，并可在线浏览 Steam 创意工坊"
        )
    } else if steam_running {
        format!(
            "检测到 Steam 正在运行但尚未建立游戏会话（请确认账号库含 AppID {app_id} 或点击重连）；当前已整合在线创意工坊与本地目录"
        )
    } else {
        "未检测到运行中的 Steam 客户端；已自动整合并可浏览 Steam 创意工坊与本地工坊目录，启动 Steam 后可一键直连订阅下载".to_string()
    };

    SteamWorkshopStatus {
        app_id,
        sdk_available,
        sdk_connected,
        steam_running,
        steam_id,
        steam_path: steam_root.map(|p| p.to_string_lossy().to_string()),
        workshop_dirs: workshop_dirs
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect(),
        subscribed_count,
        installed_count,
        custom_workshop_dir: custom_workshop_dir
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        message,
    }
}

pub fn reconnect(custom_workshop_dir: Option<&str>) -> SteamWorkshopStatus {
    let mgr = global_steam_manager();
    mgr.ensure_initialized(true);
    get_status(custom_workshop_dir)
}

/// What this machine knows about Workshop items without asking the network:
/// SDK subscription state, the Steam library `.acf` manifest, and installed content folders.
struct LocalWorkshopState {
    sdk_map: HashMap<String, SdkWorkshopItemInfo>,
    acf_map: HashMap<String, AcfWorkshopItemMeta>,
    disk_dirs: HashMap<String, PathBuf>,
    /// A live SDK session makes `sdk_map` authoritative for subscription state.
    sdk_live: bool,
}

fn workshop_dir_mtime(path: &Path) -> std::time::SystemTime {
    let manifest = path.join("mod.manifest.json");
    fs::metadata(&manifest)
        .and_then(|m| m.modified())
        .or_else(|_| fs::metadata(path).and_then(|m| m.modified()))
        .unwrap_or(std::time::UNIX_EPOCH)
}

fn collect_local_workshop_state(
    mgr: &SteamSdkManager,
    app_id: u32,
    custom_dir: Option<&str>,
) -> LocalWorkshopState {
    let mut sdk_map: HashMap<String, SdkWorkshopItemInfo> = HashMap::new();
    for item in mgr.query_subscribed_items() {
        sdk_map.insert(item.file_id.to_string(), item);
    }

    let (_steam_root, workshop_dirs, acf_map) = discover_steam_workshop_dirs(app_id, custom_dir);
    let mut disk_dirs: HashMap<String, PathBuf> = HashMap::new();
    for dir in &workshop_dirs {
        if let Ok(entries) = fs::read_dir(dir) {
            for ent in entries.flatten() {
                let p = ent.path();
                if p.is_dir() {
                    let name = ent.file_name().to_string_lossy().to_string();
                    if name.chars().all(|c| c.is_ascii_digit()) && !name.is_empty() {
                        match disk_dirs.get(&name) {
                            Some(existing) if workshop_dir_mtime(existing) >= workshop_dir_mtime(&p) => {}
                            _ => {
                                disk_dirs.insert(name, p);
                            }
                        }
                    }
                }
            }
        }
    }
    for (id, info) in &sdk_map {
        if let Some(dir) = info.install_dir.as_ref() {
            let p = PathBuf::from(dir);
            if p.is_dir() {
                disk_dirs.insert(id.clone(), p);
            }
        }
    }
    LocalWorkshopState {
        sdk_map,
        acf_map,
        disk_dirs,
        sdk_live: mgr.is_connected(),
    }
}

/// Merges remote metadata (Web API or SDK query) with the local install state of one item.
/// Unknown titles and authors are left empty so the UI can show a translated fallback.
fn assemble_item_payload(
    id: &str,
    app_id: u32,
    local: &LocalWorkshopState,
    web: Option<&WebPublishedFileDetail>,
) -> SteamWorkshopItemPayload {
    let sdk = local.sdk_map.get(id);
    let acf = local.acf_map.get(id);
    let disk_path = local.disk_dirs.get(id);

    // With a live SDK session its state is authoritative; disk/acf only fill in offline.
    let sdk_live = local.sdk_live;
    let installed = match sdk {
        Some(s) => s.installed || disk_path.is_some(),
        None => disk_path.is_some() && !sdk_live,
    };
    let subscribed = match sdk {
        Some(s) => s.subscribed,
        None => !sdk_live && (acf.is_some() || disk_path.is_some()),
    };
    let downloading = sdk.map(|s| s.downloading).unwrap_or(false);
    let download_pending = sdk.map(|s| s.download_pending).unwrap_or(false);
    let needs_update = sdk.map(|s| s.needs_update).unwrap_or(false);

    let inspected = match disk_path {
        Some(p) if installed => inspect_workshop_install_dir(p),
        _ => InspectedWorkshopDir {
            compatibility: "not-installed".to_string(),
            ..Default::default()
        },
    };

    let title = web
        .map(|w| w.title.clone())
        .filter(|s| !s.is_empty())
        .or_else(|| inspected.mod_name.clone())
        .unwrap_or_default();
    let description = web
        .map(|w| w.description.clone())
        .filter(|s| !s.is_empty())
        .or_else(|| inspected.mod_description.clone())
        .unwrap_or_default();
    let author = inspected
        .mod_author
        .clone()
        .or_else(|| web.and_then(|w| w.author_name.clone()))
        .unwrap_or_default();

    let source_origin = if sdk.is_some() {
        "subscribed"
    } else if installed {
        "disk"
    } else {
        "browse"
    };

    SteamWorkshopItemPayload {
        published_file_id: id.to_string(),
        app_id,
        title,
        description,
        author,
        preview_url: web.and_then(|w| w.preview_url.clone()),
        tags: web.map(|w| w.tags.clone()).unwrap_or_default(),
        file_size_bytes: web
            .and_then(|w| w.file_size_bytes)
            .or_else(|| sdk.and_then(|s| s.size_on_disk))
            .or_else(|| acf.and_then(|a| a.size)),
        time_created: web.and_then(|w| w.time_created),
        time_updated: web
            .and_then(|w| w.time_updated)
            .or_else(|| sdk.and_then(|s| s.timestamp))
            .or_else(|| acf.and_then(|a| a.time_updated)),
        subscriptions: web.and_then(|w| w.subscriptions),
        favorited: web.and_then(|w| w.favorited),
        views: web.and_then(|w| w.views),
        votes_up: web.and_then(|w| w.votes_up),
        votes_down: web.and_then(|w| w.votes_down),
        vote_score: web.and_then(|w| w.vote_score),
        owner_steam_id: web.and_then(|w| w.creator_id.clone()),
        subscribed,
        installed,
        downloading,
        download_pending,
        needs_update,
        download_bytes: sdk.and_then(|s| s.download_bytes),
        download_total_bytes: sdk.and_then(|s| s.download_total_bytes),
        install_dir: disk_path.map(|p| p.to_string_lossy().to_string()),
        project_path: inspected.project_path,
        project_format: inspected.project_format,
        jyx3_mod_id: inspected.mod_id,
        jyx3_mod_name: inspected.mod_name,
        jyx3_mod_version: inspected.mod_version,
        jyx3_mod_author: inspected.mod_author,
        jyx3_mod_description: inspected.mod_description,
        jyx3_mod_tags: inspected.mod_tags,
        jyx3_mod_cover_path: inspected.mod_cover_path,
        jyx3_mod_logo_path: inspected.mod_logo_path,
        jyx3_mod_protected: inspected.mod_protected,
        jyx3_metadata: web.map(|w| w.is_jyx3_metadata).unwrap_or(false),
        visibility: web.and_then(|w| w.visibility.clone()),
        compatibility: inspected.compatibility,
        source_origin: source_origin.to_string(),
    }
}

/// The player's Workshop library: subscribed items and installed content folders, enriched with
/// Web API metadata. `include_browse` additionally appends one page of the public browse list
/// (legacy behaviour; the Workshop page uses `query_workshop` instead).
pub async fn sync_workshop(opts: SteamWorkshopSyncOptions) -> SteamWorkshopSyncResponse {
    let mgr = global_steam_manager();
    mgr.ensure_initialized(false);
    let app_id = mgr.app_id();
    let page = opts.page.unwrap_or(1).max(1);
    let sort = opts.sort.as_deref().unwrap_or("trend");
    let include_browse = opts.include_browse.unwrap_or(false);
    let local_only = opts.local_only.unwrap_or(false);

    let custom_dir_owned = opts.custom_workshop_dir.clone();
    let local = tauri::async_runtime::spawn_blocking(move || {
        collect_local_workshop_state(global_steam_manager(), app_id, custom_dir_owned.as_deref())
    })
    .await
    .unwrap_or_else(|_| LocalWorkshopState {
        sdk_map: HashMap::new(),
        acf_map: HashMap::new(),
        disk_dirs: HashMap::new(),
        sdk_live: mgr.is_connected(),
    });

    let mut browse_ids: Vec<String> = Vec::new();
    let mut has_more = false;
    let mut online_available = false;
    let mut online_error: Option<String> = None;
    let mut web_details: HashMap<String, WebPublishedFileDetail> = HashMap::new();

    if !local_only {
        match build_http_client() {
            Ok(client) => {
                if include_browse {
                    match fetch_browse_workshop_ids(
                        &client,
                        app_id,
                        sort,
                        page,
                        opts.search.as_deref(),
                        &[],
                        None,
                    )
                    .await
                    {
                        Ok((ids, more)) => {
                            browse_ids = ids;
                            has_more = more;
                            online_available = true;
                        }
                        Err(err) => {
                            online_error = Some(err);
                        }
                    }
                }

                let mut all_ids_to_hydrate: Vec<String> = Vec::new();
                let mut seen_hydrate: HashSet<String> = HashSet::new();
                for id in local
                    .sdk_map
                    .keys()
                    .chain(local.disk_dirs.keys())
                    .chain(local.acf_map.keys())
                    .chain(browse_ids.iter())
                {
                    if seen_hydrate.insert(id.clone()) {
                        all_ids_to_hydrate.push(id.clone());
                    }
                }

                if !all_ids_to_hydrate.is_empty() {
                    match fetch_published_file_details(&client, app_id, &all_ids_to_hydrate).await {
                        Ok(details) => {
                            if !details.is_empty() {
                                online_available = true;
                            }
                            web_details = details;
                        }
                        Err(err) => {
                            if online_error.is_none() {
                                online_error = Some(err);
                            }
                        }
                    }
                }
            }
            Err(err) => {
                online_error = Some(err);
            }
        }
    }

    // Subscribed/local first, then browsed items
    let mut ordered_ids: Vec<String> = Vec::new();
    let mut seen_out: HashSet<String> = HashSet::new();
    let mut local_ids: Vec<&String> = local.sdk_map.keys().chain(local.disk_dirs.keys()).collect();
    local_ids.sort();
    for id in local_ids.into_iter().chain(browse_ids.iter()) {
        if seen_out.insert(id.clone()) {
            ordered_ids.push(id.clone());
        }
    }

    let custom_dir_for_status = opts.custom_workshop_dir.clone();
    let (sdk_available, sdk_connected, steam_running, steam_id) = mgr.sdk_snapshot();
    let (items, status) = tauri::async_runtime::spawn_blocking(move || {
        let items: Vec<SteamWorkshopItemPayload> = ordered_ids
            .iter()
            .map(|id| assemble_item_payload(id, app_id, &local, web_details.get(id)))
            .collect();
        // Reuse the already-collected `local` snapshot instead of re-scanning disk/registry/SDK.
        let mut installed_ids: HashSet<String> = HashSet::new();
        for (id, info) in &local.sdk_map {
            if info.installed {
                installed_ids.insert(id.clone());
            }
        }
        for id in local.disk_dirs.keys() {
            installed_ids.insert(id.clone());
        }
        let subscribed_count = if sdk_connected {
            local.sdk_map.len()
        } else {
            local.acf_map.len().max(installed_ids.len())
        };
        let installed_count = installed_ids.len();
        let (steam_root, workshop_dirs, _) =
            discover_steam_workshop_dirs(app_id, custom_dir_for_status.as_deref());
        let message = if sdk_connected {
            format!(
                "已直连 Steam 客户端（AppID {app_id}），已订阅 {subscribed_count} 项，本地已安装 {installed_count} 项"
            )
        } else if !sdk_available {
            format!(
                "离线/目录模式（未找到 steam_api64.dll）：已发现 {installed_count} 项本地工坊内容，并可在线浏览 Steam 创意工坊"
            )
        } else if steam_running {
            format!(
                "检测到 Steam 正在运行但尚未建立游戏会话（请确认账号库含 AppID {app_id} 或点击重连）；当前已整合在线创意工坊与本地目录"
            )
        } else {
            "未检测到运行中的 Steam 客户端；已自动整合并可浏览 Steam 创意工坊与本地工坊目录，启动 Steam 后可一键直连订阅下载".to_string()
        };
        let status = SteamWorkshopStatus {
            app_id,
            sdk_available,
            sdk_connected,
            steam_running,
            steam_id,
            steam_path: steam_root.map(|p| p.to_string_lossy().to_string()),
            workshop_dirs: workshop_dirs
                .into_iter()
                .map(|p| p.to_string_lossy().to_string())
                .collect(),
            subscribed_count,
            installed_count,
            custom_workshop_dir: custom_dir_for_status
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            message,
        };
        (items, status)
    })
    .await
    .unwrap_or_else(|_| (Vec::new(), get_status(opts.custom_workshop_dir.as_deref())));
    SteamWorkshopSyncResponse {
        status,
        items,
        page,
        has_more,
        online_available,
        online_error,
    }
}

// ---------- Steam Workshop Direct Publishing (PC-only) ----------

const PROJECT_STEAM_META_FILE: &str = ".jyx3-steam-workshop.json";
const STEAM_WORKSHOP_LEGAL_URL: &str =
    "https://steamcommunity.com/sharedfiles/workshoplegalagreement";

static PUBLISH_JOBS: OnceLock<Mutex<HashMap<String, SteamPublishProgress>>> = OnceLock::new();

fn publish_jobs() -> &'static Mutex<HashMap<String, SteamPublishProgress>> {
    PUBLISH_JOBS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn update_publish_job(job_id: &str, mut f: impl FnMut(&mut SteamPublishProgress)) {
    if let Ok(mut map) = publish_jobs().lock() {
        if let Some(job) = map.get_mut(job_id) {
            f(job);
        }
    }
}

pub fn get_publish_progress(job_id: &str) -> Option<SteamPublishProgress> {
    publish_jobs()
        .lock()
        .ok()
        .and_then(|map| map.get(job_id).cloned())
}

fn resolve_project_meta_file(project_path: &Path) -> PathBuf {
    if project_path.is_file() {
        let stem = project_path
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "mod".to_string());
        project_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(format!(".{stem}.steam-workshop.json"))
    } else {
        project_path.join(PROJECT_STEAM_META_FILE)
    }
}

pub fn read_project_publish_meta(project_path: &str) -> Option<SteamPublishMeta> {
    let root = PathBuf::from(project_path.trim());
    if !root.exists() {
        return None;
    }
    let meta_path = resolve_project_meta_file(&root);
    let raw = fs::read_to_string(&meta_path).ok()?;
    serde_json::from_str::<SteamPublishMeta>(&raw).ok()
}

pub fn write_project_publish_meta(
    project_path: &str,
    meta: &SteamPublishMeta,
) -> Result<(), String> {
    let root = PathBuf::from(project_path.trim());
    if !root.exists() {
        return Err(format!("工程路径不存在: {}", root.display()));
    }
    let meta_path = resolve_project_meta_file(&root);
    let json = serde_json::to_string_pretty(meta).map_err(|e| e.to_string())?;
    fs::write(&meta_path, json).map_err(|e| format!("写入 Steam 发布元数据失败: {e}"))
}

fn parse_visibility(raw: Option<&str>) -> i32 {
    match raw.unwrap_or("public").trim().to_ascii_lowercase().as_str() {
        "friends" | "friendsonly" | "friends_only" => 1,
        "private" | "hidden" => 2,
        "unlisted" => 3,
        _ => 0, // Public
    }
}

fn format_steam_eresult(code: i32) -> String {
    match code {
        1 => "成功".to_string(),
        2 => "Steam 通用失败 (k_EResultFail)".to_string(),
        3 => "未连接到 Steam 服务器 (NoConnection)".to_string(),
        8 => "参数无效 (InvalidParam)".to_string(),
        9 => "找不到指定工坊条目 (FileNotFound)".to_string(),
        15 => "无权限修改该工坊条目，请确认该作品属于当前 Steam 账号 (AccessDenied)".to_string(),
        16 => "请求超时 (Timeout)".to_string(),
        20 => "Steam 创意工坊服务暂不可用 (ServiceUnavailable)".to_string(),
        24 => "当前 Steam 账号受限或未同意 Steam 创意工坊协议 (InsufficientPrivilege)".to_string(),
        25 => "已达到数量或大小上限 (LimitExceeded)".to_string(),
        44 => "预览图或内容大小超出限制 (FileTooLarge)".to_string(),
        _ => format!("Steam 错误码 {code}"),
    }
}

/// Sanitizes Steam Workshop tags: Steam drops non-ASCII tags and rejects commas.
/// Keeps printable ASCII (excluding `,`), strips retired compat tags, deduplicates
/// case-insensitively, and prepends `WORKSHOP_COMPAT_TAG` (`"V2.0"`) when `ensure_compat`.
pub(crate) fn sanitize_workshop_tags(raw: &[String], ensure_compat: bool) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let compat_iter = if ensure_compat {
        Some(WORKSHOP_COMPAT_TAG.to_string())
    } else {
        None
    };
    for t in compat_iter.into_iter().chain(raw.iter().cloned()) {
        if t.chars().any(|c| !c.is_ascii()) {
            continue;
        }
        let ascii_clean: String = t
            .chars()
            .filter(|c| !c.is_ascii_control() && *c != ',')
            .collect::<String>()
            .trim()
            .to_string();
        if ascii_clean.is_empty() || is_retired_compat_tag(&ascii_clean) {
            continue;
        }
        if seen.insert(ascii_clean.to_ascii_lowercase()) {
            out.push(ascii_clean);
        }
    }
    out
}

fn apply_workshop_tags_and_jyx3_markers(
    api: &SteamFlatApi,
    ugc_ptr: *mut c_void,
    handle: u64,
    raw_tags: Option<&[String]>,
    ensure_compat: bool,
    meta_json: Option<String>,
) {
    if let (Some(tags), Some(f)) = (raw_tags, api.ugc_set_item_tags) {
        let cleaned = sanitize_workshop_tags(tags, ensure_compat);
        let c_tags: Vec<CString> = cleaned
            .iter()
            .filter_map(|t| CString::new(t.as_str()).ok())
            .collect();
        let ptrs: Vec<*const c_char> = c_tags.iter().map(|s| s.as_ptr()).collect();
        let arr = SteamParamStringArrayC {
            strings: ptrs.as_ptr(),
            num_strings: ptrs.len() as i32,
        };
        let ok = unsafe { f(ugc_ptr, handle, &arr) };
        if !ok {
            eprintln!(
                "[steam] SetItemTags returned false for tags {:?}; retrying with compat tag only",
                cleaned
            );
            if ensure_compat {
                if let Ok(compat_c) = CString::new(WORKSHOP_COMPAT_TAG) {
                    let fallback_ptrs = [compat_c.as_ptr()];
                    let fallback_arr = SteamParamStringArrayC {
                        strings: fallback_ptrs.as_ptr(),
                        num_strings: 1,
                    };
                    let ok_retry = unsafe { f(ugc_ptr, handle, &fallback_arr) };
                    if !ok_retry {
                        eprintln!("[steam] SetItemTags retry with [\"V2.0\"] also returned false");
                    }
                }
            }
        }
    }

    if ensure_compat {
        if let (Some(meta_str), Some(f)) = (meta_json, api.ugc_set_item_metadata) {
            if let Ok(meta_c) = CString::new(meta_str) {
                unsafe {
                    f(ugc_ptr, handle, meta_c.as_ptr());
                }
            }
        }
        if let Some(f) = api.ugc_add_item_key_value_tag {
            if let (Ok(k), Ok(v)) = (CString::new("engine"), CString::new("jyx3")) {
                unsafe {
                    f(ugc_ptr, handle, k.as_ptr(), v.as_ptr());
                }
            }
        }
    }
}

/// Prefer a staging folder on the SAME volume as `src` so `fs::hard_link` uses 0 extra disk space
/// and never copies hundreds of MB onto `C:\Users\...\Temp` (#row349).
fn create_same_volume_staging_dir(src: &Path, job_id: &str) -> PathBuf {
    let stage_name = format!(".jyx3-steam-stage-{job_id}");
    if let Some(parent) = src.parent() {
        let candidate = parent.join(&stage_name);
        let _ = fs::remove_dir_all(&candidate);
        if fs::create_dir_all(&candidate).is_ok() {
            return candidate;
        }
    }
    let fallback = std::env::temp_dir().join(format!("jyx3-steam-stage-{job_id}"));
    let _ = fs::remove_dir_all(&fallback);
    fallback
}

fn link_or_copy_file(src: &Path, dst: &Path) -> Result<(), String> {
    if fs::hard_link(src, dst).is_ok() {
        return Ok(());
    }
    fs::copy(src, dst)
        .map(|_| ())
        .map_err(|e| format!("复制文件 {} 失败: {e}", src.display()))
}

fn copy_clean_project_dir_for_workshop(src: &Path, dst: &Path) -> Result<usize, String> {
    fs::create_dir_all(dst).map_err(|e| format!("无法创建临时打包目录: {e}"))?;
    let mut copied = 0usize;

    if src.is_file() {
        let name = src
            .file_name()
            .ok_or_else(|| "无效的单文件 MOD 路径".to_string())?;
        link_or_copy_file(src, &dst.join(name))?;
        return Ok(1);
    }

    fn walk_copy(src_dir: &Path, dst_dir: &Path, count: &mut usize) -> Result<(), String> {
        fs::create_dir_all(dst_dir).map_err(|e| e.to_string())?;
        for ent in fs::read_dir(src_dir).map_err(|e| e.to_string())? {
            let ent = ent.map_err(|e| e.to_string())?;
            let fname = ent.file_name().to_string_lossy().to_string();
            let lower = fname.to_ascii_lowercase();
            if fname == ".git"
                || fname == "node_modules"
                || fname == ".jyx3"
                || fname == PROJECT_STEAM_META_FILE
                || lower == ".ds_store"
                || lower == "thumbs.db"
                || lower.ends_with(".steam-workshop.json")
                || lower.starts_with(".jyx3-steam-stage-")
            {
                continue;
            }
            let src_path = ent.path();
            let dst_path = dst_dir.join(&fname);
            if src_path.is_dir() {
                walk_copy(&src_path, &dst_path, count)?;
            } else if src_path.is_file() {
                link_or_copy_file(&src_path, &dst_path)?;
                *count += 1;
            }
        }
        Ok(())
    }

    walk_copy(src, dst, &mut copied)?;
    if copied == 0 {
        return Err("工程目录为空，无法发布到 Steam 创意工坊".to_string());
    }
    Ok(copied)
}

fn resolve_preview_file(project_root: &Path, raw_preview: Option<&str>) -> Result<Option<PathBuf>, String> {
    let Some(raw) = raw_preview.map(|s| s.trim()).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let p = PathBuf::from(raw);
    let candidate = if p.is_absolute() {
        // Absolute paths were checked by the path guard in the IPC command.
        p
    } else {
        // A relative path must stay inside the project. `..`, a rooted path (`\Users\x`)
        // and a drive-relative path (`C:x`) are all "not absolute" on Windows, and joining
        // them would leave the folder the user agreed to publish.
        let base = if project_root.is_dir() {
            project_root.to_path_buf()
        } else {
            project_root
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .to_path_buf()
        };
        let stays_inside = p.components().all(|c| {
            matches!(c, std::path::Component::Normal(_) | std::path::Component::CurDir)
        });
        if !stays_inside {
            return Err(format!("预览图相对路径必须位于工程目录内: {raw}"));
        }
        let joined = base.join(&p);
        // Symlinks inside the project must not lead outside it either.
        if let (Ok(real), Ok(real_base)) = (fs::canonicalize(&joined), fs::canonicalize(&base)) {
            if !real.starts_with(&real_base) {
                return Err(format!("预览图相对路径必须位于工程目录内: {raw}"));
            }
        }
        joined
    };
    if !candidate.is_file() {
        return Err(format!("预览图文件不存在: {}", candidate.display()));
    }
    let meta = fs::metadata(&candidate).map_err(|e| format!("读取预览图失败: {e}"))?;
    if meta.len() > 1024 * 1024 {
        return Err(format!(
            "Steam 创意工坊要求预览图不超过 1 MB（当前 {:.2} MB）",
            (meta.len() as f64) / (1024.0 * 1024.0)
        ));
    }
    Ok(Some(candidate))
}

fn wait_for_steam_api_call<T: Copy + Default>(
    mgr: &SteamSdkManager,
    api_call: u64,
    callback_id: i32,
    update_handle: Option<u64>,
    job_id: &str,
    timeout_secs: u64,
) -> Result<T, String> {
    if api_call == 0 {
        return Err("SteamAPI 返回了无效的异步调用句柄 (0)".to_string());
    }
    let start = std::time::Instant::now();
    let max_total_deadline = if update_handle.is_some() {
        start + Duration::from_secs(timeout_secs.max(1800))
    } else {
        start + Duration::from_secs(timeout_secs)
    };
    let mut inactivity_deadline = start + Duration::from_secs(timeout_secs);
    // Byte counts restart in every upload stage, so any change of stage or of the count
    // is progress; comparing against the highest count seen would time out long uploads.
    let mut last_progress: (i32, u64) = (-1, 0);
    loop {
        let now = std::time::Instant::now();
        if now > max_total_deadline || now > inactivity_deadline {
            return Err("等待 Steam 创意工坊响应超时，请检查网络连接与 Steam 客户端状态".to_string());
        }
        let mut progress_advanced = false;
        let poll_outcome: Result<Option<T>, String> = {
            let guard = mgr
                .inner
                .lock()
                .map_err(|_| "无法锁定 Steamworks 状态".to_string())?;
            if !guard.connected {
                return Err("Steam 客户端连接已断开".to_string());
            }
            let api = guard
                .api
                .as_ref()
                .ok_or_else(|| "Steamworks 动态库不可用".to_string())?;
            unsafe {
                (api.run_callbacks)();
            }

            // Report upload progress if tracking SubmitItemUpdate
            if let (Some(h), Some(ugc_get), Some(prog_fn)) = (
                update_handle,
                api.steam_ugc,
                api.ugc_get_item_update_progress,
            ) {
                let ugc_ptr = unsafe { ugc_get() };
                if !ugc_ptr.is_null() {
                    let mut processed: u64 = 0;
                    let mut total: u64 = 0;
                    let status_code = unsafe { prog_fn(ugc_ptr, h, &mut processed, &mut total) };
                    if (status_code, processed) != last_progress {
                        last_progress = (status_code, processed);
                        progress_advanced = true;
                    }
                    let (phase, label) = match status_code {
                        1 => ("staging", "正在准备工坊配置…"),
                        2 => ("staging", "正在打包工程内容…"),
                        3 => ("uploading", "正在上传工程内容至 Steam…"),
                        4 => ("uploading", "正在上传预览封面图…"),
                        5 => ("committing", "正在提交发布变更…"),
                        _ => ("uploading", "正在同步至 Steam 创意工坊…"),
                    };
                    update_publish_job(job_id, |j| {
                        j.phase = phase.to_string();
                        j.status_label = label.to_string();
                        if total > 0 {
                            j.bytes_processed = processed;
                            j.bytes_total = total;
                        }
                    });
                }
            }

            let utils_get = api
                .steam_utils
                .ok_or_else(|| "steam_api64.dll 缺少 SteamUtils 接口".to_string())?;
            let is_completed_fn = api
                .utils_is_api_call_completed
                .ok_or_else(|| "steam_api64.dll 缺少 IsAPICallCompleted".to_string())?;
            let get_result_fn = api
                .utils_get_api_call_result
                .ok_or_else(|| "steam_api64.dll 缺少 GetAPICallResult".to_string())?;

            let utils_ptr = unsafe { utils_get() };
            if utils_ptr.is_null() {
                return Err("无法获取 ISteamUtils 实例".to_string());
            }

            let mut failed = false;
            let done = unsafe { is_completed_fn(utils_ptr, api_call, &mut failed) };
            if done {
                let mut payload = T::default();
                let mut res_failed = false;
                let ok = unsafe {
                    get_result_fn(
                        utils_ptr,
                        api_call,
                        &mut payload as *mut T as *mut c_void,
                        std::mem::size_of::<T>() as i32,
                        callback_id,
                        &mut res_failed,
                    )
                };
                if !ok || failed || res_failed {
                    Err("Steam 异步调用返回失败，请检查 Steam 登录状态与网络".to_string())
                } else {
                    Ok(Some(payload))
                }
            } else {
                Ok(None)
            }
        };

        if progress_advanced {
            inactivity_deadline = std::time::Instant::now() + Duration::from_secs(timeout_secs);
        }

        match poll_outcome? {
            Some(val) => return Ok(val),
            None => std::thread::sleep(Duration::from_millis(120)),
        }
    }
}

fn execute_publish_job(job_id: String, req: SteamPublishRequest) {
    let fail = |msg: String| {
        update_publish_job(&job_id, |j| {
            j.phase = "error".to_string();
            j.status_label = "发布失败".to_string();
            j.error = Some(msg.clone());
        });
    };

    let mgr = global_steam_manager();
    if !mgr.ensure_initialized(true) {
        fail("未连接到本地 Steam 客户端。请先启动并登录 Steam 客户端后重试发布。".to_string());
        return;
    }
    let app_id = mgr.app_id();

    let project_root = PathBuf::from(req.project_path.trim());
    if !project_root.exists() {
        fail(format!("本地工程路径不存在: {}", project_root.display()));
        return;
    }

    let preview_file = match resolve_preview_file(&project_root, req.preview_image_path.as_deref()) {
        Ok(f) => f,
        Err(err) => {
            fail(err);
            return;
        }
    };

    update_publish_job(&job_id, |j| {
        j.phase = "staging".to_string();
        j.status_label = "正在整理本地工程文件…".to_string();
    });

    let staging_dir = create_same_volume_staging_dir(&project_root, &job_id);
    if let Err(err) = copy_clean_project_dir_for_workshop(&project_root, &staging_dir) {
        let _ = fs::remove_dir_all(&staging_dir);
        fail(err);
        return;
    }

    let result = (|| -> Result<(u64, bool), String> {
        let existing_id = req
            .existing_published_file_id
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|s| {
                s.parse::<u64>()
                    .map_err(|_| format!("无效的已有创意工坊 ID: {s}"))
            })
            .transpose()?;

        let mut needs_legal = false;
        let published_file_id: u64 = if let Some(id) = existing_id {
            id
        } else {
            update_publish_job(&job_id, |j| {
                j.phase = "creating".to_string();
                j.status_label = "正在 Steam 创意工坊创建新作品条目…".to_string();
            });
            let create_call = {
                let guard = mgr
                    .inner
                    .lock()
                    .map_err(|_| "无法锁定 Steamworks 状态".to_string())?;
                let api = guard
                    .api
                    .as_ref()
                    .ok_or_else(|| "Steamworks 动态库不可用".to_string())?;
                let ugc_ptr = api
                    .steam_ugc
                    .map(|f| unsafe { f() })
                    .unwrap_or(std::ptr::null_mut());
                if ugc_ptr.is_null() {
                    return Err("ISteamUGC 接口不可用".to_string());
                }
                let create_fn = api
                    .ugc_create_item
                    .ok_or_else(|| "当前 steam_api64.dll 不支持 CreateItem".to_string())?;
                unsafe { create_fn(ugc_ptr, app_id, WORKSHOP_FILE_TYPE_COMMUNITY) }
            };
            let created: CreateItemResultC = wait_for_steam_api_call(
                mgr,
                create_call,
                CALLBACK_ID_CREATE_ITEM_RESULT,
                None,
                &job_id,
                60,
            )?;
            let code = created.result;
            let new_id = created.published_file_id;
            needs_legal = created.user_needs_to_accept_legal;
            if code != STEAM_ERESULT_OK || new_id == 0 {
                return Err(format!("创建创意工坊条目失败: {}", format_steam_eresult(code)));
            }
            // Persist the id right away: if the upload below fails, a retry must update this
            // item instead of creating a duplicate one.
            write_project_publish_meta(
                &req.project_path,
                &SteamPublishMeta {
                    published_file_id: new_id.to_string(),
                    app_id,
                    title: Some(req.title.trim().to_string()),
                    visibility: req.visibility.clone(),
                    tags: Some(req.tags.clone()),
                    preview_image_path: req.preview_image_path.clone(),
                    last_published_at: None,
                },
            )
            .unwrap_or_else(|err| eprintln!("[steam] failed to persist workshop id {new_id}: {err}"));
            new_id
        };

        update_publish_job(&job_id, |j| {
            j.published_file_id = Some(published_file_id.to_string());
            j.workshop_url = Some(format!(
                "https://steamcommunity.com/sharedfiles/filedetails/?id={published_file_id}"
            ));
            j.phase = "uploading".to_string();
            j.status_label = "正在配置并提交工坊内容上传…".to_string();
        });

        let (update_handle, submit_call) = {
            let guard = mgr
                .inner
                .lock()
                .map_err(|_| "无法锁定 Steamworks 状态".to_string())?;
            let api = guard
                .api
                .as_ref()
                .ok_or_else(|| "Steamworks 动态库不可用".to_string())?;
            let ugc_ptr = api
                .steam_ugc
                .map(|f| unsafe { f() })
                .unwrap_or(std::ptr::null_mut());
            if ugc_ptr.is_null() {
                return Err("ISteamUGC 接口不可用".to_string());
            }
            let start_fn = api
                .ugc_start_item_update
                .ok_or_else(|| "缺少 StartItemUpdate".to_string())?;
            let submit_fn = api
                .ugc_submit_item_update
                .ok_or_else(|| "缺少 SubmitItemUpdate".to_string())?;

            let handle = unsafe { start_fn(ugc_ptr, app_id, published_file_id) };
            if handle == 0 {
                return Err("StartItemUpdate 返回了无效句柄".to_string());
            }

            let title_c = CString::new(req.title.trim())
                .map_err(|_| "作品标题包含非法空字符".to_string())?;
            if let Some(f) = api.ugc_set_item_title {
                unsafe {
                    f(ugc_ptr, handle, title_c.as_ptr());
                }
            }

            let desc_c = CString::new(req.description.trim())
                .map_err(|_| "作品简介包含非法空字符".to_string())?;
            if let Some(f) = api.ugc_set_item_description {
                unsafe {
                    f(ugc_ptr, handle, desc_c.as_ptr());
                }
            }

            if let Some(f) = api.ugc_set_item_visibility {
                unsafe {
                    f(ugc_ptr, handle, parse_visibility(req.visibility.as_deref()));
                }
            }

            let meta_json = serde_json::json!({
                "engine": "jyx3",
                "modId": req.mod_id,
                "version": req.mod_version,
            })
            .to_string();
            apply_workshop_tags_and_jyx3_markers(
                api,
                ugc_ptr,
                handle,
                Some(&req.tags),
                true,
                Some(meta_json),
            );

            let content_str = staging_dir.to_string_lossy().to_string();
            let content_c =
                CString::new(content_str).map_err(|_| "临时打包目录路径包含非法字符".to_string())?;
            let set_content_fn = api
                .ugc_set_item_content
                .ok_or_else(|| "缺少 SetItemContent".to_string())?;
            if !unsafe { set_content_fn(ugc_ptr, handle, content_c.as_ptr()) } {
                return Err("SetItemContent 设置工程目录失败".to_string());
            }

            if let (Some(prev_path), Some(set_prev_fn)) = (preview_file.as_ref(), api.ugc_set_item_preview) {
                let prev_str = prev_path.to_string_lossy().to_string();
                if let Ok(prev_c) = CString::new(prev_str) {
                    unsafe {
                        set_prev_fn(ugc_ptr, handle, prev_c.as_ptr());
                    }
                }
            }

            let note_str = req
                .change_note
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("Published from 侠启Studio");
            let note_c = CString::new(note_str)
                .unwrap_or_else(|_| CString::new("Published from 侠启Studio").unwrap());
            let call = unsafe { submit_fn(ugc_ptr, handle, note_c.as_ptr()) };
            (handle, call)
        };

        let submitted: SubmitItemUpdateResultC = wait_for_steam_api_call(
            mgr,
            submit_call,
            CALLBACK_ID_SUBMIT_ITEM_UPDATE_RESULT,
            Some(update_handle),
            &job_id,
            300,
        )?;
        let code = submitted.result;
        needs_legal = needs_legal || submitted.user_needs_to_accept_legal;
        if code != STEAM_ERESULT_OK {
            return Err(format!("上传至 Steam 创意工坊失败: {}", format_steam_eresult(code)));
        }

        let final_id = if submitted.published_file_id != 0 {
            submitted.published_file_id
        } else {
            published_file_id
        };
        Ok((final_id, needs_legal))
    })();

    let _ = fs::remove_dir_all(&staging_dir);

    match result {
        Ok((final_id, needs_legal)) => {
            let final_id_str = final_id.to_string();
            let now_secs = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let _ = write_project_publish_meta(
                &req.project_path,
                &SteamPublishMeta {
                    published_file_id: final_id_str.clone(),
                    app_id,
                    title: Some(req.title.trim().to_string()),
                    visibility: req.visibility.clone(),
                    tags: Some(req.tags.clone()),
                    preview_image_path: req.preview_image_path.clone(),
                    last_published_at: Some(now_secs.to_string()),
                },
            );
            update_publish_job(&job_id, |j| {
                j.phase = "done".to_string();
                j.status_label = if needs_legal {
                    "已上传成功（需在 Steam 同意创意工坊协议后公开）".to_string()
                } else {
                    "已成功发布到 Steam 创意工坊！".to_string()
                };
                j.published_file_id = Some(final_id_str.clone());
                j.workshop_url = Some(format!(
                    "https://steamcommunity.com/sharedfiles/filedetails/?id={final_id_str}"
                ));
                j.needs_legal_agreement = needs_legal;
                j.legal_agreement_url = if needs_legal {
                    Some(STEAM_WORKSHOP_LEGAL_URL.to_string())
                } else {
                    None
                };
                if j.bytes_total > 0 {
                    j.bytes_processed = j.bytes_total;
                }
            });
        }
        Err(err) => fail(err),
    }
}

pub fn start_publish_project(req: SteamPublishRequest) -> Result<SteamPublishProgress, String> {
    if req.title.trim().is_empty() {
        return Err("作品标题不能为空".to_string());
    }
    let root = PathBuf::from(req.project_path.trim());
    if !root.exists() {
        return Err(format!("本地工程路径不存在: {}", root.display()));
    }
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let job_id = format!("ws_pub_{nonce}_{}", std::process::id());
    let initial = SteamPublishProgress {
        job_id: job_id.clone(),
        phase: "staging".to_string(),
        status_label: "正在启动 Steam 创意工坊发布流程…".to_string(),
        bytes_processed: 0,
        bytes_total: 0,
        published_file_id: req
            .existing_published_file_id
            .as_deref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        workshop_url: None,
        needs_legal_agreement: false,
        legal_agreement_url: None,
        error: None,
    };
    if let Ok(mut map) = publish_jobs().lock() {
        map.insert(job_id.clone(), initial.clone());
    }
    std::thread::spawn(move || {
        execute_publish_job(job_id, req);
    });
    Ok(initial)
}

fn execute_update_job(job_id: String, req: SteamUpdateItemRequest, published_file_id: u64) {
    let fail = |msg: String| {
        update_publish_job(&job_id, |j| {
            j.phase = "error".to_string();
            j.status_label = "更新失败".to_string();
            j.error = Some(msg.clone());
        });
    };

    let mgr = global_steam_manager();
    if !mgr.ensure_initialized(true) {
        fail("未连接到本地 Steam 客户端。请先启动并登录 Steam 客户端后重试更新。".to_string());
        return;
    }
    let app_id = mgr.app_id();

    let preview_file = if let Some(raw_prev) = req
        .preview_image_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let base_root = req
            .project_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        match resolve_preview_file(&base_root, Some(raw_prev)) {
            Ok(f) => f,
            Err(err) => {
                fail(err);
                return;
            }
        }
    } else {
        None
    };

    update_publish_job(&job_id, |j| {
        j.phase = "uploading".to_string();
        j.status_label = "正在提交 Steam 创意工坊信息变更…".to_string();
    });

    let result = (|| -> Result<(u64, bool), String> {
        let (update_handle, submit_call) = {
            let guard = mgr
                .inner
                .lock()
                .map_err(|_| "无法锁定 Steamworks 状态".to_string())?;
            let api = guard
                .api
                .as_ref()
                .ok_or_else(|| "Steamworks 动态库不可用".to_string())?;
            let ugc_ptr = api
                .steam_ugc
                .map(|f| unsafe { f() })
                .unwrap_or(std::ptr::null_mut());
            if ugc_ptr.is_null() {
                return Err("ISteamUGC 接口不可用".to_string());
            }
            let start_fn = api
                .ugc_start_item_update
                .ok_or_else(|| "缺少 StartItemUpdate".to_string())?;
            let submit_fn = api
                .ugc_submit_item_update
                .ok_or_else(|| "缺少 SubmitItemUpdate".to_string())?;

            let handle = unsafe { start_fn(ugc_ptr, app_id, published_file_id) };
            if handle == 0 {
                return Err("StartItemUpdate 返回了无效句柄".to_string());
            }

            if let Some(title) = req.title.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let title_c = CString::new(title)
                    .map_err(|_| "作品标题包含非法空字符".to_string())?;
                if let Some(f) = api.ugc_set_item_title {
                    unsafe {
                        f(ugc_ptr, handle, title_c.as_ptr());
                    }
                }
            }

            if let Some(desc) = req.description.as_deref() {
                let desc_c = CString::new(desc.trim())
                    .map_err(|_| "作品简介包含非法空字符".to_string())?;
                if let Some(f) = api.ugc_set_item_description {
                    unsafe {
                        f(ugc_ptr, handle, desc_c.as_ptr());
                    }
                }
            }

            if let Some(vis) = req.visibility.as_deref() {
                if let Some(f) = api.ugc_set_item_visibility {
                    unsafe {
                        f(ugc_ptr, handle, parse_visibility(Some(vis)));
                    }
                }
            }

            let ensure_compat = req.ensure_compat_tag.unwrap_or(true);
            let meta_json = if ensure_compat {
                Some(
                    serde_json::json!({
                        "engine": "jyx3",
                    })
                    .to_string(),
                )
            } else {
                None
            };
            apply_workshop_tags_and_jyx3_markers(
                api,
                ugc_ptr,
                handle,
                req.tags.as_deref(),
                ensure_compat,
                meta_json,
            );

            if let (Some(prev_path), Some(set_prev_fn)) = (preview_file.as_ref(), api.ugc_set_item_preview) {
                let prev_str = prev_path.to_string_lossy().to_string();
                if let Ok(prev_c) = CString::new(prev_str) {
                    unsafe {
                        set_prev_fn(ugc_ptr, handle, prev_c.as_ptr());
                    }
                }
            }

            let note_str = req
                .change_note
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Updated item details from JYX3 Workshop Manager");
            let note_c = CString::new(note_str)
                .unwrap_or_else(|_| CString::new("Updated item details").unwrap());
            let call = unsafe { submit_fn(ugc_ptr, handle, note_c.as_ptr()) };
            (handle, call)
        };

        let submitted: SubmitItemUpdateResultC = wait_for_steam_api_call(
            mgr,
            submit_call,
            CALLBACK_ID_SUBMIT_ITEM_UPDATE_RESULT,
            Some(update_handle),
            &job_id,
            120,
        )?;
        let code = submitted.result;
        if code != STEAM_ERESULT_OK {
            return Err(format!("更新 Steam 创意工坊失败: {}", format_steam_eresult(code)));
        }
        let final_id = if submitted.published_file_id != 0 {
            submitted.published_file_id
        } else {
            published_file_id
        };
        Ok((final_id, submitted.user_needs_to_accept_legal))
    })();

    match result {
        Ok((final_id, needs_legal)) => {
            let final_id_str = final_id.to_string();
            update_publish_job(&job_id, |j| {
                j.phase = "done".to_string();
                j.status_label = if needs_legal {
                    "已更新成功（需在 Steam 同意创意工坊协议后公开）".to_string()
                } else {
                    "Steam 创意工坊作品信息已更新！".to_string()
                };
                j.published_file_id = Some(final_id_str.clone());
                j.workshop_url = Some(format!(
                    "https://steamcommunity.com/sharedfiles/filedetails/?id={final_id_str}"
                ));
                j.needs_legal_agreement = needs_legal;
                j.legal_agreement_url = if needs_legal {
                    Some(STEAM_WORKSHOP_LEGAL_URL.to_string())
                } else {
                    None
                };
                if j.bytes_total > 0 {
                    j.bytes_processed = j.bytes_total;
                }
            });
        }
        Err(err) => fail(err),
    }
}

pub fn start_update_workshop_item(req: SteamUpdateItemRequest) -> Result<SteamPublishProgress, String> {
    let clean_id = req.published_file_id.trim();
    let published_file_id = clean_id
        .parse::<u64>()
        .map_err(|_| format!("无效的 Steam 创意工坊 ID: {clean_id}"))?;
    if let Some(title) = req.title.as_deref() {
        if title.trim().is_empty() {
            return Err("作品标题不能为空".to_string());
        }
    }
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let job_id = format!("ws_upd_{nonce}_{}", std::process::id());
    let initial = SteamPublishProgress {
        job_id: job_id.clone(),
        phase: "uploading".to_string(),
        status_label: "正在准备更新 Steam 创意工坊信息…".to_string(),
        bytes_processed: 0,
        bytes_total: 0,
        published_file_id: Some(clean_id.to_string()),
        workshop_url: Some(format!(
            "https://steamcommunity.com/sharedfiles/filedetails/?id={clean_id}"
        )),
        needs_legal_agreement: false,
        legal_agreement_url: None,
        error: None,
    };
    if let Ok(mut map) = publish_jobs().lock() {
        map.insert(job_id.clone(), initial.clone());
    }
    std::thread::spawn(move || {
        execute_update_job(job_id, req, published_file_id);
    });
    Ok(initial)
}

pub fn delete_workshop_item(published_file_id: u64) -> Result<SteamWorkshopActionResult, String> {
    let mgr = global_steam_manager();
    if !mgr.ensure_initialized(true) {
        return Ok(SteamWorkshopActionResult {
            ok: false,
            needs_steam_client: Some(true),
            open_url: Some(format!(
                "https://steamcommunity.com/sharedfiles/filedetails/?id={published_file_id}"
            )),
            message: Some("未连接到运行中的 Steam 客户端".to_string()),
            code: None,
        });
    }
    let api_call = {
        let guard = mgr
            .inner
            .lock()
            .map_err(|_| "无法锁定 Steamworks 状态".to_string())?;
        let api = guard
            .api
            .as_ref()
            .ok_or_else(|| "Steamworks 动态库不可用".to_string())?;
        let ugc_ptr = api
            .steam_ugc
            .map(|f| unsafe { f() })
            .unwrap_or(std::ptr::null_mut());
        if ugc_ptr.is_null() {
            return Err("ISteamUGC 接口不可用".to_string());
        }
        let delete_fn = api
            .ugc_delete_item
            .ok_or_else(|| "当前 steam_api64.dll 不支持 DeleteItem".to_string())?;
        unsafe { delete_fn(ugc_ptr, published_file_id) }
    };
    let deleted: DeleteItemResultC = wait_for_steam_api_call(
        mgr,
        api_call,
        CALLBACK_ID_DELETE_ITEM_RESULT,
        None,
        "",
        30,
    )?;
    if deleted.result != STEAM_ERESULT_OK {
        return Err(format!("删除创意工坊作品失败: {}", format_steam_eresult(deleted.result)));
    }
    Ok(SteamWorkshopActionResult {
        ok: true,
        needs_steam_client: Some(false),
        open_url: None,
        message: Some("已从 Steam 创意工坊永久删除该作品".to_string()),
        code: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "windows")]
    #[test]
    fn subscription_result_matches_steam_layout() {
        // EResult (4) + padding (4) + PublishedFileId_t (8), Steam's 8-byte callback packing.
        assert_eq!(std::mem::size_of::<SubscriptionResultC>(), 16);
        assert_eq!(std::mem::offset_of!(SubscriptionResultC, published_file_id), 8);
    }

    #[test]
    fn relative_preview_paths_cannot_leave_the_project() {
        let root = std::env::temp_dir().join(format!("jyx3-preview-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let proj = root.join("proj");
        fs::create_dir_all(proj.join("assets")).unwrap();
        fs::write(proj.join("assets/cover.png"), b"png").unwrap();
        fs::write(root.join("secret.png"), b"secret").unwrap();

        assert!(resolve_preview_file(&proj, Some("assets/cover.png")).unwrap().is_some());
        assert!(resolve_preview_file(&proj, Some("./assets/cover.png")).unwrap().is_some());
        assert!(resolve_preview_file(&proj, Some("../secret.png")).is_err());
        assert!(resolve_preview_file(&proj, Some("assets/../../secret.png")).is_err());
        if cfg!(windows) {
            assert!(resolve_preview_file(&proj, Some("/Windows/win.ini")).is_err());
            assert!(resolve_preview_file(&proj, Some("C:secret.png")).is_err());
        }
        assert!(resolve_preview_file(&proj, None).unwrap().is_none());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn verifies_win64_steam_ugc_struct_layouts() {
        #[cfg(target_os = "windows")]
        {
            assert_eq!(std::mem::size_of::<CreateItemResultC>(), 24);
            assert_eq!(std::mem::size_of::<SubmitItemUpdateResultC>(), 16);
            assert_eq!(std::mem::size_of::<DeleteItemResultC>(), 16);
        }
        assert_eq!(std::mem::size_of::<SteamParamStringArrayC>(), 16);
    }

    #[test]
    fn stages_clean_project_dir_and_persists_publish_meta() {
        let base = std::env::temp_dir().join(format!("jyx3-stage-test-{}", std::process::id()));
        let src = base.join("proj");
        let dst = base.join("staged");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(src.join(".git")).unwrap();
        fs::create_dir_all(src.join("scripts")).unwrap();
        fs::write(src.join("mod.manifest.json"), "{}").unwrap();
        fs::write(src.join("scripts").join("index.ts"), "export default {}").unwrap();
        fs::write(src.join(".git").join("HEAD"), "ref: refs/heads/main").unwrap();

        let meta = SteamPublishMeta {
            published_file_id: "3788256066".to_string(),
            app_id: DEFAULT_STEAM_APP_ID,
            title: Some("测试工坊作品".to_string()),
            visibility: Some("public".to_string()),
            tags: Some(vec!["群侠传2.0".to_string(), "武侠".to_string()]),
            preview_image_path: None,
            last_published_at: Some("1760000000".to_string()),
        };
        write_project_publish_meta(src.to_str().unwrap(), &meta).unwrap();
        let loaded = read_project_publish_meta(src.to_str().unwrap()).unwrap();
        assert_eq!(loaded.published_file_id, "3788256066");

        let count = copy_clean_project_dir_for_workshop(&src, &dst).unwrap();
        assert_eq!(count, 2);
        assert!(dst.join("mod.manifest.json").is_file());
        assert!(dst.join("scripts").join("index.ts").is_file());
        assert!(!dst.join(".git").exists());
        assert!(!dst.join(PROJECT_STEAM_META_FILE).exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn parses_library_folders_vdf() {
        let sample = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
	}
}
"#;
        let libs = parse_library_folders_vdf(sample);
        assert_eq!(libs.len(), 2);
        assert_eq!(libs[0], PathBuf::from(r"C:\Program Files (x86)\Steam"));
        assert_eq!(libs[1], PathBuf::from(r"D:\SteamLibrary"));
    }

    #[test]
    fn parses_appworkshop_acf() {
        let sample = r#"
"AppWorkshop"
{
	"appid"		"2098790"
	"WorkshopItemsInstalled"
	{
		"2962729276"
		{
			"size"		"467663070"
			"timeupdated"		"1710000000"
		}
	}
	"WorkshopItemDetails"
	{
		"2865781508"
		{
			"timeupdated"		"1700000000"
		}
	}
}
"#;
        let parsed = parse_appworkshop_acf(sample);
        assert_eq!(parsed.len(), 2);
        let a = parsed.get("2962729276").unwrap();
        assert!(a.installed);
        assert_eq!(a.size, Some(467663070));
        assert_eq!(a.time_updated, Some(1710000000));
        let b = parsed.get("2865781508").unwrap();
        assert!(!b.installed);
        assert_eq!(b.time_updated, Some(1700000000));
    }

    #[test]
    fn extracts_unique_workshop_ids_from_html() {
        let html = r#"
<a href="https://steamcommunity.com/sharedfiles/filedetails/?id=2962729276&searchtext=">A</a>
<a href="https://steamcommunity.com/sharedfiles/filedetails/?id=2865781508">B</a>
<a href="https://steamcommunity.com/sharedfiles/filedetails/?id=2962729276">A dup</a>
"#;
        let ids = extract_workshop_ids_from_html(html);
        assert_eq!(ids, vec!["2962729276".to_string(), "2865781508".to_string()]);
    }

    #[test]
    fn detects_next_browse_page_without_false_positives() {
        assert!(web_browse_has_next_page("", 1, WEB_BROWSE_PER_PAGE as usize));
        assert!(web_browse_has_next_page("<a href=\"?appid=1&p=2\">2</a>", 1, 3));
        assert!(web_browse_has_next_page("<a href=\"?appid=1&amp;p=2\">2</a>", 1, 3));
        // `p=20` is not page 2, and app ids are not paging links.
        assert!(!web_browse_has_next_page("<a href=\"?appid=1&p=20\">20</a>", 1, 3));
        assert!(!web_browse_has_next_page("appid=2098790", 1, 3));
    }

    #[test]
    fn enforces_steam_external_url_allowlist() {
        assert!(is_allowed_external_url("https://store.steampowered.com/app/2098790/"));
        assert!(is_allowed_external_url("https://steamcommunity.com/app/2098790/workshop/"));
        assert!(is_allowed_external_url("steam://url/CommunityFilePage/2962729276"));
        assert!(is_allowed_external_url("https://github.com/jynew/jynew"));
        assert!(!is_allowed_external_url("file:///C:/Windows/System32/calc.exe"));
        assert!(!is_allowed_external_url("https://evil.example.com/"));
    }

    #[test]
    fn inspects_jyx3_and_legacy_jyx2_workshop_dirs() {
        let base = std::env::temp_dir().join(format!("jyx3-ws-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let jyx3_dir = base.join("11111111");
        fs::create_dir_all(jyx3_dir.join("assets/ui")).unwrap();
        fs::write(jyx3_dir.join("assets/ui/test-banner.png"), b"PNG").unwrap();
        fs::write(
            jyx3_dir.join("mod.manifest.json"),
            r#"{"meta":{"id":"ws-mod","name":"工坊侠影","version":"1.2.0","author":"大侠","description":"测试"},"jyx2Meta":{"titleBgUrl":"assets/ui/test-bg.png","titleLogoUrl":"assets/ui/test-logo.png"}}"#,
        )
        .unwrap();
        let res1 = inspect_workshop_install_dir(&jyx3_dir);
        assert_eq!(res1.compatibility, "jyx3-directory");
        assert_eq!(res1.mod_id.as_deref(), Some("ws-mod"));
        assert_eq!(res1.mod_name.as_deref(), Some("工坊侠影"));
        assert_eq!(res1.mod_cover_path.as_deref(), Some("assets/ui/test-banner.png"));
        assert_eq!(res1.mod_logo_path.as_deref(), Some("assets/ui/test-logo.png"));

        let legacy_dir = base.join("22222222");
        fs::create_dir_all(&legacy_dir).unwrap();
        fs::write(
            legacy_dir.join("demo.xml"),
            "<GameModInfo><Id>demo</Id><Name>旧版武侠</Name><Author>原作者</Author></GameModInfo>",
        )
        .unwrap();
        let res2 = inspect_workshop_install_dir(&legacy_dir);
        assert_eq!(res2.compatibility, "legacy-jyx2");
        assert_eq!(res2.mod_name.as_deref(), Some("旧版武侠"));

        // Real v1.x attribute-style XML + AssetBundle markers + oversized unrelated JSON
        let attr_legacy_dir = base.join("2962729276");
        fs::create_dir_all(&attr_legacy_dir).unwrap();
        fs::write(
            attr_legacy_dir.join("jy_ry.xml"),
            r#"<GameModInfo Id="jy_ry" Name="群侠传·诗酒芳华录" Author="逍遥" Version="V040.02" Desc="介绍&#xD;&#xA;第二行" BuildPlatform="1"><Platform>Windows</Platform></GameModInfo>"#,
        )
        .unwrap();
        fs::write(attr_legacy_dir.join("jy_ry_mod"), b"AB").unwrap();
        fs::write(attr_legacy_dir.join("jy_ry_maps"), b"AB").unwrap();
        fs::write(attr_legacy_dir.join("unrelated.json"), b"{not-valid-mod-json").unwrap();
        let res3 = inspect_workshop_install_dir(&attr_legacy_dir);
        assert_eq!(res3.compatibility, "legacy-jyx2");
        assert_eq!(res3.mod_id.as_deref(), Some("jy_ry"));
        assert_eq!(res3.mod_name.as_deref(), Some("群侠传·诗酒芳华录"));
        assert_eq!(res3.mod_author.as_deref(), Some("逍遥"));
        assert_eq!(res3.mod_version.as_deref(), Some("V040.02"));
        assert_eq!(res3.mod_description.as_deref(), Some("介绍\n第二行"));

        // Nested (1-level) legacy JYX2 directory
        let nested_legacy = base.join("33333333");
        fs::create_dir_all(nested_legacy.join("inner_mod")).unwrap();
        fs::write(nested_legacy.join("inner_mod/old_mod"), b"AB").unwrap();
        fs::write(
            nested_legacy.join("inner_mod/old.xml"),
            r#"<GameModInfo Id="old_nested" Name="嵌套旧版" Author="作者" />"#,
        )
        .unwrap();
        let res4 = inspect_workshop_install_dir(&nested_legacy);
        assert_eq!(res4.compatibility, "legacy-jyx2");
        assert_eq!(res4.mod_id.as_deref(), Some("old_nested"));
        assert_eq!(res4.mod_name.as_deref(), Some("嵌套旧版"));

        // Oversized (> 8 MiB) single-file *.jyx3mod.json parsed via header slice only
        let large_dir = base.join("44444444");
        fs::create_dir_all(&large_dir).unwrap();
        let mut large_payload = String::from(
            r#"{"meta":{"id":"big-mod","name":"大包测试","version":"2.0.1","author":"作者"},"scenes":[],"padding":""#,
        );
        large_payload.push_str(&"a".repeat((MAX_SINGLE_FILE_FULL_PARSE_BYTES as usize) + 1024));
        large_payload.push_str(r#""}"#);
        fs::write(large_dir.join("big-mod.jyx3mod.json"), large_payload).unwrap();
        let res5 = inspect_workshop_install_dir(&large_dir);
        assert_eq!(res5.compatibility, "jyx3-single-file");
        assert_eq!(res5.mod_id.as_deref(), Some("big-mod"));
        assert_eq!(res5.mod_name.as_deref(), Some("大包测试"));
        assert_eq!(res5.mod_version.as_deref(), Some("2.0.1"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn sanitize_workshop_tags_drops_non_ascii_and_guarantees_v20() {
        let raw = vec![
            "群侠传2.0".to_string(),
            "wuxia, rpg".to_string(),
            "v2.0".to_string(),
            "jyx3".to_string(),
            "story".to_string(),
            "Story".to_string(),
        ];
        let out = sanitize_workshop_tags(&raw, true);
        assert_eq!(out, vec!["V2.0", "wuxia rpg", "story"]);

        let chinese_only = vec!["武侠".to_string(), "剧情".to_string()];
        assert_eq!(sanitize_workshop_tags(&chinese_only, true), vec!["V2.0"]);
    }

    #[test]
    fn inspects_zip_workshop_package_and_skips_media_pack() {
        use std::io::Write;
        let base = std::env::temp_dir().join(format!("jyx3-zip-ws-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        // Create a media_pack0.zip (must be ignored)
        {
            let f = fs::File::create(base.join("media_pack0.zip")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("assets/portraits/a.png", opts).unwrap();
            zw.write_all(b"PNG").unwrap();
            zw.finish().unwrap();
        }
        assert_eq!(inspect_workshop_install_dir(&base).compatibility, "unknown");

        // Add a multi-file MOD zip inside a wrapper folder
        {
            let f = fs::File::create(base.join("my_mod.zip")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file("my_mod/mod.manifest.json", opts).unwrap();
            zw.write_all(
                r#"{"meta":{"id":"zip_mod_1","name":"压缩包武侠","version":"1.2.3","author":"作者"}}"#.as_bytes(),
            )
            .unwrap();
            zw.finish().unwrap();
        }
        let res = inspect_workshop_install_dir(&base);
        assert_eq!(res.compatibility, "jyx3-single-file");
        assert_eq!(res.project_format.as_deref(), Some("single-file"));
        assert_eq!(res.mod_id.as_deref(), Some("zip_mod_1"));
        assert_eq!(res.mod_name.as_deref(), Some("压缩包武侠"));
        assert!(res.project_path.unwrap().ends_with("my_mod.zip"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn infers_steam_library_root_from_exe_path() {
        let exe = Path::new(r"D:\SteamLibrary\steamapps\common\WuxiaGO\wuxia_launch.exe");
        assert_eq!(
            steam_library_from_exe_path(exe),
            Some(PathBuf::from(r"D:\SteamLibrary"))
        );
        let non_steam = Path::new(r"D:\Games\WuxiaGO\wuxia_launch.exe");
        assert_eq!(steam_library_from_exe_path(non_steam), None);
    }

    #[test]
    fn inspects_large_protected_and_plain_zip_mods_with_tags() {
        use std::io::Write;
        let base = std::env::temp_dir().join(format!(
            "jyx3_ws_zip_large_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));

        // (a) > 8 MiB protected single-file MOD inside a .zip
        let dir_a = base.join("a_protected");
        fs::create_dir_all(&dir_a).unwrap();
        {
            let f = fs::File::create(dir_a.join("secret.zip")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            zw.start_file("secret.jyx3mod.json", opts).unwrap();
            let head = r#"{"format":"jyx3-protected-mod/v1","protected":true,"meta":{"id":"zip_sec_1","name":"秘境加密包","version":"2.3.4","author":"加密作者","tags":["武侠","剧情"]},"payload":""#;
            zw.write_all(head.as_bytes()).unwrap();
            let chunk = vec![b'A'; 64 * 1024];
            for _ in 0..144 {
                zw.write_all(&chunk).unwrap();
            }
            zw.write_all(br#""}"#).unwrap();
            zw.finish().unwrap();
        }
        let res_a = inspect_workshop_install_dir(&dir_a);
        assert_eq!(res_a.compatibility, "jyx3-single-file");
        assert_eq!(res_a.mod_id.as_deref(), Some("zip_sec_1"));
        assert_eq!(res_a.mod_name.as_deref(), Some("秘境加密包"));
        assert_eq!(res_a.mod_version.as_deref(), Some("2.3.4"));
        assert_eq!(res_a.mod_author.as_deref(), Some("加密作者"));
        assert_eq!(res_a.mod_tags, vec!["武侠".to_string(), "剧情".to_string()]);
        assert!(res_a.mod_protected);

        // (b) > 8 MiB plain .jyx3mod.json with UTF-8 BOM inside a .zip
        let dir_b = base.join("b_plain");
        fs::create_dir_all(&dir_b).unwrap();
        {
            let f = fs::File::create(dir_b.join("plain.zip")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            zw.start_file("plain.jyx3mod.json", opts).unwrap();
            let head = "\u{feff}{\"meta\":{\"id\":\"zip_plain_1\",\"name\":\"普通大包\",\"version\":\"1.0.5\",\"author\":\"作者甲\",\"tags\":[\"高自由度\"]},\"scenes\":[{\"id\":\"s1\",\"note\":\"";
            zw.write_all(head.as_bytes()).unwrap();
            let chunk = vec![b'B'; 64 * 1024];
            for _ in 0..144 {
                zw.write_all(&chunk).unwrap();
            }
            zw.write_all(br#""}]}"#).unwrap();
            zw.finish().unwrap();
        }
        let res_b = inspect_workshop_install_dir(&dir_b);
        assert_eq!(res_b.compatibility, "jyx3-single-file");
        assert_eq!(res_b.mod_id.as_deref(), Some("zip_plain_1"));
        assert_eq!(res_b.mod_version.as_deref(), Some("1.0.5"));
        assert_eq!(res_b.mod_author.as_deref(), Some("作者甲"));
        assert_eq!(res_b.mod_tags, vec!["高自由度".to_string()]);
        assert!(!res_b.mod_protected);

        // (c) Multi-file manifest with Windows backslash path inside a .zip
        let dir_c = base.join("c_backslash");
        fs::create_dir_all(&dir_c).unwrap();
        {
            let f = fs::File::create(dir_c.join("multi.zip")).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file(r"wrapper\mod.manifest.json", opts).unwrap();
            zw.write_all(
                r#"{"meta":{"id":"zip_multi_1","name":"多文件包","version":"3.1.0","author":"作者乙","tags":["沙盒","多结局"]}}"#
                    .as_bytes(),
            )
            .unwrap();
            zw.finish().unwrap();
        }
        let res_c = inspect_workshop_install_dir(&dir_c);
        assert_eq!(res_c.compatibility, "jyx3-single-file");
        assert_eq!(res_c.mod_id.as_deref(), Some("zip_multi_1"));
        assert_eq!(res_c.mod_version.as_deref(), Some("3.1.0"));
        assert_eq!(res_c.mod_author.as_deref(), Some("作者乙"));
        assert_eq!(res_c.mod_tags, vec!["沙盒".to_string(), "多结局".to_string()]);
        assert!(!res_c.mod_protected);

        let _ = fs::remove_dir_all(&base);
    }
}
