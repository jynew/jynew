//! Steamworks Lobby adapter shared by MODs. Steam IDs cross the JS boundary only as strings.
//! Session tickets are sent by Rust to an explicitly trusted HTTPS endpoint, never to scripts.
use super::*;
use std::fmt::Write;

type Ptr = *mut c_void;
type Str = *const c_char;
type Get = unsafe extern "C" fn() -> Ptr;
type Native<T> = Option<T>;

pub(super) struct LobbyApi {
    mm: Get,
    online: unsafe extern "C" fn(Ptr) -> bool,
    create: unsafe extern "C" fn(Ptr, i32, i32) -> u64,
    list: unsafe extern "C" fn(Ptr) -> u64,
    filter: unsafe extern "C" fn(Ptr, Str, Str, i32),
    distance: unsafe extern "C" fn(Ptr, i32),
    by_index: unsafe extern "C" fn(Ptr, i32) -> u64,
    join: unsafe extern "C" fn(Ptr, u64) -> u64,
    leave: unsafe extern "C" fn(Ptr, u64),
    count: unsafe extern "C" fn(Ptr, u64) -> i32,
    member: unsafe extern "C" fn(Ptr, u64, i32) -> u64,
    owner: unsafe extern "C" fn(Ptr, u64) -> u64,
    get: unsafe extern "C" fn(Ptr, u64, Str) -> Str,
    set: unsafe extern "C" fn(Ptr, u64, Str, Str) -> bool,
    set_joinable: unsafe extern "C" fn(Ptr, u64, bool) -> bool,
    member_set: unsafe extern "C" fn(Ptr, u64, Str, Str),
    member_get: unsafe extern "C" fn(Ptr, u64, u64, Str) -> Str,
    // This project ships ISteamUser020. Newer interfaces added a fifth identity argument.
    legacy_ticket: Native<unsafe extern "C" fn(Ptr, Ptr, i32, *mut u32) -> u32>,
    ticket: Native<unsafe extern "C" fn(Ptr, Ptr, i32, *mut u32, *const c_void) -> u32>,
    cancel: unsafe extern "C" fn(Ptr, u32),
}

impl LobbyApi {
    pub(super) unsafe fn load(handle: usize) -> Option<Self> {
        macro_rules! mm {
            ($name:literal) => {
                transmute_sym(handle, &[concat!("SteamAPI_ISteamMatchmaking_", $name)])?
            };
        }
        let new_user = transmute_sym::<Get>(
            handle,
            &["SteamAPI_SteamUser_v023", "SteamAPI_SteamUser_v022"],
        )
        .is_some();
        let ticket_name = &["SteamAPI_ISteamUser_GetAuthSessionTicket"];
        Some(Self {
            mm: transmute_sym(handle, &["SteamAPI_SteamMatchmaking_v009"])?,
            online: transmute_sym(handle, &["SteamAPI_ISteamUser_BLoggedOn"])?,
            create: mm!("CreateLobby"),
            list: mm!("RequestLobbyList"),
            filter: mm!("AddRequestLobbyListStringFilter"),
            distance: mm!("AddRequestLobbyListDistanceFilter"),
            by_index: mm!("GetLobbyByIndex"),
            join: mm!("JoinLobby"),
            leave: mm!("LeaveLobby"),
            count: mm!("GetNumLobbyMembers"),
            member: mm!("GetLobbyMemberByIndex"),
            owner: mm!("GetLobbyOwner"),
            get: mm!("GetLobbyData"),
            set: mm!("SetLobbyData"),
            set_joinable: mm!("SetLobbyJoinable"),
            member_set: mm!("SetLobbyMemberData"),
            member_get: mm!("GetLobbyMemberData"),
            legacy_ticket: if new_user {
                None
            } else {
                transmute_sym(handle, ticket_name)
            },
            ticket: if new_user {
                transmute_sym(handle, ticket_name)
            } else {
                None
            },
            cancel: transmute_sym(handle, &["SteamAPI_ISteamUser_CancelAuthTicket"])?,
        })
    }
}

