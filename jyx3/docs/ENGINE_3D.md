# JYX3 Modular 3D Engine (`jyx3/docs/ENGINE_3D.md`)

> **Level 2 Topic Guide** — Load when working on Three.js scene/battle/character rendering, shaders, terrain, water, NavMesh, weapon mounting, VFX, camera, or 3D editor gizmos (`src/engine/`).

## 1. Facade & Module Breakdown (`src/engine/`)

`WuxiaEngine` (`src/engine/WuxiaEngine.ts`, also re-exported as `SceneRenderer` via `src/engine/SceneRenderer.ts`) orchestrates all rendering subsystems across three engine modes (`explore` | `battle` | `editor`):

| Subsystem | Files | Responsibility |
| :--- | :--- | :--- |
| **Core & Caching** | `core/EngineCore.ts`, `core/AssetCache.ts`, `core/glbNodeIndex.ts`, `core/PostProcessingPipeline.ts`, `core/types.ts` | `WebGLRenderer`, `PerspectiveCamera`, PMREM IBL, **1920×1080 max render buffer cap** (`capPixelRatioToMaxResolution`) + adaptive **Dynamic Resolution Scaling (DRS)** (`0.76..1.0`); cached `GLTFLoader` (with `MeshoptDecoder`), `FBXLoader`, `OBJLoader`, `TGALoader`, `CubeTextureLoader` + active MOD asset URL resolver; Unity node-path indexer (`#node=<encodedPath>`); a single scene target with optional multisampled depth, quarter-width bloom and a combined colour-grade / contact-shadow pass. |
| **Scene Pipeline** | `pipeline/NativeSceneComposer.ts`, `pipeline/NativeMaterialSystem.ts`, `pipeline/NativeTerrainSystem.ts`, `pipeline/NativeWaterSystem.ts`, `pipeline/EnvironmentRig.ts`, `pipeline/WuxiaPrefabs.ts` | Loads real Unity-exported `.glb` + `.meta.json` or procedural theme scenes (`village`, `bamboo`, `manor`, `world`, `altar`, `snow`, `night_inn`); static batching; applies 15 `Jyx2ShaderKind` material profiles (`lightbeam`, `mktoon`, `additive`, `ghost`, `grass`, `leaf`, `billboard`, `water`, `character`, `bigmap_items`, `bigmap`, `scenesuf`, `static`, `terrain`, `standard`); 8-layer GPU terrain splatting + real-time editable terrain height/paint overlay + seamless terrain skirt; animated water + horizon ocean; lighting/skybox/fog (`EnvironmentRig`); procedural meshes (`WuxiaPrefabs`: characters, props, chests, beds, portals, steles, spawn/trigger markers). |
| **Characters & Nav** | `character/CharacterController.ts`, `character/CharacterAnimator.ts`, `character/Jyx2MotionBank.ts`, `character/StoryMotion.ts`, `character/NavMeshPathfinder.ts`, `character/WeaponMountManager.ts` | Player movement, camera-relative input, walkable surface raycast snapping (`isWalkableSurfaceMesh` excluding foliage/water/proxies/outlines), world-map boat transitions; GLB/FBX skeletal animation playback + contact shadows + hit-flash uniforms; NavMesh triangle/area pathing (`NAV_AREA_NORMAL`, `NAV_AREA_WATER`, `NAV_AREA_SECRET`) with dynamic obstacle carving (`VacatedNavOpening`); bone-mounted JYX2 FBX weapons (`weapon-catalog.json` + Unity Euler→glTF quaternion alignment + root transform stripping). |
| **Tactical Battle** | `battle/BattleStageRenderer.ts`, `battle/BattleMotion.ts`, `battle/BladeTrail.ts`, `battle/Jyx2VfxPlayer.ts`, `battle/MartialArtsVfxEngine.ts` | Renders dedicated battle arena GLB or scene battle grid, `block_{blue,red,green}` tile overlays, unit rigs/weapons, timed hit reactions & ghost-shadow trails; authentic 3D particle/flipbook/mesh VFX (`vfx-catalog.json`) with procedural `MartialArtsVfxEngine` fallback. |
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
   - Always run `pnpm test` (`src/engine/__tests__/*.test.ts`) after modifying camera, DRS, billboards, bridge surface snapping, ghost/lighting, highlight isolation, NavMesh, NPC idle animations, static batching, triggers, or weapon mounts.

## 4. 俯视场景的画质设置

在「游戏设置 → 画面与声音」切换四档。配置见 `src/engine/core/graphicsQuality.ts`，设备建议只在首次选择时生效。偏好存在 `jyx3_graphics_quality`，独立于存档。探索和战斗共用设置，切档时保留当前地图、相机和动作进度。

