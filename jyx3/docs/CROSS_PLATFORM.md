# JYX3 Multi-Platform Packaging & Native IPC Guide (`jyx3/docs/CROSS_PLATFORM.md`)

> **Level 2 Topic Guide** — Load when building for Web, Windows/macOS/Linux desktop, Android, or iOS, or when modifying the Rust Tauri v2 shell (`src-tauri/` and `src/platform/`).

JYX3 uses **Tauri v2** (`jyx3/src-tauri/`, identifier `org.jynew.jyx3`) as its lightweight Rust native shell, sharing the exact same Vite + React 19 + Three.js frontend bundle (`jyx3/dist/`).

## 1. Web Browser (Zero Install)

Run from `d:\jynew\jyx3`:

```bash
pnpm install
pnpm run build                                # Default: sample + autochess
pnpm run build:roguelike                      # sample + roguelike
pnpm run build:all                            # sample + roguelike + jyx2 + autochess
pnpm run build:web -- --mods=sample,roguelike # Custom bundle (+ Plan-A compression)
pnpm run optimize:dist                        # Standalone Plan-A compression (Meshopt + WebP + FFmpeg)
pnpm preview                                  # Preview dist/ at http://localhost:1420
```

Deploy `jyx3/dist/` to any static host (GitHub Pages, Cloudflare Pages, Vercel, Nginx). For automated GitHub Releases asset caching + GitHub Actions CI/CD to GitHub Pages, see [WEB_DEPLOYMENT.md](WEB_DEPLOYMENT.md). To host external MOD catalogs separately, generate a manifest with:

```bash
pnpm run generate:catalog -- --mods=jyx2,roguelike --base-url=https://cdn.example.com/jyx3/
```

---

### Steam release package

Run `pnpm run build:local` on Windows. The default catalog includes `sample`, `roguelike` and `autochess`. The builder rejects the remake and `--mods=all`. A mismatched `--skip-web` cache is rebuilt. The two single-player MODs work offline. Jianghu Auto Chess requires an internet connection and a signed-in Steam client. The Steam and web lobbies are separate.

Run `pnpm exec tsx scripts/auto-chess/check-steam.ts` before uploading the default build. This verifies the catalog, platform files and per-MOD asset hashes and rejects test-only `steam_appid.txt`. Only the game directory belongs in the depot. Server files and build scripts remain separate. See [multiplayer setup](MULTIPLAYER_MOD_MODULE.md).

### MOD load mode (streaming vs. full download)

MODs from online sources (`remote` URL and `inline-json` list sources) load one of two ways (`src/platform/modLoadMode.ts`):

| Build | Mode | Behavior |
| :--- | :--- | :--- |
| Web | **Streaming** (default) or **Full download**, chosen in *Data source settings* (`jyx3_mod_load_mode_v1`) | Streaming fetches the package and each file when the game needs it; `assets/...` paths resolve against the entry's `assetBaseUrl` (default: the catalog folder). |
| Tauri desktop, Android, iOS | **Full download** only | Before the first play the whole MOD is downloaded, then it runs from the local copy. |

Full download (`src/core/store/modInstaller.ts`, storage `src/platform/modInstallStore.ts`):
- Downloads the package JSON and every file it uses: all `assets/...` paths, known URL fields (`gltfUrl`, `sceneMetaUrl`, ...), absolute asset URLs, external `.gltf` buffers/images, and any catalog `assetFiles`. Root-relative `/assets/...` paths are the game's own bundled files and are not downloaded. The stored package is rewritten to local `assets/...` paths (`modAssetPlan.ts`).
- Stores files as Blobs in IndexedDB (`jyx3_installed_mods_v1`) on every platform; at launch they are served as blob: URLs through the normal asset resolver (`src/platform/installedModAssets.ts`, `src/assets/remoteModAssets.ts`).
- Each launch checks the package with ETag / Last-Modified. Changed packages re-download only changed files; a failed update keeps the old copy. Files the server reports missing (404/410) are recorded and retried next time.
- Offline: downloaded MODs stay listed and run from the local copy; a MOD never downloaded shows a "connect and try again" message.
- In packaged apps built-in MODs are not downloaded: they ship inside the app package. Local projects, local folders and Steam Workshop MODs are already on disk everywhere.
- Local copies can be deleted per MOD in the MOD details or in *Data source settings*; removing a source deletes its copies.

