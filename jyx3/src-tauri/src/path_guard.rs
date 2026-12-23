//! Filesystem access guard for the MOD workspace IPC commands.
//!
//! MOD scripts run in the same JavaScript context as the UI, so any command the UI can
//! invoke, a trusted MOD script can invoke too. Commands that take an absolute path must
//! therefore never trust the path on their own. A path is accepted only when it lies
//! inside an *authorized root*:
//!
//! - the default projects directory (`<app_data>/projects`), always;
//! - Steam Workshop content directories, read-only;
//! - any directory the user approved in a **native** OS confirmation dialog. The dialog is
//!   raised by Rust, so page scripts cannot fake or auto-accept it. Approvals are persisted in
//!   `<app_data>/authorized-roots.json`, a file that no authorizable root may contain.
//!
//! Some locations can never be authorized (system and program directories, the user's home
//! directory itself, autostart folders, the app's own install and data directories).

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const AUTHORIZED_ROOTS_FILE: &str = "authorized-roots.json";
const MAX_PROMPTS_PER_WINDOW: usize = 3;
const PROMPT_WINDOW: Duration = Duration::from_secs(60);
/// How long a dynamic read-only root discovery (Steam library scan) is reused.
const READ_ONLY_RESOLVER_TTL: Duration = Duration::from_secs(5);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Access {
    Read,
    Write,
}

/// Why a folder is requested; shown to the user in the native dialog.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Purpose {
    BrowseProjects,
    ReadProject,
    WriteProject,
    DeleteProject,
    OpenInFileManager,
    WorkshopPublish,
}

/// Language of the native dialogs, from the OS locale (they appear before the web UI can help).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Lang {
    ZhHans,
    ZhHant,
    En,
    Ja,
    Ko,
}

impl Lang {
    fn detect() -> Self {
        Self::from_locale(crate::detect_os_locale().as_deref().unwrap_or(""))
    }

    fn from_locale(raw: &str) -> Self {
        let l = raw.to_ascii_lowercase().replace('_', "-");
        if l.starts_with("zh") {
            if l.contains("hant") || l.contains("-tw") || l.contains("-hk") || l.contains("-mo") {
                Lang::ZhHant
            } else {
                Lang::ZhHans
            }
        } else if l.starts_with("ja") {
            Lang::Ja
        } else if l.starts_with("ko") {
            Lang::Ko
        } else {
            Lang::En
        }
    }

