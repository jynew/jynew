# JYX3 Modular 3D Engine (`jyx3/docs/ENGINE_3D.md`)

> **Level 2 Topic Guide** — Load when working on Three.js scene/battle/character rendering, shaders, terrain, water, NavMesh, weapon mounting, VFX, camera, or 3D editor gizmos (`src/engine/`).

## 1. Facade & Module Breakdown (`src/engine/`)

`WuxiaEngine` (`src/engine/WuxiaEngine.ts`, also re-exported as `SceneRenderer` via `src/engine/SceneRenderer.ts`) orchestrates all rendering subsystems across three engine modes (`explore` | `battle` | `editor`):

| Subsystem | Files | Responsibility |
| :--- | :--- | :--- |
| **Core & Caching** | `core/EngineCore.ts`, `core/AssetCache.ts`, `core/glbNodeIndex.ts`, `core/PostProcessingPipeline.ts`, `core/types.ts` | `WebGLRenderer`, `PerspectiveCamera`, PMREM IBL, **1920×1080 max render buffer cap** (`capPixelRatioToMaxResolution`) + adaptive **Dynamic Resolution Scaling (DRS)** (device-specific limits); cached `GLTFLoader` (with `MeshoptDecoder`), `FBXLoader`, `OBJLoader`, `TGALoader`, `CubeTextureLoader` + active MOD asset URL resolver; Unity node-path indexer (`#node=<encodedPath>`); a single scene target with optional multisampled depth, reduced-resolution AO and sunlight, dual-scale bloom and a combined colour-grade / contact-shadow pass. |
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
  - Character body colliders: every 0.2 s while exploring, `WuxiaEngine.refreshCharacterColliders` gives each visible character (parent of a skinned mesh in the scene GLB, or a scene NPC with its own model) a 0.25 m capsule via `NavMeshPathfinder.setCharacterObstacles` (JYX2 NPC NavMeshObstacles are not exported). Off during story input blocks, on the world map, for `collidable: false` (scene NPC or `sceneNodeOverrides`), and for a character standing on the player.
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
4. **No Per-Frame React Re-renders of the Game View**:
   - In battle the renderer emits screen labels (unit flags) every frame. They go to `createScreenLabelFeed()` + `ScreenLabelsLayer` (`src/ui/game/ScreenLabelsLayer.tsx`), which skips unchanged frames and re-renders only the label layer. Never route per-frame data through `GamePlayView` state: it subscribes to the whole store and runs MOD HUD hooks on render (`ui.getMainHudExtra` is skipped during battles).
5. **Per-Mesh Highlight & Outline Isolation**:
   - Interactive chest/object outlines must stay isolated per mesh (`userData.isJyx2Outline`) and excluded from raycast picking, placement ghosts, and walkable surface snapping (`isWalkableSurfaceMesh`).
6. **Weapon FBX Loading**:
   - `WeaponMountManager.ts` uses a dedicated `FBXLoader` whose `LoadingManager` stubs out broken embedded FBX texture paths with a 1×1 transparent GIF so authentic exported textures from `/assets/jyx2-3d/weapons/textures/` apply cleanly with zero 404s; `normalizeWeaponFbxRoot` strips the single-child FBX root transform to align with Unity `BattleRole.DOMountWeapon`.
7. **Engine Unit Tests**:
   - Always run `pnpm test` (`src/engine/__tests__/*.test.ts`) after modifying camera, DRS, billboards, bridge surface snapping, ghost/lighting, highlight isolation, NavMesh, NPC idle animations, static batching, triggers, or weapon mounts.

## 4. 俯视场景的画质设置

在「游戏设置 → 画面与声音」选择自动档或手动固定四档之一。手动偏好存在 `jyx3_graphics_quality`，独立于存档。没有手动偏好时，游戏按设备类型、逻辑核心数与浏览器报告的内存选择起始档。移动端最高以均衡起步，逻辑核心不超过 4、报告内存不超过 4 GB 或两项都未知时从流畅起步。桌面端若不超过 2 核或 2 GB，或同时不超过 4 核和 4 GB，也从流畅起步。WebGL 最大纹理边长不超过 4096 时自动选流畅。识别到基础款 AMD Radeon(TM) Graphics 或 Intel HD / UHD Graphics 时，自动档上限为均衡。识别到 SwiftShader 等纯软件渲染器时，自动流畅档进一步将 3D 画布上限设为 640×360，界面分辨率独立。探索和战斗共用设置，切档时保留地图、相机和动作进度。

