# JYX3 Multi-Platform Packaging & Native IPC Guide (`jyx3/docs/CROSS_PLATFORM.md`)

> **Level 2 Topic Guide** — Load when building for Web, Windows/macOS/Linux desktop, Android, or iOS, or when modifying the Rust Tauri v2 shell (`src-tauri/` and `src/platform/`).

JYX3 uses **Tauri v2** (`jyx3/src-tauri/`, identifier `org.jynew.jyx3`) as its lightweight Rust native shell, sharing the exact same Vite + React 19 + Three.js frontend bundle (`jyx3/dist/`).

## 1. Web Browser (Zero Install)

Run from `d:\jynew\jyx3`:

```bash
pnpm install
pnpm run build                                # Default: sample (渡城残魂传) only
pnpm run build:roguelike                      # sample + roguelike
pnpm run build:all                            # sample + roguelike + jyx2
pnpm run build:web -- --mods=sample,roguelike # Custom bundle (+ Plan-A compression)
pnpm run optimize:dist                        # Standalone Plan-A compression (Meshopt + WebP + FFmpeg)
pnpm preview                                  # Preview dist/ at http://localhost:1420
```

Deploy `jyx3/dist/` to any static host (GitHub Pages, Cloudflare Pages, Vercel, Nginx). For automated GitHub Releases asset caching + GitHub Actions CI/CD to GitHub Pages, see [WEB_DEPLOYMENT.md](WEB_DEPLOYMENT.md). To host external MOD catalogs separately, generate a manifest with:

```bash
pnpm run generate:catalog -- --mods=jyx2,roguelike --base-url=https://cdn.example.com/jyx3/
```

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
pnpm run build:local   # Builds portable completely-local PC bundle with ALL 3 official MODs + Steam Workshop (AppID 2098790) -> release/JYX3-Local-Steam/
```

The standalone local PC package (`release/JYX3-Local-Steam/`) contains `JYX3.exe`, `steam_api64.dll`, `steam_appid.txt` (`2098790`), and the Plan-A optimized `www/` offline bundle served natively by `DiskDirAssets` at `http://tauri.localhost/`. In PC runtime (`isTauriRuntime()`), Steam Workshop is enabled as a first-class MOD data source integrated directly into the homepage, and local MOD projects can be published/updated straight to Steam Workshop from the Editor or project detail modal (both features are intentionally disabled in Web builds).

---

## 4. Android (APK / AAB)

Requires Android Studio, Android SDK/NDK (`ANDROID_HOME`, `NDK_HOME`), and Rust Android targets (`aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`):

```bash
cd jyx3
pnpm run tauri:android:init
pnpm run tauri:android:build
```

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
| **MOD-Scoped Saves** | `list_saves`, `save_game_slot`, `delete_save_slot` | `app_data_dir()/saves/<modId>__<slotId>.save.json` (key generated via `makeScopedSaveStorageKey`) |
| **Local MOD Workspaces** | `get_default_projects_dir`, `list_dir_entries`, `read_mod_project_dir`, `write_mod_project_dir`, `delete_mod_project_dir`, `open_project_dir_in_explorer` | Multi-file projects under `app_data_dir()/projects` or user-selected path; deletion refuses any directory lacking `.jyx3-project.json` or `mod.manifest.json`. |
| **Project Binary Assets** | `write_mod_project_asset`, `read_mod_project_asset`, `list_mod_project_assets`, `delete_mod_project_asset` | Strictly sandboxed to safe relative paths (`is_safe_rel_path`). |
| **Workspace State** | `read_workspace_state`, `write_workspace_state` | `app_data_dir()/workspace-state.json` |
| **Steam Workshop (PC-only)** | `steam_workshop_status`, `steam_workshop_reconnect`, `steam_workshop_sync`, `steam_workshop_subscribe`, `steam_workshop_unsubscribe`, `steam_workshop_download`, `steam_workshop_read_project_meta`, `steam_workshop_start_publish`, `steam_workshop_publish_progress`, `steam_open_url` | Dynamic Steamworks Flat C API (`steam_api64.dll`) + Steam `libraryfolders.vdf` / `appworkshop_2098790.acf` offline discovery + Steam Web API metadata hydration + direct UGC CreateItem/SubmitItemUpdate publishing. |