    fn folder_title(self) -> &'static str {
        match self {
            Lang::ZhHans => "文件夹访问授权",
            Lang::ZhHant => "資料夾存取授權",
            Lang::En => "Folder access",
            Lang::Ja => "フォルダーへのアクセス許可",
            Lang::Ko => "폴더 접근 허용",
        }
    }

    fn purpose(self, p: Purpose) -> &'static str {
        use Purpose::*;
        match (self, p) {
            (Lang::ZhHans, BrowseProjects) => "浏览文件夹中的 MOD 工程",
            (Lang::ZhHans, ReadProject) => "读取 MOD 工程",
            (Lang::ZhHans, WriteProject) => "保存 MOD 工程",
            (Lang::ZhHans, DeleteProject) => "删除 MOD 工程或资源",
            (Lang::ZhHans, OpenInFileManager) => "在文件管理器中打开",
            (Lang::ZhHans, WorkshopPublish) => "发布到 Steam 创意工坊",
            (Lang::ZhHant, BrowseProjects) => "瀏覽資料夾中的 MOD 專案",
            (Lang::ZhHant, ReadProject) => "讀取 MOD 專案",
            (Lang::ZhHant, WriteProject) => "儲存 MOD 專案",
            (Lang::ZhHant, DeleteProject) => "刪除 MOD 專案或資源",
            (Lang::ZhHant, OpenInFileManager) => "在檔案總管中開啟",
            (Lang::ZhHant, WorkshopPublish) => "發布到 Steam 工作坊",
            (Lang::En, BrowseProjects) => "browse MOD projects in the folder",
            (Lang::En, ReadProject) => "read a MOD project",
            (Lang::En, WriteProject) => "save a MOD project",
            (Lang::En, DeleteProject) => "delete a MOD project or its files",
            (Lang::En, OpenInFileManager) => "open it in the file manager",
            (Lang::En, WorkshopPublish) => "publish to the Steam Workshop",
            (Lang::Ja, BrowseProjects) => "フォルダー内の MOD プロジェクトを表示",
            (Lang::Ja, ReadProject) => "MOD プロジェクトの読み込み",
            (Lang::Ja, WriteProject) => "MOD プロジェクトの保存",
            (Lang::Ja, DeleteProject) => "MOD プロジェクトまたはファイルの削除",
            (Lang::Ja, OpenInFileManager) => "ファイルマネージャーで開く",
            (Lang::Ja, WorkshopPublish) => "Steam ワークショップへの公開",
            (Lang::Ko, BrowseProjects) => "폴더의 MOD 프로젝트 보기",
            (Lang::Ko, ReadProject) => "MOD 프로젝트 읽기",
            (Lang::Ko, WriteProject) => "MOD 프로젝트 저장",
            (Lang::Ko, DeleteProject) => "MOD 프로젝트 또는 파일 삭제",
            (Lang::Ko, OpenInFileManager) => "파일 관리자에서 열기",
            (Lang::Ko, WorkshopPublish) => "Steam 창작마당에 게시",
        }
    }

    fn folder_prompt(self, path: &str, purpose: Purpose, access: Access) -> String {
        let what = self.purpose(purpose);
        let write = access == Access::Write;
        match self {
            Lang::ZhHans => format!(
                "《群侠传，启动！》请求访问以下文件夹：\n\n{path}\n\n用途：{what}\n访问方式：{}\n\n只有在你本人刚刚在游戏中选择或输入了这个路径时才应允许。\n如果你没有进行相关操作，请点击“否”：这可能是某个 MOD 脚本在尝试读写你的文件。",
                if write { "读取和写入" } else { "读取" }
            ),
            Lang::ZhHant => format!(
                "《群俠傳，啟動！》要求存取以下資料夾：\n\n{path}\n\n用途：{what}\n存取方式：{}\n\n只有在你本人剛剛在遊戲中選擇或輸入了這個路徑時才應允許。\n如果你沒有進行相關操作，請點選「否」：這可能是某個 MOD 腳本在嘗試讀寫你的檔案。",
                if write { "讀取和寫入" } else { "讀取" }
            ),
            Lang::En => format!(
                "The game is asking to access this folder:\n\n{path}\n\nPurpose: {what}\nAccess: {}\n\nAllow it only if you just chose or typed this path in the game yourself.\nIf you did not, click No: a MOD script may be trying to read or write your files.",
                if write { "read and write" } else { "read" }
            ),
            Lang::Ja => format!(
                "ゲームが次のフォルダーへのアクセスを求めています：\n\n{path}\n\n用途：{what}\nアクセス：{}\n\nあなた自身がゲーム内でこのパスを選択または入力した直後の場合のみ許可してください。\n心当たりがない場合は「いいえ」を選んでください。MOD スクリプトがファイルを読み書きしようとしている可能性があります。",
                if write { "読み取りと書き込み" } else { "読み取り" }
            ),
            Lang::Ko => format!(
                "게임이 다음 폴더에 접근하려고 합니다:\n\n{path}\n\n용도: {what}\n접근: {}\n\n방금 게임에서 직접 이 경로를 선택하거나 입력한 경우에만 허용하세요.\n그렇지 않다면 \"아니요\"를 누르세요. MOD 스크립트가 파일을 읽거나 쓰려는 것일 수 있습니다.",
                if write { "읽기 및 쓰기" } else { "읽기" }
            ),
        }
    }

    fn upload_title(self) -> &'static str {
        match self {
            Lang::ZhHans => "确认上传到 Steam 创意工坊",
            Lang::ZhHant => "確認上傳到 Steam 工作坊",
            Lang::En => "Upload to the Steam Workshop?",
            Lang::Ja => "Steam ワークショップへのアップロード確認",
            Lang::Ko => "Steam 창작마당 업로드 확인",
        }
    }

    fn upload_prompt(self, folder: &str, title: &str) -> String {
        match self {
            Lang::ZhHans => format!("即将把以下本地文件夹上传到 Steam 创意工坊：\n\n{folder}\n\n标题：{title}\n\n确定要上传吗？如果你没有点击发布，请点击“否”。"),
            Lang::ZhHant => format!("即將把以下本機資料夾上傳到 Steam 工作坊：\n\n{folder}\n\n標題：{title}\n\n確定要上傳嗎？如果你沒有點選發布，請點選「否」。"),
            Lang::En => format!("This local folder is about to be uploaded to the Steam Workshop:\n\n{folder}\n\nTitle: {title}\n\nUpload it? If you did not click Publish, click No."),
            Lang::Ja => format!("次のローカルフォルダーを Steam ワークショップにアップロードします：\n\n{folder}\n\nタイトル：{title}\n\nアップロードしますか？公開ボタンを押していない場合は「いいえ」を選んでください。"),
            Lang::Ko => format!("다음 로컬 폴더를 Steam 창작마당에 업로드합니다:\n\n{folder}\n\n제목: {title}\n\n업로드할까요? 게시를 누르지 않았다면 \"아니요\"를 누르세요."),
        }
    }

    fn update_title(self) -> &'static str {
        match self {
            Lang::ZhHans => "确认更新 Steam 创意工坊作品信息",
            Lang::ZhHant => "確認更新 Steam 工作坊作品資訊",
            Lang::En => "Update Steam Workshop Item?",
            Lang::Ja => "Steam ワークショップ作品の更新確認",
            Lang::Ko => "Steam 창작마당 항목 업데이트 확인",
        }
    }

    fn update_prompt(self, id: &str, title: &str) -> String {
        match self {
            Lang::ZhHans => format!("即将修改你的 Steam 创意工坊作品（ID: {id}）：\n\n标题：{title}\n\n确定要提交信息变更吗？如果你没有点击保存，请点击“否”。"),
            Lang::ZhHant => format!("即將修改你的 Steam 工作坊作品（ID: {id}）：\n\n標題：{title}\n\n確定要提交資訊變更嗎？如果你沒有點選儲存，請點選「否」。"),
            Lang::En => format!("This will update your Steam Workshop item (ID: {id}):\n\nTitle: {title}\n\nSubmit the changes? If you did not click Save, click No."),
            Lang::Ja => format!("Steam ワークショップ作品（ID: {id}）を更新します：\n\nタイトル：{title}\n\n変更を送信しますか？保存を押していない場合は「いいえ」を選んでください。"),
            Lang::Ko => format!("Steam 창작마당 항목(ID: {id})을 업데이트합니다:\n\n제목: {title}\n\n변경 사항을 제출할까요? 저장을 누르지 않았다면 \"아니요\"를 누르세요."),
        }
    }

    fn delete_title(self) -> &'static str {
        match self {
            Lang::ZhHans => "确认永久删除 Steam 创意工坊作品",
            Lang::ZhHant => "確認永久刪除 Steam 工作坊作品",
            Lang::En => "Permanently Delete Workshop Item?",
            Lang::Ja => "Steam ワークショップ作品の完全削除確認",
            Lang::Ko => "Steam 창작마당 항목 영구 삭제 확인",
        }
    }

    fn delete_prompt(self, id: &str, title: &str) -> String {
        match self {
            Lang::ZhHans => format!("警告：即将从 Steam 创意工坊【永久删除】以下作品（ID: {id}），此操作不可恢复！\n\n标题：{title}\n\n确定要永久删除吗？"),
            Lang::ZhHant => format!("警告：即將從 Steam 工作坊【永久刪除】以下作品（ID: {id}），此操作無法復原！\n\n標題：{title}\n\n確定要永久刪除嗎？"),
            Lang::En => format!("WARNING: This will PERMANENTLY DELETE your Steam Workshop item (ID: {id}). This cannot be undone!\n\nTitle: {title}\n\nDelete permanently?"),
            Lang::Ja => format!("警告：Steam ワークショップから次の作品（ID: {id}）を【完全に削除】します。この操作は取り消せません！\n\nタイトル：{title}\n\n本当に削除しますか？"),
            Lang::Ko => format!("경고: Steam 창작마당에서 다음 항목(ID: {id})을 【영구 삭제】합니다. 이 작업은 되돌릴 수 없습니다!\n\n제목: {title}\n\n영구 삭제할까요?"),
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
struct PersistedRoots {
    /// Folders approved for reading.
    roots: Vec<String>,
    /// Folders approved for reading and writing (always a subset of `roots`).
    #[serde(default, rename = "writeRoots")]
    write_roots: Vec<String>,
}

pub type ReadOnlyRootsResolver = Arc<dyn Fn() -> Vec<PathBuf> + Send + Sync>;

pub struct PathGuard {
    app_data_dir: PathBuf,
    projects_dir: PathBuf,
    install_dir: Option<PathBuf>,
    read_only_roots: Vec<PathBuf>,
    read_only_resolver: Option<ReadOnlyRootsResolver>,
    resolver_cache: Mutex<Option<(Instant, Vec<PathBuf>)>>,
    state: Mutex<GuardState>,
}

#[derive(Default)]
struct GuardState {
    /// Approved for reading.
    roots: Vec<PathBuf>,
    /// Approved for reading and writing. An approval shown as "read" never grants writes.
    write_roots: Vec<PathBuf>,
    denied_this_session: HashSet<PathBuf>,
    recent_prompts: Vec<Instant>,
}

impl PathGuard {
    #[allow(dead_code)]
    pub fn new(app_data_dir: PathBuf, read_only_roots: Vec<PathBuf>) -> Self {
        Self::build(app_data_dir, read_only_roots, None)
    }

    pub fn with_dynamic_read_only_roots(
        app_data_dir: PathBuf,
        read_only_roots: Vec<PathBuf>,
        resolver: ReadOnlyRootsResolver,
    ) -> Self {
        Self::build(app_data_dir, read_only_roots, Some(resolver))
    }

    fn build(
        app_data_dir: PathBuf,
        read_only_roots: Vec<PathBuf>,
        read_only_resolver: Option<ReadOnlyRootsResolver>,
    ) -> Self {
        let _ = fs::create_dir_all(&app_data_dir);
        let projects_dir = app_data_dir.join("projects");
        let _ = fs::create_dir_all(&projects_dir);
        let app_data_dir = canonical_or_self(&app_data_dir);
        let projects_dir = canonical_or_self(&projects_dir);
        let install_dir = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(canonical_or_self));
        let read_only_roots = read_only_roots
            .iter()
            .filter(|p| p.is_dir())
            .map(|p| canonical_or_self(p))
            .collect();

        let guard = Self {
            app_data_dir,
            projects_dir,
            install_dir,
            read_only_roots,
            read_only_resolver,
            resolver_cache: Mutex::new(None),
            state: Mutex::new(GuardState::default()),
        };
        let (loaded, loaded_write) = guard.load_persisted();
        if let Ok(mut st) = guard.state.lock() {
            st.roots = loaded;
            st.write_roots = loaded_write;
        }
        guard
    }

    fn is_within_read_only_root(&self, target: &Path) -> bool {
        if self.read_only_roots.iter().any(|r| is_within(target, r)) {
            return true;
        }
        self.dynamic_read_only_roots()
            .iter()
            .any(|root| is_within(target, root))
    }

    /// Canonical dynamic read-only roots. The resolver scans the registry and Steam library
    /// files, so its result is reused briefly: asset requests arrive hundreds at a time.
    fn dynamic_read_only_roots(&self) -> Vec<PathBuf> {
        let Some(resolver) = &self.read_only_resolver else {
            return Vec::new();
        };
        if let Ok(cache) = self.resolver_cache.lock() {
            if let Some((at, roots)) = cache.as_ref() {
                // An empty result is never reused: the first Workshop download creates the
                // content folder, and it must be readable at once.
                if !roots.is_empty() && at.elapsed() < READ_ONLY_RESOLVER_TTL {
                    return roots.clone();
                }
            }
        }
        let roots: Vec<PathBuf> = (resolver)()
            .into_iter()
            .filter(|root| root.is_dir())
            .map(|root| canonical_or_self(&root))
            .collect();
        if let Ok(mut cache) = self.resolver_cache.lock() {
            *cache = Some((Instant::now(), roots.clone()));
        }
        roots
    }

    fn store_file(&self) -> PathBuf {
        self.app_data_dir.join(AUTHORIZED_ROOTS_FILE)
    }

    /// Returns `(read roots, write roots)`. Files written before write approvals were
    /// tracked list every folder as read-only, so a write there asks once more.
    fn load_persisted(&self) -> (Vec<PathBuf>, Vec<PathBuf>) {
        let raw = match fs::read_to_string(self.store_file()) {
            Ok(r) => r,
            Err(_) => return (Vec::new(), Vec::new()),
        };
        let parsed: PersistedRoots = serde_json::from_str(&raw).unwrap_or_default();
        let clean = |list: Vec<String>| -> Vec<PathBuf> {
            list.into_iter()
                .map(PathBuf::from)
                .filter(|p| p.is_dir())
                .map(|p| canonical_or_self(&p))
                // Re-check on load: a hand-edited or stale file must not widen access.
                .filter(|p| self.forbidden_reason(p).is_none())
                .collect()
        };
        let write_roots = clean(parsed.write_roots);
        let mut roots = clean(parsed.roots);
        for w in &write_roots {
            if !roots.contains(w) {
                roots.push(w.clone());
            }
        }
        (roots, write_roots)
    }

    fn persist(&self, roots: &[PathBuf], write_roots: &[PathBuf]) {
        let to_strings =
            |list: &[PathBuf]| list.iter().map(|p| p.to_string_lossy().to_string()).collect();
        let data = PersistedRoots {
            roots: to_strings(roots),
            write_roots: to_strings(write_roots),
        };
        if let Ok(json) = serde_json::to_string_pretty(&data) {
            let _ = fs::write(self.store_file(), json);
        }
    }

    /// Returns the canonical form of `raw` once it is inside an authorized root, asking the
    /// user through a native dialog when it is not yet covered.
    pub fn check(&self, raw: &str, access: Access, purpose: Purpose) -> Result<PathBuf, String> {
        let target = self.resolve(raw)?;

        if is_within(&target, &self.projects_dir) {
            return Ok(target);
        }
        if access == Access::Read && self.is_within_read_only_root(&target) {
            return Ok(target);
        }
        if let Some(reason) = self.forbidden_target_reason(&target) {
            return Err(format!("PATH_FORBIDDEN: {} ({reason})", target.display()));
        }

        {
            let st = self.state.lock().map_err(|_| "PATH_GUARD_POISONED".to_string())?;
            let granted = if access == Access::Write { &st.write_roots } else { &st.roots };
            if granted.iter().any(|r| is_within(&target, r)) {
                return Ok(target);
            }
        }

        // Authorize the directory itself; for a file, its parent directory.
        let candidate = if target.is_file() {
            target.parent().map(Path::to_path_buf).unwrap_or_else(|| target.clone())
        } else {
            target.clone()
        };
        if let Some(reason) = self.forbidden_reason(&candidate) {
            return Err(format!("PATH_FORBIDDEN: {} ({reason})", candidate.display()));
        }

        {
            let mut st = self.state.lock().map_err(|_| "PATH_GUARD_POISONED".to_string())?;
            if st.denied_this_session.contains(&candidate) {
                return Err(format!("PATH_NOT_AUTHORIZED: {}", candidate.display()));
            }
            let now = Instant::now();
            st.recent_prompts.retain(|t| now.duration_since(*t) < PROMPT_WINDOW);
            if st.recent_prompts.len() >= MAX_PROMPTS_PER_WINDOW {
                return Err(format!(
                    "PATH_NOT_AUTHORIZED: {} (too many authorization requests, try again later)",
                    candidate.display()
                ));
            }
            st.recent_prompts.push(now);
        }

        let lang = Lang::detect();
        let message = lang.folder_prompt(&display_path(&candidate), purpose, access);
        let approved = native_confirm(lang.folder_title(), &message);

        let mut st = self.state.lock().map_err(|_| "PATH_GUARD_POISONED".to_string())?;
        if !approved {
            st.denied_this_session.insert(candidate.clone());
            return Err(format!("PATH_NOT_AUTHORIZED: {}", candidate.display()));
        }
        let mut changed = false;
        if !st.roots.iter().any(|r| r == &candidate) {
            st.roots.push(candidate.clone());
            changed = true;
        }
        if access == Access::Write && !st.write_roots.iter().any(|r| r == &candidate) {
            st.write_roots.push(candidate);
            changed = true;
        }
        if changed {
            let (roots, write_roots) = (st.roots.clone(), st.write_roots.clone());
            drop(st);
            self.persist(&roots, &write_roots);
        }
        Ok(target)
    }

    /// Grants read and write access to a directory the user explicitly picked via a native OS
    /// folder dialog (e.g. `IFileOpenDialog`). Still enforces `forbidden_reason`.
    pub fn authorize_user_picked_dir(&self, raw: &str) -> Result<PathBuf, String> {
        let target = self.resolve(raw)?;
        let candidate = if target.is_file() {
            target.parent().map(Path::to_path_buf).unwrap_or_else(|| target.clone())
        } else {
            target.clone()
        };
        if let Some(reason) = self.forbidden_reason(&candidate) {
            return Err(format!("PATH_FORBIDDEN: {} ({reason})", candidate.display()));
        }
        if is_within(&target, &self.projects_dir) {
            return Ok(target);
        }
        let mut st = self.state.lock().map_err(|_| "PATH_GUARD_POISONED".to_string())?;
        st.denied_this_session.remove(&candidate);
        let mut changed = false;
        if !st.roots.iter().any(|r| r == &candidate) {
            st.roots.push(candidate.clone());
            changed = true;
        }
        if !st.write_roots.iter().any(|r| r == &candidate) {
            st.write_roots.push(candidate);
            changed = true;
        }
        if changed {
            let (roots, write_roots) = (st.roots.clone(), st.write_roots.clone());
            drop(st);
            self.persist(&roots, &write_roots);
        }
        Ok(target)
    }

    /// Non-prompting read-only check for URI scheme protocol handlers.
    pub fn check_authorized_read(&self, raw: &str) -> Result<PathBuf, String> {
        let target = self.resolve(raw)?;
        if is_within(&target, &self.projects_dir) {
            return Ok(target);
        }
        if self.is_within_read_only_root(&target) {
            return Ok(target);
        }
        if let Some(reason) = self.forbidden_target_reason(&target) {
            return Err(format!("PATH_FORBIDDEN: {} ({reason})", target.display()));
        }
        let st = self.state.lock().map_err(|_| "PATH_GUARD_POISONED".to_string())?;
        if st.roots.iter().any(|r| is_within(&target, r)) {
            return Ok(target);
        }
        Err(format!("PATH_NOT_AUTHORIZED: {}", target.display()))
    }

    /// `resolve_target` for webview-supplied paths. Network and device paths are refused
    /// before the filesystem is touched: merely resolving `\\host\share` makes Windows
    /// authenticate to that host. A network path is accepted only in the canonical form of
    /// a folder the user already approved (for example through a mapped drive letter).
    fn resolve(&self, raw: &str) -> Result<PathBuf, String> {
        if is_network_or_device_path(raw.trim()) {
            let lexical = PathBuf::from(raw.trim());
            let known = self
                .state
                .lock()
                .map(|st| st.roots.iter().any(|r| is_within(&lexical, r)))
                .unwrap_or(false);
            if !known {
                return Err(format!(
                    "PATH_FORBIDDEN: {} (network or device path)",
                    raw.trim()
                ));
            }
        }
        resolve_target(raw)
    }

    /// Asks natively, every time, before a folder is uploaded to the Steam Workshop.
    pub fn confirm_workshop_upload(&self, folder: &str, title: &str) -> bool {
        let lang = Lang::detect();
        native_confirm(lang.upload_title(), &lang.upload_prompt(folder, title))
    }

    /// Asks natively before updating metadata/visibility of a Steam Workshop item.
    pub fn confirm_workshop_update(&self, published_file_id: &str, title: &str) -> bool {
        let lang = Lang::detect();
        native_confirm(lang.update_title(), &lang.update_prompt(published_file_id, title))
    }

    /// Asks natively before permanently deleting a Steam Workshop item.
    pub fn confirm_workshop_delete(&self, published_file_id: &str, title: &str) -> bool {
        let lang = Lang::detect();
        native_confirm(lang.delete_title(), &lang.delete_prompt(published_file_id, title))
    }

    /// Why `target` itself can never be accessed, if so (checked before prompting).
    fn forbidden_target_reason(&self, target: &Path) -> Option<&'static str> {
        if is_within(target, &self.app_data_dir) && !is_within(target, &self.projects_dir) {
            return Some("application data directory");
        }
        if let Some(install) = &self.install_dir {
            if is_within(target, install) {
                return Some("application install directory");
            }
        }
        if sensitive_dirs().iter().any(|s| is_within(target, s)) {
            return Some("protected system location");
        }
        None
    }

    /// Why `root` can never become an authorized root, if so.
    fn forbidden_reason(&self, root: &Path) -> Option<&'static str> {
        if root.parent().is_none() {
            return Some("filesystem root");
        }
        if let Some(home) = home_dir() {
            if root == home.as_path() {
                return Some("home directory");
            }
        }
        // A root must neither contain nor sit inside a protected location.
        let overlaps = |p: &Path| is_within(root, p) || is_within(p, root);
        if overlaps(&self.app_data_dir) && !is_within(root, &self.projects_dir) {
            return Some("application data directory");
        }
        if let Some(install) = &self.install_dir {
            if overlaps(install) {
                return Some("application install directory");
            }
        }
        if sensitive_dirs().iter().any(|s| overlaps(s)) {
            return Some("protected system location");
        }
        None
    }

    #[cfg(test)]
    fn is_authorized_root(&self, p: &Path) -> bool {
        self.state
            .lock()
            .map(|st| st.roots.iter().any(|r| r == p))
            .unwrap_or(false)
    }
}

