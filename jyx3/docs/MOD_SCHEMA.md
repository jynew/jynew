# JYX3 MOD Schema & Multi-File Project Specification (`jyx3/docs/MOD_SCHEMA.md`)

> **Level 2 Topic Guide** — Load when editing `src/core/schema/modSchema.ts`, authoring `.jyx3mod.json` packages, or working with multi-file local MOD workspaces.

## 1. Single Source of Truth

- **Zod Schema**: [`src/core/schema/modSchema.ts`](../src/core/schema/modSchema.ts) (`ModPackageSchema`)
- **Generated JSON Schema**: [`schemas/mod.schema.json`](../schemas/mod.schema.json) (regenerate via `pnpm run export:schema`)
- **Cross-Reference Validator**: [`src/core/mod/validateMod.ts`](../src/core/mod/validateMod.ts)
- **Standalone MOD Authoring Spec Generator**: [`src/core/mod/modAgentsDocs.ts`](../src/core/mod/modAgentsDocs.ts) (contains exhaustive Lua API tables, all 21 EventGraph node specs, and built-in JYX2 scene/VFX/asset lists)

---

## 2. `ModPackage` Top-Level Structure (`.jyx3mod.json`)

| Field | Type / Purpose |
| :--- | :--- |
| `schemaVersion` | `"1.0.0"` |
| `meta` | `{ id, name, version, author, description, tags, permissions?, engineApi? }`. `permissions: ["engine"]` requests engine-level access (requires `engineApi`, e.g. `"^1"`); see [ENGINE_MOD_PERMISSION_DESIGN.md](ENGINE_MOD_PERMISSION_DESIGN.md) |
| `jyx2Meta?` | Optional JYX2 parity & bank config: `assetHeadPrefix`, `assetMusicPrefix`, `moneyItemId`, `worldMapSceneId`, `v1SaveIds` (ids of the MOD in the 1.x Unity game, for save transfer; default: own id), `titleMusicId`, `defaultRoleName`, `useJyx2Roller`, `assetBaseUrl`, `titleBgUrl`, `titleLogoUrl`, `storyIdNameFixes` (story-only speaker id → name), `storyIdHeadFixes` (same ids → head image URL / MOD asset path such as `assets/head/6001.png`; without an entry the id is a built-in head id). Used by the story `talk` bridge in `gameStore`. |
| `uiTerms?` | Per-locale overrides of the engine's own UI terms, keyed by the engine's zh-CN message key: `{ "zh-CN": { "武力": "攻击", "奇门": "指法" }, "en": { "奇门": "Finger Arts" } }`. While the MOD is active every engine `t()` lookup of that key in that locale returns the override (`setUiTermOverrides` in `src/core/i18n/engine.ts`, installed by `setActiveModI18nContext`); other locales keep the engine catalog. Stored in `mod.manifest.json`. Use it to rename attributes / menu words globally; MOD content text still goes through `locales` / `sdk.i18n.t`. |
| `rules?` | Engine limits (`ModRulesSchema`, stored in `mod.manifest.json`): `maxSkillLevel` (10), `maxTeamSize` (6), `maxBattlePartySize` (6), `defaultMaxLevel` (30), `maxSkillCount` (10), `attrCaps` per role attribute (100; HP/MP 999), `attrMins` per attribute (0; 1 for maxHp/attack/qinggong/iq; only `pinde` may go negative). `sexes` lists the sex ids (default JYX2 `0` 男 male, `1` 女 female, `2` 太监 eunuch; each `{ id, name, kind? }`, `kind` ∈ `male`/`female`/`eunuch`/`other` tells castration and `judgeFemaleInTeam` which id is which). `CharacterDef.sex` / `RoleInstance.sex` are these int ids; the pre-2.0.10 strings `male`/`female`/`eunuch` still load as 0/1/2 (old saves and MOD data). Items gate on them with `needSexual` (one id or a list); `needCastration` still turns a `male` role into the `eunuch` id after confirmation. Role/save schemas only require finite integers (|value| ≤ 999999, `pinde` may be negative). Schemas validate wide (attributes ≤ 9999, level ≤ 999, skill level ≤ 99); the engine clamps at runtime via `getModRules()` (`src/core/rules/modRules.ts`). A save may override them with `sdk.state.setRules` (kept in `runtime.modData['__engine.rules']`). |
| `network?` | `{ allow: string[]; reason?: string }` (`ModNetworkSchema`): URL prefixes (`http(s)://host/path/`, ≤16) reachable through `sdk.net.request` (`src/core/runtime/modNet.ts`); everything else is refused with `error: 'not-allowed'`. Stored in `mod.manifest.json`. |
| `saveSlots?` | `{ manual?: 1-10; autosave?: 'separate' \| 'shared' }` (`ModSaveSlotsSchema`, stored in `mod.manifest.json`). Omitted = classic layout: `slot_1`–`slot_3`, autosave (`sdk.game.autoSave()`) writes its own `autosave` slot, shown when loading only once it exists. `manual` = number of manual slots. `autosave: 'separate'` lists the autosave row last when loading (e.g. `{ manual: 5 }` → 5 manual + autosave as the 6th). `autosave: 'shared'` redirects autosaves into `slot_1` with the normal summary label (`{ manual: 1, autosave: 'shared' }` = one slot for both; roguelike style). `game.canSave` still sees `slotId: 'autosave'` / `isAuto: true` for autosaves. Saves left over from an older layout remain listed for loading. Logic: `getManualSaveSlotIds` / `resolveAutosaveSlotId` / `listSaveSheetSlots` in `src/core/save/saveIsolation.ts`, used by `saveToSlot` (gameStore) and `SaveSheet`. |
| `modelProfiles?` | Per-model presentation overrides keyed by the exact model URL (a `#variant` suffix allows several per GLB): `motionRig` (borrow a built-in motion-bank rig), `materialTextures` (material name or `*` → texture path), `sceneSkins` (skinned-mesh names of the same character inside scene GLBs: when a story switches that actor's animation controller and the scene skeleton is unknown to the motion bank, this model, which needs a `motionRig`, stands in for it; `StoryMotion.ts`), `springBones` (Verlet secondary-motion bone chains for hair, ribbons, cloaks, sleeves, skirts: `{ rootBone, stiffness, drag, gravity, gravityDir?, hitRadius, maxAngleDeg, windFactor, excludeEndBone? }`), `springColliders` (body sphere/capsule colliders `{ boneName, shape, offset, radius, tailOffset? }`). Stored as `data/model-profiles.json`; read by `CharacterAnimator` through `getModelProfile()`. |
| `weaponCatalog?` | The MOD's own battle weapons, stored as `data/weapon-catalog.json` (a MOD asset file `assets/weapons/weapon-catalog.json` of the same shape is also read; the manifest field wins) and merged over the built-in `/assets/jyx2-3d/weapons/weapon-catalog.json` only while this MOD is active (`WeaponCatalogOverlaySchema`, `mergeWeaponCatalogs()` in `jyx2WeaponTypes.ts`). `weapons`: id → `{ url, textureUrl?, colorHex?, stripRootTransform?, bladeAxisZ? }`; `url` may be `.glb` / `.gltf` (GLTFLoader, keeps its own materials unless `textureUrl`/`colorHex`) or `.fbx`, and MOD-local `assets/...` paths resolve against the MOD. Reusing a built-in id replaces that mesh. Mount tables `byCharacterId` (`CharacterDef.id`, checked first), `byRoleName`, `byModel` (model URL or file name) map weaponCode (`'1'` sword, `'2'` knife, `'3'` spear/staff…) → `{ weaponId, bindBone?, position?, quaternion?, scale? }`: a glTF local transform under `bindBone` (e.g. `mixamorig:RightHand`; omitted = auto-detected right hand), `scale` a number or `[x,y,z]`. `weaponId` may be a built-in id (`ChanZhan`) or a MOD one. `defaults` remaps weaponCode → default weapon id. `validateMod` warns on unknown `byCharacterId` keys. |
| `startSceneId` / `protagonistId` | Must reference valid IDs in `scenes[]` and `characters[]` |
| `startingPartyIds` / `startingSilver` / `startingItems` | Initial party composition, silver, and inventory |
| `characters[]` | Jin Yong-style stats (`maxHp`, `maxMp`, `mpType`, `attack`, `defence`, `qinggong`, `iq`, `hpInc`, `zuoyouhubo`, `heal`, `usePoison`, `dePoison`, `antiPoison`, `quanzhang`, `yujian`, `shuadao`, `qimen`, `anqi`, `wuxuechangshi`, `pinde`, `shengwang`, `attackPoison`), `portraitId`, `modelStyle`, optional `gltfUrl`, `skills[]`, `weaponId`, `armorId`, `items[]` |
| `skills[]` | Martial arts with `category`, **uppercase** `coverType` (`POINT` \| `LINE` \| `CROSS` \| `RECT` \| `RHOMBUS`), `castRange` (0 = only the caster's own cell, also per level), `coverSize`, `mpCost`, `tiliCost`, `basePower`, `levelBonus`, `levels[]`, `vfxStyle`, `vfxConfig`, and authentic 3D `castVfx` / `blockVfx` / `blockVfxAdd` (`SkillVfxLayer`); optional `motion` `{ idle, attack, move, hurt, stun }` picks motion-bank clip ids for the battle stance, over the bank's own skill lookup |
| `items[]` | `type` (`weapon` \| `armor` \| `consumable` \| `manual` \| `hidden_weapon` \| `quest`), `iconId`, stat deltas, `teachesSkillId`, `expNeeded`, `requireAttr` |
| `scenes[]` | 3D scenes supporting both real GLB (`sceneGltfUrl` + `sceneMetaUrl`) and procedural `theme` (`village`, `bamboo`, `manor`, `world`, `altar`, `snow`, `night_inn`); includes `spawnPoint`, `props[]` (supports `#node=<path>` sub-node prefabs and `collidable?: boolean`; decorative foliage/grass/flowers/water default to non-collidable), `npcs[]` (`collidable: false` lets the player walk through a character; by default visible characters get a small body collider), `chests[]`, `portals[]`, `triggers[]`, `battleGrid`, `sceneNodeOverrides` (`position`/`rotation`/`scale`/`visible`, plus `animate: false` to hold a node's embedded clip on its first frame, e.g. a statue, and `collidable: false` to drop a baked node/character collider; these two alone do not count as moving the node), `walkableArea`, `terrainEdits`, `foliage` (GPU-instanced scattered grass/flowers/bushes/ferns layers `{ layers: [{ speciesId, gltfUrl?, colorTint?, instances: [[x, y, z, rotY, scale]] }] }`) |
| `battles[]` | Tactical encounters referencing `sceneId`, optional `battleSceneGltfUrl` / `battleSceneMetaUrl`, `enemies[]` (`characterId`, `levelOverride?`, per-fight `role?` attribute/skill override, `name?`, `tags?`, carried `items?: [{ itemId, count }]`), `maxPartySize` (1-30), `teamMates[]`, `autoTeamMates[]`, `rewardExp`, `rewardSilver`, `rewardItems[]`, `canRetreat`, `bgmId`, `fixedCamera?` (pin the battle camera to the arena framing: no following, orbit, pan or zoom; also accepted by `ctx.tryBattleWithConfigEx`) |
| `buffs[]` (`data/buffs.json`) | Battle status effects: `id`, `name`, `description?`, `icon?` (image path or 1–2 glyphs), `text?` (the HUD shows this rich text instead of the icon; `$n` = stacks), `kind?` (`buff`/`debuff`/`neutral`), `color?`, `maxStacks?` (default 99), `duration?` (turns on the bearer's turns; omitted = until removed), `stacking?` (`add`/`max`/`replace`, each resets the duration), `tickOn?` (`turnEnd` default / `turnStart`), `expire?` (`all` default / `oneStack`), `hidden?`, `perStack?` (`attack` `defence` `qinggong` `movePoints` `damageDealtPct` `damageTakenPct` `hpPerTurn` `mpPerTurn` `poisonPerTurn`; damage over time never kills). Applied with `sdk.battle.applyBuff`; hooks `battle.onBuffTick` / `battle.getBuffStats`. |
| `shops[]` | Merchant inventories (`id` matches `sceneId` for Lua `WeiShop()`) |
| `events[]` | Structured visual/JSON `EventGraph` definitions (21 `EventNodeType`s) |
| `luaScripts?` | Map of `<scriptKey> -> Lua 5.4 source string` (triggered via `"lua:<key>"` or `"lua:<key>:<fn>"`) |
| `assets?` / `assetCollections?` / `builtinAssetCollections?` / `ignoredAssetPaths?` | MOD-local asset registry and Asset Center collection grouping |
| `bundledAssets?` | Distribution only: `"assets/..." -> "data:<mime>;base64,..."`. Written by the editor's **导出与分享** dialog and `mod:project pack --bundle-assets` so one file carries its custom assets. Importers (`saveCustomMod`, LocalProjectModal, `mod:project unpack`) move the files into the MOD's asset storage and drop the field; the runtime never reads it. Logic in `src/core/mod/modBundle.ts` + `src/platform/modPortableExport.ts`. |

---

### 场景光照与后处理

在 MOD 场景编辑器的「层级 → Environment → 光照与后处理」中修改当前地图。按住「对照」临时查看场景默认效果，松手恢复。滑杆拖动期间实时预览，放开后记录一次修改。预览画质只影响编辑器。

`SceneDef.atmosphere` 是可选对象，只保存修改过的字段。单文件 MOD 的 `scenes[]` 与目录工程的 `scenes/*.scene.json` 使用相同格式。下面的片段让庭院保留原有光向，减弱泛光并飘落少量花瓣。

```json
{
  "atmosphere": {
    "exposure": 1.12,
    "shadowTint": "#c8e2ff",
    "bloomStrength": 0.1,
    "ambientOcclusion": 1.1,
    "particleMode": "blossom",
    "particleDensity": 0.55
  }
}
```

| 分类 | 字段及取值范围 |
| --- | --- |
| 主光 | `sunElevation` 4–88°，`sunAzimuth` 0–360°，`sunIntensity` 0–3，`sunColor` 为 #RRGGBB，`shadowStrength` 0–1 |
| 调色 | `exposure` 0.5–2，`contrast` 0.7–1.35，`saturation` 0–1.8，`tint` 与 `shadowTint` 为 #RRGGBB，`vignette` 0–0.65 |
| 后处理 | `sharpness` 0–1，`bloomStrength` 0–1.5，`ambientOcclusion` 0–2，`occlusionRadius` 0.2–3 米 |
| 空气和天气 | `lightShafts` 0–2，`cloudShadows` 0–1，`aerialPerspective` 0–0.6，`fogDensity` 0–0.05，`windStrength` 0–3 |
| 环境粒子 | `particleMode` 取 `none`、`motes`、`blossom`、`snow`、`firefly`、`embers`、`dust`、`rain` 或 `hail`，`particleDensity` 0–2；运行时天气见 `sdk.game.setSceneWeather` |

删除某项会恢复主题和场景元数据推导的默认值。显式的零会保留，例如 `fogDensity: 0` 关闭场景雾，删除该字段会恢复导入的原始雾。空气透视独立于场景雾。原有的 `theme`、`ambientColor` 和 `fogColor` 仍在场景顶层。独立战斗场景使用自身设置。均衡档开始启用 AO、清晰度和空气透视，高清及以上启用光束、云影和支持设备上的泛光。

## 3. Portable Single File vs Multi-File Directory Workspace

`src/core/mod/modProjectFormat.ts` converts losslessly between:
- **Single Portable File (`*.jyx3mod.json`)**: Ideal for distribution, remote `catalog.json`, and browser import/export.
  - Remote `catalog.json` entries (`ModCatalogEntrySchema` in `src/core/store/modSourceSchema.ts`) may add `assetFiles: string[]`: extra `assets/...` paths to download in full load mode, for files the package never names directly (e.g. paths built by scripts). See [CROSS_PLATFORM.md](CROSS_PLATFORM.md) → *MOD load mode*.
- **Directory Workspace (`local-mods/<slug>/`)**: Splits into `mod.manifest.json`, `data/*.json`, `scenes/*.scene.json`, `events/*.event.json`, `scripts/*.lua`, binary `assets/`, `ai/ai-context.json`, and auto-generated `AGENTS.md` for git-friendly and AI-friendly collaboration.

---

## 4. CLI Validation & Schema Commands

Run from `d:\jynew\jyx3`:

```bash
pnpm run export:schema                               # Regenerate schemas/mod.schema.json
pnpm run validate:mod                                # Validate public/mods/sample.json
pnpm run validate:mod path/to/custom.jyx3mod.json    # Validate a portable single-file MOD
pnpm run validate:mod local-mods/my-mod              # Validate an unpacked multi-file MOD workspace
pnpm run mod:project pack local-mods/my-mod out.jyx3mod.json
pnpm run mod:project pack local-mods/my-mod out.jyx3mod.json --bundle-assets   # embed referenced assets/ files
```
