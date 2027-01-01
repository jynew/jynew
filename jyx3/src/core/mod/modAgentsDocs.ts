import type { ModPackage } from '../schema/modSchema';
import type { ModCloneOrigin } from '../store/modSourceSchema';
import type { AiModContextSnapshot } from './modProjectFormat';
import { ENGINE_API_VERSION, ENGINE_OVERRIDE_NAMES } from '../runtime/engineOverrides';

export const JYX3_GITHUB_REPO_URL = 'https://github.com/jynew/jynew';
export const JYX3_GITHUB_TREE_URL = `${JYX3_GITHUB_REPO_URL}/tree/main/jyx3`;
export const JYX3_GITHUB_BLOB_BASE = `${JYX3_GITHUB_REPO_URL}/blob/main/jyx3`;

function formatTsScriptingSection(): string {
  return `## 4. TypeScript Scripting Reference (\`scripts/**/*.ts\` & \`jyx3\` SDK)

JYX3 runs all MOD scripts as native **TypeScript** (\`ES2022\`) via an in-engine \`sucrase\` virtual module runtime — zero Lua VM overhead, full strict typing via \`.jyx3/jyx3.d.ts\` and \`tsconfig.json\`.

### 4.1 Unified MOD Script Directory Layout
1. \`scripts/index.ts\` — Explicit MOD entry point (\`export default defineMod((sdk) => { ... })\`). Registers core gameplay hooks, custom APIs, custom UI panels, and console commands.
2. \`scripts/rules/*.ts\` — Core RPG / tactical battle / bridge rule overrides via \`sdk.hook(hookName, (ctx, next) => ...)\`.
3. \`scripts/ui/*.ts\` — Declarative custom Wuxia UI panels (\`defineCustomPanel\`) and HUD/Role/Title screen extensions.
4. \`scripts/apis/*.ts\` — Custom APIs (\`sdk.api.register\`) callable by UI panels, console commands, and directly importable from \`scripts/events/*.ts\`.
5. \`scripts/events/*.ts\` — Async story & scene event scripts (\`export async function run(ctx: StoryContext)\` or named exports like \`TalkNanXian(ctx)\`).
6. \`scripts/shared/*.ts\` — Internal shared types, data tables, and helper modules imported with standard relative \`import\`.

### 4.2 Trigger Bindings (Scene NPCs / Chests / Triggers)
- \`"events/<name>#<exportFn>"\` (or \`"ts:events/<name>#<exportFn>"\`) — invokes exported async function \`exportFn(ctx)\` in \`scripts/events/<name>.ts\`.
- Legacy trigger format \`"lua:<key>"\` / \`"lua:<key>:<fn>"\` / \`"lua:<key>.<fn>"\` is transparently mapped to \`scripts/events/<key>.ts\` so existing scene JSONs remain 100% compatible.
- \`"-1"\` — disables interaction (no event fires).
- **Classic JYX2 Story Semantics Preserved 1:1**:
  - \`await ctx.showSelectPanel(roleId, prompt, options)\` returns a **0-based** index.
  - \`await ctx.modifyEvent(sc, evIdx, ...)\` uses \`-2\` (keep unchanged) and \`-1\` (clear).
  - \`ctx.randomInt(min, max)\` returns an inclusive integer in \`[min, max]\`.
  - \`await ctx.sceneApi.callOnce(key, fn)\` stores \`_once_<key>\` flags.

### 4.3 Core Extensions, 50 Typed Hooks & Declarative UI Panels
Import everything from \`'jyx3'\` (backed by \`.jyx3/jyx3.d.ts\`):
- \`defineMod((sdk) => { ... })\` — entry point definition.
- \`sdk.hook(hookName, (ctx, next) => ..., { priority, id })\` — chainable typed override across all 50 official hooks (\`rpg.*\`, \`battle.*\`, \`bridge.*\`, \`game.*\`, \`console.*\`, \`ui.*\`).
- \`sdk.on(eventName, (ctx) => { ... })\` — event listener (\`game.onNewGame\`, \`game.onLoad\`, etc.).
- \`defineCustomPanel(panelId, (ctx, sdk) => CustomPanelSpec)\` + \`sdk.ui.openPanel(panelId, params?)\` — build multi-tab Ink-Wash / Ritual Wuxia modals (\`theme: 'ink' | 'ritual'\`, \`seal\`) with \`banner\`, \`stats\`, \`progress\`, \`text\` (long logs: \`height\` px makes it scroll, \`stickToBottom\` keeps the newest line in view), \`cards\`, \`cardDraft\` (interactive 3-pick-1 gacha/drafting with flip animations & rarity SFX), \`list\`, \`actions\`, \`divider\` widgets.
- \`sdk.api.register(name, fn, meta)\` / \`sdk.console.register(cmd, fn, meta)\` — expose custom actions to UI buttons, story scripts, and debug console.
- \`sdk.state.*\`, \`sdk.battle.*\`, \`sdk.data.*\`, \`sdk.storage.*\`, \`sdk.ui.*\`, \`sdk.audio.*\` (\`playClip('assets/audio/xxx.wav')\`, \`playSfx\`, \`playSynth\`, \`playBgm\`) — full typed runtime SDK.
- **Validation**: Edit and type-check directly in the JYX3 Editor **"脚本" (VS Code / Monaco)** tab with native TypeScript IntelliSense, or click **「校验 & 试运行」** for full dry-run verification.

#### Strict TypeScript SDK Contracts & Common Pitfalls
- **\`StoryContext\` arities**: \`ctx.addHp(roleId, delta)\` / \`ctx.addMp(roleId, delta)\` / \`ctx.addExp(roleId, delta)\` take **2 args**; \`ctx.leave(roleId)\` / \`ctx.join(roleId)\` / \`ctx.haveItem(itemId)\` / \`ctx.tryBattle(battleId)\` take **1 arg**; \`ctx.darkScene()\` / \`ctx.lightScene()\` take **0 args** (do not pass \`StoryBridgeHost\`'s extra \`showHint\` boolean).
- **\`BattleDef\` vs \`DynamicBattleConfig\`**: \`BattleDef\` uses **\`rewardExp\`** (not \`exp\`). \`DynamicBattleConfig\` is \`{ mapScene?, exp?, music?, enemies, maxPartySize?, teamMates?, canRetreat?, name? }\` (no \`autoTeamMates\`); \`mapScene\` is a map name a battle already uses or a GLB path such as \`assets/scenes/MyArena.glb\` (its \`.meta.json\` beside it).
- **Battle hooks**: \`battle.calcSkillDamage\` receives **\`caster\`** and **\`target\`** (not \`attacker\`/\`defender\`); \`BattleUnit\` uses **\`unitId\`** (not \`id\`).
- **Battle extensions**: \`calcSkillDamage\` / \`calcSkillSupport\` may style the number with \`popupColor\` / \`popupScale\` (0.5..2.5; \`color\` / \`scale\` in \`extraPopups\`); \`calcSkillDamage\` may also return \`hurt\`, \`poison\`, \`targetMpDelta\`/\`casterMpDelta\`/\`casterMaxMpDelta\`, \`redirect: [{ unitId, damage }]\` and \`endUnitTurn: [unitId]\`; \`battle.calcSupportEffect\` overrides heal/detox/poison deltas; \`battle.decideAI\` may return \`actionKind\` \`'item'\` (+\`itemId\`), \`'wait'\` or \`'custom'\` (+\`customId\`, run by \`battle.aiCustomAction\`). Read-only tactics live in \`sdk.battle.query\` (reachable cells, paths, castable/affected cells, damage estimates).
- **MOD weapons**: \`data/weapon-catalog.json\` (\`weaponCatalog\`; or asset \`assets/weapons/weapon-catalog.json\`) is merged over the built-in weapon catalog while the MOD is active. \`weapons: { id: { url: 'assets/weapons/x.glb' } }\` (GLB/GLTF/FBX); mounts \`byCharacterId\` / \`byRoleName\` / \`byModel\` → weaponCode (\`'1'\` sword, \`'2'\` knife, \`'3'\` spear) → \`{ weaponId, bindBone: 'mixamorig:RightHand', position, quaternion, scale }\` (local transform under that bone; \`weaponId\` may be built-in, e.g. \`ChanZhan\`).
- **Battle extension points**: \`calcSkillDamage\` ctx has \`branch\` (\`'damage'\` / \`'drainMp'\` for 吸内), \`rawSkillLevel\`, \`skillExp\`, \`casterPos\`/\`targetPos\`/\`aimPos\`, \`distance\` (with \`isEstimate\` everything is a copy — change nothing). \`battle.calcSkillSupport\` = support martial arts (\`base\` hp/mp/hurt/poison deltas); \`battle.calcItemDamage\` = hidden weapons. \`battle.getPartySelectConfig\` / \`battle.onPartySelected\` (\`extraUnits\`) shape deployment. \`sdk.battle.spawnUnit({ cloneOfUnitId, attrScale: { attack: 0.5 }, role, nearUnitId, tags, unitIdPrefix })\`, \`sdk.battle.setUnitTeam\`, tag \`engine.forceAI\` (AI plays a player unit), \`sdk.battle.setSpeed(0.5–4)\`. \`ui.getBattleHudExtra\` may return \`actions\` (API gets \`[activeUnitId]\`), \`hiddenActions\` / \`disabledActions\` (enforced by the engine too).
- **Declarative UI panels (\`CustomPanelSpec\`)**: \`id\` is **required**; \`CustomPanelTab\` uses **\`title\`** (not \`label\`); \`headerBadges\` uses \`{ label, value, color? }\`; \`CustomPanelWidget\` discriminates on **\`kind:\`** (not \`type:\`); \`cards\` uses \`items\` with \`action: { id, label, actionApi, actionArgs?, closeAfter? }\`; \`text\` uses \`lines: string[]\`; \`CustomPanelRarity\` is strictly \`'common' | 'rare' | 'epic' | 'legendary' | 'mythic'\` (no \`'uncommon'\`).
- **HUD hook**: \`ui.getMainHudExtra\` returns **\`quickButtons\`** (not \`buttons\`).
- **UI / media hooks**: \`await ctx.playVideo('assets/video/op.mp4', { skippable?, muteBgm? })\` / \`sdk.media.playVideo\` → \`'ended' | 'skipped' | 'error'\` (mp4 / webm assets); \`await ctx.openPanel(id, params)\` / \`await sdk.ui.openPanel(...)\` return the value of \`sdk.ui.closePanel(id, result)\`; realtime \`CustomPanelSpec\`: \`tickMs\` + \`onTickApi\` (\`[panelId, elapsedMs]\`), \`keyBindings: [{ key, actionApi, on? }]\`, \`closeOnEsc\`, \`background\`, widgets \`grid { rows, cols, cells, cellApi }\` (\`[panelId, row, col]\`) and \`layer { items: [{ x, y, w, h (%), image?, text?, actionApi? }] }\`, \`progress.animateMs\`, hold buttons \`holdApi\` (\`[id, 'down' | 'up']\`). Title: \`ui.getTitleButtons\` (\`newGameParams\` or \`actionApi\`), \`sdk.game.startNewGame({ params })\`, \`game.beforeNewGame\` → \`{ allow?, reason?, confirmText?, params? }\`, \`params\` in \`rpg.onRollProtagonist\` / \`game.onNewGame\`, \`ui.getRollPanelExtra\` → \`{ title?, attrOrder?, attrLabels?, attrMax?, extraLines?, hideReroll? }\`. Settings: \`ui.getSettingsExtra\` → \`[{ id, label, type: 'toggle' | 'select', options?, default? }]\`, \`sdk.game.getSetting(id)\`, \`game.onSettingChange\`; \`sdk.battle.setVfxEnabled(false)\` hides skill VFX. Exploration weather: \`sdk.game.setSceneWeather({ particleMode: 'rain' | 'snow' | 'hail' | ..., particleDensity?, particleTexture?, particleScale?, particleTextureRatio?, particleGroundEffect?: 'none' | 'bounce' | 'ripple' | 'settle', secondaryParticleMode?, secondaryParticleDensity?, secondaryParticleTexture?, secondaryParticleScale?, secondaryParticleTextureRatio?, secondaryParticleGroundEffect?, groundTexture?, groundCover?, groundTint?, groundTileScale?, applyInBattle?, fogDensity?, windStrength?, exposure?, saturation?, tint? } | null)\` (not saved — re-apply in \`game.onLoad\`; battles use \`sdk.battle.setAmbientVfx\` or \`applyInBattle: true\`). Hotkeys: \`sdk.ui.registerHotkey({ id, key, context: 'world' | 'battle' | 'rolePanel' | 'bag' | 'any', actionApi })\` (player-rebindable).
- **RPG / save / bag / shop hooks**: \`rpg.onLearnMagic\` (ctx \`source: 'manual' | 'story' | 'setOneMagic'\`, result \`{ ok, role?, code?, reason? }\`) runs at every learn site; \`rpg.canLeaveParty\` → \`{ allow, hidden?, reason?, runApi? }\`; items with \`usableFromBag\` use \`rpg.onUseItemNoTarget\` (or \`useScript\`) without a role; \`game.onImportV1\` (\`{ saves: [{ save, v1 }], files }\`, with \`jyx2Meta.v1SaveIds\`) finishes saves transferred from the 1.x game; \`game.canSave\` / \`game.canLoad\` → \`{ allow, reason? }\` (autosave has \`isAuto\`; \`jyx2Meta.saveWorldMapOnly\`); manifest \`saveSlots: { manual?: 1-10, autosave?: 'separate' | 'shared' }\` sets the slot count and whether autosaves get their own last slot or overwrite \`slot_1\`; \`ui.getBagTabs\` / \`ui.filterBagItem\` add bag sub-tabs (\`tabLabels\` renames the top-level tabs, e.g. \`{ quest: '收集品' }\`); \`game.onBeforeTeleport\` ctx has \`source: 'portal' | 'story' | 'mod' | 'debug'\`. APIs: \`ctx.openShop(id)\` / \`sdk.ui.openShop(id)\` (virtual ids stocked by \`ui.getShopConfig\`, ctx \`shopId\`), \`sdk.ui.openBag({ tab, subTab, itemId })\`, \`sdk.ui.copyText(text)\`, \`sdk.state.getWorldBoat()\` / \`setWorldBoat(patch | null)\` (world-map boat, applied on next world-map load), \`sdk.ui.runEvent(eventId, { useItemId? })\` (start a story event from a custom API; \`false\` while a story runs), \`ui.getBagTabs\` → \`selectItemId\` (bag pre-selection), \`sdk.state.teleport(sceneId, { spawn?, pos?, source? })\`. Ranges: \`rules.attrMins\` (\`pinde\` may be negative), \`rules.attrCaps\`, \`rules.maxSkillLevel\`, \`rules.maxSkillCount\`.
- **Avoiding \`TS2869\`**: In strict mode, \`String(expr ?? '')\` fails when \`expr\` is non-nullish or \`unknown\`; use a helper \`function luaStr(v: unknown): string { return v === null || v === undefined ? '' : String(v); }\`.

#### V1.x (Unity/xLua) Migration Notes
- **Coordinates**: Verified Unity → Three.js GLTF mapping is \`three = (-unity_x, unity_y, unity_z)\`.
- **Scenes**: Clone built-in JYX2 3D scenes when stems match and overlay event bindings; build procedural scenes with valid \`battleGrid\` and \`Vec3\` \`scale\` (\`{ x, y, z }\`) for brand-new maps.
- **Extra V1.x data**: Store extra columns and auxiliary tables in \`data/custom-tables.json\` with unique string \`id\` per row and query via \`sdk.data.table<T>(tableId)\`.
- **Events & Hotfixes**: Migrate \`util.hotfix_ex\` patches into modular \`sdk.hook\` / \`sdk.on\` / \`sdk.ui.panel\` files (drop Unity-only hacks such as \`ReleaseNotePanel\`, \`GameObject.Find\`, and old InputSystem hacks). For hundreds of structured \`ka*.lua\` scripts (\`if/elseif/else\`, \`for\`, \`while\`, \`local function\`), transpile with a structured Lua AST → strict TS converter (mapping \`CS.Jyx2.CsBattleConfig\` and \`CS.MessageBox.ConfirmOrCancel\`, capping \`StoryContext\` arg counts, and skipping invalid \`CS.* =\` LHS assignments).
- **Save & NG+ state**: Use \`sdk.state.getModData/setModData\` for per-save state and \`sdk.storage.get/set\` for cross-save NG+ unlocks.

\`\`\`ts
import { defineMod } from 'jyx3';

export default defineMod((sdk) => {
  sdk.hook('battle.calcSkillDamage', (ctx, next) => {
    const res = next(ctx);
    const dmg = typeof res === 'number' ? res : res.damage;
    return { damage: Math.round(dmg * 1.1), popupText: '会心一击' };
  });
});
\`\`\`
`;
}