#[derive(Clone, Copy, Default)]
#[cfg_attr(windows, repr(C))]
#[cfg_attr(not(windows), repr(C, packed(4)))]
struct Created {
    result: i32,
    id: u64,
}
#[derive(Clone, Copy, Default)]
#[cfg_attr(windows, repr(C))]
#[cfg_attr(not(windows), repr(C, packed(4)))]
struct Entered {
    id: u64,
    permissions: u32,
    locked: u8,
    response: u32,
}
#[derive(Clone, Copy, Default)]
#[repr(C)]
struct Matches {
    count: u32,
}

#[derive(Clone)]
pub(super) struct ActiveLobby {
    id: u64,
    user: u64,
    scope: String,
    pending_leave: bool,
}

impl ActiveLobby {
    fn for_scope(&self, me: u64, scope: &str) -> Option<u64> {
        (self.user == me && self.scope == scope && !self.pending_leave).then_some(self.id)
    }
}

#[derive(Deserialize)]
pub struct SteamLobbyRequest {
    path: String,
    method: String,
    body: Option<Value>,
}

fn text(value: Str) -> String {
    if value.is_null() {
        String::new()
    } else {
        unsafe { CStr::from_ptr(value) }
            .to_string_lossy()
            .into_owned()
    }
}
fn field<'a>(body: &'a Value, k: &str, default: &'a str) -> &'a str {
    body.get(k).and_then(Value::as_str).unwrap_or(default)
}
fn cstr(s: &str) -> Result<CString, String> {
    CString::new(s).map_err(|_| "invalid-steam-field".into())
}
fn id(v: &Value) -> Result<u64, String> {
    v.as_str()
        .and_then(|s| s.parse().ok())
        .filter(|n| *n != 0)
        .ok_or_else(|| "invalid-steam-id".into())
}

struct Lobby<'a> {
    api: &'a LobbyApi,
    mm: Ptr,
    user: Ptr,
    me: u64,
}
impl<'a> Lobby<'a> {
    fn get(&self, lobby: u64, key: &str) -> String {
        let Ok(k) = cstr(key) else {
            return String::new();
        };
        text(unsafe { (self.api.get)(self.mm, lobby, k.as_ptr()) })
    }
    fn set(&self, lobby: u64, key: &str, value: &str) -> Result<(), String> {
        let (k, v) = (cstr(key)?, cstr(value)?);
        if unsafe { (self.api.set)(self.mm, lobby, k.as_ptr(), v.as_ptr()) } {
            Ok(())
        } else {
            Err("steam-write-failed".into())
        }
    }
    fn member_data(&self, lobby: u64, member: u64, key: &str) -> String {
        let Ok(k) = cstr(key) else {
            return String::new();
        };
        text(unsafe { (self.api.member_get)(self.mm, lobby, member, k.as_ptr()) })
    }
    fn ready(&self, lobby: u64, value: bool) {
        let v = if value { c"1" } else { c"0" };
        unsafe { (self.api.member_set)(self.mm, lobby, c"ready".as_ptr(), v.as_ptr()) }
    }
    fn members(&self, lobby: u64) -> Vec<u64> {
        let count = unsafe { (self.api.count)(self.mm, lobby) };
        (0..count.clamp(0, 250))
            .map(|i| unsafe { (self.api.member)(self.mm, lobby, i) })
            .filter(|v| *v != 0)
            .collect()
    }
    fn summary(&self, lobby: u64) -> Value {
        json!({
            "id":lobby.to_string(), "name":self.get(lobby,"name"),
            "mode":self.get(lobby,"mode"), "scope":self.get(lobby,"scope"),
            "players":unsafe{(self.api.count)(self.mm,lobby)}.max(0),
            "maxPlayers": self.get(lobby,"maxPlayers").parse::<u32>().unwrap_or(8),
            "hostName":self.get(lobby,"hostName"), "status":self.get(lobby,"status"),
            "source":"steam"
        })
    }
    fn snapshot(&self, lobby: u64) -> Result<Value, String> {
        let owner = unsafe { (self.api.owner)(self.mm, lobby) };
        let members = self.members(lobby);
        if owner == 0 || !members.contains(&self.me) {
            return Err("steam-not-in-lobby".into());
        }
        let players: Vec<_> = members
            .iter()
            .map(|&m| {
                json!({
                    "id":m.to_string(), "displayName":self.member_data(lobby,m,"displayName"),
                    "host":m==owner, "ready":self.member_data(lobby,m,"ready")=="1",
                    "connected":true
                })
            })
            .collect();
        Ok(
            json!({"room":self.summary(lobby),"players":players,"playerId":self.me.to_string(),
            "ownerId":owner.to_string(),"source":"steam",
            "phase":if self.get(lobby,"status")=="playing"{"prep"}else{"room"}}),
        )
    }
    fn enter(&self, lobby: u64, body: &Value, created: bool) -> Result<Value, String> {
        let scope = field(body, "scope", "");
        let mode = field(body, "mode", "");
        let display = field(body, "displayName", "Player");
        if created {
            self.set(lobby, "scope", scope)?;
            self.set(lobby, "mode", mode)?;
            self.set(lobby, "maxPlayers", &capacity(body).to_string())?;
            self.set(lobby, "name", field(body, "name", "Lobby"))?;
            self.set(lobby, "hostName", display)?;
            self.set(lobby, "status", "waiting")?;
        } else if self.get(lobby, "scope") != scope
            || self.get(lobby, "mode") != mode
            || self.get(lobby, "status") != "waiting"
        {
            return Err("steam-room-closed".into());
        }
        let name = cstr(display)?;
        unsafe { (self.api.member_set)(self.mm, lobby, c"displayName".as_ptr(), name.as_ptr()) }
        self.ready(lobby, created);
        self.snapshot(lobby)
    }
}