/// UNC (`\\host\share`, `\\?\UNC\...`) and device (`\\.\...`) paths on Windows.
fn is_network_or_device_path(raw: &str) -> bool {
    #[cfg(windows)]
    {
        use std::path::Prefix;
        match Path::new(raw).components().next() {
            Some(Component::Prefix(prefix)) => !matches!(
                prefix.kind(),
                Prefix::Disk(_) | Prefix::VerbatimDisk(_)
            ),
            _ => false,
        }
    }
    #[cfg(not(windows))]
    {
        let _ = raw;
        false
    }
}

fn canonical_or_self(p: &Path) -> PathBuf {
    fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf())
}

/// Canonicalizes `raw`. Paths that do not exist yet are resolved through their nearest
/// existing ancestor, so symlinks cannot be used to escape a root.
pub fn resolve_target(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("PATH_INVALID: empty path".to_string());
    }
    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err(format!("PATH_INVALID: not an absolute path: {trimmed}"));
    }
    // Check the raw text as well: under a Windows verbatim prefix (`\\?\`), `..` and `/`
    // are not parsed as components, so a component check alone can miss them.
    if trimmed.split(|c| c == '/' || c == '\\').any(|seg| seg == "..")
        || path.components().any(|c| matches!(c, Component::ParentDir))
    {
        return Err(format!("PATH_INVALID: '..' is not allowed: {trimmed}"));
    }
    if let Ok(c) = fs::canonicalize(&path) {
        return Ok(c);
    }
    let mut existing = path.clone();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    while !existing.exists() {
        match (existing.file_name(), existing.parent()) {
            (Some(name), Some(parent)) => {
                tail.push(name.to_os_string());
                existing = parent.to_path_buf();
            }
            _ => return Err(format!("PATH_INVALID: cannot resolve {trimmed}")),
        }
    }
    let mut resolved = fs::canonicalize(&existing).map_err(|e| format!("PATH_INVALID: {e}"))?;
    for part in tail.into_iter().rev() {
        resolved.push(part);
    }
    Ok(resolved)
}