`src/engine/core/graphicsQuality.ts` 的 `AdaptiveQuality` 给动态分辨率预留调整时间。自动档预热 1.8 秒后按 1.5 秒窗口测量，连续两个窗口各有至少 35% 帧超过 21 ms（移动端通常为 28 ms，3D 边长降到初始值的 84% 或更低时为 20 ms）时降一级，降档后预热 2.5 秒。忽略加载、后台、暂停和至少 1 秒的停顿。介于 250 ms 和 1 秒之间的慢帧以 250 ms 计入时间窗口，避免一次卡顿占满整个窗口。自动降档只在当前会话生效，手动选档后停用。重新点选自动档可按设备重新评估。编辑器继续使用单独的预览画质。

| 档位 | 3D 画布上限 | 阳光阴影边长 | 各向异性上限 | AO / 接触阴影采样 | 光束步数 | 局部点光源 | 环境粒子比例 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 流畅 | 1280×720 | 关闭 | 1 | 0 / 0 | 0 | 2 | 25% |
| 均衡 | 1600×900 | 1024 | 4 | 8 / 0 | 0 | 4 | 50% |
| 高清 | 1920×1080 | 2048 | 8 | 12 / 6 | 10 | 6 | 75% |
| 极致 | 1920×1080 | 4096 | 16 | 20 / 12 | 18 | 10 | 100% |