fn capacity(body: &Value) -> i32 {
    body.get("maxPlayers")
        .and_then(Value::as_i64)
        .unwrap_or(8)
        .clamp(2, 8) as i32
}
impl SteamSdkManager {
    // Do not hold the SDK lock over a Steam call-result wait or an HTTP request.
    fn lobby_call<T>(&self, f: impl FnOnce(&Lobby) -> Result<T, String>) -> Result<T, String> {
        let guard = self.inner.lock().map_err(|_| "steam-locked")?;
        let api = guard
            .api
            .as_ref()
            .filter(|_| guard.connected)
            .ok_or("steam-unavailable")?;
        let lobby = api.lobby.as_ref().ok_or("steam-matchmaking-unavailable")?;
        let user = unsafe { (api.steam_user.ok_or("steam-user-unavailable")?)() };
        let mm = unsafe { (lobby.mm)() };
        if mm.is_null() || user.is_null() || !unsafe { (lobby.online)(user) } {
            return Err("steam-offline".into());
        }
        let me = unsafe { (api.user_get_steam_id.ok_or("steam-no-id")?)(user) };
        if me == 0 {
            return Err("steam-no-id".into());
        }
        f(&Lobby {
            api: lobby,
            mm,
            user,
            me,
        })
    }
    fn exchange(&self, req: SteamLobbyRequest) -> Result<Value, String> {
        let body = req.body.unwrap_or(Value::Null);
        let path: Vec<_> = req.path.split('/').collect();
        let scope = field(&body, "scope", "");
        if scope.is_empty() || scope.len() > 180 {
            return Err("invalid-steam-scope".into());
        }
        let mode = field(&body, "mode", "");
        let method = req.method.as_str();
        let release = method == "POST" && path == ["release"];
        if release {
            let mut guard = self.inner.lock().map_err(|_| "steam-locked")?;
            if let Some(lobby) = guard.current_lobby.as_mut().filter(|l| l.scope == scope) {
                lobby.pending_leave = true;
            } else {
                return Ok(json!({"left":false}));
            }
        }
        if !self.ensure_initialized(true) {
            return Err("steam-unavailable".into());
        }
        let me = self.lobby_call(|s| Ok(s.me))?;
        let mut active = self
            .inner
            .lock()
            .map_err(|_| "steam-locked")?
            .current_lobby
            .clone();
        if let Some(old) = active.as_ref().filter(|l| l.pending_leave || l.user != me) {
            if old.user == me {
                self.lobby_call(|s| Ok(unsafe { (s.api.leave)(s.mm, old.id) }))?;
            }
            self.inner.lock().map_err(|_| "steam-locked")?.current_lobby = None;
            active = None;
        }
        if release {
            return Ok(json!({"left":true}));
        }
        let current = active.as_ref().and_then(|l| l.for_scope(me, scope));
        if method == "GET" && path == ["identity"] {
            return Ok(
                json!({"playerId":me.to_string(),"appId":self.app_id(),"lobbyId":current.map(|v|v.to_string())}),
            );
        }
        if method == "GET" && path == ["rooms"] {
            let call = self.lobby_call(|s| {
                for (key, value) in [("scope", scope), ("mode", mode), ("status", "waiting")] {
                    let (k, v) = (cstr(key)?, cstr(value)?);
                    unsafe { (s.api.filter)(s.mm, k.as_ptr(), v.as_ptr(), 0) }
                }
                unsafe { (s.api.distance)(s.mm, 3) }
                Ok(unsafe { (s.api.list)(s.mm) })
            })?;
            let list: Matches = wait_for_steam_api_call(self, call, 510, None, "", 15)?;
            return self.lobby_call(|s| {
                Ok(Value::Array(
                    (0..list.count.min(250) as i32)
                        .filter_map(|i| {
                            let id = unsafe { (s.api.by_index)(s.mm, i) };
                            (id != 0
                                && s.get(id, "status") == "waiting"
                                && s.get(id, "scope") == scope
                                && s.get(id, "mode") == mode)
                                .then(|| s.summary(id))
                        })
                        .collect(),
                ))
            });
        }
        let created = method == "POST" && path == ["rooms"];
        let joining =
            method == "POST" && path.len() == 3 && path[0] == "rooms" && path[2] == "join";
        if created || joining {
            if let Some(existing) = active {
                match self.lobby_call(|s| s.snapshot(existing.id)) {
                    Ok(v)
                        if joining
                            && current == Some(existing.id)
                            && v["room"]["scope"] == scope
                            && v["room"]["mode"] == mode
                            && v["room"]["status"] == "waiting"
                            && path[1] == existing.id.to_string() =>
                    {
                        return Ok(v)
                    }
                    Ok(_) => return Err("steam-already-in-lobby".into()),
                    Err(e) if e == "steam-not-in-lobby" => {
                        self.inner.lock().map_err(|_| "steam-locked")?.current_lobby = None;
                    }
                    Err(e) => return Err(e),
                }
            }
            let lobby = if created {
                let call =
                    self.lobby_call(|s| Ok(unsafe { (s.api.create)(s.mm, 2, capacity(&body)) }))?;
                let v: Created = wait_for_steam_api_call(self, call, 513, None, "", 15)?;
                if v.result != STEAM_ERESULT_OK || v.id == 0 {
                    return Err("steam-create-failed".into());
                }
                v.id
            } else {
                let lobby = id(&json!(path[1]))?;
                let call = self.lobby_call(|s| Ok(unsafe { (s.api.join)(s.mm, lobby) }))?;
                let v: Entered = wait_for_steam_api_call(self, call, 504, None, "", 15)?;
                if v.id != lobby || v.response != 1 {
                    return Err("steam-join-failed".into());
                }
                lobby
            };
            let result = self.lobby_call(|s| s.enter(lobby, &body, created));
            if result.is_err() {
                let _ = self.lobby_call(|s| Ok(unsafe { (s.api.leave)(s.mm, lobby) }));
            } else {
                self.inner.lock().map_err(|_| "steam-locked")?.current_lobby = Some(ActiveLobby {
                    id: lobby,
                    user: me,
                    scope: scope.to_owned(),
                    pending_leave: false,
                })
            }
            return result;
        }
        if !(2..=3).contains(&path.len()) || path[0] != "rooms" {
            return Err("invalid-steam-request".into());
        }
        let lobby = id(&json!(path[1]))?;
        let action = path.get(2).copied().unwrap_or("");
        if current != Some(lobby) {
            return Err("steam-not-in-lobby".into());
        }
        if method == "POST" && action == "leave" {
            self.lobby_call(|s| Ok(unsafe { (s.api.leave)(s.mm, lobby) }))?;
            let mut guard = self.inner.lock().map_err(|_| "steam-locked")?;
            if guard
                .current_lobby
                .as_ref()
                .is_some_and(|v| v.for_scope(me, scope) == Some(lobby))
            {
                guard.current_lobby = None
            }
            return Ok(json!({"left":true}));
        }
        self.lobby_call(|s| {
            let snapshot = s.snapshot(lobby)?;
            match (method, action) {
                ("GET", "") => Ok(snapshot),
                ("POST", "ready") => {
                    s.ready(lobby, body["ready"].as_bool().unwrap_or(false));
                    s.snapshot(lobby)
                }
                ("POST", "lock") => {
                    // Closing admission is independent of member-ready propagation.
                    // Only the current native owner can close its own lobby.
                    if snapshot["ownerId"] != snapshot["playerId"] {
                        return Err("steam-not-owner".into());
                    }
                    if !unsafe { (s.api.set_joinable)(s.mm, lobby, false) } {
                        return Err("steam-lock-failed".into());
                    }
                    s.set(lobby, "status", "playing")?;
                    Ok(json!({"locked":true}))
                }
                ("POST", "start") => {
                    let players = snapshot["players"].as_array().ok_or("steam-no-players")?;
                    let ids: Vec<String> = serde_json::from_value(body["playerIds"].clone())
                        .map_err(|_| "invalid-members")?;
                    if snapshot["ownerId"] != snapshot["playerId"]
                        || !valid_participants(&ids, players)
                    {
                        return Err("steam-invalid-start".into());
                    }
                    s.set(lobby, "status", "playing")?;
                    if !unsafe { (s.api.set_joinable)(s.mm, lobby, false) } {
                        return Err("steam-lock-failed".into());
                    }
                    s.snapshot(lobby)
                }
                _ => Err("invalid-steam-request".into()),
            }
        })
    }
}

