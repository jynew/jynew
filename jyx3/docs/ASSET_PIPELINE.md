# JYX3 Asset Pipeline, `jyx2/` Read-Only Extraction & Web Compression (`jyx3/docs/ASSET_PIPELINE.md`)

> **Level 2 Topic Guide** — Load when working on offline asset extraction from archived `../jyx2/`, `public/` asset organization, per-MOD audio/portrait banks, build-time MOD pruning, or Plan-A Web bundle compression (`scripts/`, `vite.config.ts`, `src/assets/`).

## 1. Strict Boundary with Archived `../jyx2/`

- **Runtime code (`jyx3/src/`) NEVER imports from `../jyx2/`**.
- **Only offline Node/TSX CLI scripts in `jyx3/scripts/`** read from the archived `../jyx2/` folder and emit web-ready outputs into `jyx3/public/assets/` and `jyx3/public/mods/`. The shared motion bank ships in Git.
- **Special note on `export:jyx2-3d`**: `scripts/export-jyx2-3d.ts` launches local Unity `2022.3.62f3c1` in batchmode against `../jyx2` and copies `tools/unity-exporter/Jyx3GltfSceneExporter.cs` transiently into `../jyx2/Assets/Editor/_Jyx3TempExport`, deleting it in a `finally` block so `jyx2/` remains clean in git. All other scripts (`import:jyx2`, `export:vfx`, `export:weapons`) are purely read-only on `../jyx2/Assets`.

---

## 2. Offline Extraction & Catalog CLI Scripts

Run all commands from `d:\jynew\jyx3`:

| Command | Script | Input (Read-Only `../jyx2`) | Output (`jyx3/public/`) |
| :--- | :--- | :--- | :--- |
| `pnpm run export:jyx2-3d` | `scripts/export-jyx2-3d.ts` + `tools/unity-exporter/Jyx3GltfSceneExporter.cs` | Unity scenes, character prefabs, NavMesh, skyboxes, terrain splats (requires Unity 2022.3) | `public/assets/jyx2-3d/{scenes,models,skyboxes,terrain-tiles}/`, `chest-clips.json` |
| `pnpm run export:motion` / `pnpm run verify:motion` | `scripts/export-jyx2-motion.ts`, `tools/unity-exporter/Jyx3MotionSampler.cs`, `scripts/pack-jyx2-motion.py`, `scripts/verify-jyx2-motion.ts` | Read-only Unity assets, existing character GLBs, isolated Unity 2022.3 project and Python with NumPy | `public/assets/jyx2-3d/motion.bin` |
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
- **Git-ignored (generated locally by scripts)**: `public/assets/jyx2/`, `public/assets/jyx2-3d/` (except `motion.bin`), `public/mods/`, `local-mods/`, `.cache/`, `.unity-export.log`, `dist/`.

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
pnpm run build                                # Default: sample + autochess
pnpm run build:sample                         # Only sample (+ compression)
pnpm run build:roguelike                      # sample + roguelike
pnpm run build:all                            # sample + roguelike + jyx2 + autochess (full)
pnpm run build:web -- --mods=sample,roguelike # Custom subset (supports --interactive / --list)
```

The checked-in `builtin-mods/jianghu-auto-chess/` project is assembled into `public/mods/autochess.json` at build time. Its manifest keeps the shared `sample/00_mochuanlinju.*` and `sample/00_Battle.*` maps, their terrain textures, and the prop models from `02_wanzhushuyuan.glb` and `19_wujifang.glb` even when the story sample is excluded. The tracked cover lives in `public/assets/mods/`. Do not source packages from player workspaces in `local-mods/`.

### 5.2 Plan-A Web Dist Optimization (`scripts/optimize-web-dist.ts`)
`pnpm run optimize:dist` (and `build-web.ts`) compresses `dist/` in-place with content-addressed caching in `jyx3/.cache/`:
- **GLB Geometry**: `meshoptimizer` (`MeshoptEncoder`, decoded at runtime via `MeshoptDecoder` registered in `AssetCache.ts`).
- **Textures & Images**: `sharp` downscaling/transcoding to WebP (`v1-webp-1024-q82`).
- **Audio**: `ffmpeg-static` bitrate optimization for MP3/SFX assets.

<a id="jyx2-motion"></a>

### 5.3 V1.x Workshop MOD Assets (AssetBundles)

Workshop MODs ship Unity AssetBundles that depend on the V1 `base_assets` bundle (built from `jyx2/`). Because Steam builds prune the built-in `jyx2` scenes, a migrated MOD must carry its **own** scene GLBs (`assets/scenes/`), models (`assets/models/`), weapons (`assets/weapons/` + `weapon-catalog.json`) and media. Key facts (details in `.agents/skills/jyx2-hotfix-migration/PITFALLS.md` §1):
- Rebuild missing `base_assets` references by copying the referenced `jyx2/` assets **with their `.meta`** into a scratch Unity project and building a bundle; PathID = `int64_le(MD4(guid_ascii + int32_le(2) + int64_le(fileID))[:8])`.
- Split statically batched "Combined Mesh" objects back via `m_StaticBatchInfo`; glTF = `(-x, y, z)`.
- UnityPy computes the 4th skin weight of compressed meshes wrongly — recompute `1 - (w0 + w1 + w2)`.
- Only ship heads / icons / music that differ from the built-in banks; videos as H.264/AAC MP4 under `assets/video/`.

## 6. JYX2 角色动作包

`public/assets/jyx2-3d/motion.bin` 随 Git 分发。拉取代码即可获得动作包，场景和人物 GLB 仍须单独准备。常规 Web 和 Tauri 构建直接使用这份文件，无需安装 Unity 或 Python。若旧资源包覆盖了本文件，请在确认无本地修改后运行 `git restore --source=HEAD -- public/assets/jyx2-3d/motion.bin`。分路径部署时以应用的 base 为前缀请求该文件。它是内部采用 gzip 的二进制数据，服务器应原样发送，不要给未额外压缩的文件设置 HTTP `Content-Encoding: gzip`。

只在更新动作数据时，才需要在已有 `public/assets/jyx2-3d/models/*.glb` 的工作区中从 `jyx3/` 运行以下命令，并在校验通过后提交更新的 `motion.bin`。完整采样需要 Unity 2022.3（本次验证版本 2022.3.62f3c1）、Timeline 1.7.7 及带 NumPy 的 Python 3。环境变量 `UNITY_EXE` 和 `PYTHON` 可指定可执行文件路径。

```powershell
pnpm run export:motion
pnpm run verify:motion
```

1. `scripts/export-jyx2-motion.ts` 在只读归档里解析默认动作、角色、技能显示资源、控制器和 Timeline 引用。仅把所需资产与元数据复制到隔离的 `.cache/battle-poses/`，在副本上运行无界面、静音的 Unity 批处理。它可从本机已有的归档包缓存复制 Timeline。原项目不需要打开或导入。
2. `Jyx3MotionSampler.cs` 用每个人形 Avatar 的实际骨架采样位置和旋转，在骨架归一化前单独保存预制体缩放与旋转，保留非人形专用轨道与演出根变换。按用途选择 16、20、24 或 30 Hz，包含片段末帧。`pack-jyx2-motion.py` 提取共享曲线，为个别骨骼记录修正值。临时 Unity 工程和原始浮点样本均不发布。
3. 校验工具通过运行时解码器逐一核验骨骼名称、时长与各采样点的局部姿势。旋转误差达到 0.36° 或位移误差达到 3.6 毫米时失败。这两个阈值衡量压缩损失，无法衡量帧间插值、最终末端位置或镜头一致性。
4. 若仅修改压缩算法，可复用同一版原始采样，运行 `pnpm run export:motion --pack-only` 后再校验。修改角色、原片段引用、采样器或演出绑定后请完整采样。

### 归档引用兼容

- `火焰刀法`、`霹雳刀法`（原版与肉鸽）和 `卷山狂刀`（样例）共五项移动引用指向缺失的 GUID。依照 `Jyx2SkillDisplayAsset.LoadAnimation` 的空引用处理使用 `defaultMoveClip`，各自的待机和攻击仍取自武功资源。
- 金蛇山洞的拔剑轨道在隔离副本中改用同一 FBX 的 `pullSword` 子片段。旧脚本的 `跪拜Controller` 映射到 `KneelController`。
- 粟兰复用当前场景角色，莫穿林从样例居所的场景模型提取。演出中龙的特效使用已有特效资源。播放逻辑与画质设置见 [3D 引擎指南](ENGINE_3D.md)。
