//! Native Steamworks `ISteamUGC` queries for the standalone Workshop page.
//!
//! - Paged browse with search text, sort (trend window, votes, newest, subscriptions,
//!   relevance), required / excluded tags, and the friends' / followed-creators feeds.
//! - The player's own lists: published, favorited, subscribed, voted up.
//! - Vote / favorite actions and cheap per-item download-state polling.
//!
//! Without a live Steam client, plain browse queries fall back to the community browse page
//! plus `GetPublishedFileDetails`; feeds that need a signed-in user report `needs-steam-client`.

use super::*;

/// `SteamUGCQueryCompleted_t::k_iCallback` (k_iSteamUGCCallbacks + 1).
const CALLBACK_ID_UGC_QUERY_COMPLETED: i32 = 3401;
/// `kNumUGCResultsPerPage`.
pub const SDK_RESULTS_PER_PAGE: u32 = 50;
/// `k_UGCQueryHandleInvalid`.
const UGC_QUERY_HANDLE_INVALID: u64 = u64::MAX;
/// Generous scratch buffer for `SteamUGCDetails_t` so a newer, larger SDK struct can never
/// overrun it. Only the stable prefix described by [`UgcDetailsC`] is read back.
const DETAILS_BUFFER_BYTES: usize = 16 * 1024;
const QUERY_TIMEOUT_SECS: u64 = 25;

// EUGCQuery
const UGC_QUERY_RANKED_BY_VOTE: i32 = 0;
const UGC_QUERY_RANKED_BY_PUBLICATION_DATE: i32 = 1;
const UGC_QUERY_RANKED_BY_TREND: i32 = 3;
const UGC_QUERY_FAVORITED_BY_FRIENDS: i32 = 4;
const UGC_QUERY_CREATED_BY_FRIENDS: i32 = 5;
const UGC_QUERY_CREATED_BY_FOLLOWED_USERS: i32 = 7;
const UGC_QUERY_RANKED_BY_TEXT_SEARCH: i32 = 11;
const UGC_QUERY_RANKED_BY_TOTAL_UNIQUE_SUBSCRIPTIONS: i32 = 12;

// EUGCMatchingUGCType
const UGC_MATCHING_ITEMS: i32 = 0;
const UGC_MATCHING_ITEMS_READY_TO_USE: i32 = 2;

// EUserUGCList
const USER_LIST_PUBLISHED: i32 = 0;
const USER_LIST_VOTED_UP: i32 = 2;
const USER_LIST_FAVORITED: i32 = 5;
const USER_LIST_SUBSCRIBED: i32 = 6;

// EUserUGCListSortOrder
const USER_SORT_CREATION_DESC: i32 = 0;
const USER_SORT_LAST_UPDATED_DESC: i32 = 3;
const USER_SORT_SUBSCRIPTION_DATE_DESC: i32 = 4;

// EItemStatistic
const STAT_NUM_SUBSCRIPTIONS: i32 = 0;
const STAT_NUM_FAVORITES: i32 = 1;
const STAT_NUM_UNIQUE_WEBSITE_VIEWS: i32 = 6;

type FnCreateQueryAll = unsafe extern "C" fn(*mut c_void, i32, i32, u32, u32, u32) -> u64;
type FnCreateQueryUser =
    unsafe extern "C" fn(*mut c_void, u32, i32, i32, i32, u32, u32, u32) -> u64;
type FnQuerySetStr = unsafe extern "C" fn(*mut c_void, u64, *const c_char) -> bool;
type FnQuerySetBool = unsafe extern "C" fn(*mut c_void, u64, bool) -> bool;
type FnQuerySetU32 = unsafe extern "C" fn(*mut c_void, u64, u32) -> bool;
type FnSendQuery = unsafe extern "C" fn(*mut c_void, u64) -> u64;
type FnGetQueryResult = unsafe extern "C" fn(*mut c_void, u64, u32, *mut c_void) -> bool;
type FnGetQueryPreviewUrl = unsafe extern "C" fn(*mut c_void, u64, u32, *mut c_char, u32) -> bool;
type FnGetQueryMetadata = unsafe extern "C" fn(*mut c_void, u64, u32, *mut c_char, u32) -> bool;
type FnGetQueryFirstKvTag =
    unsafe extern "C" fn(*mut c_void, u64, u32, *const c_char, *mut c_char, u32) -> bool;
type FnAddRequiredTagGroup =
    unsafe extern "C" fn(*mut c_void, u64, *const SteamParamStringArrayC) -> bool;
type FnGetQueryStatistic = unsafe extern "C" fn(*mut c_void, u64, u32, i32, *mut u64) -> bool;
type FnReleaseQuery = unsafe extern "C" fn(*mut c_void, u64) -> bool;
type FnFavorite = unsafe extern "C" fn(*mut c_void, u32, u64) -> u64;
type FnVote = unsafe extern "C" fn(*mut c_void, u64, bool) -> u64;
type FnPersonaName = unsafe extern "C" fn(*mut c_void, u64) -> *const c_char;
type FnRequestUserInfo = unsafe extern "C" fn(*mut c_void, u64, bool) -> bool;