function formatEnginePermissionSection(mod: ModPackage): string {
  if (!mod.meta.permissions?.includes('engine')) return '';
  return `### 4.4 Engine-Level Access (\`meta.permissions: ["engine"]\`) — UNSTABLE

This MOD declares the \`engine\` permission (\`meta.engineApi\`: \`${mod.meta.engineApi ?? '(missing)'}\`, current engine API **${ENGINE_API_VERSION}**). After the player grants it, \`sdk.engine\` is available; otherwise it is \`undefined\`, so always guard with \`if (sdk.engine)\`.

- \`sdk.engine.override(name, (args, next) => ...)\` replaces a core function. \`args\` is the original argument array; call \`next(...args)\` for the built-in behaviour. A throwing override falls back to \`next\`; 20 consecutive throws remove it. Overridable names: ${ENGINE_OVERRIDE_NAMES.map((n) => `\`${n}\``).join(', ')}.
- \`sdk.engine.modules\` (read-only \`battle\`, \`rpg\`, \`events\`, \`schema\`, \`i18n\`), \`sdk.engine.stores.game\`, \`sdk.engine.renderer\` (\`current()\`, \`three\`, \`onFrame\`), \`sdk.engine.host\` (real \`window\`/\`fetch\`/...), \`sdk.engine.fs\` (private per-MOD text files, 20 MB).
- Online, imported and Steam Workshop copies need the player to enable online engine MODs and confirm per MOD. The iOS app never grants it to MODs from outside the device, so keep a playable fallback for standard mode.
- Everything here may change in an engine API major version; prefer the 50 typed hooks when one fits.

\`\`\`ts
import { defineMod } from 'jyx3';

export default defineMod((sdk) => {
  sdk.engine?.override('battle.computeBestAIAction', ([state, unit], next) => {
    if (unit.characterId !== 'boss') return next(state, unit);
    return { actionKind: 'rest', rest: true }; // custom boss logic here
  });
});
\`\`\`
`;
}