/// `p` equals `root` or is a descendant of it (component-wise, case-insensitive on Windows).
pub fn is_within(p: &Path, root: &Path) -> bool {
    let norm = |x: &Path| -> Vec<String> {
        x.components()
            .filter(|c| !matches!(c, Component::CurDir))
            .map(|c| {
                let s = c.as_os_str().to_string_lossy().to_string();
                if cfg!(windows) {
                    s.to_lowercase()
                } else {
                    s
                }
            })
            .collect()
    };
    let (pc, rc) = (norm(p), norm(root));
    pc.len() >= rc.len() && pc[..rc.len()] == rc[..]
}

pub(crate) fn display_path(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
}

fn home_dir() -> Option<PathBuf> {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var).map(|h| canonical_or_self(Path::new(&h)))
}

fn sensitive_dirs() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push_env = |var: &str, sub: &[&str]| {
        if let Some(v) = std::env::var_os(var) {
            let mut p = PathBuf::from(v);
            for s in sub {
                p.push(s);
            }
            out.push(p);
        }
    };
    if cfg!(windows) {
        push_env("SystemRoot", &[]);
        push_env("ProgramFiles", &[]);
        push_env("ProgramFiles(x86)", &[]);
        push_env("ProgramW6432", &[]);
        push_env("ProgramData", &[]);
        push_env("APPDATA", &["Microsoft"]);
        push_env("LOCALAPPDATA", &["Microsoft"]);
        push_env("USERPROFILE", &[".ssh"]);
    } else {
        push_env("HOME", &[".ssh"]);
        push_env("HOME", &[".config", "autostart"]);
        push_env("HOME", &[".config", "systemd"]);
        push_env("HOME", &["Library", "LaunchAgents"]);
        push_env("HOME", &[".bashrc"]);
        push_env("HOME", &[".zshrc"]);
        push_env("HOME", &[".profile"]);
    }
    if !cfg!(windows) {
        for p in ["/etc", "/usr", "/bin", "/sbin", "/lib", "/boot", "/var", "/System", "/Library", "/Applications"] {
            out.push(PathBuf::from(p));
        }
    }
    out.into_iter().map(|p| canonical_or_self(&p)).collect()
}