/// Optional `ISteamUGC` query exports. Present in every SDK this app ships (ISteamUGC v014+).
pub(super) struct UgcQueryApi {
    create_all: FnCreateQueryAll,
    create_user: Option<FnCreateQueryUser>,
    set_search_text: Option<FnQuerySetStr>,
    add_required_tag: Option<FnQuerySetStr>,
    add_required_tag_group: Option<FnAddRequiredTagGroup>,
    add_excluded_tag: Option<FnQuerySetStr>,
    set_match_any_tag: Option<FnQuerySetBool>,
    set_language: Option<FnQuerySetStr>,
    set_return_long_description: Option<FnQuerySetBool>,
    set_return_metadata: Option<FnQuerySetBool>,
    set_return_key_value_tags: Option<FnQuerySetBool>,
    set_ranked_by_trend_days: Option<FnQuerySetU32>,
    set_allow_cached_response: Option<FnQuerySetU32>,
    send: FnSendQuery,
    get_result: FnGetQueryResult,
    get_preview_url: Option<FnGetQueryPreviewUrl>,
    get_metadata: Option<FnGetQueryMetadata>,
    get_first_kv_tag: Option<FnGetQueryFirstKvTag>,
    get_statistic: Option<FnGetQueryStatistic>,
    release: FnReleaseQuery,
    add_favorite: Option<FnFavorite>,
    remove_favorite: Option<FnFavorite>,
    set_vote: Option<FnVote>,
    persona_name: Option<FnPersonaName>,
    request_user_info: Option<FnRequestUserInfo>,
}

impl UgcQueryApi {
    pub(super) fn load(handle: usize) -> Option<Self> {
        unsafe {
            Some(Self {
                create_all: transmute_sym(handle, &["SteamAPI_ISteamUGC_CreateQueryAllUGCRequestPage"])?,
                create_user: transmute_sym(handle, &["SteamAPI_ISteamUGC_CreateQueryUserUGCRequest"]),
                set_search_text: transmute_sym(handle, &["SteamAPI_ISteamUGC_SetSearchText"]),
                add_required_tag: transmute_sym(handle, &["SteamAPI_ISteamUGC_AddRequiredTag"]),
                add_required_tag_group: transmute_sym(handle, &["SteamAPI_ISteamUGC_AddRequiredTagGroup"]),
                add_excluded_tag: transmute_sym(handle, &["SteamAPI_ISteamUGC_AddExcludedTag"]),
                set_match_any_tag: transmute_sym(handle, &["SteamAPI_ISteamUGC_SetMatchAnyTag"]),
                set_language: transmute_sym(handle, &["SteamAPI_ISteamUGC_SetLanguage"]),
                set_return_long_description: transmute_sym(
                    handle,
                    &["SteamAPI_ISteamUGC_SetReturnLongDescription"],
                ),
                set_return_metadata: transmute_sym(
                    handle,
                    &["SteamAPI_ISteamUGC_SetReturnMetadata"],
                ),
                set_return_key_value_tags: transmute_sym(
                    handle,
                    &["SteamAPI_ISteamUGC_SetReturnKeyValueTags"],
                ),
                set_ranked_by_trend_days: transmute_sym(
                    handle,
                    &["SteamAPI_ISteamUGC_SetRankedByTrendDays"],
                ),
                set_allow_cached_response: transmute_sym(
                    handle,
                    &["SteamAPI_ISteamUGC_SetAllowCachedResponse"],
                ),
                send: transmute_sym(handle, &["SteamAPI_ISteamUGC_SendQueryUGCRequest"])?,
                get_result: transmute_sym(handle, &["SteamAPI_ISteamUGC_GetQueryUGCResult"])?,
                get_preview_url: transmute_sym(handle, &["SteamAPI_ISteamUGC_GetQueryUGCPreviewURL"]),
                get_metadata: transmute_sym(handle, &["SteamAPI_ISteamUGC_GetQueryUGCMetadata"]),
                get_first_kv_tag: transmute_sym(
                    handle,
                    &["SteamAPI_ISteamUGC_GetQueryFirstUGCKeyValueTag"],
                ),
                get_statistic: transmute_sym(handle, &["SteamAPI_ISteamUGC_GetQueryUGCStatistic"]),
                release: transmute_sym(handle, &["SteamAPI_ISteamUGC_ReleaseQueryUGCRequest"])?,
                add_favorite: transmute_sym(handle, &["SteamAPI_ISteamUGC_AddItemToFavorites"]),
                remove_favorite: transmute_sym(handle, &["SteamAPI_ISteamUGC_RemoveItemFromFavorites"]),
                set_vote: transmute_sym(handle, &["SteamAPI_ISteamUGC_SetUserItemVote"]),
                persona_name: transmute_sym(handle, &["SteamAPI_ISteamFriends_GetFriendPersonaName"]),
                request_user_info: transmute_sym(
                    handle,
                    &["SteamAPI_ISteamFriends_RequestUserInformation"],
                ),
            })
        }
    }
}

/// `SteamUGCQueryCompleted_t` (cursor-era SDKs). Same offsets under pack(8) and pack(4).
#[repr(C)]
#[derive(Clone, Copy)]
struct UgcQueryCompletedC {
    handle: u64,
    result: i32,
    num_results_returned: u32,
    total_matching_results: u32,
    cached_data: u8,
    next_cursor: [u8; 256],
}

impl Default for UgcQueryCompletedC {
    fn default() -> Self {
        Self {
            handle: 0,
            result: 0,
            num_results_returned: 0,
            total_matching_results: 0,
            cached_data: 0,
            next_cursor: [0; 256],
        }
    }
}

