# V1.x Workshop MOD Migration — Pitfalls & Lessons Learned

Collected while porting Steam Workshop MOD **《群侠传·诗酒芳华录》** (`2962729276`, ModId `jy_ry`, V040.02) to JYX3 V2.0 in full: 124 scenes exported from the MOD's own AssetBundles, 801 characters (228 with MOD-own models), 489 skill displays, 1,527 compiled story events, and 95 of 109 `hotfix.lua` patches implemented (14 justified drops). Read this before starting a migration; [SKILL.md](SKILL.md) has the pipeline, [REFERENCE.md](REFERENCE.md) the hook map.

Generic converter in the repo: `jyx3/scripts/convert-v1-workshop.ts` (tables → data, `v1cfg_<table>` custom tables with *all* columns, models / skill displays / media reports, MOD weapon catalog, V1 `ItemType 99` → `usableFromBag`, scenes and assets copied under `assets/`). The heavy extraction tools (bundle → GLB exporter, Lua → TS compiler) were scratch tooling; this file records what they must get right.

---

## 1. Assets & AssetBundles

### 1.1 Workshop bundles depend on V1 `base_assets`, which you do not have
`<id>_mod` / `<id>_maps` reference the V1 game's `base_assets` bundle (built from the archived `jyx2/` Unity project) through external PPtrs. Without it, materials, shared meshes and textures are missing.
- **Fix**: rebuild an equivalent bundle. Copy the referenced `jyx2/` assets **together with their `.meta` files** (GUIDs must not change) into a scratch Unity project (Unity 2021.3 batchmode works; `jyx2/` itself stays read-only), build an AssetBundle, then resolve the MOD's external references against it.
- **PathID formula** (verified by calibration): `pathID = int64_le(MD4(guid_hex_ascii + int32_le(2) + int64_le(localFileID))[:8])`. FBX sub-assets whose `.meta` has no id table (`internalIDToNameTable: []`) cannot be hashed offline — build them in the scratch project and read the pathIDs from the built bundle.
- Expect a small unresolved remainder (here 104 of ~1,390 refs, mostly NPC skinned meshes): report it, don't guess.
- Unity built-in resources: `0000000000000000e000000000000000` is *unity default resources*, `…f000…` is *unity_builtin_extra*. Swapping them breaks e.g. Legacy Cutout → `MASK`.

### 1.2 Scenes: export the MOD's own, don't reuse the built-in ones
- Steam builds prune `assets/jyx2-3d/scenes/jyx2` (except `Jyx2Battle_*`), so a migrated MOD **must ship its own scene GLB + `.meta.json`** under `assets/scenes/`. Matching built-in scene names is not enough either: the MOD changed many of them (world map similarity 0.27, several battle maps < 0.6) and added new ones.
- Static geometry is **statically batched** into in-scene "Combined Mesh" objects with world-space vertices; split them back per renderer via `m_StaticBatchInfo` (first submesh + count) and the renderer's transform.
- Coordinates: glTF = `(-x, y, z)`, rotation `(x, -y, -z, w)` (V1 world-map boat `(100, 4.9, 109)` ↔ meta `boatSpawn (-100, 4.85, 109)`).
- Emit the same `meta.json` fields as `tools/unity-exporter/Jyx3GltfSceneExporter.cs`, plus per-portal `isActive` / `nodePath`, top-level `shadowOnlyNodePaths`, and `extras.hiddenByDefault` for inactive NPC / event-target subtrees.
- Meshopt-compress the GLBs (525 MB → 218 MB here); share textures by content hash.
- Without `<scene>.terrain-v1.bin` the engine requests it (404) and falls back to the splat textures — harmless, but expected in the console.

### 1.3 UnityPy gotchas
- **Skin weights bug**: for compressed meshes UnityPy computes the 4th bone weight as `1 - (integer sum)`, giving values like `-27` and dragging vertices tens of metres away. Recompute it as `1 - (w0 + w1 + w2)`.
- Vertex streams with **stride padding** must be read by stride, not by component size; a `MeshFilter` may point at a Combined Mesh without batch info.
- NavMesh (Detour tiles) and battle cells need byte-exact layouts — compare against a built-in export of the same scene.
- Always run Python with `-I -X utf8` on Windows (cp950 console).

### 1.4 Characters, weapons, media
- MOD humanoid meshes can be re-skinned onto a built-in skeleton (Huangrong for female, Xuji for male) via the Unity Avatar humanoid map, so the whole motion bank (`modelProfiles[url].motionRig`) drives them. Give each GLB a 1-frame `Idle` clip (the engine creates the mixer only when a clip exists); scale via the armature node. Watch for Z-up 3ds Max rigs and per-renderer bind poses.
- Non-humanoid models (e.g. the 神雕 eagle) keep their own skeleton and embedded clips; the animator maps clip names `Stand/Walk/Run/Attack/Hit/Die`.
- MOD-only weapons ship as GLB + `assets/weapons/weapon-catalog.json` / `data/weapon-catalog.json` (`byCharacterId` mounts, transform local to the hand bone). GLTFLoader strips `:` from bone names (`mixamorig:RightHand` → `mixamorigRightHand`); the engine matches both.
- Only ship heads / item icons / music that differ from the built-in bank (byte-compare first). Videos: H.264 + AAC, faststart, ≤ 1280 px wide.
- Obscura has **no WebGL**: verify 3D output with the built-in browser (or numeric comparison against built-in exports).
- Some resources are simply missing from the original upload (here `Video/仪琳.mp4`, `intro.mp4`, `op.mp4`): list them, make the game skip gracefully.

## 2. Lua → TypeScript

