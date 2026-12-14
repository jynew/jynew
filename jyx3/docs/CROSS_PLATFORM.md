# JYX3 Multi-Platform Packaging Guide (Web / PC / Android / iOS)

JYX3 uses **Tauri v2** (`jyx3/src-tauri/`) as its Rust lightweight native shell, sharing the exact same Vite + Three.js frontend bundle (`dist/`).

## 1. Web Browser (Zero Install)
```bash
cd jyx3
pnpm install
pnpm build
pnpm preview
```
Deploy `dist/` to any static host (GitHub Pages, Cloudflare Pages, Vercel, Nginx).

## 2. Prerequisites for Native Rust Builds
Install the Rust toolchain (`rustup` -> `rustc` & `cargo`) and Tauri CLI:
```bash
cargo install tauri-cli --version "^2.0.0"
```

## 3. Desktop (Windows / macOS / Linux)
```bash
cd jyx3
pnpm tauri:dev     # Live desktop development window
pnpm tauri:build   # Outputs .msi/.exe (Windows), .dmg/.app (macOS), .deb/.AppImage (Linux)
```

## 4. Android (APK / AAB)
Requires Android Studio, Android SDK/NDK (`ANDROID_HOME`, `NDK_HOME`), and Rust Android targets (`aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`):
```bash
cd jyx3
pnpm tauri:android:init
pnpm tauri:android:build
```

## 5. iOS (IPA — requires macOS + Xcode)
Requires macOS with Xcode and Rust iOS targets (`aarch64-apple-ios`, `aarch64-apple-ios-sim`):
```bash
cd jyx3
pnpm tauri:ios:init
pnpm tauri:ios:build
```

## 6. Native Storage Bridge
When running inside Tauri, `src/platform/storage.ts` automatically invokes Rust commands (`list_mods`, `save_mod`, `delete_mod`, `list_saves`, `save_game_slot`, `delete_save_slot`) to persist JSON files inside `app_data_dir()/mods` and `app_data_dir()/saves`. When running in a browser, it falls back seamlessly to `localStorage` and file download/upload.