/// Stable prefix of `SteamUGCDetails_t`. Windows headers pack callbacks at 8, POSIX at 4.
/// Booleans are read as bytes so an unexpected layout can never produce an invalid `bool`.
#[cfg_attr(target_os = "windows", repr(C))]
#[cfg_attr(not(target_os = "windows"), repr(C, packed(4)))]
#[derive(Clone, Copy)]
struct UgcDetailsC {
    published_file_id: u64,
    result: i32,
    file_type: i32,
    creator_app_id: u32,
    consumer_app_id: u32,
    title: [u8; 129],
    description: [u8; 8000],
    owner_steam_id: u64,
    time_created: u32,
    time_updated: u32,
    time_added_to_user_list: u32,
    visibility: i32,
    banned: u8,
    accepted_for_use: u8,
    tags_truncated: u8,
    tags: [u8; 1025],
    file_handle: u64,
    preview_file_handle: u64,
    file_name: [u8; 260],
    file_size: i32,
    preview_file_size: i32,
    url: [u8; 256],
    votes_up: u32,
    votes_down: u32,
    score: f32,
    num_children: u32,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopQueryOptions {
    /// `browse` (default) or `user` (the signed-in player's own lists).
    pub kind: Option<String>,
    /// browse: trend | toprated | recent | subscribers | relevance | friends-favorited |
    /// friends-created | followed
    pub sort: Option<String>,
    /// Trend window in days for `sort = trend` (Steam: 1, 7, 30, 90, 180, 365).
    pub trend_days: Option<u32>,
    pub page: Option<u32>,
    pub search: Option<String>,
    pub required_tags: Option<Vec<String>>,
    pub excluded_tags: Option<Vec<String>>,
    /// Match any required tag instead of all of them.
    pub match_any_tag: Option<bool>,
    /// Show JYX3 V2.0 items resiliently (matches `V2.0`/`v2.0` tag, `engine=jyx3` metadata/KV,
    /// or locally-detected JYX3 installs) (#row350).
    #[serde(default)]
    pub compat_only: Option<bool>,
    /// Bypass Steamworks 60s query cache (e.g. immediately after publishing/updating an item).
    #[serde(default)]
    pub force_refresh: Option<bool>,
    /// user lists: published | favorited | subscribed | voted
    pub user_list: Option<String>,
    /// App locale (zh-CN, zh-TW, en, ja, ko) for localized titles and descriptions.
    pub locale: Option<String>,
    pub custom_workshop_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopQueryResponse {
    pub items: Vec<SteamWorkshopItemPayload>,
    pub page: u32,
    pub per_page: u32,
    pub total_results: Option<u32>,
    pub total_pages: Option<u32>,
    pub has_more: bool,
    /// `sdk`, `web`, or `none` when nothing could be queried.
    pub backend: String,
    pub sdk_connected: bool,
    /// `needs-steam-client`, `sdk-unsupported`, `query-failed` or `network`; the UI translates it.
    pub error_code: Option<String>,
    /// Untranslated technical detail, for logs and tooltips only.
    pub error_detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWorkshopItemState {
    pub published_file_id: String,
    pub subscribed: bool,
    pub installed: bool,
    pub downloading: bool,
    pub download_pending: bool,
    pub needs_update: bool,
    pub download_bytes: Option<u64>,
    pub download_total_bytes: Option<u64>,
}

#[derive(Debug)]
enum QueryError {
    NeedsClient,
    /// The Steam client runs but is not signed in to the Steam servers.
    Offline,
    Unsupported,
    Failed(String),
}

impl QueryError {
    fn code(&self) -> &'static str {
        match self {
            QueryError::NeedsClient => "needs-steam-client",
            QueryError::Offline => "steam-offline",
            QueryError::Unsupported => "sdk-unsupported",
            QueryError::Failed(_) => "query-failed",
        }
    }
    fn detail(&self) -> Option<String> {
        match self {
            QueryError::Failed(msg) => Some(msg.clone()),
            _ => None,
        }
    }
}

struct SdkQueryPage {
    /// In Steam's order. `None` detail means the struct could not be trusted and the item
    /// is hydrated through the Web API instead.
    items: Vec<(String, Option<WebPublishedFileDetail>)>,
    total: u32,
}

pub(super) fn steam_language_for_locale(locale: &str) -> Option<&'static str> {
    match locale {
        "zh-CN" => Some("schinese"),
        "zh-TW" => Some("tchinese"),
        "en" => Some("english"),
        "ja" => Some("japanese"),
        "ko" => Some("koreana"),
        _ => None,
    }
}

fn browse_query_type(sort: &str, has_search: bool) -> i32 {
    match sort {
        "toprated" => UGC_QUERY_RANKED_BY_VOTE,
        "recent" => UGC_QUERY_RANKED_BY_PUBLICATION_DATE,
        "subscribers" => UGC_QUERY_RANKED_BY_TOTAL_UNIQUE_SUBSCRIPTIONS,
        "relevance" => UGC_QUERY_RANKED_BY_TEXT_SEARCH,
        "friends-favorited" => UGC_QUERY_FAVORITED_BY_FRIENDS,
        "friends-created" => UGC_QUERY_CREATED_BY_FRIENDS,
        "followed" => UGC_QUERY_CREATED_BY_FOLLOWED_USERS,
        _ if has_search => UGC_QUERY_RANKED_BY_TEXT_SEARCH,
        _ => UGC_QUERY_RANKED_BY_TREND,
    }
}

fn user_list_query(list: &str) -> (i32, i32) {
    match list {
        "favorited" => (USER_LIST_FAVORITED, USER_SORT_CREATION_DESC),
        "subscribed" => (USER_LIST_SUBSCRIBED, USER_SORT_SUBSCRIPTION_DATE_DESC),
        "voted" => (USER_LIST_VOTED_UP, USER_SORT_CREATION_DESC),
        _ => (USER_LIST_PUBLISHED, USER_SORT_LAST_UPDATED_DESC),
    }
}

fn needs_signed_in_user(opts: &SteamWorkshopQueryOptions) -> bool {
    opts.kind.as_deref() == Some("user")
        || matches!(
            opts.sort.as_deref(),
            Some("friends-favorited" | "friends-created" | "followed")
        )
}

fn format_visibility(code: i32) -> Option<String> {
    match code {
        0 => Some("public".to_string()),
        1 => Some("friends".to_string()),
        2 => Some("private".to_string()),
        3 => Some("unlisted".to_string()),
        _ => None,
    }
}

fn c_buf_to_string(buf: &[u8]) -> String {
    let end = buf.iter().position(|b| *b == 0).unwrap_or(buf.len());
    String::from_utf8_lossy(&buf[..end]).trim().to_string()
}

fn clean_strings(raw: Option<&Vec<String>>) -> Vec<CString> {
    raw.map(|list| {
        list.iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .filter_map(|s| CString::new(s).ok())
            .collect()
    })
    .unwrap_or_default()
}

fn total_pages(total: u32, per_page: u32) -> u32 {
    if total == 0 {
        0
    } else {
        total.div_ceil(per_page)
    }
}

fn is_item_v20_compatible_fields(
    tags: &[String],
    jyx3_metadata: bool,
    compatibility: &str,
) -> bool {
    if jyx3_metadata {
        return true;
    }
    if matches!(
        compatibility,
        "jyx3-directory" | "jyx3-single-file" | "jyx3-catalog"
    ) {
        return true;
    }
    tags.iter()
        .any(|t| t.trim().eq_ignore_ascii_case(WORKSHOP_COMPAT_TAG))
}

fn is_item_v20_compatible(item: &SteamWorkshopItemPayload) -> bool {
    is_item_v20_compatible_fields(&item.tags, item.jyx3_metadata, item.compatibility.as_str())
}

/// Runs one `ISteamUGC` page query. Blocking: call from a blocking thread.
fn sdk_query(
    mgr: &SteamSdkManager,
    app_id: u32,
    opts: &SteamWorkshopQueryOptions,
    server_tag_group_fallback: bool,
) -> Result<SdkQueryPage, QueryError> {
    let page = opts.page.unwrap_or(1).max(1);
    let is_user = opts.kind.as_deref() == Some("user");
    let search = opts
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| CString::new(s).ok());
    let mut required_raw = opts.required_tags.clone().unwrap_or_default();
    let compat_mode = opts.compat_only.unwrap_or(false)
        || required_raw
            .iter()
            .any(|t| t.trim().eq_ignore_ascii_case(WORKSHOP_COMPAT_TAG));
    let use_server_tag_group = compat_mode && server_tag_group_fallback;
    if compat_mode {
        // Defer compat filtering so untagged items carrying `metadata.engine="jyx3"` or
        // `key=engine, value=jyx3` or lowercase `v2.0` still show up in V2.0 lists (#row350).
        required_raw.retain(|t| !t.trim().eq_ignore_ascii_case(WORKSHOP_COMPAT_TAG));
    }
    let required = clean_strings(Some(&required_raw));
    let excluded = clean_strings(opts.excluded_tags.as_ref());
    let language = opts
        .locale
        .as_deref()
        .and_then(steam_language_for_locale)
        .and_then(|l| CString::new(l).ok());

