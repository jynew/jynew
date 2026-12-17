# JYX3 Modular 3D Engine (`jyx3/docs/ENGINE_3D.md`)

> **Level 2 Topic Guide** — Load when working on Three.js scene/battle/character rendering, shaders, terrain, water, NavMesh, weapon mounting, VFX, camera, or 3D editor gizmos (`src/engine/`).

## 1. Facade & Module Breakdown (`src/engine/`)

`WuxiaEngine` (`src/engine/WuxiaEngine.ts`, also re-exported as `SceneRenderer` via `src/engine/SceneRenderer.ts`) orchestrates all rendering subsystems across three engine modes (`explore` | `battle` | `editor`):

| Subsystem | Files | Responsibility |
| :--- | :--- | :--- |
| **Core & Caching** | `core/EngineCore.ts`, `core/AssetCache.ts`, `core/glbNodeIndex.ts`, `core/PostProcessingPipeline.ts`, `core/types.ts` | `WebGLRenderer`, `PerspectiveCamera`, PMREM IBL, **1920×1080 max render buffer cap** (`capPixelRatioToMaxResolution`) + adaptive **Dynamic Resolution Scaling (DRS)** (`0.76..1.0`); cached `GLTFLoader` (with `MeshoptDecoder`), `FBXLoader`, `OBJLoader`, `TGALoader`, `CubeTextureLoader` + active MOD asset URL resolver; Unity node-path indexer (`#node=<encodedPath>`); `EffectComposer` with `RenderPass` + `UnrealBloomPass` + `WuxiaColorGradeShader` + `OutputPass`. |
| **Scene Pipeline** | `pipeline/NativeSceneComposer.ts`, `pipeline/NativeMaterialSystem.ts`, `pipeline/NativeTerrainSystem.ts`, `pipeline/NativeWaterSystem.ts`, `pipeline/EnvironmentRig.ts`, `pipeline/WuxiaPrefabs.ts` | Loads real Unity-exported `.glb` + `.meta.json` or procedural theme scenes (`village`, `bamboo`, `manor`, `world`, `altar`, `snow`, `night_inn`); static batching; applies 15 `Jyx2ShaderKind` material profiles (`lightbeam`, `mktoon`, `additive`, `ghost`, `grass`, `leaf`, `billboard`, `water`, `character`, `bigmap_items`, `bigmap`, `scenesuf`, `static`, `terrain`, `standard`); 8-layer GPU terrain splatting + real-time editable terrain height/paint overlay + seamless terrain skirt; animated water + horizon ocean; lighting/skybox/fog (`EnvironmentRig`); procedural meshes (`WuxiaPrefabs`: characters, props, chests, beds, portals, steles, spawn/trigger markers). |
| **Characters & Nav** | `character/CharacterController.ts`, `character/CharacterAnimator.ts`, `character/NavMeshPathfinder.ts`, `character/WeaponMountManager.ts` | Player movement, camera-relative input, walkable surface raycast snapping (`isWalkableSurfaceMesh` excluding foliage/water/proxies/outlines), world-map boat transitions; GLB/FBX skeletal animation playback + contact shadows + hit-flash uniforms; NavMesh triangle/area pathing (`NAV_AREA_NORMAL`, `NAV_AREA_WATER`, `NAV_AREA_SECRET`) with dynamic obstacle carving (`VacatedNavOpening`); bone-mounted JYX2 FBX weapons (`weapon-catalog.json` + Unity Euler→glTF quaternion alignment + root transform stripping). |
| **Tactical Battle** | `battle/BattleStageRenderer.ts`, `battle/Jyx2VfxPlayer.ts`, `battle/MartialArtsVfxEngine.ts` | Renders dedicated battle arena GLB or scene battle grid, `block_{blue,red,green}` tile overlays, unit rigs/weapons, timed hit reactions & ghost-shadow trails; authentic 3D particle/flipbook/mesh VFX (`vfx-catalog.json`) with procedural `MartialArtsVfxEngine` fallback. |
| **Camera** | `camera/CameraRig.ts` | Explore follow camera (matching JYX2 `meta.camera` offset/FOV), world-map camera, battle tactical orbit/focus camera, free editor orbit/WASD camera. |
| **3D Editor Tools** | `editor/SceneEditorController.ts`, `editor/AssetThumbnailRenderer.ts` | `TransformControls` gizmo (translate/rotate/scale), marquee multi-select, placement ghost preview, walkable cell brush, terrain sculpt/paint brush, battle grid tile brush; offscreen thumbnail generator for asset libraries. |