- **Compile, don't hand-port**: parse every `ka*.lua` and helper module (luaparse is fine in scratch), emit strict TS, and run them on a small V1 compatibility runtime (`shared/v1/*`: Lua value helpers, the main.lua story API bridged to `StoryContext`, a `CS.*` shim, `Jyx2.ConfigMgr` over `v1cfg_*` tables, a hotfix registry). Never hand-edit generated events — fix the compiler/runtime and rebuild.
- **Whole-program async colouring**: any function that (transitively) talks, waits, battles or yields is `async`; everything else stays sync. Report every *sync caller → async callee* edge: hotfix bodies run inside synchronous hooks, so such calls must be fire-and-forget (`spawn`), exactly like V1 starting a coroutine (here 2 cases, both `ItemUseScript`).
- **C# value-type returns**: a hotfix returning `nil` where C# expects `int`/`bool` becomes `0`/`false` in xLua. Do the same, or compiled arithmetic like `GetExtraAttack(...) + x` throws and silently falls back to engine defaults.
- Number formatting: xLua prints ints as `"5"` and floats as `"5.0"`; JS cannot tell them apart — pick one rule and document it. `pairs` iteration order differs from Lua's; C# `List`/`Dictionary` from Lua are 0-based.
- V1 skill level as seen by Lua: `Level = (level - 1) * 100 + exp`.
- `CsBattleConfig.TeamMates = {-1}` is a sentinel, not "whole party"; `AutoTeamMates` merge into team mates.
- Keep every config table whole as `v1cfg_<table>` (all columns, row id = `Id`, duplicates `#n`): compiled code reads columns that the 2.0 import converts or drops (`Skill.Levels`, `Item.ItemType`, `Character.MpType`).
- `load("return …")` (data serialisation) and `LoadLua("ka<id>")` are portable; arbitrary `load()` is not.
- Smoke-test **all** events headlessly with a mocked host. Mocks that always succeed can make loops never exit (e.g. a haggling loop with `JudgeMoney` → true): treat those as mock artefacts, not compiler bugs.

## 3. Hotfixes

- Classify every `util.hotfix_ex` first (FULL / NEEDS-ENGINE / DROP, with original line numbers); commented-out patches are not active. Drop only Unity-only hacks whose player-visible effect 2.0 already has, and write the reason down.
- **Don't apply a patch twice**: if compiled story code already runs bridge hotfixes through the V1 bridge, do not also register `bridge.*` hooks for them.
- Missing engine capability → add a **generic** hook/API to the engine (with tests, docs, and all locales), keep the gameplay in the MOD. APIs added during this port: `battle.calcSkillSupport`, `battle.calcItemDamage`, `calcSkillDamage` `branch`/distance ctx, `sdk.battle.spawnUnit` clones, `engine.forceAI`, HUD `actions`, party-select hooks, battle speed, `game.canSave/canLoad`, `rpg.canLeaveParty`, `usableFromBag` + `rpg.onUseItemNoTarget`, bag sub-tabs + `selectItemId`, `openShop`, `teleport` spawn/pos/source, `getWorldBoat/setWorldBoat`, `sdk.ui.runEvent`, `playVideo`, awaitable realtime panels (`grid`, `layer`, `tickMs`, `keyBindings`), title buttons + new-game params, MOD settings, hotkeys, MOD weapon catalogs.
- **Custom APIs have no story context.** Flows that need dialogue (V1 `AutoLeave`: farewell talk, restore NPC trigger, run `leaveScript`) must start a story event: `rpg.canLeaveParty` → `runApi` → `sdk.ui.runEvent('ts:events/<leave>')`. `runEvent` runs inside the API's own event lock but refuses (returns `false`) while a story is running — story code should use its own `ctx`.
- **Load-time fixes** (V1 `OnArchiveOutdated`): `game.onLoad` fires after the load's own scene switch, so a `teleport` there wins; set the boat with `setWorldBoat` *before* teleporting (it applies on the next world-map load).
- Read hook ctx types from `src/sdk/hooks.ts`, not from memory: several were corrected during this port (`formatSaveSummary`, `onLoad`, `onNewGame`, `onSave`).

## 4. Custom panels (mini-games)

- A board image is **not** a panel background: `background` covers the whole modal while a `grid` widget is laid out independently, so pieces miss the holes. Use a `layer` widget whose `background` is the board, `aspectRatio` = the board's visible width/height (crop blank margins with `object-fit: cover`), and percent-positioned items per cell.
- Pick the panel `size` so the board fits a 768 px-high window without scrolling (`sm` = 560 px max width).
- Realtime logic belongs in `onTickApi` (mutate MOD state; the panel re-renders) and `keyBindings`; return the result with `sdk.ui.closePanel(id, result)` so the awaiting story gets it.

## 5. Testing & workflow

- Validate with `pnpm run validate:mod local-mods/<slug>` (`Errors: 0, Warnings: 0`), then play it in a browser with `?mute=1`. Use your own dev-server port (`.claude/launch.json`) when another session already runs one.
- Open a local workspace MOD through its title route (`#/title/<id>?src=jyx3-local-custom&path=<slug>`); a `#/play/...` deep link can keep the previously loaded scripts, so script edits seem not to apply.
- In dev, `await import('/src/store/gameStore.ts')` returns the app's own store — handy for teleporting or starting test battles from the console.
- `local-mods/` is git-ignored: the migrated MOD is never committed; only engine changes, the converter and docs are.
- When several sessions edit the engine in one checkout: re-read before every edit, keep edits local, never rewrite shared files, and commit by hunk after agreeing who goes first. Regenerate `src/sdk/generatedSdkDts.ts` and `schemas/mod.schema.json` in your own commit instead of splitting their hunks.