    // 1. Build and send the query while holding the SDK lock.
    let (query_handle, api_call) = {
        let guard = mgr
            .inner
            .lock()
            .map_err(|_| QueryError::Failed("steam state lock poisoned".into()))?;
        if !guard.connected {
            return Err(QueryError::NeedsClient);
        }
        let api = guard.api.as_ref().ok_or(QueryError::NeedsClient)?;
        let q = api.ugc_query.as_ref().ok_or(QueryError::Unsupported)?;
        let ugc = api
            .steam_ugc
            .map(|f| unsafe { f() })
            .filter(|p| !p.is_null())
            .ok_or(QueryError::NeedsClient)?;

        let handle = if is_user {
            let create_user = q.create_user.ok_or(QueryError::Unsupported)?;
            let steam_id = api
                .steam_user
                .map(|f| unsafe { f() })
                .filter(|p| !p.is_null())
                .and_then(|user| api.user_get_steam_id.map(|g| unsafe { g(user) }))
                .filter(|id| *id != 0)
                .ok_or(QueryError::NeedsClient)?;
            let account_id = (steam_id & 0xFFFF_FFFF) as u32;
            let (list, sort_order) = user_list_query(opts.user_list.as_deref().unwrap_or("published"));
            unsafe {
                create_user(
                    ugc,
                    account_id,
                    list,
                    UGC_MATCHING_ITEMS,
                    sort_order,
                    app_id,
                    app_id,
                    page,
                )
            }
        } else {
            let query_type = browse_query_type(opts.sort.as_deref().unwrap_or("trend"), search.is_some());
            unsafe {
                (q.create_all)(
                    ugc,
                    query_type,
                    UGC_MATCHING_ITEMS_READY_TO_USE,
                    app_id,
                    app_id,
                    page,
                )
            }
        };
        if handle == UGC_QUERY_HANDLE_INVALID || handle == 0 {
            return Err(QueryError::Failed("CreateQuery returned an invalid handle".into()));
        }

        unsafe {
            if let Some(f) = q.set_return_long_description {
                f(ugc, handle, true);
            }
            if let Some(f) = q.set_return_metadata {
                f(ugc, handle, true);
            }
            if let Some(f) = q.set_return_key_value_tags {
                f(ugc, handle, true);
            }
            if let Some(f) = q.set_allow_cached_response {
                let ttl = if opts.force_refresh.unwrap_or(false) { 0 } else { 60 };
                f(ugc, handle, ttl);
            }
            if let (Some(f), Some(lang)) = (q.set_language, language.as_ref()) {
                f(ugc, handle, lang.as_ptr());
            }
            if !is_user {
                if let (Some(f), Some(text)) = (q.set_search_text, search.as_ref()) {
                    f(ugc, handle, text.as_ptr());
                }
                if opts.sort.as_deref().unwrap_or("trend") == "trend" {
                    if let Some(f) = q.set_ranked_by_trend_days {
                        f(ugc, handle, opts.trend_days.unwrap_or(7).clamp(1, 365));
                    }
                }
            }
            if let Some(f) = q.add_required_tag {
                for tag in &required {
                    f(ugc, handle, tag.as_ptr());
                }
            }
            if use_server_tag_group {
                if let Some(f) = q.add_required_tag_group {
                    let c_tags: Vec<CString> = [WORKSHOP_COMPAT_TAG, "v2.0"]
                        .iter()
                        .filter_map(|t| CString::new(*t).ok())
                        .collect();
                    let ptrs: Vec<*const c_char> = c_tags.iter().map(|s| s.as_ptr()).collect();
                    let arr = SteamParamStringArrayC {
                        strings: ptrs.as_ptr(),
                        num_strings: ptrs.len() as i32,
                    };
                    f(ugc, handle, &arr);
                }
            }
            if let Some(f) = q.add_excluded_tag {
                for tag in &excluded {
                    f(ugc, handle, tag.as_ptr());
                }
            }
            if let Some(f) = q.set_match_any_tag {
                if opts.match_any_tag.unwrap_or(false) && required.len() > 1 {
                    f(ugc, handle, true);
                }
            }
        }
        let call = unsafe { (q.send)(ugc, handle) };
        (handle, call)
    };