function formatSceneRulesSection(ctx: AiModContextSnapshot): string {
  const sampleCharId = ctx.characters[0]?.id ?? 'hero';
  const sampleItemId = ctx.items[0]?.id ?? 'jinchuang_pill';
  const sampleEventId = ctx.events[0]?.id ?? 'ev_welcome';
  const sampleTargetScene = ctx.scenes[1]?.id ?? ctx.scenes[0]?.id ?? 'scene_start';

  return `## 3. 3D Scene Organization & Level Authoring Rules

Every scene lives in its own file: \`scenes/<stem>.scene.json\` (order controlled by \`mod.manifest.json -> sceneOrder\`). New \`scenes/*.scene.json\` files are auto-discovered on reload.

### 3.1 Coordinate System & Spatial Rules
- **Right-handed Y-up, 1 unit = 1 meter**: \`+X\` = East, \`+Y\` = Up (ground is typically \`y = 0\` in procedural scenes, or terrain height in real 3D GLB scenes), \`+Z\` = South.
- **\`rotY\`**: yaw rotation in **radians** (\`0\` faces \`+Z\`, \`Math.PI / 2 ≈ 1.57\` faces \`+X\`, \`Math.PI ≈ 3.14\` faces \`-Z\`, \`-Math.PI / 2 ≈ -1.57\` faces \`-X\`).
- **\`spawnPoint\`**: \`{ x, y, z, rotY }\` — where the player spawns when entering the scene unless a portal specifies \`targetSpawn\`. Keep \`spawnPoint\` inside walkable space and away from walls/props!

### 3.2 Two Scene Rendering Modes
1. **Real 3D GLB Scene Mode (Recommended for rich architecture/terrain)**:
   - Set \`sceneGltfUrl\` (and matching \`sceneMetaUrl\` for NavMesh, baked colliders, skybox & lighting) to either:
     - A built-in JYX2 scene (147 bundled scenes available out of the box), e.g.:
       \`"sceneGltfUrl": "/assets/jyx2-3d/scenes/jyx2/01_heluokezhan.glb"\`
       \`"sceneMetaUrl": "/assets/jyx2-3d/scenes/jyx2/01_heluokezhan.meta.json"\`
     - Or a custom uploaded scene GLB in this MOD: \`"sceneGltfUrl": "assets/models/my_tavern.glb"\`.
   - Set \`isWorldMap: true\` ONLY for the overworld map scene (enables world-map camera/navigation behavior).
2. **Procedural Theme Scene Mode (Fast prototyping without GLB)**:
   - Omit \`sceneGltfUrl\`, set \`theme\` (\`village\` | \`bamboo\` | \`manor\` | \`world\` | \`altar\` | \`snow\` | \`night_inn\`) and \`groundSize\` (\`20..320\`, default \`64\`), then compose the layout using \`props[]\`, \`npcs[]\`, \`chests[]\`, \`portals[]\`, \`triggers[]\`.

Optional scene lighting works in both modes. Add only edited fields to \`atmosphere\`, e.g. \`{"atmosphere":{"exposure":1.1,"ambientOcclusion":0.9,"particleMode":"blossom","particleDensity":0.6}}\`. Omitted fields follow the theme and imported lighting. Keep explicit zero values when disabling bloom, fog or particles. Preview in the scene editor under Environment → 光照与后处理.

### 3.3 Editing Baked Scene Meshes (\`sceneNodeOverrides\`)
In real 3D GLB scenes, you can move, rotate, scale, or hide any baked mesh/wall/prop without modifying the \`.glb\` binary:
\`\`\`json
"sceneNodeOverrides": {
  "Level/Bake/Wall/Wall_01": {
    "position": { "x": 12.5, "y": 0, "z": -4.0 },
    "rotation": { "x": 0, "y": 1.57, "z": 0 },
    "scale": { "x": 1, "y": 1, "z": 1 },
    "visible": true
  },
  "Level/Bake/Props/OldFence": { "visible": false }
}
\`\`\`
- **Real-time Collider & NavMesh Sync**: Moving or hiding a baked wall/obstacle automatically vacates its old NavMesh footprint and creates a dynamic collider at its new transform when \`walkableArea.autoUpdateFromObstacles\` is enabled (default \`true\`).

### 3.4 Walkable Area & Collision Overrides (\`walkableArea\`)
Fine-tune where the player can walk on top of NavMesh / procedural ground:
\`\`\`json
"walkableArea": {
  "cellSize": 1.0,
  "defaultY": 0,
  "autoUpdateFromObstacles": true,
  "cells": {
    "4,-3": "walkable",
    "5,-3": "walkable",
    "2,1": "blocked"
  }
}
\`\`\`
- Cell key formula: \`"\${Math.floor(x / cellSize)},\${Math.floor(z / cellSize)}"\`.
- Resolution precedence: manual \`"blocked"\` > manual \`"walkable"\` > NavMesh + dynamic obstacles from moved walls/props.

### 3.5 Scene Entity Layers
| Array | Key Fields & Rules |
| :--- | :--- |
| \`props[]\` | Decorative/architectural 3D objects: \`id\`, \`name\`, \`kind\` (any \`PropKind\`), \`position\`, \`rotation\`, \`scale\`, optional \`colorTint\`, and optional \`gltfUrl\`. When \`gltfUrl\` is provided, it renders that real 3D model instead of the procedural \`kind\` mesh — supports both local \`assets/models/xxx.glb\` and built-in scene sub-node prefabs \`/assets/jyx2-3d/scenes/.../xxx.glb#node=<URL-encoded nodePath>\`! |
| \`npcs[]\` | Interactive characters/objects: \`id\`, \`characterId\` (**must exist in \`data/characters.json\`**), \`displayName?\`, \`position\`, \`rotY\`, \`scale?\`, \`gltfUrl?\`, \`entityKind?\` (\`npc\` \| \`chest\` \| \`bed\` \| \`object\`), \`interactRadius\` (\`0.8..8\`, default \`2.8\`), \`hiddenByDefault\` (\`boolean\`), \`eventId?\` (EventGraph ID or \`lua:...\`), \`useItemEventId?\`, \`enterEventId?\`, \`eventIndex?\` (numeric ID for Lua \`ModifyEvent\`/\`JudgeEventNum\`), \`targetNodePaths?\` (links to GLB nodes controlled by \`jyx2_ReplaceSceneObject\`). |
| \`chests[]\` | Lootable containers: \`id\`, \`name\`, \`position\`, \`rotY\`, \`silver\` (\`>= 0\`), \`items: [{ itemId, count }]\` (**every \`itemId\` must exist in \`data/items.json\`**), \`requiredFlag?\`, \`eventId?\`, \`useItemEventId?\`, \`eventIndex?\`, \`isLocked?\`, \`gltfUrl?\`, \`displayType?\` (\`hide\` \| \`setOpened\`). |
| \`portals[]\` | Scene transitions: \`id\`, \`label\`, \`position\`, \`radius\` (\`0.8..8\`, default \`2.6\`), \`targetSceneId\` (**must exist in \`scenes/\`**), \`targetSpawn?: { x, y, z, rotY }\` (optional exact landing coordinates), \`requiredFlag?\`, \`enterCondition?\` (non-zero locks portal until unlocked via Lua \`OpenScene(targetSceneId)\`). |
| \`triggers[]\` | Proximity story zones: \`id\`, \`name\`, \`position\`, \`radius\` (\`1..16\`, default \`3\`), \`eventId\` (**required**, EventGraph ID or \`lua:...\`), \`once\` (default \`true\`), \`autoTrigger\` (default \`true\`). |
| \`battleGrid\` | Tactical combat grid for battles staged in this scene: \`cols\` (\`6..64\`), \`rows\` (\`6..64\`), \`cellSize\` (\`0.5..4\`), \`originX\`, \`originZ\`, \`cells: { "col,row": "walkable" \| "blocked" \| "player_spawn" \| "enemy_spawn" }\`. Place at least 3 \`player_spawn\` and 3 \`enemy_spawn\` cells if battles happen here. |

### 3.6 Complete Scene JSON Example (\`scenes/qingyun_inn.scene.json\`)
\`\`\`json
{
  "id": "qingyun_inn",
  "name": "青云客栈",
  "subtitle": "江湖消息灵通之地",
  "theme": "night_inn",
  "groundSize": 48,
  "bgmId": "19",
  "ambientColor": "#b8a890",
  "fogColor": "#1c1820",
  "isWorldMap": false,
  "spawnPoint": { "x": 0, "y": 0, "z": 8, "rotY": 3.14 },
  "props": [
    {
      "id": "prop_lantern_1",
      "name": "门口石灯",
      "kind": "lantern",
      "position": { "x": -3.2, "y": 0, "z": 5.5 },
      "rotation": { "x": 0, "y": 0, "z": 0 },
      "scale": { "x": 1, "y": 1, "z": 1 }
    }
  ],
  "npcs": [
    {
      "id": "npc_innkeeper",
      "characterId": "${sampleCharId}",
      "displayName": "客栈掌柜",
      "position": { "x": 0, "y": 0, "z": -2.5 },
      "rotY": 0,
      "interactRadius": 2.8,
      "hiddenByDefault": false,
      "eventId": "${sampleEventId}"
    }
  ],
  "chests": [
    {
      "id": "chest_corner_1",
      "name": "账房木箱",
      "position": { "x": 6.5, "y": 0, "z": -4.0 },
      "rotY": -0.6,
      "silver": 200,
      "items": [{ "itemId": "${sampleItemId}", "count": 2 }]
    }
  ],
  "portals": [
    {
      "id": "portal_exit",
      "label": "离开客栈",
      "position": { "x": 0, "y": 0, "z": 11.5 },
      "radius": 2.6,
      "targetSceneId": "${sampleTargetScene}",
      "targetSpawn": { "x": 0, "y": 0, "z": 4, "rotY": 0 }
    }
  ],
  "triggers": [
    {
      "id": "trig_welcome",
      "name": "踏入客栈剧情",
      "position": { "x": 0, "y": 0, "z": 5.5 },
      "radius": 3.0,
      "eventId": "${sampleEventId}",
      "once": true,
      "autoTrigger": true
    }
  ],
  "battleGrid": {
    "cols": 12,
    "rows": 10,
    "cellSize": 2.0,
    "originX": -12,
    "originZ": -10,
    "cells": {
      "2,5": "player_spawn",
      "3,5": "player_spawn",
      "8,5": "enemy_spawn",
      "9,5": "enemy_spawn",
      "5,4": "blocked"
    }
  }
}
\`\`\`
`;
}