#[cfg(target_os = "windows")]
fn native_confirm(title: &str, message: &str) -> bool {
    use std::ffi::c_void;
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: *mut c_void, text: *const u16, caption: *const u16, utype: u32) -> i32;
    }
    const MB_YESNO: u32 = 0x0000_0004;
    const MB_ICONWARNING: u32 = 0x0000_0030;
    const MB_DEFBUTTON2: u32 = 0x0000_0100;
    const MB_TASKMODAL: u32 = 0x0000_2000;
    const MB_SETFOREGROUND: u32 = 0x0001_0000;
    const MB_TOPMOST: u32 = 0x0004_0000;
    const IDYES: i32 = 6;
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (text, caption) = (wide(message), wide(title));
    let flags = MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2 | MB_TASKMODAL | MB_SETFOREGROUND | MB_TOPMOST;
    unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), flags) == IDYES }
}

#[cfg(target_os = "macos")]
fn native_confirm(title: &str, message: &str) -> bool {
    let esc = |s: &str| s.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!(
        "display dialog \"{}\" with title \"{}\" buttons {{\"拒绝\", \"允许\"}} default button \"拒绝\" with icon caution",
        esc(message),
        esc(title)
    );
    std::process::Command::new("osascript")
        .arg("-e")
        .arg(script)
        .output()
        .map(|o| o.status.success() && String::from_utf8_lossy(&o.stdout).contains("允许"))
        .unwrap_or(false)
}