    let release = |handle: u64| {
        if let Ok(guard) = mgr.inner.lock() {
            if let Some(api) = guard.api.as_ref() {
                if let (Some(q), Some(ugc)) = (
                    api.ugc_query.as_ref(),
                    api.steam_ugc.map(|f| unsafe { f() }).filter(|p| !p.is_null()),
                ) {
                    unsafe {
                        (q.release)(ugc, handle);
                    }
                }
            }
        }
    };

    // 2. Wait for SteamUGCQueryCompleted_t without holding the lock between polls.
    let completed = match wait_for_steam_api_call::<UgcQueryCompletedC>(
        mgr,
        api_call,
        CALLBACK_ID_UGC_QUERY_COMPLETED,
        None,
        "",
        QUERY_TIMEOUT_SECS,
    ) {
        Ok(c) => c,
        Err(err) => {
            release(query_handle);
            return Err(QueryError::Failed(err));
        }
    };
    if completed.result == crate::steam_workshop::STEAM_ERESULT_NO_CONNECTION {
        release(query_handle);
        return Err(QueryError::Offline);
    }
    if completed.result != STEAM_ERESULT_OK {
        release(query_handle);
        return Err(QueryError::Failed(format!(
            "SteamUGCQueryCompleted_t EResult {}",
            completed.result
        )));
    }