fn valid_participants(ids: &[String], players: &[Value]) -> bool {
    (2..=8).contains(&ids.len())
        && ids.iter().collect::<HashSet<_>>().len() == ids.len()
        && ids.iter().all(|id| {
            players
                .iter()
                .any(|p| p["id"] == id.as_str() && (p["ready"] == true || p["host"] == true))
        })
}

struct AuthTicket {
    handle: u32,
    owner: u64,
}
impl Drop for AuthTicket {
    fn drop(&mut self) {
        let _ = global_steam_manager().lobby_call(|s| {
            if self.owner == s.me {
                unsafe { (s.api.cancel)(s.user, self.handle) }
            }
            Ok(())
        });
    }
}

fn trusted_endpoint(scope: &str, endpoint: &str) -> bool {
    serde_json::from_str::<HashMap<String, Vec<String>>>(include_str!(
        "../steam-auth-endpoints.json"
    ))
    .is_ok_and(|hosts| {
        endpoint.starts_with("https://")
            && hosts
                .get(scope)
                .is_some_and(|urls| urls.iter().any(|url| url == endpoint))
    })
}

fn issue(body: Value) -> Result<(AuthTicket, Value), String> {
    let mgr = global_steam_manager();
    if !mgr.ensure_initialized(true) {
        return Err("steam-unavailable".into());
    }
    let lobby = id(&body["lobbyId"])?;
    let app_id = mgr.app_id();
    mgr.lobby_call(|s| {
        let resume = body["resume"].as_bool() == Some(true);
        let mut claims = if resume {
            json!({ "resume": true })
        } else {
            let snapshot = s.snapshot(lobby)?;
            if snapshot["room"]["scope"] != body["scope"] {
                return Err("steam-scope-mismatch".into());
            }
            let members = snapshot["players"].as_array().ok_or("steam-no-players")?;
            let me = members
                .iter()
                .find(|m| m["id"] == snapshot["playerId"])
                .ok_or("steam-not-in-lobby")?;
            json!({
                "ownerId": snapshot["ownerId"],
                "members": members.iter().map(|m| &m["id"]).collect::<Vec<_>>(),
                "displayName": me["displayName"],
                "name": snapshot["room"]["name"],
                "mode": snapshot["room"]["mode"],
                "scope": snapshot["room"]["scope"],
                "maxPlayers": snapshot["room"]["maxPlayers"]
            })
        };
        let mut buffer = [0u8; 4096];
        let mut len = 0;
        let data = buffer.as_mut_ptr().cast();
        let cap = buffer.len() as i32;
        let handle = unsafe {
            if let Some(ticket) = s.api.legacy_ticket {
                ticket(s.user, data, cap, &mut len)
            } else if let Some(ticket) = s.api.ticket {
                ticket(s.user, data, cap, &mut len, std::ptr::null())
            } else {
                0
            }
        };
        if handle == 0 || len == 0 || len > buffer.len() as u32 {
            if handle != 0 {
                unsafe { (s.api.cancel)(s.user, handle) }
            }
            return Err("steam-ticket-unavailable".into());
        }
        let mut hex = String::with_capacity(len as usize * 2);
        for byte in &buffer[..len as usize] {
            let _ = write!(hex, "{byte:02x}");
        }
        claims["ticket"] = json!(hex);
        claims["steamId"] = json!(s.me.to_string());
        claims["lobbyId"] = json!(lobby.to_string());
        claims["appId"] = json!(app_id);
        Ok((
            AuthTicket {
                handle,
                owner: s.me,
            },
            claims,
        ))
    })
}