---

## 2. Coordinate System & Unity-to-Three.js Conventions

- **World Space**: Right-handed Y-up, `1 unit = 1 meter` (`+X` East, `+Y` Up, `+Z` South).
- **Yaw (`rotY`)**: Radians (`0` → `+Z`, `+π/2` → `+X`, `π` → `-Z`, `-π/2` → `-X`).
- **Unity Conversion** (matching `tools/unity-exporter/Jyx3GltfSceneExporter.cs` and `src/core/battle/jyx2WeaponTypes.ts`):
  - Position: `ToGltfPos(x, y, z) = (-x, y, z)`
  - Rotation: `ToGltfRot(UnityEulerYXZ)` → `(q.x, -q.y, -q.z, q.w)` via `unityEulerToGltfQuat(rxDeg, ryDeg, rzDeg)`.
- **Baked Scene Node Overrides (`sceneNodeOverrides`)**:
  - Real GLB scenes support moving, rotating, scaling, or hiding baked meshes by Unity hierarchy path without altering `.glb` binaries.
  - Moving or hiding an obstacle automatically vacates its old NavMesh footprint and injects a dynamic obstacle at the new transform when `walkableArea.autoUpdateFromObstacles` is enabled.
- **Sub-Node Prefabs**:
  - Any node inside a scene `.glb` can be instantiated as a standalone prop via `<sceneGltfUrl>#node=<URL-encoded nodePath>`, resolved through `glbNodeIndex.ts` and `AssetCache.ts`.

---

## 3. Critical 3D Engine Invariants

1. **Three.js `0.174+` `TransformControls`**:
   - Never call `scene.add(transformControls)` directly — always attach `transformControls.getHelper()` (see `SceneEditorController.ts`).
2. **React 19 StrictMode Safe Lifecycle**:
   - `GamePlayView` / `SceneEditorPanel` mount → unmount → remount in dev mode. `WuxiaEngine.dispose()` MUST cancel `requestAnimationFrame`, remove all DOM/pointer/keyboard/resize listeners, dispose `PostProcessingPipeline`, `TransformControls`, geometries/materials/textures (`disposeObjectSubtree`), `WebGLRenderer`, and remove the `<canvas>` node.
3. **Zero Flicker / No Placeholder Frames on Transitions**:
   - Use `loadSeq` / `entitySyncSeq` guards to discard stale async loads and await `waitForPendingTextures` + `waitAnimationFrames` before revealing newly loaded scenes or battle stages.
4. **Per-Mesh Highlight & Outline Isolation**:
   - Interactive chest/object outlines must stay isolated per mesh (`userData.isJyx2Outline`) and excluded from raycast picking, placement ghosts, and walkable surface snapping (`isWalkableSurfaceMesh`).
5. **Weapon FBX Loading**:
   - `WeaponMountManager.ts` uses a dedicated `FBXLoader` whose `LoadingManager` stubs out broken embedded FBX texture paths with a 1×1 transparent GIF so authentic exported textures from `/assets/jyx2-3d/weapons/textures/` apply cleanly with zero 404s; `normalizeWeaponFbxRoot` strips the single-child FBX root transform to align with Unity `BattleRole.DOMountWeapon`.
6. **Engine Unit Tests**:
   - Always run `pnpm test` (`src/engine/__tests__/*.test.ts`, 11 suites) after modifying camera, DRS, billboards, bridge surface snapping, ghost/lighting, highlight isolation, NavMesh, NPC idle animations, static batching, triggers, or weapon mounts.