    // 3. Read the page.
    let mut items: Vec<(String, Option<WebPublishedFileDetail>)> = Vec::new();
    {
        let guard = mgr
            .inner
            .lock()
            .map_err(|_| QueryError::Failed("steam state lock poisoned".into()))?;
        let api = guard.api.as_ref().ok_or(QueryError::NeedsClient)?;
        let q = api.ugc_query.as_ref().ok_or(QueryError::Unsupported)?;
        let ugc = api
            .steam_ugc
            .map(|f| unsafe { f() })
            .filter(|p| !p.is_null())
            .ok_or(QueryError::NeedsClient)?;
        let friends = api.steam_friends.map(|f| unsafe { f() }).filter(|p| !p.is_null());

        let mut buf = vec![0u64; DETAILS_BUFFER_BYTES / 8];
        for index in 0..completed.num_results_returned {
            buf.iter_mut().for_each(|w| *w = 0);
            let ok = unsafe { (q.get_result)(ugc, query_handle, index, buf.as_mut_ptr() as *mut c_void) };
            if !ok {
                continue;
            }
            let d: UgcDetailsC = unsafe { std::ptr::read_unaligned(buf.as_ptr() as *const UgcDetailsC) };
            let file_id = d.published_file_id;
            if file_id == 0 {
                continue;
            }
            let id = file_id.to_string();
            let (result, consumer, creator) = (d.result, d.consumer_app_id, d.creator_app_id);
            // A layout we do not recognise shows up as nonsense app ids: hydrate through the Web API.
            if consumer != app_id && creator != app_id {
                items.push((id, None));
                continue;
            }
            if result != STEAM_ERESULT_OK || d.banned != 0 {
                continue;
            }

            let title_buf = d.title;
            let desc_buf = d.description;
            let tags_buf = d.tags;
            let owner = d.owner_steam_id;
            let stat = |kind: i32| -> Option<u64> {
                let f = q.get_statistic?;
                let mut value: u64 = 0;
                unsafe { f(ugc, query_handle, index, kind, &mut value) }.then_some(value)
            };
            let preview_url = q.get_preview_url.and_then(|f| {
                let mut url = vec![0u8; 1024];
                let ok = unsafe { f(ugc, query_handle, index, url.as_mut_ptr() as *mut c_char, url.len() as u32) };
                ok.then(|| c_buf_to_string(&url)).filter(|s| s.starts_with("http"))
            });
            let is_jyx3_kv = q
                .get_first_kv_tag
                .map(|f| {
                    let key_c = CString::new("engine").unwrap();
                    let mut val_buf = vec![0u8; 64];
                    let ok = unsafe {
                        f(
                            ugc,
                            query_handle,
                            index,
                            key_c.as_ptr(),
                            val_buf.as_mut_ptr() as *mut c_char,
                            val_buf.len() as u32,
                        )
                    };
                    ok && c_buf_to_string(&val_buf).trim().eq_ignore_ascii_case("jyx3")
                })
                .unwrap_or(false);
            let is_jyx3_metadata = is_jyx3_kv
                || q.get_metadata
                    .map(|f| {
                        let mut meta_buf = vec![0u8; 5120];
                        let ok = unsafe {
                            f(
                                ugc,
                                query_handle,
                                index,
                                meta_buf.as_mut_ptr() as *mut c_char,
                                meta_buf.len() as u32,
                            )
                        };
                        if !ok {
                            return false;
                        }
                        let raw = c_buf_to_string(&meta_buf);
                        serde_json::from_str::<Value>(&raw)
                            .ok()
                            .and_then(|v| {
                                v.get("engine")
                                    .and_then(|e| e.as_str())
                                    .map(|s| s == "jyx3")
                            })
                            .unwrap_or(false)
                    })
                    .unwrap_or(false);
            let author_name = match (friends, q.request_user_info, q.persona_name) {
                (Some(fr), Some(request), Some(name_fn)) if owner != 0 => {
                    // `true` means Steam must fetch the name first; it shows up on a later query.
                    let pending = unsafe { request(fr, owner, true) };
                    if pending {
                        None
                    } else {
                        let ptr = unsafe { name_fn(fr, owner) };
                        if ptr.is_null() {
                            None
                        } else {
                            let s = unsafe { CStr::from_ptr(ptr) }.to_string_lossy().trim().to_string();
                            (!s.is_empty() && s != "[unknown]").then_some(s)
                        }
                    }
                }
                _ => None,
            };
            let (votes_up, votes_down, score, file_size, created, updated, visibility_code) = (
                d.votes_up,
                d.votes_down,
                d.score,
                d.file_size,
                d.time_created,
                d.time_updated,
                d.visibility,
            );

            items.push((
                id.clone(),
                Some(WebPublishedFileDetail {
                    published_file_id: id,
                    title: c_buf_to_string(&title_buf),
                    description: c_buf_to_string(&desc_buf),
                    preview_url,
                    file_size_bytes: (file_size > 0).then_some(file_size as u64),
                    time_created: (created > 0).then_some(created as u64),
                    time_updated: (updated > 0).then_some(updated as u64),
                    subscriptions: stat(STAT_NUM_SUBSCRIPTIONS),
                    favorited: stat(STAT_NUM_FAVORITES),
                    views: stat(STAT_NUM_UNIQUE_WEBSITE_VIEWS),
                    tags: c_buf_to_string(&tags_buf)
                        .split(',')
                        .map(|t| t.trim().to_string())
                        .filter(|t| !t.is_empty())
                        .collect(),
                    creator_id: (owner != 0).then(|| owner.to_string()),
                    author_name,
                    votes_up: Some(votes_up as u64),
                    votes_down: Some(votes_down as u64),
                    vote_score: score.is_finite().then_some(score.clamp(0.0, 1.0)),
                    is_jyx3_metadata,
                    visibility: format_visibility(visibility_code),
                }),
            ));
        }
        unsafe {
            (q.release)(ugc, query_handle);
        }
    }

    Ok(SdkQueryPage {
        items,
        total: completed.total_matching_results,
    })
}

