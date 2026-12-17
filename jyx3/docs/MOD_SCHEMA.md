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
| `meta` | `{ id, name, version, author, description, tags }` |
| `jyx2Meta?` | Optional JYX2 parity & bank config: `assetHeadPrefix`, `assetMusicPrefix`, `moneyItemId`, `worldMapSceneId`, `titleMusicId`, `defaultRoleName`, `useJyx2Roller`, `assetBaseUrl`, `titleBgUrl`, `titleLogoUrl` |
| `startSceneId` / `protagonistId` | Must reference valid IDs in `scenes[]` and `characters[]` |
| `startingPartyIds` / `startingSilver` / `startingItems` | Initial party composition, silver, and inventory |
| `characters[]` | Jin Yong-style stats (`maxHp`, `maxMp`, `mpType`, `attack`, `defence`, `qinggong`, `iq`, `hpInc`, `zuoyouhubo`, `heal`, `usePoison`, `dePoison`, `antiPoison`, `quanzhang`, `yujian`, `shuadao`, `qimen`, `anqi`, `wuxuechangshi`, `pinde`, `shengwang`, `attackPoison`), `portraitId`, `modelStyle`, optional `gltfUrl`, `skills[]`, `weaponId`, `armorId`, `items[]` |
| `skills[]` | Martial arts with `category`, **uppercase** `coverType` (`POINT` \| `LINE` \| `CROSS` \| `RECT` \| `RHOMBUS`), `castRange`, `coverSize`, `mpCost`, `tiliCost`, `basePower`, `levelBonus`, `levels[]`, `vfxStyle`, `vfxConfig`, and authentic 3D `castVfx` / `blockVfx` / `blockVfxAdd` (`SkillVfxLayer`) |
| `items[]` | `type` (`weapon` \| `armor` \| `consumable` \| `manual` \| `hidden_weapon` \| `quest`), `iconId`, stat deltas, `teachesSkillId`, `expNeeded`, `requireAttr` |
| `scenes[]` | 3D scenes supporting both real GLB (`sceneGltfUrl` + `sceneMetaUrl`) and procedural `theme` (`village`, `bamboo`, `manor`, `world`, `altar`, `snow`, `night_inn`); includes `spawnPoint`, `props[]` (supports `#node=<path>` sub-node prefabs), `npcs[]`, `chests[]`, `portals[]`, `triggers[]`, `battleGrid`, `sceneNodeOverrides`, `walkableArea`, `terrainEdits` |
| `battles[]` | Tactical encounters referencing `sceneId`, optional `battleSceneGltfUrl` / `battleSceneMetaUrl`, `enemies[]`, `teamMates[]`, `autoTeamMates[]`, `rewardExp`, `rewardSilver`, `rewardItems[]`, `canRetreat`, `bgmId` |
| `shops[]` | Merchant inventories (`id` matches `sceneId` for Lua `WeiShop()`) |
| `events[]` | Structured visual/JSON `EventGraph` definitions (21 `EventNodeType`s) |
| `luaScripts?` | Map of `<scriptKey> -> Lua 5.4 source string` (triggered via `"lua:<key>"` or `"lua:<key>:<fn>"`) |
| `assets?` / `assetCollections?` / `builtinAssetCollections?` / `ignoredAssetPaths?` | MOD-local asset registry and Asset Center collection grouping |

---

## 3. Portable Single File vs Multi-File Directory Workspace

`src/core/mod/modProjectFormat.ts` converts losslessly between:
- **Single Portable File (`*.jyx3mod.json`)**: Ideal for distribution, remote `catalog.json`, and browser import/export.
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
```