Web full download of the site's own files (`src/core/store/offlineCopy.ts`, `src/platform/webOfflineCopies.ts`, `public/jyx3-sw.js`):
- On the web, full mode also covers what the website hosts. Playing a **built-in MOD** downloads it whole first; playing a **remote MOD** also downloads the page and the shared engine assets (`/assets/...`) it runs on. Nothing is downloaded until a MOD is played.
- The build writes one manifest per built-in MOD, `mods/<key>.assets.json`, listing every file a build with only that MOD would ship (same rules as the build's pruning, page and code included), plus `mods/core.assets.json` for a build with no built-in MOD (`writeModAssetManifests` in `scripts/modBundleUtils.ts`, run again after compression by `build-web.ts`). Entries are `[path, bytes, hash]`.
- Files go into Cache Storage (`jyx3-mod-assets-v1`) under their own URLs, each stored once however many copies list it. Updates compare hashes and download only changed files into a staging cache; the copy switches over only when all arrived, so a failed update keeps the old copy. A manifest in the cache marks a complete copy.
- The service worker `jyx3-sw.js` (registered at the site root only once full mode is chosen, never in Tauri) serves those files while the mode is full: page loads and `catalog.json` network first with the cached copy offline, everything else cache first (with Range support). In streaming mode it passes every request through. Downloads and update checks add `?jyx3-net=1` to skip it.
- The dev server has no manifests, so there built-in MODs keep streaming.

---

## 2. Prerequisites for Native Rust Builds

Install the Rust toolchain (`rustup` → `rustc` & `cargo`) and Tauri v2 CLI:

```bash
cargo install tauri-cli --version "^2.0.0"
```

---

## 3. Desktop (Windows / macOS / Linux) & Local Steam Workshop Bundle

```bash
cd jyx3
pnpm run tauri:dev     # Launches Vite (1420) + native desktop window
pnpm run tauri:build   # Outputs .msi/.exe (Win), .dmg/.app (macOS), .deb/.AppImage (Linux)
pnpm run build:local   # Builds portable completely-local PC bundle with the sample and roguelike MODs (never the JYX2 remake) + Steam Workshop (AppID 2098790) -> release/JYX3-Local-Steam/
```

The standalone local PC package (`release/JYX3-Local-Steam/`) contains `wuxia_launch.exe` (the same file name as the 1.x Unity build, which the Steam release replaces in place), `steam_api64.dll`, and the Plan-A optimized `www/` offline bundle served natively by `DiskDirAssets` at `http://tauri.localhost/`. In PC runtime (`isTauriRuntime()`), Steam Workshop is enabled as a first-class MOD data source integrated directly into the homepage, and local MOD projects can be published/updated straight to Steam Workshop from the Editor or project detail modal (both features are intentionally disabled in Web builds).

**Uploading to Steam.** `build:local` also writes `release/JYX3-Local-Steam-steamcmd/` with `app_build_<AppID>.vdf` and `depot_build_<DepotID>.vdf` (`--depot-id=<id>`, default `2098791`). `SetLive` is the `v2.0` beta branch, so every upload goes live there at once (`--set-live=<branch>` for another beta branch, `--set-live=` for none; `default` is refused: the default branch is only ever set by hand in Steamworks). Upload with `steamcmd +login <account> +run_app_build <path>/app_build_2098790.vdf +quit`. steamcmd signs that account's desktop Steam client out ("Session Replaced"): sign in to Steam again before testing the game.
- `steam_appid.txt` is not written: the game sets its AppID itself, and Valve asks that the file is not shipped. `--with-appid-file` writes it for local testing; the depot script then excludes it.
- WebView2: put Microsoft's Evergreen bootstrapper at `jyx3/steam/redist/MicrosoftEdgeWebview2Setup.exe` (git-ignored). The build copies it to `_CommonRedist/WebView2/` and writes `installscript.vdf`, which Steam runs once after install. Without the file the build warns and ships no installer.
- The app version (`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, kept equal) increments the patch component automatically for each release unless an explicit version is requested. Testing-only builds do not require a bump.
- Each release also adds its notes to `src/core/meta/changelog.ts` (store home footer → 更新日志; platform and standard built-in MODs only), translated in `src/core/i18n/locales/<locale>/changelog.ts`.
- Workshop items published by this build carry the ASCII tag `V2.0`. Items tagged `jyx3` by earlier test builds are still recognised; saving their tags replaces the old tag.

**Display mode (desktop only).** 游戏设置 → 画面与声音 offers 全屏 / 无边框窗口 / 窗口化, plus a window size for windowed mode (common sizes that fit the current monitor and stay above the 960×640 logical minimum). `src-tauri/src/display_mode.rs` applies it through the Tauri window API (commands `get_display_settings` / `set_display_settings`), stores it in `app_data_dir()/display-settings.json` and re-applies it in `setup` at launch. The frontend wrapper is `src/platform/displayMode.ts`; the option is hidden in browsers and the mobile apps (`displayModeSupported()`).

---

## 4. Android (APK / AAB)

Requires Android Studio, Android SDK/NDK (`ANDROID_HOME`, `NDK_HOME`), and Rust Android targets (`aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`):

```bash
cd jyx3
pnpm run tauri:android:init
pnpm run tauri:android:build
```

**Immersive fullscreen.** The APK hides the status and navigation bars natively in `src-tauri/src/android_immersive.rs`. It uses JNI through `webview.jni_handle()` and draws under the display cutout. It re-applies on `Ready`, `Resumed` and window focus. Bars the player swipes in hide again by themselves. Keep this in Rust: `src-tauri/gen/android` is regenerated by `tauri android init` and is gitignored, so edits to `MainActivity.kt` are lost. The web page must **not** call the Fullscreen API inside Tauri (`gameViewport.ts` only does that in phone browsers). Calling it there makes the bars flicker in and out and resizes the viewport on every tap or pad press.

---

## 5. iOS (IPA — requires macOS + Xcode)

Requires macOS with Xcode and Rust iOS targets (`aarch64-apple-ios`, `aarch64-apple-ios-sim`):

```bash
cd jyx3
pnpm run tauri:ios:init
pnpm run tauri:ios:build
```

---

## 6. Native Rust IPC Bridge (`src-tauri/src/lib.rs`)

All native calls are wrapped in `src/platform/storage.ts` and `src/platform/localWorkspace.ts` and **MUST be guarded by `isTauriRuntime()`** so pure browser mode falls back cleanly to Vite `/__jyx3_fs__`, File System Access API, IndexedDB (`jyx3_workspace_db_v1`), and `localStorage`.

Registered Tauri v2 commands (28 total):

| Category | Rust Commands | Storage Location / Behavior |
| :--- | :--- | :--- |
| **Environment** | `get_platform_info` | Returns `{ os, arch }`. |
| **Single-File MODs** | `list_mods`, `save_mod`, `delete_mod` | `app_data_dir()/mods/<sanitized_id>.jyx3mod.json` |
| **MOD-Scoped Saves** | `list_saves`, `save_game_slot`, `delete_save_slot` | `<modId>__<slotId>.save.json` (key generated via `makeScopedSaveStorageKey`). Windows: `%USERPROFILE%\AppData\LocalLow\jynew\v2.0\saves\`, next to the 1.x Unity saves (`LocalLow\jynew\<product>\`) so one Steam Auto-Cloud rule (root `WinAppDataLocalLow`, subdirectory `jynew`, pattern `*`, recursive) syncs both; saves from `app_data_dir()/saves/` are copied there once. Other platforms: `app_data_dir()/saves/`. |
| **Local MOD Workspaces** | `get_default_projects_dir`, `list_dir_entries`, `read_mod_project_dir`, `write_mod_project_dir`, `delete_mod_project_dir`, `open_project_dir_in_explorer` | Multi-file projects under `app_data_dir()/projects` or user-selected path; deletion refuses any directory lacking `.jyx3-project.json` or `mod.manifest.json`. |
| **Project Binary Assets** | `write_mod_project_asset`, `read_mod_project_asset`, `list_mod_project_assets`, `delete_mod_project_asset` | Strictly sandboxed to safe relative paths (`is_safe_rel_path`). |
| **Workspace State** | `read_workspace_state`, `write_workspace_state` | `app_data_dir()/workspace-state.json` |
| **Path guard (all workspace and Workshop path commands)** | `src-tauri/src/path_guard.rs` | Every command that takes an absolute path checks it first. Allowed: `app_data_dir()/projects`, Steam Workshop content dirs (read-only), and folders the user approved in a **native OS dialog** raised by Rust (Windows `MessageBoxW`, macOS `osascript`, Linux `zenity`/`kdialog`; Android/iOS deny). Approvals persist in `app_data_dir()/authorized-roots.json`. Read and write approvals are separate (`roots` / `writeRoots`): a folder approved for reading asks again before the first write. Network (UNC) and device paths are refused unless they are the resolved form of an approved folder, e.g. a mapped drive. A relative Workshop preview image must stay inside the project folder. System, program, home-root, autostart, install and app-data folders can never be approved. Workshop uploads ask natively every time. Page scripts (including MOD scripts) cannot fake these dialogs. |
| **Steam Workshop (PC-only)** | `steam_workshop_status`, `steam_workshop_reconnect`, `steam_workshop_sync`, `steam_workshop_query`, `steam_workshop_item_states`, `steam_workshop_vote`, `steam_workshop_favorite`, `steam_workshop_subscribe`, `steam_workshop_unsubscribe`, `steam_workshop_download`, `steam_workshop_read_project_meta`, `steam_workshop_start_publish`, `steam_workshop_publish_progress`, `steam_open_url` | Dynamic Steamworks Flat C API (`steam_api64.dll`) + Steam `libraryfolders.vdf` / `appworkshop_2098790.acf` offline discovery + native ISteamUGC paged queries (`src-tauri/src/steam_ugc_query.rs`, Web API fallback when Steam is not running) + Steam Web API metadata hydration + direct UGC CreateItem/SubmitItemUpdate publishing. |