/// One page of the Workshop for the standalone Workshop page, merged with local install state.
pub async fn query_workshop(opts: SteamWorkshopQueryOptions) -> SteamWorkshopQueryResponse {
    let mgr = global_steam_manager();
    mgr.ensure_initialized(false);
    let app_id = mgr.app_id();
    let page = opts.page.unwrap_or(1).max(1);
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
    let sdk_connected = mgr.is_connected();

    let mut resp = SteamWorkshopQueryResponse {
        items: Vec::new(),
        page,
        per_page: SDK_RESULTS_PER_PAGE,
        total_results: None,
        total_pages: None,
        has_more: false,
        backend: "none".to_string(),
        sdk_connected,
        error_code: None,
        error_detail: None,
    };

    let mut ordered: Vec<(String, Option<WebPublishedFileDetail>)> = Vec::new();
    let mut sdk_error: Option<QueryError> = None;

    let compat_mode = opts.compat_only.unwrap_or(false)
        || opts
            .required_tags
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .any(|t| t.trim().eq_ignore_ascii_case(WORKSHOP_COMPAT_TAG));

    if sdk_connected {
        let query_opts = opts.clone();
        let outcome = tauri::async_runtime::spawn_blocking(move || {
            let first = sdk_query(global_steam_manager(), app_id, &query_opts, false)?;
            // For large Workshops (>150 items), re-query with server-side tag group OR so
            // pagination remains accurate instead of filtering sparse pages client-side.
            if compat_mode && first.total > 150 {
                if let Ok(grouped) = sdk_query(global_steam_manager(), app_id, &query_opts, true) {
                    return Ok(grouped);
                }
            }
            Ok(first)
        })
        .await;
        match outcome {
            Ok(Ok(sdk_page)) => {
                resp.backend = "sdk".to_string();
                resp.total_results = Some(sdk_page.total);
                resp.total_pages = Some(total_pages(sdk_page.total, SDK_RESULTS_PER_PAGE));
                resp.has_more = page.saturating_mul(SDK_RESULTS_PER_PAGE) < sdk_page.total;
                ordered = sdk_page.items;
            }
            Ok(Err(err)) => sdk_error = Some(err),
            Err(join_err) => sdk_error = Some(QueryError::Failed(join_err.to_string())),
        }
    } else {
        sdk_error = Some(QueryError::NeedsClient);
    }

    let client = build_http_client();

    if resp.backend != "sdk" {
        if needs_signed_in_user(&opts) {
            let err = sdk_error.unwrap_or(QueryError::NeedsClient);
            resp.error_code = Some(err.code().to_string());
            resp.error_detail = err.detail();
            return resp;
        }
        // Offline fallback: the community browse page, hydrated below.
        let required_web: Vec<String> = opts
            .required_tags
            .clone()
            .unwrap_or_default()
            .into_iter()
            .filter(|t| !t.trim().eq_ignore_ascii_case(WORKSHOP_COMPAT_TAG))
            .collect();
        match client.as_ref() {
            Ok(c) => match fetch_browse_workshop_ids(
                c,
                app_id,
                opts.sort.as_deref().unwrap_or("trend"),
                page,
                opts.search.as_deref(),
                &required_web,
                opts.trend_days,
            )
            .await
            {
                Ok((ids, more)) => {
                    resp.backend = "web".to_string();
                    resp.per_page = WEB_BROWSE_PER_PAGE;
                    resp.has_more = more;
                    ordered = ids.into_iter().map(|id| (id, None)).collect();
                    resp.error_detail = sdk_error.and_then(|e| e.detail());
                }
                Err(err) => {
                    resp.error_code = Some("network".to_string());
                    resp.error_detail = Some(err);
                    return resp;
                }
            },
            Err(err) => {
                resp.error_code = Some("network".to_string());
                resp.error_detail = Some(err.clone());
                return resp;
            }
        }
    }

    // Hydrate items the SDK could not describe (or every item, on the web fallback).
    let missing: Vec<String> = ordered
        .iter()
        .filter(|(_, d)| d.is_none())
        .map(|(id, _)| id.clone())
        .collect();
    if !missing.is_empty() {
        if let Ok(c) = client.as_ref() {
            match fetch_published_file_details(c, app_id, &missing).await {
                Ok(mut details) => {
                    for (id, slot) in ordered.iter_mut() {
                        if slot.is_none() {
                            *slot = details.remove(id.as_str());
                        }
                    }
                }
                Err(err) => {
                    resp.error_detail.get_or_insert(err);
                }
            }
        }
        // Drop items that are neither described nor installed (other apps, removed items).
        ordered.retain(|(id, d)| d.is_some() || local.disk_dirs.contains_key(id));
    }

    resp.items = tauri::async_runtime::spawn_blocking(move || {
        ordered
            .iter()
            .map(|(id, d)| assemble_item_payload(id, app_id, &local, d.as_ref()))
            .collect()
    })
    .await
    .unwrap_or_default();
    if compat_mode {
        resp.items.retain(is_item_v20_compatible);
        if !resp.has_more {
            let count = resp.items.len() as u32;
            resp.total_results = Some(count);
            resp.total_pages = Some(total_pages(count, resp.per_page));
        }
    }
    resp
}

fn with_ugc<R>(
    file_id: u64,
    f: impl FnOnce(&SteamFlatApi, &UgcQueryApi, *mut c_void) -> Option<R>,
) -> Result<R, SteamWorkshopActionResult> {
    let mgr = global_steam_manager();
    mgr.ensure_initialized(false);
    let needs_client = || SteamWorkshopActionResult {
        ok: false,
        needs_steam_client: Some(true),
        open_url: Some(format!("steam://url/CommunityFilePage/{file_id}")),
        message: None,
        code: Some("needs-steam-client".to_string()),
    };
    let guard = mgr.inner.lock().map_err(|_| needs_client())?;
    if !guard.connected {
        return Err(needs_client());
    }
    let api = guard.api.as_ref().ok_or_else(needs_client)?;
    let q = api.ugc_query.as_ref().ok_or_else(needs_client)?;
    let ugc = api
        .steam_ugc
        .map(|g| unsafe { g() })
        .filter(|p| !p.is_null())
        .ok_or_else(needs_client)?;
    let out = f(api, q, ugc).ok_or_else(needs_client)?;
    unsafe {
        (api.run_callbacks)();
    }
    Ok(out)
}

fn action_ok() -> SteamWorkshopActionResult {
    SteamWorkshopActionResult {
        ok: true,
        needs_steam_client: Some(false),
        open_url: None,
        message: None,
        code: None,
    }
}

/// Thumbs up / down on an item (fire-and-forget `SetUserItemVote`).
pub fn vote_item(file_id: u64, vote_up: bool) -> SteamWorkshopActionResult {
    with_ugc(file_id, |_, q, ugc| {
        let f = q.set_vote?;
        let call = unsafe { f(ugc, file_id, vote_up) };
        (call != 0).then(action_ok)
    })
    .unwrap_or_else(|e| e)
}

/// Adds or removes an item from the player's Steam favorites.
pub fn favorite_item(file_id: u64, favorite: bool) -> SteamWorkshopActionResult {
    let app_id = global_steam_manager().app_id();
    with_ugc(file_id, |_, q, ugc| {
        let f = if favorite { q.add_favorite? } else { q.remove_favorite? };
        let call = unsafe { f(ugc, app_id, file_id) };
        (call != 0).then(action_ok)
    })
    .unwrap_or_else(|e| e)
}