#[cfg(all(unix, not(target_os = "macos"), not(target_os = "android"), not(target_os = "ios")))]
fn native_confirm(title: &str, message: &str) -> bool {
    use std::process::Command;
    if let Ok(s) = Command::new("zenity")
        .args(["--question", "--default-cancel", "--title", title, "--text", message])
        .status()
    {
        return s.success();
    }
    if let Ok(s) = Command::new("kdialog").args(["--title", title, "--warningyesno", message]).status() {
        return s.success();
    }
    false
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn native_confirm(_title: &str, _message: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let base = std::env::temp_dir().join(format!("jyx3_guard_{name}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        canonical_or_self(&base)
    }

    #[test]
    fn dialog_language_follows_os_locale() {
        assert_eq!(Lang::from_locale("zh-CN"), Lang::ZhHans);
        assert_eq!(Lang::from_locale("zh_TW.UTF-8"), Lang::ZhHant);
        assert_eq!(Lang::from_locale("zh-Hant-HK"), Lang::ZhHant);
        assert_eq!(Lang::from_locale("ja-JP"), Lang::Ja);
        assert_eq!(Lang::from_locale("ko_KR"), Lang::Ko);
        assert_eq!(Lang::from_locale("de-DE"), Lang::En);
        assert_eq!(Lang::from_locale(""), Lang::En);
        let msg = Lang::En.folder_prompt("D:/mods", Purpose::WriteProject, Access::Write);
        assert!(msg.contains("D:/mods") && msg.contains("read and write"));
    }

    #[test]
    fn within_is_component_wise() {
        assert!(is_within(Path::new("/a/b/c"), Path::new("/a/b")));
        assert!(is_within(Path::new("/a/b"), Path::new("/a/b")));
        assert!(!is_within(Path::new("/a/bc"), Path::new("/a/b")));
        assert!(!is_within(Path::new("/a"), Path::new("/a/b")));
    }

    #[test]
    fn rejects_relative_and_parent_components() {
        assert!(resolve_target("relative/dir").is_err());
        let base = tmp("parent");
        let sneaky = format!("{}/x/../../escape", base.display());
        assert!(resolve_target(&sneaky).is_err());
    }

    #[test]
    fn nonexistent_paths_resolve_through_existing_ancestor() {
        let base = tmp("resolve");
        let p = resolve_target(&format!("{}/new/sub", base.display())).unwrap();
        assert!(is_within(&p, &base));
        assert!(p.ends_with("new/sub") || p.ends_with("new\\sub"));
    }

    #[test]
    fn projects_dir_is_always_allowed() {
        let data = tmp("data");
        let guard = PathGuard::new(data.clone(), vec![]);
        let inside = data.join("projects").join("my-mod");
        assert!(guard.check(&inside.to_string_lossy(), Access::Write, Purpose::WriteProject).is_ok());
    }

    #[test]
    fn app_data_outside_projects_is_forbidden() {
        let data = tmp("data2");
        let guard = PathGuard::new(data.clone(), vec![]);
        let err = guard
            .check(&data.join(AUTHORIZED_ROOTS_FILE).to_string_lossy(), Access::Write, Purpose::WriteProject)
            .unwrap_err();
        assert!(err.starts_with("PATH_FORBIDDEN"), "{err}");
        let err = guard.check(&data.to_string_lossy(), Access::Read, Purpose::ReadProject).unwrap_err();
        assert!(err.starts_with("PATH_FORBIDDEN"), "{err}");
    }

    #[test]
    fn read_only_roots_do_not_grant_write() {
        let data = tmp("data3");
        let ws = tmp("workshop");
        let guard = PathGuard::new(data, vec![ws.clone()]);
        assert!(guard.check(&ws.join("123").to_string_lossy(), Access::Read, Purpose::ReadProject).is_ok());
        assert!(guard.forbidden_reason(&ws).is_none());
        // Write needs a prompt; in tests there is no prompt so we only assert it is not
        // auto-granted by the read-only root.
        assert!(!guard.is_authorized_root(&ws));
    }

    #[test]
    fn filesystem_root_and_home_cannot_be_roots() {
        let data = tmp("data4");
        let guard = PathGuard::new(data, vec![]);
        let root = if cfg!(windows) { PathBuf::from(r"C:\") } else { PathBuf::from("/") };
        assert!(guard.forbidden_reason(&root).is_some());
        if let Some(home) = home_dir() {
            assert!(guard.forbidden_reason(&home).is_some());
        }
    }

    #[test]
    fn persisted_forbidden_roots_are_dropped_on_load() {
        let data = tmp("data5");
        let ok_root = tmp("okroot");
        let bad = data.clone();
        let file = PersistedRoots {
            roots: vec![ok_root.to_string_lossy().to_string(), bad.to_string_lossy().to_string()],
            ..Default::default()
        };
        fs::write(data.join(AUTHORIZED_ROOTS_FILE), serde_json::to_string(&file).unwrap()).unwrap();
        let guard = PathGuard::new(data, vec![]);
        assert!(guard.is_authorized_root(&ok_root));
        assert!(!guard.is_authorized_root(&canonical_or_self(&bad)));
    }

    #[test]
    fn read_approval_does_not_grant_write() {
        let data = tmp("rw_data");
        let read_root = tmp("rw_read");
        let write_root = tmp("rw_write");
        let file = PersistedRoots {
            roots: vec![read_root.to_string_lossy().to_string()],
            write_roots: vec![write_root.to_string_lossy().to_string()],
        };
        fs::write(data.join(AUTHORIZED_ROOTS_FILE), serde_json::to_string(&file).unwrap()).unwrap();
        let guard = PathGuard::new(data, vec![]);

        let granted = |st: &GuardState, write: bool, p: &Path| {
            let list = if write { &st.write_roots } else { &st.roots };
            list.iter().any(|r| is_within(p, r))
        };
        let st = guard.state.lock().unwrap();
        assert!(granted(&st, false, &read_root.join("a.png")));
        assert!(!granted(&st, true, &read_root.join("a.png")));
        assert!(granted(&st, false, &write_root.join("mod")));
        assert!(granted(&st, true, &write_root.join("mod")));
    }

    #[cfg(windows)]
    #[test]
    fn network_and_device_paths_are_refused_before_touching_the_filesystem() {
        let data = tmp("unc_data");
        let guard = PathGuard::new(data, vec![]);
        for raw in [
            r"\\192.0.2.1\share\mod",
            r"\\?\UNC\192.0.2.1\share\mod",
            r"\\.\pipe\x",
            "//192.0.2.1/share/mod",
        ] {
            let err = guard.check_authorized_read(raw).unwrap_err();
            assert!(err.starts_with("PATH_FORBIDDEN"), "{raw}: {err}");
            let err = guard.check(raw, Access::Read, Purpose::ReadProject).unwrap_err();
            assert!(err.starts_with("PATH_FORBIDDEN"), "{raw}: {err}");
        }
        assert!(!is_network_or_device_path(r"C:\mods\x"));
        assert!(!is_network_or_device_path(r"\\?\C:\mods\x"));
    }

    #[test]
    fn dynamic_read_only_roots_authorize_dirs_created_after_init() {
        let data = tmp("dyn_data");
        let ws_parent = tmp("dyn_ws");
        let ws_late = ws_parent.join("steamapps").join("workshop").join("content").join("2098790");
        let ws_late_clone = ws_late.clone();
        let guard = PathGuard::with_dynamic_read_only_roots(
            data,
            vec![],
            Arc::new(move || vec![ws_late_clone.clone()]),
        );

        let item_dir = ws_late.join("12345");
        assert!(guard.check_authorized_read(&item_dir.to_string_lossy()).is_err());

        fs::create_dir_all(&item_dir).unwrap();
        assert!(guard
            .check(&item_dir.to_string_lossy(), Access::Read, Purpose::ReadProject)
            .is_ok());
        assert!(guard.check_authorized_read(&item_dir.to_string_lossy()).is_ok());
    }

    #[test]
    fn authorize_user_picked_dir_grants_read_and_write_and_refuses_forbidden() {
        let data = tmp("picked_data");
        let picked = tmp("picked_mod");
        let guard = PathGuard::new(data.clone(), vec![]);

        assert!(guard.check_authorized_read(&picked.to_string_lossy()).is_err());
        let resolved = guard.authorize_user_picked_dir(&picked.to_string_lossy()).unwrap();
        assert_eq!(resolved, picked);
        assert!(guard.check_authorized_read(&picked.to_string_lossy()).is_ok());
        assert!(guard
            .check(&picked.to_string_lossy(), Access::Write, Purpose::WriteProject)
            .is_ok());

        let err = guard
            .authorize_user_picked_dir(&data.to_string_lossy())
            .unwrap_err();
        assert!(err.starts_with("PATH_FORBIDDEN"), "{err}");
    }

    #[test]
    fn check_authorized_read_allows_known_roots_and_rejects_unknown_without_prompt() {
        let data = tmp("auth_read_data");
        let ws = tmp("auth_read_ws");
        let unknown = tmp("auth_read_unknown");
        let persisted = tmp("auth_read_persisted");
        let file = PersistedRoots {
            roots: vec![persisted.to_string_lossy().to_string()],
            ..Default::default()
        };
        fs::write(data.join(AUTHORIZED_ROOTS_FILE), serde_json::to_string(&file).unwrap()).unwrap();

        let guard = PathGuard::new(data.clone(), vec![ws.clone()]);
        assert!(guard.check_authorized_read(&data.join("projects").join("mod1").to_string_lossy()).is_ok());
        assert!(guard.check_authorized_read(&ws.join("999").to_string_lossy()).is_ok());
        assert!(guard.check_authorized_read(&persisted.join("mod2").to_string_lossy()).is_ok());
        assert!(guard.check_authorized_read(&unknown.to_string_lossy()).is_err());
    }
}