- 移动端的自动档在普通刷新模式下优先保留 84% 的渲染边长。最近 30 帧平均低于 36 FPS 时仍可逐级降至 60%，恢复到 45 FPS 以上一段时间后优先回升至 84%。手动画质、高刷新模式和纯软件渲染不受此保护影响。
- 画布上限还受设备像素比、显卡最大纹理尺寸和动态分辨率影响。UI 独立绘制。高清、极致在支持的设备上使用至多 4 倍 MSAA 与半浮点辉光，颜色和深度格式必须同时支持所选采样数。
- `EnvironmentRig` 从场景主题、导入灯光和地貌推断默认值。探索、战场和编辑器共用 [场景参数](MOD_SCHEMA.md#场景光照与后处理)。切图和复用战场模型都要替换整份覆盖值。仅调整参数时无需重建天空、点光源或模型。
- `AmbientPass` 在均衡档以 1/3 边长、高清和极致以 1/2 边长计算屏幕空间 AO。光束和云影共享太阳投影与地表笔触噪声。合成时按深度加权，兼顾人物勾线和枝叶的细边。高清与极致档的泛光分别采集 1/4 和 1/8 边长的亮部，强度为零时跳过两次绘制。
- `AtmosphereParticles` 复用同一个缓冲区，由 GPU 围绕玩家或相机焦点绘制粒子。客栈地板范围内抑制室外飘雪和萤火。`Lanterns` 从静态合批前的桌面和壁灯位置生成灯具，重复光源合并，靠近焦点的灯优先照明。
- 角色沿用原本的 Lambert 卡通材质及导出的 `steps`、`toonEffect`、描边色与线宽。人物勾线在四档画质和交互高亮结束后都保留。只保留基于底色的原始 0.14 边缘提亮，不叠加彩色轮廓光、环境反射或镜面高光。模型自带的 AO 贴图只影响间接漫反射。
- `CharacterInk` 在模型静止姿态的局部坐标上给原先空白的眼窝和嘴角补少量底色笔触。运行时按需绘制一张 512² 的共用图集，五官随骨骼运动，仍由角色原色阶着色。只对 `inkProfiles` 里标记的原版蒙皮生效，材质名、顶点数和三个位置样本必须同时匹配。面具、特殊造型和未知 MOD 都沿用原贴图。极饱和的蓝、红、绿布料向靛青、朱砂、青绿轻调。
- `CharacterOcclusion` 在首次载入匹配的身体网格时从 24 个方向估算局部遮蔽，写入每个顶点 3 字节的颜色。衣领、腰带和袖口受影响，眼睛附近减弱。已有 AO 图或顶点色的模型保留其原有数据。以上处理不增加模型绘制次数，也不用为每个角色分发额外贴图。
- `PaintedSurfaces` 和 `GroundDetail` 在运行时分别生成全局复用的 256² 笔触、512² 草叶与砂石纹理。细节按世界坐标采样。地形图层只绑定实际使用的通道，保留底色贴图的原始平铺比例，混合权重图用两个采样尺度柔化边缘。以 `Tex_Ground_15` 为底的草场按第一层权重分布草纹和短草，出口留出通路，编辑器笔刷按不透明度接管草地权重。
- `RockFooting` 只对 `UnderRock_1` 和 `UnderRock_2` 的贴地部分按离地高度渐隐，去掉这两种薄土层的勾线和投影，保留接收阴影、深度写入和原网格。每处地形共用一张单通道半浮点高度图，战场平移、编辑器塑形和撤销时同步更新。无有效高度格网时沿用原材质。
- `TerrainGrid` 为海岸、岩脚和边界提供高度。`Shoreline`、`TerrainBorder`、`CaveCutaway` 和 `LandscapeDetails` 只参与显示。它们不得进入寻路、交互拾取和地表吸附。
- `protectActorView` 以相机至主角或当前回合角色为视线，仅对前景像素做渐隐。低处缩小范围，避免桌椅缺角。原始阴影几何保持完整。编辑器、地板和人物无需此处理。
- `ModelBuilder` 按可动部件合并顶点色模型。内置人物、房屋、树木及家具复用有限种默认几何体，自定义染色几何体由场景释放。角色与宝箱上分别保留独立的关节及箱盖转轴。灯笼、篝火与地图灯光共用局部灯光预算。
- 场景切换时使用 `disposeObjectSubtree` 释放实例、骨骼纹理、独占几何体和材质。复用原贴图的材质替换要在替换前登记贴图所有者，最后一个场景实例退出后再释放。

### 使用 Sculta 制作小型模型

[Sculta](https://github.com/wrong-nebula/sculta) 用于开发阶段建模。可以单独编辑 [腰扣](../scripts/sculta/clasp.sculta)、[花扣](../scripts/sculta/flower.sculta)、[玉佩](../scripts/sculta/jade.sculta) 和 [纸灯](../scripts/sculta/lantern.sculta)。在 `jyx3/` 执行 `node scripts/sculta/export.mjs` 可生成四个独立的 GLB 并更新游戏网格。脚本通过 pnpm 调用固定版本的 `sculta-3d@0.4.7`，首次使用需要联网。原始 GLB 留在 `.cache/sculta/` 便于预览，游戏只使用 [jadeMeshes.ts](../src/engine/pipeline/jadeMeshes.ts) 中以毫米存储的顶点、索引和线性色。请同时提交模型源文件和生成文件。玩家、普通构建和测试均无需安装 Sculta。

- 在 MOD 场景编辑器选择「资产 → 导入外部 3D 模型」，导入 `.cache/sculta/lantern.glb` 后即可选择「放中心」或「画笔放置」。作为普通道具导入时只包含模型和底色，内置客栈的灯光和灯晕由场景渲染器生成。
- Sculta 源模型使用毫米和 Z 向上，导出的 GLB 使用米和 Y 向上。部件名的首段对应挂件种类，后一段对应配色。相同材质内的位置按毫米焊接。保留穿孔和体积，修改后用 `pnpm exec vitest run src/engine/__tests__/costume.test.ts` 检查几何拓扑和蒙皮。
- `Costume.ts` 记录 21 套服装的腰带、侧挂和衣缘位置。仅对匹配 `inkProfiles` 的原版模型使用标定值。挂饰复用最近衣料顶点的骨骼和权重，随身体及其描边一起绘制。布纹和衣缘使用绑定姿态的局部坐标，动作播放时保持在衣料上。
- 桌灯使用同一套模型数据。每间客栈合并所有灯体，再统一绘制灯晕。

### 探索、大地图与战场渲染

- 所有档位加载场景清单指定的同一份模型与原始贴图。切档会更新采样、阴影、粒子、描边和合成设置，无须重新进入地图。自动降档时保留已上传纹理的过滤状态，避免卡顿。新载入的贴图按当前档位初始化。
- 标准场景与战场从场景文件路径识别原版材质。带有 `JYX_SCENE_PALETTE` 的着色器先合并贴图和材质底色，再判断金叶、绿叶及建筑色调。自定义材质和单独导入的模型保持各自的调色设置。
- 高清和极致在场景不透明材质上复用原有颜色采样，使用相邻 Mipmap 的亮度差加强细节，保留原始透明度、颜色比例及洞窟遮罩。均衡及以上在已有合成通道内平滑边缘。流畅档跳过这两项处理。俯视镜头根据可见地面收紧阴影范围并对齐阴影像素，地平线或过宽视角保留原覆盖范围。镜头、太阳方向、光强及美术内容均由原场景控制。
- 普通网格与实例网格混用同一标准不透明材质时，保留两份着色器状态，共用贴图和着色参数，避免在每一帧中反复切换实例化标志。标准实例组也共享独立的深度材质。已有的定制阴影、裁剪和镂空表面保留各自的深度通道。
- 静态合批按空间区块、材质、几何、渲染层和顺序分组。带子节点的静态父网格只屏蔽自身绘制，保留其他子节点。克隆预制体时恢复原有图层。对于没有顶点位移的静态实例组，用包围盒复查球形包围体与镜头边缘的相交情况。只在本次颜色通道跳过整组不可见实例，绘制后恢复数量，保留投影和拾取。交互节点、绑定动画的节点、蒙皮、形变、阴影专用及透明网格不参与此项合批。编辑器继续保留可编辑层级。
- `prepareTerrainCulling` 在高度场、边界与天气表面生成完成后启用。规则网格每 8×8 个单元连续存放，使用实际顶点计算可见范围，视锥跨区时才更新绘制索引。按可见区大小向后写入原有缓冲区，末尾放不下时从头写入，避开仍在绘制的区间。桌面集成 Radeon 在 D3D11 下会在镜头静止后出现索引更新停顿，因此对这类设备的规则网格保留静态索引，只调整首尾可见区之间的绘制范围。额外覆盖的部分由 GPU 裁剪。落脚和拾取使用完整曲面，维护原始三角形编号。共享几何、地形编辑、受保护节点、带自定义回调的表面以及已有世界地形分区不重复处理。离场前解除天气系统对高度图及地表材质的引用。
- 探索和战场在加载遮罩内按可见节点预热实际离屏渲染通道。自动档额外编译可能用到的低档着色器，期间不改画布尺寸，不为每个档位重建渲染目标。离场前检查并行编译，仅等待仍在链接中的程序。战斗特效的 FBX 提供网格和形变数据，材质与贴图来自特效清单，不请求 FBX 内无效的本地贴图引用。加载器明确不支持的 FBX 版本复用原有平面回退，下载失败仍可重试。
- 从战斗返回已缓存的地图时，`CameraRig.resumeExplore` 恢复探索视野和裁剪距离，`configureSceneLighting` 重新绑定地图灯光、天气和地形。保留进入战斗前的观察方向与缩放。
- 探索中的 `playerPos` 继续按原精度更新。罗盘按整数坐标刷新，场景切换和复位时从当前状态读取落点。使用 `ui.getMainHudExtra` 或 `ui.getLoadingScreen` 的 MOD 仍能取得包含实时坐标的完整运行状态。

### 地图加载、返回与内存控制

- 进入游戏前，标题界面预载游戏视图模块。确定初始地图后，`GamePlayView` 在创建 WebGL 上下文前启动标准场景 GLB、元数据与公共动作库的请求。探索与战场并行加载场景及地表混合材质，探索场景组装期间不重复绘制未完成的世界。当前地图、玩家、导航与实际渲染通道就绪后才解除输入锁。标准遮罩随后用 140 ms 退场。默认标题图保留入场动画，退场时只淡出，避免首次显示 3D 场景时缩放整张背景。地图名保留淡出和位移，关闭过渡中的逐帧模糊。触屏摇杆的四段圆弧使用裁剪路径，避免首次绘制锥形渐变蒙版带来的停顿。
- 完整加载模式会预读标准出生地图和已解锁的传送目标。开局检查通过并进入取名界面时即请求 GLB、元数据和动作库。浏览标题、编辑器试玩和跳过角色创建时不启动这项预读。传送点需停留 180 ms，且满足旗标与进入条件。带变体的目的地、非标准路径、离线、省流量、蜂窝、2G 与 3G 连接均跳过预读。
- 桌面端的地图保留预算至少为 160 MiB 时，取名 180 ms 后可在未挂载的画布上准备开局，取消时释放，确认时复用同一 WebGL 上下文。探索中最多提前组装一个独立场景，按目标出生点分批上传视野内纹理，最多 16 兆像素。支持并行编译时预热场景、阴影和主角着色器。玩家进入时接管正在进行的任务，切换目标、进入战斗或更改画质时取消旧任务。预备场景不注册活动预制体来源，也不触发剧情。移动端与较低预算的桌面仅预读压缩资源，内存至多 2 GB 或软件渲染时只预读场景主文件与元数据。
- 已准备好的普通切图先保留上张地图的画面并锁住输入。等待超过 100 ms 后再留两帧给正在提交的绘制，仍未完成则显示标准遮罩。开局、读档、战场、自定义背景和加载页钩子沿用完整遮罩。所有路径都要等待实际场景绘制和贴图就绪。已绘制过的缓存场景在新相机下重新绘制，至少等待一帧。
- `SharedSceneResources` 仅复用由内容哈希命名的标准网格和图像，各材质单独设置纹理采样与色彩空间。网格、压缩 WebP、已解码图像分别使用最近最少使用缓存。移动端预算依次为 6、8、4 MiB，桌面为 24、16、32 MiB。损坏的数据会清出缓存，后续请求可以重试。角色和道具 GLTF 在贴图重试仍失败时允许本次使用临时模型，下次请求重新加载。
- `SceneReturnCache` 在同一预算中保留最近的标准探索场景，预算至少为 160 MiB 时最多三张，其余最多一张。编辑器、带地形编辑或自定义水面与植被层的场景不参加。场景定义引用、资源版本和画质都要匹配。离场时检查层级并还原局部变换、可见性、图层、合批状态与动画。返回时按当前存档重建碰撞、交互、船、特效和人物状态，重新应用门和宝箱的开关状态。
- 保留预算包含节点、顶点与索引、解码像素和已上传的 GPU 纹理。移动端流畅档、内存未知或至多 4 GB 时为 48 MiB，其余移动端为 160 MiB。桌面流畅档或至多 4 GB 为 96 MiB，均衡 192 MiB，高清与极致 384 MiB。至多 2 GB 或使用软件渲染时不保留场景。超限时优先分离未上传、可恢复的独占纹理，仍超限则释放场景。纹理恢复失败会走普通加载流程。缺图回退的地图不保留。当前场景、组装中的临时数据、共享缓存与浏览器开销另计。
- 大地图地形解码与 GLB 解析并行。大型地形优先在 Web Worker 中解码，受限环境在主线程用同一算法处理。预读时分段建立导航拓扑，地图地名进入相机视野时再绘制文字纹理。
- `SceneSurfaceCache` 只保留最近四张标准地图的 CPU 高度和遮挡数组，每次建立独立 GPU 纹理。大地图单独保留一份静态导航数据，动态障碍每次重新应用。验证时分别测量从进图请求到输入锁解除和到遮罩完全移除的时间，另测首次进入、相邻往返与跨地图返回。反复切图应检查碰撞、可见性、已开启宝箱、纹理完整性和 GPU 资源计数。

## 5. JYX2 动作与演出

- 离线采样和校验见 [资源管线](ASSET_PIPELINE.md#jyx2-motion)。`Jyx2MotionBank` 只在需要时解码当前模型和片段。自定义模型保留自己的骨骼动画，动作包不可用时可退回 GLB 内置片段。
- 探索播放玩家预制体上的 `_Idle`、`_Move`，疾跑沿用 JYX3 的 1.42 倍速。大地图静止七秒可播放额外待机。战斗中的模型子节点恢复原预制体比例和朝向，格位与脚下标记保持原尺寸。战斗初始姿势来自本次出场角色的第一门武功，选择新武功时按模组 ID 和武功 ID 一起切换姿势与武器。没有独立移动片段时使用原全局移动动作。
- `CharacterMotion` 从当前权重混合到目标姿势，移动切换时保留步相。`BattleMotion` 只把视觉偏移加在子节点上，每格常速 0.15 秒，加速时长乘 0.55。`animationDelay` 控制出手时点，`behitDelay` 控制受击时点，两者独立。武器拖尾跟随实际挂点。
- `StoryMotion` 在场景混合器更新后，按演员子树应用片段，避免多个同名骨架互相驱动。演出支持并发角色、根变换、速度、等待与终止。持久姿势用可选的 `sceneRoleAnimations` 按场景保存。剧情镜头、UI、特效仍由 JYX3 驱动。

## 6. 内置大地图地形与洞口

- Vite 启动和构建时，`scripts/worldTerrain.ts` 为选中的原版和示例地图读取归档高度场，在 GLB 旁生成可选的 `1000_daditu.terrain-v1.bin`。地形按误差细分，入口附近保留更细的台地。旧资源包缺失该文件时，`WorldTerrain.ts` 从 GLB 和建筑底面恢复地基。
- 游戏中只对可识别的原始大地图启用。编辑器和已有地形编辑的场景继续使用原网格。道路沿用原版道路图的透明度或示例地图的沙土通道，在地表混合。
- `tileWorldTerrain` 只更新视锥内的绘制索引，拾取和脚底检测使用完整的三角面。不要用上一帧的绘制范围限制寻路目标。检查角色遮挡时先排除批处理后隐藏的源模型。
- `WorldCave.ts` 取出洞口附近的三角面，保留外沿，向内塑造洞壁和洞底。唐诗、闯王等位于两道山脊之间的入口用 `rearSlopes` 指定后坡落点。生成法线和拾取范围前，局部降低挡住视线的前山山脊。其他入口沿视线选取距离入口最近的山面。
- `WorldLandmarks.ts` 把洞口命中点映射到原入口位置。原有导航网格、场景入口条件与存档坐标保持不变。双山脊遮挡、接缝、拾取和旧资源包回退测试见 `worldTerrain.test.ts`。