function formatEventGraphSection(ctx: AiModContextSnapshot): string {
  const sampleCharId = ctx.characters[0]?.id ?? 'hero';
  const sampleItemId = ctx.items[0]?.id ?? 'jinchuang_pill';
  const sampleBattleId = ctx.battles[0]?.id ?? 'battle_1';

  return `## 5. EventGraph Story JSON Reference (\`events/*.event.json\`)

Use EventGraphs for structured visual/JSON quests that work with arbitrary string IDs (and can be edited visually in the JYX3 Event Graph editor). Every EventGraph MUST have a \`"start"\` node (or starts at \`nodes[0]\`) and executes up to 500 steps max (guard against infinite loops).

### 5.1 All 22 \`EventNodeType\` Specifications
| \`type\` | Required / Optional \`data\` Fields | Routing (\`next\` / \`outputs\` / \`choices\`) |
| :--- | :--- | :--- |
| \`start\` | \`{}\` | \`next\` (or \`outputs.next\`) |
| \`talk\` | \`speakerId\` (char ID), \`speakerName?\`, \`text\` | \`next\` |
| \`choice\` | \`prompt\` + node-level \`choices: [{ label, nextNodeId }]\` | Routes to chosen option's \`nextNodeId\` (fallback \`outputs.option_<idx>\`) |
| \`askYesNo\` | \`prompt\` | \`outputs.yes\` / \`outputs.no\` |
| \`showMessage\` | \`message\` | \`next\` |
| \`startBattle\` | \`battleId\` (must exist in \`data/battles.json\`) | \`outputs.win\` / \`outputs.lose\` / optional \`outputs.retreat\` |
| \`addItem\` | \`itemId\` (must exist), \`count\` (default \`1\`) | \`next\` |
| \`removeItem\` | \`itemId\` (must exist), \`count\` (default \`1\`) | \`outputs.yes\` (removed) / \`outputs.no\` (insufficient), fallback \`next\` |
| \`checkItem\` | \`itemId\` (must exist), \`count\` (default \`1\`) | \`outputs.yes\` / \`outputs.no\` |
| \`joinTeam\` | \`characterId\` (must exist) | \`next\` |
| \`leaveTeam\` | \`characterId\` (must exist) | \`next\` |
| \`checkTeam\` | \`characterId\` (must exist) | \`outputs.yes\` / \`outputs.no\` |
| \`modifyStat\` | \`target\` (\`"protagonist"\` or char ID), \`stat\` (camelCase RoleInstance numeric field e.g. \`pinde\`, \`shengwang\`, \`attack\`, \`defence\`, \`qinggong\`, \`maxHp\`, \`maxMp\`, \`iq\`), \`delta\` (number) | \`next\` |
| \`setFlag\` | \`key\` (string), \`value\` (\`boolean \| number \| string\`, default \`true\`) | \`next\` |
| \`checkFlag\` | \`key\` (string), \`equals?\` (default \`true\` = truthy check) | \`outputs.yes\` / \`outputs.no\` |
| \`rest\` | \`{}\` (restores full party HP/MP/Tili) | \`next\` |
| \`openShop\` | \`shopId\` (must exist in \`data/shops.json\`) | \`next\` |
| \`teleport\` | \`sceneId\` (must exist), \`x\`, \`y\`, \`z\`, \`rotY?\` | \`next\` |
| \`setEntityVisible\` | \`entityId\` (NPC/chest ID), \`visible\` (\`boolean\`) | \`next\` |
| \`npcBehavior\` | \`npcId\`, \`action\` (\`"start"\` \| \`"stop"\` \| \`"pause"\` \| \`"resume"\` \| \`"moveTo"\`), \`x?\`, \`y?\`, \`z?\`, \`rotY?\`, \`speed?\`, \`moveAnimation?\`, \`arriveAnimation?\` | \`next\` |
| \`playAudio\` | \`kind\` (\`"bgm"\` \| \`"sfx"\`), \`id\` | \`next\` |
| \`endGame\` | \`title\`, \`summary\`, \`endingKind\` (\`"good"\` \| \`"neutral"\` \| \`"bad"\`) | Terminates event |

### 5.2 Branching EventGraph Example (\`events/ev_inn_brawl.event.json\`)
\`\`\`json
{
  "id": "ev_inn_brawl",
  "name": "客栈风波",
  "description": "检测标记 -> 询问是否出手 -> 战斗 -> 发放奖励",
  "nodes": [
    { "id": "n_start", "type": "start", "position": { "x": 60, "y": 140 }, "data": {}, "next": "n_chk", "outputs": {} },
    { "id": "n_chk", "type": "checkFlag", "position": { "x": 240, "y": 140 }, "data": { "key": "inn_brawl_done" }, "outputs": { "yes": "n_done", "no": "n_ask" } },
    { "id": "n_done", "type": "talk", "position": { "x": 460, "y": 40 }, "data": { "speakerId": "${sampleCharId}", "text": "多谢少侠日前出手相助！" }, "outputs": {} },
    { "id": "n_ask", "type": "askYesNo", "position": { "x": 460, "y": 200 }, "data": { "prompt": "恶霸正在欺压百姓，是否拔刀相助？" }, "outputs": { "yes": "n_battle", "no": "n_skip" } },
    { "id": "n_skip", "type": "talk", "position": { "x": 680, "y": 300 }, "data": { "speakerId": "${sampleCharId}", "text": "还是先避其锋芒吧……" }, "outputs": {} },
    { "id": "n_battle", "type": "startBattle", "position": { "x": 680, "y": 160 }, "data": { "battleId": "${sampleBattleId}" }, "outputs": { "win": "n_reward", "lose": "n_lose" } },
    { "id": "n_reward", "type": "addItem", "position": { "x": 920, "y": 120 }, "data": { "itemId": "${sampleItemId}", "count": 2 }, "next": "n_flag", "outputs": {} },
    { "id": "n_flag", "type": "setFlag", "position": { "x": 1120, "y": 120 }, "data": { "key": "inn_brawl_done", "value": true }, "outputs": {} },
    { "id": "n_lose", "type": "showMessage", "position": { "x": 920, "y": 260 }, "data": { "message": "不敌恶霸，暂且撤退重整旗鼓。" }, "outputs": {} }
  ]
}
\`\`\`
`;
}