pub async fn lobby_request(request: SteamLobbyRequest) -> Result<Value, String> {
    if request.path != "authenticate" || request.method != "POST" {
        // Preserve ordering across webviews before dispatching blocking SDK work.
        // Keep the guard in the worker even if the originating webview is closed.
        static REQUEST: tauri::async_runtime::Mutex<()> =
            tauri::async_runtime::Mutex::const_new(());
        let serial = REQUEST.lock().await;
        return tauri::async_runtime::spawn_blocking(move || {
            let _serial = serial;
            global_steam_manager().exchange(request)
        })
        .await
        .map_err(|_| "steam-task-failed")?;
    }
    let body = request.body.ok_or("steam-no-body")?;
    let endpoint = field(&body, "endpoint", "").to_string();
    if !trusted_endpoint(field(&body, "scope", ""), &endpoint) {
        return Err("steam-endpoint-not-allowed".into());
    }
    let (ticket, claims) = tauri::async_runtime::spawn_blocking(move || issue(body))
        .await
        .map_err(|_| "steam-task-failed")??;
    let response = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(13))
        .build()
        .map_err(|_| "steam-auth-unavailable")?
        .post(endpoint)
        .json(&claims)
        .send()
        .await
        .map_err(|_| "steam-auth-unavailable")?;
    drop(ticket);
    let value = response
        .json::<Value>()
        .await
        .map_err(|_| "steam-auth-unavailable")?;
    if value["ok"] != true {
        return Err(field(&value, "error", "steam-auth-failed").to_string());
    }
    Ok(value["data"].clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_missing_and_unready_players_do_not_start() {
        let members = vec![
            json!({"id":"a","host":true}),
            json!({"id":"b","ready":true}),
            json!({"id":"c","ready":false}),
        ];
        let valid = |ids: &[&str]| {
            valid_participants(
                &ids.iter().map(|v| v.to_string()).collect::<Vec<_>>(),
                &members,
            )
        };
        assert!(valid(&["a", "b"]));
        assert!(!valid(&["a", "a"]));
        assert!(!valid(&["a", "c"]));
        assert!(!valid(&["a", "d"]));
        assert!(!valid(&["a"]));
    }

    #[test]
    fn ticket_endpoints_are_exact_not_prefix_matches() {
        let hosts: HashMap<String, Vec<String>> =
            serde_json::from_str(include_str!("../steam-auth-endpoints.json")).unwrap();
        for (scope, urls) in hosts {
            for url in urls {
                assert!(trusted_endpoint(&scope, &url));
                assert!(!trusted_endpoint("other/v1", &url));
                assert!(!trusted_endpoint(
                    &scope,
                    &(url.clone() + "?redirect=elsewhere")
                ));
                assert!(!trusted_endpoint(&scope, &url.replace("https:", "http:")));
            }
        }
    }

    #[test]
    fn pending_lobbies_are_not_shared_across_mods_or_accounts() {
        let mut active = ActiveLobby {
            id: 10,
            user: 99,
            scope: "sample/v1".into(),
            pending_leave: false,
        };
        assert_eq!(active.for_scope(99, "sample/v1"), Some(10));
        assert_eq!(active.for_scope(99, "other/v1"), None);
        assert_eq!(active.for_scope(100, "sample/v1"), None);
        active.pending_leave = true;
        assert_eq!(active.for_scope(99, "sample/v1"), None);
    }

    #[test]
    #[ignore = "Uses the signed-in desktop Steam client and creates a temporary public test lobby"]
    fn live_single_identity() {
        let mgr = global_steam_manager();
        let scope = std::env::var("JYX3_SMOKE_SCOPE").unwrap_or_else(|_| "jyx3-smoke".into());
        let call = |method: &str, path: &str, mut body: Value| {
            body["scope"] = json!(scope);
            mgr.exchange(SteamLobbyRequest {
                method: method.into(),
                path: path.into(),
                body: Some(body),
            })
        };
        let me = call("GET", "identity", Value::Null).unwrap();
        let own = me["playerId"].as_str().unwrap();
        assert!(own.len() == 17);
        let setup = json!({"scope":scope,"mode":"smoke","maxPlayers":2,"displayName":"Test","name":"SDK smoke"});
        // A fresh process exercises the actual ISteamMatchmaking::JoinLobby callback instead
        // of the local existing-lobby shortcut. Both processes must still count as one seat.
        if let Ok(target) = std::env::var("JYX3_SMOKE_CHILD_LOBBY") {
            assert!(me["lobbyId"].is_null());
            let endpoint = std::env::var("JYX3_SMOKE_ENDPOINT").unwrap();
            assert!(trusted_endpoint(&scope, &endpoint));
            let mut listed = false;
            for _ in 0..3 {
                std::thread::sleep(Duration::from_millis(900));
                let entries = call("GET", "rooms", setup.clone()).unwrap();
                if entries
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|v| v["id"] == target)
                {
                    listed = true;
                    break;
                }
            }
            // Steam may suppress the user's own lobby in search. Use the parent's actual
            // lobby id only, never try joining an unrelated player's public room.
            println!("Secondary process, fresh SDK, own lobby returned in search: {listed}");
            let joined = call("POST", &format!("rooms/{target}/join"), setup).unwrap();
            assert!(joined["playerId"] == own && joined["ownerId"] == own);
            assert_eq!(joined["room"]["id"], target);
            assert_eq!(joined["players"].as_array().unwrap().len(), 1);
            let renewed = tauri::async_runtime::block_on(lobby_request(SteamLobbyRequest {
                method: "POST".into(),
                path: "authenticate".into(),
                body: Some(
                    json!({"lobbyId":target, "scope":scope, "endpoint":endpoint, "resume":false}),
                ),
            }))
            .unwrap();
            assert!(renewed["playerId"] == own);
            assert_eq!(renewed["players"].as_array().unwrap().len(), 1);
            assert_eq!(renewed["canStart"], false);
            println!("Native JoinLobby succeeded, second process authenticated with same Steam account, still one seat.");
            return;
        }
        let created = call("POST", "rooms", setup.clone()).unwrap();
        let lobby = created["room"]["id"].as_str().unwrap();
        struct Leave(String, String);
        impl Drop for Leave {
            fn drop(&mut self) {
                let _ = global_steam_manager().exchange(SteamLobbyRequest {
                    path: format!("rooms/{}/leave", self.0),
                    method: "POST".into(),
                    body: Some(json!({"scope":self.1})),
                });
            }
        }
        let _leave = Leave(lobby.to_string(), scope.clone());
        assert_eq!(created["ownerId"], own);
        assert_eq!(created["players"].as_array().unwrap().len(), 1);
        let room = format!("rooms/{lobby}");
        let again = call("POST", &format!("{room}/join"), setup).unwrap();
        assert_eq!(again["players"].as_array().unwrap().len(), 1);
        let updated = call("POST", &format!("{room}/ready"), json!({"ready":true})).unwrap();
        assert_eq!(updated["players"][0]["ready"], true);
        assert!(call(
            "POST",
            &format!("{room}/start"),
            json!({"playerIds":[own,own]})
        )
        .is_err());
        if let Ok(endpoint) = std::env::var("JYX3_SMOKE_ENDPOINT") {
            assert!(trusted_endpoint(&scope, &endpoint));
            tauri::async_runtime::block_on(async {
                let verify = |resume| {
                    lobby_request(SteamLobbyRequest {
                        method: "POST".into(),
                        path: "authenticate".into(),
                        body: Some(
                            json!({"lobbyId":lobby, "scope":scope, "endpoint":endpoint, "resume":resume}),
                        ),
                    })
                };
                let first = verify(false).await.unwrap();
                assert_eq!(first["playerId"], own);
                assert_eq!(first["players"].as_array().unwrap().len(), 1);
                if std::env::var("JYX3_SMOKE_SECOND_PROCESS").as_deref() == Ok("1") {
                    let status = std::process::Command::new(std::env::current_exe().unwrap())
                        .args([
                            "--exact",
                            "steam_workshop::lobby::tests::live_single_identity",
                            "--ignored",
                            "--nocapture",
                        ])
                        .env("JYX3_SMOKE_CHILD_LOBBY", lobby)
                        .status()
                        .unwrap();
                    assert!(status.success(), "Second Steam process failed to rejoin");
                }
                let renewed = verify(true).await.unwrap();
                assert_eq!(renewed["playerId"], own);
                assert_eq!(renewed["players"].as_array().unwrap().len(), 1);
                assert!(first["sessionToken"] != renewed["sessionToken"]);
                let base = endpoint.strip_suffix("/steam/auth").unwrap();
                let client = reqwest::Client::builder()
                    .redirect(reqwest::redirect::Policy::none())
                    .timeout(Duration::from_secs(8))
                    .build()
                    .unwrap();
                for (op, session, expected) in [
                    ("sync", &first, 403),
                    ("start", &renewed, 409),
                    ("leave", &renewed, 200),
                ] {
                    let reply = client
                        .post(format!("{base}/rooms/{lobby}/{op}"))
                        .json(&json!({"playerId":own,"sessionToken":session["sessionToken"]}))
                        .send()
                        .await
                        .unwrap();
                    assert_eq!(reply.status().as_u16(), expected);
                }
                println!("Server verified both Steam tickets. 1 seat after reconnect. Previous session denied. Solo start denied. Left.");
            });
        } else {
            let (_ticket, claim) = issue(json!({"lobbyId":lobby,"scope":scope})).unwrap();
            assert_eq!(claim["steamId"], own);
        }
        println!("Steam App {} • Lobby {} • 1 unique seat, duplicate start rejected, session ticket obtained",me["appId"],lobby);
    }
}