| 档位 | 3D 画布上限 | 阳光阴影边长 | 各向异性上限 | 接触阴影采样 | 局部点光源 | 粒子比例 |
| --- | --- | --- | --- | --- | --- | --- |
| 流畅 | 1280×720 | 关闭 | 1 | 0 | 2 | 25% |
| 均衡 | 1600×900 | 1024 | 4 | 0 | 4 | 50% |
| 高清 | 1920×1080 | 2048 | 8 | 6 | 6 | 75% |
| 极致 | 1920×1080 | 4096 | 16 | 12 | 10 | 100% |

- 画布上限还受设备像素比、显卡最大纹理尺寸和动态分辨率影响。UI 独立绘制。高清、极致在支持的设备上使用至多 4 倍 MSAA 与半浮点辉光，颜色和深度格式必须同时支持所选采样数。
- 角色沿用原本的 Lambert 卡通材质及导出的 `steps`、`toonEffect`、描边色与线宽。人物勾线在四档画质和交互高亮结束后都保留。只保留基于底色的原始 0.14 边缘提亮，不叠加彩色轮廓光、环境反射或镜面高光。模型自带的 AO 贴图只影响间接漫反射。
- `CharacterInk` 在模型静止姿态的局部坐标上给原先空白的眼窝和嘴角补少量底色笔触。运行时按需绘制一张 512² 的共用图集，五官随骨骼运动，仍由角色原色阶着色。只对 `inkProfiles` 里标记的原版蒙皮生效，材质名、顶点数和三个位置样本必须同时匹配。面具、特殊造型和未知 MOD 都沿用原贴图。极饱和的蓝、红、绿布料向靛青、朱砂、青绿轻调。
- `CharacterOcclusion` 在首次载入匹配的身体网格时从 24 个方向估算局部遮蔽，写入每个顶点 3 字节的颜色。衣领、腰带和袖口受影响，眼睛附近减弱。已有 AO 图或顶点色的模型保留其原有数据。以上处理不增加模型绘制次数，也不用为每个角色分发额外贴图。
- `PaintedSurfaces` 和 `GroundDetail` 在运行时分别生成全局复用的 256² 笔触、512² 草叶与砂石纹理。细节按世界坐标采样。地形图层只绑定实际使用的通道，保留底色贴图的原始平铺比例，混合权重图用两个采样尺度柔化边缘。以 `Tex_Ground_15` 为底的草场按第一层权重分布草纹和短草，出口留出通路，编辑器笔刷按不透明度接管草地权重。
- `RockFooting` 只对 `UnderRock_1` 和 `UnderRock_2` 的贴地部分按离地高度渐隐，去掉这两种薄土层的勾线和投影，保留接收阴影、深度写入和原网格。每处地形共用一张单通道半浮点高度图，战场平移、编辑器塑形和撤销时同步更新。无有效高度格网时沿用原材质。
- `TerrainGrid` 为海岸、岩脚和边界提供高度。`Shoreline`、`TerrainBorder`、`CaveCutaway` 和 `LandscapeDetails` 只参与显示。它们不得进入寻路、交互拾取和地表吸附。
- `protectActorView` 以相机至主角或当前回合角色为视线，仅对前景像素做渐隐。低处缩小范围，避免桌椅缺角。原始阴影几何保持完整。编辑器、地板和人物无需此处理。
- `ModelBuilder` 按可动部件合并顶点色模型。内置人物、房屋、树木及家具复用有限种默认几何体，自定义染色几何体由场景释放。角色与宝箱上分别保留独立的关节及箱盖转轴。灯笼、篝火与地图灯光共用局部灯光预算。
- 场景切换时使用 `disposeObjectSubtree` 释放实例、骨骼纹理、独占几何体和材质。复用原贴图的材质替换要在替换前登记贴图所有者，最后一个场景实例退出后再释放。

## 5. JYX2 动作与演出

- 离线采样和校验见 [资源管线](ASSET_PIPELINE.md#jyx2-motion)。`Jyx2MotionBank` 只在需要时解码当前模型和片段。自定义模型保留自己的骨骼动画，动作包不可用时可退回 GLB 内置片段。
- 探索播放玩家预制体上的 `_Idle`、`_Move`，疾跑沿用 JYX3 的 1.42 倍速。大地图静止七秒可播放额外待机。战斗中的模型子节点恢复原预制体比例和朝向，格位与脚下标记保持原尺寸。战斗初始姿势来自本次出场角色的第一门武功，选择新武功时按模组 ID 和武功 ID 一起切换姿势与武器。没有独立移动片段时使用原全局移动动作。
- `CharacterMotion` 从当前权重混合到目标姿势，移动切换时保留步相。`BattleMotion` 只把视觉偏移加在子节点上，每格常速 0.15 秒，加速时长乘 0.55。`animationDelay` 控制出手时点，`behitDelay` 控制受击时点，两者独立。武器拖尾跟随实际挂点。
- `StoryMotion` 在场景混合器更新后，按演员子树应用片段，避免多个同名骨架互相驱动。演出支持并发角色、根变换、速度、等待与终止。持久姿势用可选的 `sceneRoleAnimations` 按场景保存。剧情镜头、UI、特效仍由 JYX3 驱动。