/// Download / install state for a handful of items, for progress polling. Empty without the SDK.
pub fn item_states(ids: &[u64]) -> Vec<SteamWorkshopItemState> {
    let mgr = global_steam_manager();
    let Ok(guard) = mgr.inner.lock() else {
        return Vec::new();
    };
    if !guard.connected {
        return Vec::new();
    }
    let Some(api) = guard.api.as_ref() else {
        return Vec::new();
    };
    let Some(ugc) = api.steam_ugc.map(|g| unsafe { g() }).filter(|p| !p.is_null()) else {
        return Vec::new();
    };
    unsafe {
        (api.run_callbacks)();
    }
    ids.iter()
        .filter(|id| **id != 0)
        .map(|&id| {
            let state = api.ugc_get_item_state.map(|f| unsafe { f(ugc, id) }).unwrap_or(0);
            let downloading = state & ITEM_STATE_DOWNLOADING != 0;
            let download_pending = state & ITEM_STATE_DOWNLOAD_PENDING != 0;
            let (mut done, mut total) = (None, None);
            if downloading || download_pending {
                if let Some(f) = api.ugc_get_item_download_info {
                    let (mut d, mut t) = (0u64, 0u64);
                    if unsafe { f(ugc, id, &mut d, &mut t) } {
                        done = Some(d);
                        total = Some(t);
                    }
                }
            }
            SteamWorkshopItemState {
                published_file_id: id.to_string(),
                subscribed: state & ITEM_STATE_SUBSCRIBED != 0,
                installed: state & ITEM_STATE_INSTALLED != 0,
                downloading,
                download_pending,
                needs_update: state & ITEM_STATE_NEEDS_UPDATE != 0,
                download_bytes: done,
                download_total_bytes: total,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ugc_query_completed_layout_matches_sdk() {
        assert_eq!(std::mem::size_of::<UgcQueryCompletedC>(), 280);
        assert_eq!(std::mem::offset_of!(UgcQueryCompletedC, result), 8);
        assert_eq!(std::mem::offset_of!(UgcQueryCompletedC, total_matching_results), 16);
        assert_eq!(std::mem::offset_of!(UgcQueryCompletedC, next_cursor), 21);
    }

    #[test]
    fn ugc_details_prefix_fits_scratch_buffer() {
        assert!(std::mem::size_of::<UgcDetailsC>() < DETAILS_BUFFER_BYTES);
        assert_eq!(std::mem::offset_of!(UgcDetailsC, consumer_app_id), 20);
        assert_eq!(std::mem::offset_of!(UgcDetailsC, title), 24);
        #[cfg(target_os = "windows")]
        {
            assert_eq!(std::mem::offset_of!(UgcDetailsC, owner_steam_id), 8160);
            assert_eq!(std::mem::offset_of!(UgcDetailsC, tags), 8187);
            assert_eq!(std::mem::offset_of!(UgcDetailsC, file_handle), 9216);
            assert_eq!(std::mem::offset_of!(UgcDetailsC, votes_up), 9756);
            assert_eq!(std::mem::size_of::<UgcDetailsC>(), 9776);
        }
        #[cfg(not(target_os = "windows"))]
        {
            assert_eq!(std::mem::offset_of!(UgcDetailsC, owner_steam_id), 8156);
        }
    }

    #[test]
    fn maps_sorts_lists_and_locales() {
        assert_eq!(browse_query_type("trend", false), UGC_QUERY_RANKED_BY_TREND);
        assert_eq!(browse_query_type("trend", true), UGC_QUERY_RANKED_BY_TEXT_SEARCH);
        assert_eq!(browse_query_type("recent", true), UGC_QUERY_RANKED_BY_PUBLICATION_DATE);
        assert_eq!(browse_query_type("subscribers", false), UGC_QUERY_RANKED_BY_TOTAL_UNIQUE_SUBSCRIPTIONS);
        assert_eq!(browse_query_type("friends-favorited", false), UGC_QUERY_FAVORITED_BY_FRIENDS);
        assert_eq!(user_list_query("subscribed"), (USER_LIST_SUBSCRIBED, USER_SORT_SUBSCRIPTION_DATE_DESC));
        assert_eq!(user_list_query("anything"), (USER_LIST_PUBLISHED, USER_SORT_LAST_UPDATED_DESC));
        assert_eq!(steam_language_for_locale("ko"), Some("koreana"));
        assert_eq!(steam_language_for_locale("fr"), None);
        assert_eq!(total_pages(0, 50), 0);
        assert_eq!(total_pages(101, 50), 3);
    }

    #[test]
    fn signed_in_feeds_are_detected() {
        let mut opts = SteamWorkshopQueryOptions::default();
        assert!(!needs_signed_in_user(&opts));
        opts.sort = Some("friends-created".into());
        assert!(needs_signed_in_user(&opts));
        opts.sort = None;
        opts.kind = Some("user".into());
        assert!(needs_signed_in_user(&opts));
    }

    #[test]
    fn reads_nul_terminated_c_strings() {
        assert_eq!(c_buf_to_string(b"abc\0def"), "abc");
        assert_eq!(c_buf_to_string(" 武侠 \0tail".as_bytes()), "武侠");
    }

    #[test]
    fn compat_filter_accepts_tags_metadata_and_jyx3_installs() {
        assert!(is_item_v20_compatible_fields(&["V2.0".into()], false, "unknown"));
        assert!(is_item_v20_compatible_fields(&["v2.0".into()], false, "legacy-jyx2"));
        assert!(is_item_v20_compatible_fields(&[], true, "unknown"));
        assert!(is_item_v20_compatible_fields(&[], false, "jyx3-directory"));
        assert!(is_item_v20_compatible_fields(&[], false, "jyx3-single-file"));
        assert!(is_item_v20_compatible_fields(&[], false, "jyx3-catalog"));
        assert!(!is_item_v20_compatible_fields(&["story".into()], false, "legacy-jyx2"));
        assert!(!is_item_v20_compatible_fields(&[], false, "unknown"));
    }
}