function formatDataSchemasAndAssetsSection(ctx: AiModContextSnapshot): string {
  return `## 6. Data File Schemas (\`data/*.json\` & \`mod.manifest.json\`)

### 6.1 \`mod.manifest.json\`
Controls \`meta\` (\`id\`, \`name\`, \`version\`, \`author\`, \`description\`, \`tags\`, optional \`permissions\` / \`engineApi\`), \`startSceneId\`, \`protagonistId\`, \`startingPartyIds\`, \`startingSilver\`, \`startingItems\`, \`sceneOrder\`, \`eventOrder\`, optional \`preset\`, \`entryScript\`, \`jyx2Meta\` (\`assetHeadPrefix\`, \`assetMusicPrefix\`, \`moneyItemId\`, \`worldMapSceneId\`, \`titleMusicId\`, \`defaultRoleName\`, \`useJyx2Roller\`, \`assetBaseUrl\`), \`scriptKeyMap\`, \`assets[]\`, \`assetCollections[]\`, \`builtinAssetCollections\`, \`ignoredAssetPaths[]\`, and \`uiTerms\` (per-locale overrides of engine UI words keyed by the engine's zh-CN text, e.g. \`{ "zh-CN": { "武力": "攻击" } }\`).

### 6.2 \`data/characters.json\` (\`CharacterDef[]\`, min 1)
Key fields:
- Identity & Visuals: \`id\`, \`name\`, \`title\`, \`portraitId\` (numeric JYX2 head ID like \`"0"\`..\`"122"\`, custom \`"assets/portraits/hero.png"\`, or procedural key), \`modelStyle\` (\`hero\` | \`swordswoman\` | \`elder\` | \`monk\` | \`bandit\` | \`villain\` | \`scholar\` | \`merchant\` | \`none\`), optional \`gltfUrl\` (3D character model path, or \`"none"\` for an invisible unit), \`sex\` (\`male\` | \`female\`), \`bio\`, optional \`defaultDialogue\` (one-line talk spoken directly when no event/script is bound; independent of \`bio\`).
- Combat & Growth: \`level\` (\`1..60\`), \`exp\`, \`maxHp\` (\`>=10\`), \`maxMp\` (\`>=0\`), \`mpType\` (\`yin\` | \`yang\` | \`harmony\`), \`attack\`, \`defence\`, \`qinggong\`, \`iq\` (\`1..100\`), \`hpInc\`, \`zuoyouhubo\` (\`boolean\`).
- Proficiencies (\`0..100\`): \`heal\`, \`usePoison\`, \`dePoison\`, \`antiPoison\`, \`quanzhang\`, \`yujian\`, \`shuadao\`, \`qimen\`, \`anqi\`, \`wuxuechangshi\`, \`pinde\`, \`attackPoison\`, plus \`shengwang\` (\`0..999\`).
- Loadout: \`skills: [{ skillId, level }]\` (\`level\` \`1..10\`), optional \`weaponId\`, \`armorId\`, \`items: [{ itemId, count }]\`, \`leaveEventId?\`.

### 6.3 \`data/skills.json\` (\`SkillDef[]\`, min 1)
Key fields:
- Core: \`id\`, \`name\`, \`description\`, \`category\` (\`quanzhang\` | \`yujian\` | \`shuadao\` | \`qimen\` | \`anqi\` | \`neigong\` | \`heal\` | \`poison\`), \`coverType\` (\`POINT\` | \`LINE\` | \`CROSS\` | \`RECT\` | \`RHOMBUS\` — **uppercase required!**), \`castRange\` (\`0..15\`; 0 = only the caster's own cell, also in \`levels[]\`), \`coverSize\` (\`1..8\`), \`mpCost\`, \`tiliCost\`, \`basePower\`, \`levelBonus\`, \`poisonPower\`, \`healPower\`, \`detoxPower\`.
- 3D Battle VFX (1:1 JYX2 Particle & Mesh VFX):
  - Fallback style: \`vfxStyle\` (\`slash\` | \`palm\` | \`beam\` | \`sword_rain\` | \`poison_mist\` | \`golden_heal\` | \`frost\` | \`flame\`).
  - **Recommended — Real JYX2 3D VFX Layers**: set \`castVfx\` (played on caster), \`blockVfx\` (played on every targeted tile), and/or \`blockVfxAdd\` (secondary hit layer):
    \`\`\`json
    "castVfx": { "prefabId": "sword_slash_3", "delay": 0, "offset": { "x": 0, "y": 1.0, "z": 0 }, "scale": 1.5, "duration": 1.6 },
    "blockVfx": { "prefabId": "explode01", "delay": 0.45, "offset": { "x": 0, "y": 0.3, "z": 0 }, "scale": 1.8 }
    \`\`\`
  - Optional per-level table \`levels: [{ power, castRange, coverSize, addMp, killMp }]\`, \`audio\`, \`audioDelay\`, \`behitDelay\`, \`duration\`, \`isGhostShadowOn\`, \`ghostShadowColor\`.

### 6.4 \`data/items.json\` (\`ItemDef[]\`)
Key fields: \`id\`, \`name\`, \`iconId\` (numeric \`"0"\`..\`"199"\`, custom \`"assets/icons/foo.png"\`, or semantic key like \`"scroll"\`), \`type\` (\`weapon\` | \`armor\` | \`consumable\` | \`manual\` | \`hidden_weapon\` | \`quest\`), \`price\`, \`description\`, \`consumable\`, stat deltas (\`attack\`, \`defence\`, \`qinggong\`, \`maxHp\`, \`maxMp\`, \`hpRestore\`, \`mpRestore\`, \`tiliRestore\`, \`poisonCure\`, \`learnPoison\`), \`teachesSkillId?\` (must exist in \`data/skills.json\`), \`expNeeded\`, \`requireAttr?\`.

### 6.5 \`data/battles.json\` (\`BattleDef[]\`)
Key fields: \`id\`, \`name\`, \`sceneId\` (**must exist in \`scenes/\`**), optional \`battleSceneGltfUrl\` + \`battleSceneMetaUrl\` (dedicated 3D battle arena GLB, e.g. \`/assets/jyx2-3d/scenes/xiastart_roguelike/Jyx2Battle_0.glb\`), \`bgmId\` (default \`"5"\`), \`canRetreat\` (default \`true\`), \`maxPartySize\` (\`1..30\`, default 6), \`enemies: [{ characterId, levelOverride?, role?, name?, tags?, items? }]\` (\`role\` replaces that enemy's attributes/skills for this fight) (min 1, **every \`characterId\` must exist**), \`teamMates?\`, \`autoTeamMates?\`, \`rewardExp\`, \`rewardSilver\`, \`rewardItems: [{ itemId, count }]\`, \`fixedCamera?\` (pin the camera to the arena framing — no following, orbit, pan or zoom; \`ctx.tryBattleWithConfigEx({ fixedCamera: true })\` too).

#### \`data/buffs.json\` (\`BuffDef[]\`, optional)
Battle status effects the engine ticks and shows (HUD inspect list + icons with stacks over health bars): \`id\`, \`name\`, \`description?\`, \`icon?\` (image path or 1-2 glyphs), \`text?\` (HUD shows this rich text instead of the icon, \`$n\` = stacks), \`kind?\` (\`buff\`|\`debuff\`|\`neutral\`), \`maxStacks?\` (99), \`duration?\` (bearer's turns; omitted = until removed), \`stacking?\` (\`add\`|\`max\`|\`replace\`, each resets duration), \`tickOn?\` (\`turnEnd\`|\`turnStart\`), \`expire?\` (\`all\`|\`oneStack\`), \`hidden?\`, \`perStack?\` (\`attack\` \`defence\` \`qinggong\` \`movePoints\` \`damageDealtPct\` \`damageTakenPct\` \`hpPerTurn\` \`mpPerTurn\` \`poisonPerTurn\`; DoT never kills). Apply with \`sdk.battle.applyBuff(unitId, id, { stacks?, turns? })\`; \`getBuffTurns\`/\`setBuffTurns\`/\`listBuffs\`/\`getBuffDef(s)\`. Raw \`setBuff\`/\`addBuff\` change stacks only. Custom effects: hooks \`battle.onBuffTick\` (return a changed \`ctx.result\`) and \`battle.getBuffStats\` (return totals). Undeclared ids are script-managed and shown as text. Per-role stamina cap: hook \`rpg.getMaxTili\`.

### 6.6 \`data/shops.json\` (\`ShopDef[]\`)
Key fields: \`id\` (to work with Lua \`WeiShop()\`, set \`id\` equal to the shop's \`sceneId\`), \`name\`, \`keeperName\`, \`items: [{ itemId, price, stock }]\` (\`stock: -1\` means unlimited).

### 6.7 \`data/custom-tables.json\` (\`CustomTableDef[]\`)
Optional typed auxiliary tables for MOD-specific data (e.g. passive/buff definitions, weapon synergies, extra skill/item columns, NG+ challenge rows). Each table defines \`{ id, name, fields: [{ key, label, type }], rows }\`. **Every row must have a unique string \`id\`** (use composite keys like \`"\${skillId}_\${weaponId}"\` when needed). Query at runtime via \`sdk.data.table<T>(tableId).get(id)\`, \`.filter(fn)\`, or \`.all()\`.

---

## 7. Assets Organization & Built-In JYX2 Resource Catalog

### 7.1 Custom Local Assets (Stored Inside This MOD Folder)
Drop files directly into \`assets/\` and reference them by relative path (\`assets/...\`) — JYX3 auto-discovers and serves them with zero external hosting:
| Directory | Supported Formats | Used By |
| :--- | :--- | :--- |
| \`assets/models/\` | \`.glb\`, \`.gltf\`, \`.fbx\`, \`.obj\` | \`SceneDef.sceneGltfUrl\`, \`SceneProp.gltfUrl\`, \`SceneNpc.gltfUrl\`, \`SceneChest.gltfUrl\`, \`CharacterDef.gltfUrl\`, \`SkillDef.vfxConfig.modelUrl\` |
| \`assets/portraits/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`CharacterDef.portraitId\` |
| \`assets/icons/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`ItemDef.iconId\` |
| \`assets/audio/\` | \`.mp3\`, \`.wav\`, \`.ogg\` | \`SceneDef.bgmId\`, \`BattleDef.bgmId\`, EventGraph \`playAudio\` |
| \`assets/vfx/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`SkillDef.vfxConfig.textureUrl\` |
| \`assets/ui/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`jyx2Meta.titleBgUrl\`, \`jyx2Meta.titleLogoUrl\` |

### 7.2 Built-In JYX2 Resources (Ready to Reference Directly, No Copying Required)
Every JYX3 host bundles the full JYX2 asset library under \`/assets/\`:
- **147 Real 3D Scenes**:
  - Classic JYX2 (\`/assets/jyx2-3d/scenes/jyx2/<name>.glb\` + \`.meta.json\`): e.g. \`00_hufeiju\`, \`01_heluokezhan\`, \`03_youjiankezhan\`, \`11_guangmingding\`, \`18_gumu\`, \`19_chongyanggong\`, \`20_baihuagu\`, \`28_shaolinsi\`, \`40_yuelaikezhan\`, \`43_wudangpai\`, \`44_hudiegu\`, \`1000_daditu\` (world map).
  - Sample Wuxia (\`/assets/jyx2-3d/scenes/sample/<name>.glb\` + \`.meta.json\`): e.g. \`00_mochuanlinju\`, \`03_chaensi\`, \`05_yilinlou\`, \`06_jiangjunfu\`, \`1000_daditu\`, \`03_Battle\`..\`09_Battle\`.
  - Roguelike Arenas (\`/assets/jyx2-3d/scenes/xiastart_roguelike/<name>.glb\` + \`.meta.json\`): \`0_wumingshangu\`, \`Jyx2Battle_0\`..\`Jyx2Battle_25\`.
- **300+ Sub-Node 3D Prefabs**: Any node inside a scene GLB can be reused as a standalone prop via \`<sceneGltfUrl>#node=<URL-encoded nodePath>\`, e.g. \`/assets/jyx2-3d/scenes/sample/00_mochuanlinju.glb#node=Level%2FBake%2FStatic%2FGrass_01\`.
- **98 Built-In 3D Battle VFX Prefabs** (\`castVfx.prefabId\` / \`blockVfx.prefabId\` / \`blockVfxAdd.prefabId\`):
  - *Sword / Blade Slashes*: \`sword_slash_2\`, \`sword_slash_3\`, \`sword_slash_5\`, \`sword_slash_7\`, \`sword_slash_11\`, \`sword_slash_combo_1\`, \`sword_crater\`, \`skill_brandish_red\`, \`skill_brandish_red2\`, \`skill_direct_red\`, \`skill_direct_violet\`, \`prick_1\`, \`yellow_flash\`
  - *Dragon / Palm / Impact*: \`long2\` (golden dragon mesh), \`dragon_punch\`, \`zhangfeng_cyan_white\`, \`hit_1\`, \`hit_11\`, \`hit_21\`, \`hit_25\`, \`cfx2_groundrockhit\`, \`cfx2_sparkshit\`, \`front_spikes_attack\`, \`spikes_attack\`
  - *Fire / Explosion*: \`explode01\`, \`smoke01\`, \`meteor_hit_2\`, \`cfx3_hit_fire_a_air\`, \`cfx3_hit_fire_a_ground\`
  - *Ice / Lightning / Wind*: \`cfx3_iceball_a\`, \`cfx3_hit_ice_a_air\`, \`cfx3_hit_ice_b_ground\`, \`ground_ice_blue1\`, \`cfx3_hit_electric_a_air_purple\`, \`skill_up_lightning\`, \`spell_electric_cyan\`, \`absorb_wind_blue_01\`
  - *Poison / Leaves / Dark*: \`cfx3_hit_leaves_a_ground_brown\`, \`cfx3_hit_leaves_a_air_greenblue\`, \`ground_leaf_green\`, \`spell_dark_green\`, \`cfx2_skullrotate\`, \`cfx3_hit_smokepuff\`
  - *Neigong / Buff / Heal*: \`ki_aura_heroic\`, \`ki_aura_epic\`, \`ki_aura_grand\`, \`ki_aura_arcane\`, \`buff_4\`, \`buff_6\`, \`soft_blue_buff\`, \`cfx3_resurrectionlight_circle\`, \`cfx3_magicaura_c_blue\`, \`cfx2_pickupheart\`
- **Portraits, Icons & Audio**:
  - Portraits: numeric \`"0"\`..\`"122"\` -> \`/assets/jyx2/head/<id>.png\` (or \`head_sample\` when \`jyx2Meta.assetHeadPrefix\` is \`"head_sample"\`).
  - Item Icons: numeric \`"0"\`..\`"199"\` -> \`/assets/jyx2/items/<id>.png\`.
  - BGM: numeric \`"0"\`..\`"23"\` -> \`/assets/jyx2/<assetMusicPrefix>/<id>.mp3\` (\`musics\` default, \`sample-musics\`, \`roguelike-musics\`, with fallback to \`musics/<id>.mp3\`; or semantic fallback names \`title\`, \`world\`, \`village\`, \`bamboo\`, \`manor\`, \`altar\`, \`battle\`, \`boss\`).
  - SFX: numeric \`0..200\` via Lua \`PlayWave(id)\`, or semantic \`click\` | \`slash\` | \`palm\` | \`heal\` | \`poison\` | \`chest\` | \`levelup\` | \`victory\` | \`defeat\`.

### 7.3 Valid Enum Quick Reference
- **SceneTheme**: ${ctx.enums.sceneThemes.map((v) => `\`${v}\``).join(', ')}
- **PropKind**: ${ctx.enums.propKinds.map((v) => `\`${v}\``).join(', ')}
- **ModelStyle**: ${ctx.enums.modelStyles.map((v) => `\`${v}\``).join(', ')}
- **SkillCategory**: ${ctx.enums.skillCategories.map((v) => `\`${v}\``).join(', ')}
- **SkillCoverType**: ${ctx.enums.skillCoverTypes.map((v) => `\`${v}\``).join(', ')}
- **SkillVfxStyle**: ${ctx.enums.skillVfxStyles.map((v) => `\`${v}\``).join(', ')}
- **ItemType**: ${ctx.enums.itemTypes.map((v) => `\`${v}\``).join(', ')}
- **EventNodeType**: ${ctx.enums.eventNodeTypes.map((v) => `\`${v}\``).join(', ')}
- **GridCellType**: ${ctx.enums.gridCellTypes.map((v) => `\`${v}\``).join(', ')}
`;
}

export function generateProjectAgentsMarkdown(
  mod: ModPackage,
  ctx: AiModContextSnapshot,
  clonedFrom?: ModCloneOrigin
): string {
  const cloneLine = clonedFrom
    ? `- **Cloned From**: ${clonedFrom.originalName} (\`${clonedFrom.originalModId}\`, v${clonedFrom.originalVersion}) from ${clonedFrom.sourceName}\n`
    : '';

  const sceneRows = ctx.scenes
    .map(
      (s) =>
        `| \`${s.id}\` | ${s.name} | \`${s.theme}\` | ${s.hasRealGlb ? 'Yes' : 'No'} | ${s.npcs.length} | ${s.chests.length} | ${s.portals.length} | ${s.triggers.length} | ${s.propCount} |`
    )
    .join('\n');

  const charSample = ctx.characters
    .slice(0, 40)
    .map((c) => `\`${c.id}\`(${c.name})`)
    .join(', ');
  const itemSample = ctx.items
    .slice(0, 40)
    .map((i) => `\`${i.id}\`(${i.name})`)
    .join(', ');
  const skillSample = ctx.skills
    .slice(0, 40)
    .map((s) => `\`${s.id}\`(${s.name})`)
    .join(', ');
  const battleSample = ctx.battles
    .slice(0, 30)
    .map((b) => `\`${b.id}\`(${b.name})`)
    .join(', ');
  const shopSample = ctx.shops
    .slice(0, 20)
    .map((sh) => `\`${sh.id}\`(${sh.name})`)
    .join(', ');
  const eventSample = ctx.events
    .slice(0, 40)
    .map((e) => `\`${e.id}\`(${e.name})`)
    .join(', ');
  const scriptSample = ctx.scriptKeys
    .slice(0, 40)
    .map((k) => `\`scripts/${k}.ts\``)
    .join(', ');

  return `# ${mod.meta.name} (\`${mod.meta.id}\`) — JYX3 Standalone MOD Authoring Guide

> **Note for AI Agents:** This folder is a **standalone JYX3 MOD project** — it does **not** contain the JYX3 engine source code. Everything you need to author scenes, stories, TypeScript scripts, characters, martial arts, battles, shops, and 3D assets is documented in this file and indexed in \`ai/ai-context.json\`.
>
> **Official Open-Source Engine Repository:** [${JYX3_GITHUB_REPO_URL}](${JYX3_GITHUB_REPO_URL})
> - Engine root: [${JYX3_GITHUB_TREE_URL}](${JYX3_GITHUB_TREE_URL})
> - Full Zod Schemas (\`modSchema.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/core/schema/modSchema.ts](${JYX3_GITHUB_BLOB_BASE}/src/core/schema/modSchema.ts)
> - TypeScript Story SDK (\`story.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/sdk/story.ts](${JYX3_GITHUB_BLOB_BASE}/src/sdk/story.ts)
> - Typed Core Hooks (\`hooks.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/sdk/hooks.ts](${JYX3_GITHUB_BLOB_BASE}/src/sdk/hooks.ts)
> - EventGraph Runner (\`eventRunner.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/core/events/eventRunner.ts](${JYX3_GITHUB_BLOB_BASE}/src/core/events/eventRunner.ts)
> - MOD Validator (\`validateMod.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/core/mod/validateMod.ts](${JYX3_GITHUB_BLOB_BASE}/src/core/mod/validateMod.ts)

## 1. Project Metadata
- **MOD Name / ID**: ${mod.meta.name} (\`${mod.meta.id}\`)
- **Version**: ${mod.meta.version} | **Author**: ${mod.meta.author}
- **Start Scene**: \`${mod.startSceneId}\` | **Protagonist**: \`${mod.protagonistId}\`
- **Starting Silver**: ${mod.startingSilver} | **Starting Party**: ${mod.startingPartyIds.length > 0 ? mod.startingPartyIds.map((id) => `\`${id}\``).join(', ') : '(protagonist only)'}
${cloneLine}
## 2. Directory Layout & File Rules

