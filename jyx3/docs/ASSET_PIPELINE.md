# JYX3 Asset Pipeline, `jyx2/` Read-Only Extraction & Web Compression (`jyx3/docs/ASSET_PIPELINE.md`)

> **Level 2 Topic Guide** — Load when working on offline asset extraction from archived `../jyx2/`, `public/` asset organization, per-MOD audio/portrait banks, build-time MOD pruning, or Plan-A Web bundle compression (`scripts/`, `vite.config.ts`, `src/assets/`).

## 1. Strict Boundary with Archived `../jyx2/`

- **Runtime code (`jyx3/src/`) NEVER imports from `../jyx2/`**.
- **Only offline Node/TSX CLI scripts in `jyx3/scripts/`** read from the archived `../jyx2/` folder and emit web-ready outputs into git-ignored `jyx3/public/assets/` and `jyx3/public/mods/`.
- **Special note on `export:jyx2-3d`**: `scripts/export-jyx2-3d.ts` launches local Unity `2022.3.62f3c1` in batchmode against `../jyx2` and copies `tools/unity-exporter/Jyx3GltfSceneExporter.cs` transiently into `../jyx2/Assets/Editor/_Jyx3TempExport`, deleting it in a `finally` block so `jyx2/` remains clean in git. All other scripts (`import:jyx2`, `export:vfx`, `export:weapons`) are purely read-only on `../jyx2/Assets`.

---

## 2. Offline Extraction & Catalog CLI Scripts

Run all commands from `d:\jynew\jyx3`:

| Command | Script | Input (Read-Only `../jyx2`) | Output (`jyx3/public/`) |
| :--- | :--- | :--- | :--- |
| `pnpm run export:jyx2-3d` | `scripts/export-jyx2-3d.ts` + `tools/unity-exporter/Jyx3GltfSceneExporter.cs` | Unity scenes, character prefabs, NavMesh, skyboxes, terrain splats (requires Unity 2022.3) | `public/assets/jyx2-3d/{scenes,models,skyboxes,terrain-tiles}/`, `chest-clips.json` |
| `pnpm run export:vfx` | `scripts/export-jyx2-vfx.ts` | Unity VFX prefabs/YAML, textures & FBX meshes under `jyx2/Assets/` | `public/assets/jyx2-3d/vfx/{vfx-catalog.json,textures/,meshes/}` |
| `pnpm run export:weapons` | `scripts/export-jyx2-weapons.ts` | Unity weapon FBXs, materials, `ModelAsset` bone offsets | `public/assets/jyx2-3d/weapons/{weapon-catalog.json,meshes/,textures/}` |
| `pnpm run import:jyx2` | `scripts/import-jyx2.ts` | `jyx2/Assets/Mods/{JYX2,SAMPLE,xiastart_roguelike}` configs, Lua scripts, portraits, icons, MP3s, SFX, UI, fonts + exported 3D metadata (prefers git-tracked custom banners in `jyx3/assets/banners/` when present) | `public/assets/jyx2/{head,sample-head,roguelike-head,items,musics,sample-musics,roguelike-musics,sfx,ui,fonts}/` + `public/mods/{sample,roguelike,jyx2}.json` |
| `pnpm run generate:prefabs` | `scripts/generate-prefab-catalog.ts` | Exported scene `.glb` node hierarchies in `public/assets/jyx2-3d/` | `public/assets/jyx2-3d/prefab-catalog.json` |
| `pnpm run generate:catalog` | `scripts/generate-catalog.ts` | `public/mods/*.json` + `--mods` / `--base-url` flags | Standalone remote `catalog.json` manifest for CDN/GitHub Pages hosting |

> Helper maintenance scripts also exist in `scripts/`: `extract-nav-obstacles.ts` and `patch-npc-idle-animations.ts`.

---

## 3. `public/` Directory Layout & Git-Ignore Rules

Per `jyx3/.gitignore`:
- **Committed to git**: `public/basis/` (`basis_transcoder.js`, `basis_transcoder.wasm`), `public/wasm/glue.wasm` (wasmoon Lua 5.4 runtime), `public/assets/jyx2-vfx/Lightbeam_Cloud_Alpha.png`.
- **Git-ignored (generated locally by scripts)**: `public/assets/jyx2/`, `public/assets/jyx2-3d/`, `public/mods/`, `local-mods/`, `.cache/`, `.unity-export.log`, `dist/`.

---

## 4. Per-MOD Asset & Audio Bank Isolation (`src/assets/`)

- **`assetResolver.ts`**: Resolves relative MOD asset paths (`assets/models/...`, `assets/portraits/...`, `assets/audio/...`) seamlessly across Vite dev `/__jyx3_fs__/asset`, Tauri IPC, Browser FS handles, IndexedDB blobs, and remote `assetBaseUrl`.
- **`audioEngine.ts`**:
  - Supports per-MOD isolated built-in music banks via `jyx2Meta.assetMusicPrefix` (`musics` default, `sample-musics`, `roguelike-musics`), resolved cleanly by `resolveModMusicPrefix(mod)` and `resolveBuiltinMusicUrl(trackId, prefix)` without 404 errors (missing track IDs fall back to `/assets/jyx2/musics/<id>.mp3`, then WebAudio pentatonic synthesis).
  - Portrait banks similarly isolate via `jyx2Meta.assetHeadPrefix` (`head`, `sample-head`, `roguelike-head`).
  - Auto-mutes when `?mute=1` or `navigator.webdriver === true` (`detectDefaultMuted()`).
  - Verified by `src/core/__tests__/audioModIsolation.test.ts`.

---

## 5. Build-Time MOD Selection, Pruning & Plan-A Web Compression

### 5.1 Build-Time MOD Selection (`vite.config.ts` + `scripts/build-web.ts` + `scripts/modBundleUtils.ts`)
During `vite build`, `jyx3ModCatalogPlugin` injects `__JYX3_BUILD_CONFIG__`, writes `dist/mods/catalog.json`, and calls `pruneDistForSelectedMods(DIST_DIR, selectedMods)` to remove unused MOD JSONs, scenes, models, portraits, and music banks from `dist/`:

```bash
pnpm run build                                # Default: sample (渡城残魂传) only
pnpm run build:sample                         # Same as above via build-web.ts (+ compression)
pnpm run build:roguelike                      # sample + roguelike
pnpm run build:all                            # sample + roguelike + jyx2 (full)
pnpm run build:web -- --mods=sample,roguelike # Custom subset (supports --interactive / --list)
```

### 5.2 Plan-A Web Dist Optimization (`scripts/optimize-web-dist.ts`)
`pnpm run optimize:dist` (and `build-web.ts`) compresses `dist/` in-place with content-addressed caching in `jyx3/.cache/`:
- **GLB Geometry**: `meshoptimizer` (`MeshoptEncoder`, decoded at runtime via `MeshoptDecoder` registered in `AssetCache.ts`).
- **Textures & Images**: `sharp` downscaling/transcoding to WebP (`v1-webp-1024-q82`).
- **Audio**: `ffmpeg-static` bitrate optimization for MP3/SFX assets.