Edit any JSON/TypeScript file directly (UTF-8, valid JSON with no trailing commas/comments):

| Path | Content & Auto-Discovery Rules |
| :--- | :--- |
| \`mod.manifest.json\` | Metadata, start scene, protagonist, starting party/items, \`sceneOrder\`, \`eventOrder\`, \`entryScript\`, \`scriptKeyMap\`, asset registry & collections, optional \`jyx2Meta\`. |
| \`.jyx3-project.json\` | JYX3 project marker (identifies this directory as a valid MOD project — **do not delete**). |
| \`tsconfig.json\` & \`.jyx3/jyx3.d.ts\` | Auto-generated TypeScript configuration & full \`declare module 'jyx3'\` SDK types for VS Code / Monaco IntelliSense. |
| \`data/characters.json\` | Array of \`CharacterDef\` (at least 1 required). |
| \`data/skills.json\` | Array of \`SkillDef\` (at least 1 required). |
| \`data/items.json\` | Array of \`ItemDef\`. |
| \`data/battles.json\` | Array of \`BattleDef\`. |
| \`data/shops.json\` | Array of \`ShopDef\`. |
| \`data/custom-tables.json\` | Optional array of \`CustomTableDef\` (MOD-specific auxiliary tables with unique string row \`id\`s; query via \`sdk.data.table<T>()\`). |
| \`scenes/*.scene.json\` | One standalone JSON file per \`SceneDef\`. Dropping a new \`scenes/<id>.scene.json\` file is auto-discovered on reload without editing \`mod.manifest.json\`. |
| \`events/*.event.json\` | One standalone JSON file per \`EventGraph\`. Dropping a new \`events/<id>.event.json\` file is auto-discovered on reload. |
| \`scripts/**/*.ts\` | Native TypeScript MOD entry (\`scripts/index.ts\`), rules, UI panels, APIs, and story event scripts referenced via \`events/<key>#<fn>\` (or legacy \`lua:<key>\`). Auto-discovered on reload. |
| \`assets/*\` | Local 3D models (\`assets/models/\`), portraits (\`assets/portraits/\`), icons (\`assets/icons/\`), audio (\`assets/audio/\`), VFX (\`assets/vfx/\`), UI (\`assets/ui/\`). |
| \`ai/ai-context.json\` | Machine-readable compact index of all existing IDs, entity coordinates, scene details, and valid enums. Read this first before making bulk edits. |

${formatSceneRulesSection(ctx)}
${formatTsScriptingSection()}
${formatEnginePermissionSection(mod)}
${formatEventGraphSection(ctx)}
${formatDataSchemasAndAssetsSection(ctx)}
## 8. Self-Validation Checklist & Hot-Reload Workflow

Because this folder does not include the JYX3 engine CLI, **always verify these invariants before finishing your edits** (every rule below is enforced by JYX3's \`validateMod\` on reload):

1. **Valid UTF-8 JSON**: Every modified \`.json\` file parses cleanly (no comments or trailing commas).
2. **Non-empty Core Arrays**: \`data/characters.json\`, \`data/skills.json\`, and \`scenes/*.scene.json\` each contain at least 1 valid entry.
3. **Start & Party References**: \`mod.manifest.json\` -> \`startSceneId\` exists in \`scenes/\`, \`protagonistId\` and all \`startingPartyIds\` exist in \`data/characters.json\`, and all \`startingItems[].itemId\` exist in \`data/items.json\`.
4. **Character / Item / Shop References**: Every \`character.skills[].skillId\` and \`item.teachesSkillId\` exists in \`data/skills.json\`; every \`weaponId\`, \`armorId\`, \`chest.items[].itemId\`, \`battle.rewardItems[].itemId\`, and \`shop.items[].itemId\` exists in \`data/items.json\`.
5. **Scene & Portal References**: Every \`npc.characterId\` exists in \`data/characters.json\`; every \`portal.targetSceneId\` and \`battle.sceneId\` exists in \`scenes/\`; every \`battle.enemies[].characterId\` exists in \`data/characters.json\`.
6. **Event & TypeScript Script Bindings**: Every \`eventId\` on NPCs, chests, and triggers is either an existing \`EventGraph.id\` in \`events/*.event.json\` OR \`events/<key>#<fn>\` (or legacy \`lua:<key>\` / \`lua:<key>:<fn>\`) where \`<key>\` exists in \`scripts/**/*.ts\` (or \`scriptKeyMap\`).
7. **EventGraph Integrity**: Every \`node.next\`, \`node.outputs[*]\`, and \`node.choices[].nextNodeId\` points to a real \`node.id\` inside the same EventGraph; \`startBattle\`, \`openShop\`, \`teleport\`, \`addItem\`/\`removeItem\`/\`checkItem\`, and \`joinTeam\`/\`leaveTeam\`/\`checkTeam\` reference valid IDs.
8. **Enum Exactness**: \`SkillDef.coverType\` is UPPERCASE (\`POINT\`, \`LINE\`, \`CROSS\`, \`RECT\`, \`RHOMBUS\`); \`SceneDef.theme\`, \`PropKind\`, \`ModelStyle\`, \`SkillCategory\`, \`ItemType\`, and \`EventNodeType\` match Section 7.3 exactly.

- \`SkillDef.iconUrl?\`: Optional custom icon image (URL or MOD-relative \`assets/...\`). Empty/omitted uses the built-in sprite art.
- \`SceneDef.loadingImageUrl?\` / \`BattleDef.loadingImageUrl?\` & \`ModMeta.sceneLoadingImages?\` / \`battleLoadingImages?\`: Dedicated or random pool loading-screen background images (priority: \`ui.getLoadingScreen\` hook > dedicated URL > kind pool > \`loadingImages\` > default poster).
- \`SceneVfxEmitter.kind\`: Supports \`smoke\`, \`butterflies\`, \`bees\`, \`water_foam\`, \`water_splash\` (with optional \`rotY\` and \`size\` up to \`30\`).
- \`SceneBoatSpawn.modelYawOffset?\`: Optional yaw offset (radians) for custom boat models whose forward axis differs from \`+Z\`.
- \`ModPackage.mediaPacks?\` (also in \`mod.manifest.json\`): Optional declaration of sibling/bundled \`media_pack*.zip\` archives for zero-copy auto-discovery on desktop/mobile directory sources.

### Previewing Your Changes in JYX3
1. Save all edited files directly to this MOD folder.
2. Ask the user to click **「从磁盘重载」** in the JYX3 MOD Editor top toolbar.
3. JYX3 automatically re-reads all JSON/TypeScript/assets, runs full schema + cross-reference validation (surfacing any exact error path in the editor header), and lets the user preview in 3D or playtest immediately.

## 9. Current Project Index (Live Snapshot)

> For exact NPC/chest/portal/trigger world coordinates, battle grids, and asset metadata, inspect \`ai/ai-context.json\`.

### Scenes (${ctx.scenes.length})
| ID | Name | Theme | 3D GLB | NPCs | Chests | Portals | Triggers | Props |
| :--- | :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: |
${sceneRows}

- **Characters (${ctx.characters.length})**: ${charSample}${ctx.characters.length > 40 ? ' ...' : ''}
- **Skills (${ctx.skills.length})**: ${skillSample}${ctx.skills.length > 40 ? ' ...' : ''}
- **Items (${ctx.items.length})**: ${itemSample || '(none)'}${ctx.items.length > 40 ? ' ...' : ''}
- **Battles (${ctx.battles.length})**: ${battleSample || '(none)'}${ctx.battles.length > 30 ? ' ...' : ''}
- **Shops (${ctx.shops.length})**: ${shopSample || '(none)'}${ctx.shops.length > 20 ? ' ...' : ''}
- **EventGraphs (${ctx.events.length})**: ${eventSample || '(none)'}${ctx.events.length > 40 ? ' ...' : ''}
- **TypeScript Scripts (${ctx.scriptKeys.length})**: ${scriptSample || '(none)'}${ctx.scriptKeys.length > 40 ? ' ...' : ''}
- **Local Assets (${ctx.assets.length})**: ${ctx.assets.length > 0 ? `${ctx.assets.slice(0, 30).map((a) => `\`${a.path}\`(${a.name})`).join(', ')}${ctx.assets.length > 30 ? ' ...' : ''}` : '(none)'}
`;
}
