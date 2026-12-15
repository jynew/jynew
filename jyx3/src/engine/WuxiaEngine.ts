import * as THREE from 'three';
import type { BattleState, GridCoord } from '../core/battle/battleEngine';
import type { SceneDef } from '../core/schema/modSchema';
import { BattleStageRenderer } from './battle/BattleStageRenderer';
import { CameraRig } from './camera/CameraRig';
import { loadNativeCharacter } from './character/CharacterAnimator';
import { CharacterController } from './character/CharacterController';
import { NavMeshPathfinder } from './character/NavMeshPathfinder';
import {
  disposeObjectSubtree,
  waitAnimationFrames,
  waitForPendingTextures,
} from './core/AssetCache';
import { EngineCore } from './core/EngineCore';
import { PostProcessingPipeline } from './core/PostProcessingPipeline';
import type {
  AnimatedCharacterHandle,
  BattleGridOverlayState,
  BattleVfxRequest,
  CharacterCatalogEntry,
  EditorEntityKind,
  EngineMode,
  GraphicsQuality,
  SceneAtmosphereOverrides,
  ScreenLabelItem,
  SelectedEditorTarget,
  ViewportMode,
  WuxiaEngineCallbacks,
} from './core/types';
import { SceneEditorController } from './editor/SceneEditorController';
import { EnvironmentRig } from './pipeline/EnvironmentRig';
import {
  createOutlineMaterial,
  updateSceneTexturesAnisotropy,
} from './pipeline/NativeMaterialSystem';
import {
  buildScenePropObject,
  composeNativeScene,
  type ComposedSceneHandle,
} from './pipeline/NativeSceneComposer';
import {
  createBedMesh,
  createCharacterRig,
  createChestMesh,
  createPortalMesh,
  createPropMesh,
  createSteleMesh,
  createTriggerMarkerMesh,
} from './pipeline/WuxiaPrefabs';

/**
 * Modular Three.js Native Wuxia Engine orchestrator.
 * Replaces the monolithic legacy SceneRenderer with focused systems:
 * EngineCore, PostProcessingPipeline, EnvironmentRig, NativeSceneComposer,
 * CharacterController + NavMeshPathfinder, CameraRig, BattleStageRenderer, SceneEditorController.
 */
export class WuxiaEngine {
  private readonly core: EngineCore;
  private readonly post: PostProcessingPipeline;
  private readonly env: EnvironmentRig;
  private readonly cameraRig: CameraRig;
  private readonly player: CharacterController;
  private readonly battleStage: BattleStageRenderer;
  private readonly editor: SceneEditorController;
  private readonly callbacks: WuxiaEngineCallbacks;

  private readonly worldGroup = new THREE.Group();
  private composedScene: ComposedSceneHandle | null = null;
  private currentSceneDef: SceneDef | null = null;
  private loadSeq = 0;
  private mode: EngineMode = 'explore';
  private rafId: number | null = null;
  private disposed = false;

  private characterCatalog = new Map<string, CharacterCatalogEntry>();
  private entityObjects = new Map<string, { kind: EditorEntityKind; id: string; obj: THREE.Object3D }>();
  private entityTargetPaths = new Map<string, string[]>();
  private pickableEntities: THREE.Object3D[] = [];
  private interactProxyRings: THREE.Mesh[] = [];
  private chestLids = new Map<string, THREE.Object3D>();
  private portalsList: Array<{ id: string; obj: THREE.Object3D }> = [];
  private bigMapLabelSprites: Array<{
    portalId: string;
    isHome: boolean;
    label: string;
    sprite: THREE.Sprite;
    tex: THREE.CanvasTexture;
    mat: THREE.SpriteMaterial;
  }> = [];
  private lastEmittedLabelCount = -1;
  private npcHandles: AnimatedCharacterHandle[] = [];

  private openedChests = new Set<string>();
  private hiddenEntities = new Set<string>();
  private triggeredOnce = new Set<string>();
  private insideTriggerIds = new Set<string>();
  private eventOverrides: Record<
    string,
    { interactiveEventId?: string; useItemEventId?: string; enterEventId?: string; visible?: boolean }
  > = {};
  private inputBlocked = false;
  private playerName = '小虾米';

  private highlightedKey: string | null = null;
  private highlightedRestore: Array<() => void> = [];
  private highlightedOutlineTargets: Array<{ mat: THREE.MeshBasicMaterial; baseNdc: number }> = [];

  private activeCutscene: {
    lookAround?: { baseRotY: number; timer: number };
    dollAnim?: {
      node: THREE.Object3D;
      kind: 'jump' | 'wave';
      baseY: number;
      baseRotZ: number;
      timer: number;
      duration: number;
    };
  } = {};
  private rotateKeys = new Set<string>();

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private isLmbDown = false;
  private isRmbDown = false;
  private activeRmbPointerId: number | null = null;
  private lmbDownTime = 0;
  private rmbDownTime = 0;
  private lmbDragDistance = 0;
  private rmbDragDistance = 0;
  private lastHoldWalkTime = 0;
  private lastPointerPos = { x: 0, y: 0 };
  private hoverCooldown = 0;
  private nearCooldown = 0;
  private labelCooldown = 0;

  constructor(
    container: HTMLElement,
    callbacks: WuxiaEngineCallbacks = {},
    initialQuality: GraphicsQuality = 'extreme'
  ) {
    this.callbacks = callbacks;
    this.core = new EngineCore(container, initialQuality);
    this.post = new PostProcessingPipeline(this.core, initialQuality);
    this.env = new EnvironmentRig(this.core, this.post);
    this.cameraRig = new CameraRig(this.core.camera, this.core.renderer.domElement);

    this.worldGroup.name = 'NativeExploreWorld';
    this.core.scene.add(this.worldGroup);

    this.player = new CharacterController(this.worldGroup);
    this.battleStage = new BattleStageRenderer(this.cameraRig);
    this.battleStage.setQuality(initialQuality);
    this.core.scene.add(this.battleStage.battleGroup);

    this.editor = new SceneEditorController(
      this.core.scene,
      this.cameraRig,
      this.core.renderer.domElement,
      callbacks
    );

    this.bindInputEvents();
    this.startLoop();
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.core.setQuality(quality);
    this.post.setQuality(quality);
    this.battleStage.setQuality(quality);
    const shadowRes =
      quality === 'extreme'
        ? 4096
        : quality === 'high'
          ? 2048
          : quality === 'medium'
            ? 1024
            : 512;
    this.env.setShadowQuality(shadowRes, quality !== 'low');
    updateSceneTexturesAnisotropy(this.worldGroup, this.core.getMaxAnisotropy());
  }

  public setViewportMode(mode: ViewportMode): void {
    this.cameraRig.setViewportMode(mode, this.player.pos, this.player.rotY);
  }

  public setAtmosphereOverrides(overrides: SceneAtmosphereOverrides): void {
    const c = this.currentSceneDef?.isWorldMap
      ? new THREE.Vector3(-240, 0, 240)
      : this.player.pos.clone();
    this.env.setOverrides(overrides, c);
  }

  public setCharacterCatalog(chars: CharacterCatalogEntry[]): void {
    this.characterCatalog.clear();
    for (const c of chars) this.characterCatalog.set(c.id, c);
  }

  public setMode(mode: EngineMode): void {
    this.mode = mode;
    const isEditor = mode === 'editor';
    const isBattle = mode === 'battle';
    this.worldGroup.visible = !isBattle;
    this.battleStage.setVisible(isBattle);
    this.player.setVisible(mode === 'explore');
    this.editor.setMode(isEditor);

    for (const entry of this.entityObjects.values()) {
      if (entry.kind === 'trigger') entry.obj.visible = isEditor;
    }
    for (const ring of this.interactProxyRings) {
      ring.visible = isEditor;
    }
    for (const lbl of this.bigMapLabelSprites) {
      lbl.sprite.visible = mode === 'explore';
    }
    this.applyVisibilityFlags();
  }

  public setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.releasePointerState();
      this.player.stopMovement(true);
    } else {
      this.nearCooldown = 0.2;
    }
  }

  public setPlayerFacing(dir: number): void {
    // 1:1 Jyx2_PlayerMovement.SetRotation: Unity {-90, 0, 180, 90} -> Three.js RH {+pi/2, 0, pi, -pi/2}
    const angles = [Math.PI / 2, 0, Math.PI, -Math.PI / 2];
    const targetRot = angles[((dir % 4) + 4) % 4] ?? 0;
    this.player.setFacingImmediate(targetRot);
  }

  public playCutsceneTimeline(name: string, tagRole?: string, speed = 1): void {
    const tlSpeed = Math.max(0.5, Math.min(4, speed || 1));

    // Handle targeted scene prop/NPC timelines (e.g., Doll_1 jump/wave) independently without canceling player animations
    if (tagRole && tagRole !== 'PLAYER' && this.composedScene) {
      if (this.activeCutscene.dollAnim) {
        this.activeCutscene.dollAnim.node.position.y = this.activeCutscene.dollAnim.baseY;
        this.activeCutscene.dollAnim.node.rotation.z = this.activeCutscene.dollAnim.baseRotZ;
        this.activeCutscene.dollAnim = undefined;
      }
      const clean = tagRole.replace(/^Level\//, '');
      const node =
        this.composedScene.nodeByPath.get(tagRole) ??
        this.composedScene.nodeByPath.get(`Level/${clean}`);
      if (node) {
        this.activeCutscene.dollAnim = {
          node,
          kind: name.includes('打招呼') ? 'wave' : 'jump',
          baseY: node.position.y,
          baseRotZ: node.rotation.z,
          timer: 0,
          duration: name.includes('打招呼') ? 2.4 : 1.5,
        };
      }
      if (name.includes('软体娃娃')) {
        return;
      }
    }

    this.activeCutscene.lookAround = undefined;

    if (name.includes('醒来')) {
      this.player.playCutsceneSequence([
        {
          clip: 'laying',
          loopOnce: true,
          clampWhenFinished: true,
          timeScale: Math.min(1.5, Math.max(0.85, tlSpeed * 0.4)),
          fadeDuration: 0.01,
        },
      ]);
    } else if (name.includes('站起') || name.includes('苏醒')) {
      this.player.playCutsceneSequence([
        {
          clip: 'stand_up',
          loopOnce: true,
          timeScale: Math.min(1.6, Math.max(1.25, tlSpeed * 0.45)),
          maxDuration: 3.1,
          fadeDuration: 0.2,
          clampWhenFinished: true,
        },
        {
          clip: 'look_around_idle',
          loopOnce: false,
          timeScale: 1.0,
          fadeDuration: 0.35,
        },
      ]);
    } else if (name.includes('迷惑')) {
      this.player.playCutsceneSequence([
        {
          clip: 'maze_look',
          loopOnce: false,
          timeScale: Math.min(1.8, Math.max(1.2, tlSpeed * 0.5)),
          fadeDuration: 0.22,
        },
      ]);
    } else if (name.includes('四处观察') || name.includes('Around')) {
      this.player.playCutsceneSequence([
        {
          clip: 'look_around',
          loopOnce: false,
          timeScale: Math.min(1.6, Math.max(1.1, tlSpeed * 0.45)),
          fadeDuration: 0.22,
        },
      ]);
    } else if (name.includes('转身')) {
      const doll =
        this.composedScene?.nodeByPath.get('Level/Bake/Static/Others/Doll_1') ??
        this.composedScene?.nodeByPath.get('Bake/Static/Others/Doll_1');
      const dollWorldPos = doll ? new THREE.Vector3() : null;
      if (doll && dollWorldPos) {
        doll.getWorldPosition(dollWorldPos);
      }
      this.player.playCutsceneSequence([
        {
          clip: 'turn_around',
          loopOnce: true,
          timeScale: 1.15,
          maxDuration: 1.05,
          fadeDuration: 0.14,
          clampWhenFinished: true,
        },
        {
          clip: 'idle',
          loopOnce: false,
          fadeDuration: 0.02,
          onEnter: () => {
            if (dollWorldPos) {
              this.player.lookAtPoint(dollWorldPos, false);
            } else {
              this.player.setFacingImmediate(Math.PI / 2);
            }
          },
        },
      ]);
    } else if (name.includes('晕倒') || name.includes('自戕') || name.includes('悲酥清风')) {
      this.player.playCutsceneSequence([
        {
          clip: 'faint',
          loopOnce: true,
          clampWhenFinished: true,
          fadeDuration: 0.16,
        },
      ]);
    } else if (name.includes('喝酒')) {
      this.player.playCutsceneSequence([
        { clip: 'drink', loopOnce: true },
        { clip: 'idle', loopOnce: false },
      ]);
    } else if (name.includes('挖坟')) {
      this.player.playCutsceneSequence([{ clip: 'search', loopOnce: false }]);
    } else if (name.includes('拔金蛇剑')) {
      this.player.playCutsceneSequence([
        { clip: 'pull_sword', loopOnce: true },
        { clip: 'idle', loopOnce: false },
      ]);
    } else if (name.includes('演练')) {
      this.player.playCutsceneSequence([
        { clip: 'sword_attack', loopOnce: true },
        { clip: 'idle', loopOnce: false },
      ]);
    } else if (name.includes('降龙十八掌') || name.includes('鳄鱼')) {
      this.player.playCutsceneSequence([
        { clip: 'attack', loopOnce: true },
        { clip: 'idle', loopOnce: false },
      ]);
    } else {
      this.player.playCutsceneAnim('bigmap_idle1');
    }
  }

  public stopCutsceneTimeline(_name?: string): void {
    if (this.activeCutscene.dollAnim) {
      this.activeCutscene.dollAnim.node.position.y = this.activeCutscene.dollAnim.baseY;
      this.activeCutscene.dollAnim.node.rotation.z = this.activeCutscene.dollAnim.baseRotZ;
    }
    this.activeCutscene = {};
    this.player.clearCutsceneAnim();
  }

  public movePlayerToNamedNode(targetName: string): void {
    if (!targetName || !this.composedScene) return;
    const spawn = this.composedScene.meta?.spawns.find(
      (s) => s.name === targetName || s.name.includes(targetName)
    );
    if (spawn) {
      this.player.setPosition({ x: spawn.x, y: spawn.y, z: spawn.z, rotY: spawn.rotY });
      return;
    }
    for (const [p, node] of this.composedScene.nodeByPath.entries()) {
      if (p.endsWith(`/${targetName}`) || p === targetName) {
        const wp = new THREE.Vector3();
        node.getWorldPosition(wp);
        this.player.setPosition({ x: wp.x, y: wp.y, z: wp.z });
        return;
      }
    }
  }

  public setPlayerName(name: string): void {
    const next = (name || '小虾米').trim() || '小虾米';
    if (this.playerName === next) return;
    this.playerName = next;
    for (const entry of this.bigMapLabelSprites) {
      if (!entry.isHome) continue;
      const nextTitle = `${this.playerName}居`;
      const rebuilt = this.buildBigMapLabelTexture(nextTitle);
      entry.mat.map = rebuilt;
      entry.mat.needsUpdate = true;
      entry.tex.dispose();
      entry.tex = rebuilt;
      entry.label = nextTitle;
    }
  }

  public setRuntimeFlags(opts: {
    openedChests: string[];
    hiddenEntities: string[];
    triggeredOnce: string[];
    eventOverrides?: Record<
      string,
      { interactiveEventId?: string; useItemEventId?: string; enterEventId?: string; visible?: boolean }
    >;
  }): void {
    this.openedChests = new Set(opts.openedChests);
    this.hiddenEntities = new Set(opts.hiddenEntities);
    this.triggeredOnce = new Set(opts.triggeredOnce);
    if (opts.eventOverrides) {
      this.eventOverrides = opts.eventOverrides;
    }
    this.applyVisibilityFlags();
  }

  private applyVisibilityFlags(): void {
    const isEditor = this.mode === 'editor';
    for (const [key, entry] of this.entityObjects.entries()) {
      if (entry.kind === 'npc') {
        const npcDef = this.currentSceneDef?.npcs.find((n) => n.id === entry.id);
        const ov =
          npcDef?.eventIndex !== undefined && this.currentSceneDef
            ? this.eventOverrides[`${this.currentSceneDef.id}:${npcDef.eventIndex}`]
            : undefined;
        const hidden =
          ov?.visible === false ||
          this.hiddenEntities.has(entry.id) ||
          (npcDef?.hiddenByDefault &&
            ov?.visible !== true &&
            !this.hiddenEntities.has(`show:${entry.id}`));
        entry.obj.visible = isEditor ? true : !hidden;
        const paths = this.entityTargetPaths.get(key);
        if (paths && this.composedScene) {
          for (const node of this.resolveTargetNodes(paths, entry.obj.position)) {
            node.visible = isEditor ? true : !hidden;
          }
        }
      } else if (entry.kind === 'chest') {
        const lid = this.chestLids.get(key);
        if (lid) {
          lid.rotation.x = this.openedChests.has(entry.id) ? -Math.PI * 0.45 : 0;
        }
      }
    }
  }

  public setPlayerPosition(pos: { x: number; y: number; z: number; rotY?: number }): void {
    this.player.setPosition(pos);
    if (this.mode === 'explore') {
      this.cameraRig.snapExplore(this.player.pos, this.player.rotY);
    }
  }

  public setVirtualInput(x: number, y: number): void {
    this.player.setVirtualInput(x, y);
  }

  public loadScene(
    sceneDef: SceneDef,
    protagonistStyle = 'hero',
    protagonistGltfUrl?: string
  ): void {
    const mySeq = ++this.loadSeq;
    const isSameScene = this.currentSceneDef?.id === sceneDef.id && Boolean(this.composedScene);
    const savedPos = isSameScene ? this.player.pos.clone() : null;
    const savedRot = isSameScene ? this.player.rotY : null;

    const hasRealGlb = Boolean(sceneDef.sceneGltfUrl);
    if (hasRealGlb) {
      this.callbacks.onSceneLoading?.(true, sceneDef.name);
    }

    this.clearWorld();
    this.currentSceneDef = sceneDef;

    if (!hasRealGlb) {
      this.env.applySceneAtmosphere(sceneDef.theme, {
        isWorldMap: sceneDef.isWorldMap,
        center: new THREE.Vector3(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z),
      });
    }

    const size = sceneDef.groundSize || 64;
    const gridHelper = new THREE.GridHelper(size, Math.floor(size / 2), 0x78716c, 0x44403c);
    gridHelper.position.y = (sceneDef.spawnPoint.y || 0) + 0.03;
    gridHelper.visible = this.mode === 'editor';
    this.worldGroup.add(gridHelper);
    this.editor.alignmentGrid = gridHelper;

    const playerReady = this.player.initPlayer(sceneDef, protagonistStyle, protagonistGltfUrl, {
      visible: this.mode === 'explore',
      isCancelled: () => this.disposed || this.loadSeq !== mySeq,
    });
    if (savedPos) {
      this.player.setPosition({
        x: savedPos.x,
        y: savedPos.y,
        z: savedPos.z,
        rotY: savedRot ?? 0,
      });
    }

    const entityPromises = this.populateSceneEntities(sceneDef, hasRealGlb, mySeq);

    void (async () => {
      try {
        const composed = await composeNativeScene(sceneDef, this.core.getQuality(), {
          isCancelled: () => this.disposed || this.loadSeq !== mySeq,
          maxAnisotropy: this.core.getMaxAnisotropy(),
        });
        if (!composed || this.disposed || this.loadSeq !== mySeq) return;
        this.composedScene = composed;
        this.worldGroup.add(composed.root);

        if (composed.meta) {
          this.env.applySceneAtmosphere(sceneDef.theme, {
            isWorldMap: sceneDef.isWorldMap,
            sceneMeta: composed.meta,
            center: sceneDef.isWorldMap
              ? new THREE.Vector3(-240, 0, 240)
              : this.player.pos.clone(),
          });
          if (typeof composed.meta.playerScale === 'number' && composed.meta.playerScale > 0.1) {
            this.player.scale = composed.meta.playerScale;
          }
          if (typeof composed.meta.playerSpeed === 'number' && composed.meta.playerSpeed > 0.5) {
            this.player.baseSpeed = sceneDef.isWorldMap
              ? Math.max(composed.meta.playerSpeed, 12.0)
              : composed.meta.playerSpeed;
          }
          if (composed.meta.navMesh) {
            this.player.setNavMesh(new NavMeshPathfinder(composed.meta.navMesh, 8));
          }
          if (this.mode === 'explore') {
            this.cameraRig.configureExplore({
              isWorldMap: sceneDef.isWorldMap,
              fov: composed.meta.camera?.fov,
              offset: composed.meta.camera?.offset,
              targetPos: this.player.pos,
              playerRotY: this.player.rotY,
            });
          }
        } else if (hasRealGlb) {
          this.env.applySceneAtmosphere(sceneDef.theme, {
            isWorldMap: sceneDef.isWorldMap,
            center: new THREE.Vector3(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z),
          });
        }

        // Only attach a subtle warm lantern point light on dark night/altar scenes
        if (sceneDef.theme === 'night_inn' || sceneDef.theme === 'altar') {
          const ppl = new THREE.PointLight(0xffc794, 1.35, 5.5, 1.5);
          this.worldGroup.add(ppl);
          this.player.attachPointLight(ppl);
        }

        this.player.setFloorTarget(composed.glbRoot ?? composed.terrainMesh);
        this.applyVisibilityFlags();

        if (hasRealGlb) {
          await Promise.race([
            Promise.allSettled([playerReady, ...entityPromises]),
            new Promise<void>((r) => setTimeout(r, 3500)),
          ]);
          if (this.disposed || this.loadSeq !== mySeq) return;
          await waitForPendingTextures(3500);
          if (this.disposed || this.loadSeq !== mySeq) return;
          if (this.mode === 'explore') {
            this.checkEnterTriggers(true);
          }
          await waitAnimationFrames(2);
        }
      } catch (err) {
        console.warn(`[WuxiaEngine] Scene compose failed for ${sceneDef.id}:`, err);
        if (hasRealGlb && !this.disposed && this.loadSeq === mySeq) {
          this.env.applySceneAtmosphere(sceneDef.theme, {
            isWorldMap: sceneDef.isWorldMap,
            center: new THREE.Vector3(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z),
          });
        }
      } finally {
        if (!this.disposed && this.loadSeq === mySeq) {
          this.callbacks.onSceneLoading?.(false);
        }
      }
    })();

    if (this.mode === 'editor') {
      this.cameraRig.configureEditor(
        new THREE.Vector3(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y + 1, sceneDef.spawnPoint.z)
      );
    } else {
      this.cameraRig.configureExplore({
        isWorldMap: sceneDef.isWorldMap,
        targetPos: this.player.pos,
        playerRotY: this.player.rotY,
      });
    }
    this.editor.rebuildBattleGrid(sceneDef);
  }

  private populateSceneEntities(sceneDef: SceneDef, hasRealGlb: boolean, seq: number): Promise<void>[] {
    const pending: Promise<void>[] = [];
    for (const prop of sceneDef.props) {
      const holder = new THREE.Group();
      holder.position.set(prop.position.x, prop.position.y, prop.position.z);
      holder.rotation.set(prop.rotation.x, prop.rotation.y, prop.rotation.z);
      holder.scale.set(prop.scale.x, prop.scale.y, prop.scale.z);
      if (prop.gltfUrl) {
        pending.push(
          buildScenePropObject(prop.kind, prop.colorTint, prop.gltfUrl)
            .then((obj) => {
              if (this.disposed || this.loadSeq !== seq) return;
              holder.clear();
              holder.add(obj);
            })
            .catch(() => {
              if (this.disposed || this.loadSeq !== seq) return;
              holder.add(createPropMesh(prop.kind, prop.colorTint));
            })
        );
      } else {
        holder.add(createPropMesh(prop.kind, prop.colorTint));
      }
      this.registerEntity('prop', prop.id, holder);
    }

    for (const npc of sceneDef.npcs) {
      const info = this.characterCatalog.get(npc.characterId);
      const isBakedInGlb = hasRealGlb && Boolean(npc.targetNodePaths?.length);
      let obj: THREE.Object3D;

      if (isBakedInGlb) {
        obj = this.createInteractProxyRing(0x38bdf8, Math.min(1.1, npc.interactRadius * 0.45));
        this.entityTargetPaths.set(`npc:${npc.id}`, npc.targetNodePaths ?? []);
      } else if (npc.entityKind === 'bed') {
        obj = createBedMesh();
      } else if (npc.entityKind === 'object') {
        obj = createSteleMesh();
      } else {
        obj = new THREE.Group();
        const url = info?.gltfUrl;
        if (url) {
          pending.push(
            loadNativeCharacter(url, 0x38bdf8)
              .then((handle) => {
                if (this.disposed || this.loadSeq !== seq) return;
                obj.clear();
                obj.add(handle.group);
                this.npcHandles.push(handle);
              })
              .catch(() => {})
          );
        } else {
          obj.add(createCharacterRig((info?.modelStyle as never) ?? 'hero', 0x38bdf8).group);
        }
      }
      obj.position.set(npc.position.x, npc.position.y, npc.position.z);
      obj.rotation.y = npc.rotY;
      this.registerEntity('npc', npc.id, obj);
    }

    for (const chest of sceneDef.chests) {
      let group: THREE.Object3D;
      if (hasRealGlb && chest.targetNodePaths?.length) {
        group = this.createInteractProxyRing(0xf59e0b, 0.85);
        this.entityTargetPaths.set(`chest:${chest.id}`, chest.targetNodePaths);
      } else {
        const created = createChestMesh(this.openedChests.has(chest.id));
        group = created.group;
        this.chestLids.set(`chest:${chest.id}`, created.lid);
      }
      group.position.set(chest.position.x, chest.position.y, chest.position.z);
      group.rotation.y = chest.rotY;
      this.registerEntity('chest', chest.id, group);
    }

    for (const portal of sceneDef.portals) {
      const mesh = hasRealGlb
        ? this.createInteractProxyRing(0x22d3ee, Math.min(1.3, portal.radius * 0.45))
        : createPortalMesh();
      mesh.position.set(portal.position.x, portal.position.y, portal.position.z);
      if (!hasRealGlb) this.portalsList.push({ id: portal.id, obj: mesh });
      this.registerEntity('portal', portal.id, mesh);

      if (sceneDef.isWorldMap) {
        const isHome = portal.targetSceneId === '70' || portal.label === '小虾米居';
        const title = isHome ? `${this.playerName}居` : portal.label;
        const created = this.createBigMapLabelSprite(title);
        created.sprite.position.set(portal.position.x, portal.position.y + 3.1, portal.position.z);
        created.sprite.visible = this.mode === 'explore';
        this.worldGroup.add(created.sprite);
        this.bigMapLabelSprites.push({
          portalId: portal.id,
          isHome,
          label: title,
          ...created,
        });
      }
    }

    for (const trig of sceneDef.triggers) {
      const mesh = createTriggerMarkerMesh(trig.radius);
      mesh.position.set(trig.position.x, trig.position.y, trig.position.z);
      mesh.visible = this.mode === 'editor';
      this.registerEntity('trigger', trig.id, mesh);
    }
    return pending;
  }

  private createInteractProxyRing(colorHex: number, radius: number): THREE.Group {
    const g = new THREE.Group();
    const collider = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.6, radius), Math.max(0.6, radius), 2.2, 10),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    collider.position.y = 1.1;
    collider.userData.isInteractProxy = true;
    g.add(collider);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.4, radius - 0.14), Math.max(0.55, radius), 24),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    ring.visible = this.mode === 'editor';
    ring.userData.isInteractProxy = true;
    this.interactProxyRings.push(ring);
    g.add(ring);
    return g;
  }

  private registerEntity(kind: EditorEntityKind, id: string, obj: THREE.Object3D): void {
    obj.userData = { ...obj.userData, entityKind: kind, entityId: id };
    obj.traverse((c) => {
      c.userData = { ...c.userData, entityKind: kind, entityId: id };
    });
    this.worldGroup.add(obj);
    this.entityObjects.set(`${kind}:${id}`, { kind, id, obj });
    this.pickableEntities.push(obj);
  }

  private buildBigMapLabelTexture(text: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.font = 'bold 52px "FZZY", "ZCOOL XiaoWei", "STKaiti", "KaiTi", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;

    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(10, 6, 4, 0.94)';
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2);

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#FFF6DE';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(8, this.core.getMaxAnisotropy());
    tex.needsUpdate = true;
    return tex;
  }

  private createBigMapLabelSprite(text: string): {
    sprite: THREE.Sprite;
    tex: THREE.CanvasTexture;
    mat: THREE.SpriteMaterial;
  } {
    const tex = this.buildBigMapLabelTexture(text);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      alphaTest: 0.02,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(6.2, 1.55, 1);
    sprite.renderOrder = 15;
    sprite.name = `BigMapLabel_${text}`;
    return { sprite, tex, mat };
  }

  private clearWorld(): void {
    this.stopCutsceneTimeline();
    this.clearTargetHighlight();
    this.editor.clearSelectionVisual();
    this.editor.alignmentGrid = null;
    this.player.attachPointLight(null);
    this.player.setFloorTarget(null);
    this.entityObjects.clear();
    this.entityTargetPaths.clear();
    this.pickableEntities = [];
    this.interactProxyRings = [];
    this.chestLids.clear();
    this.portalsList = [];
    for (const lbl of this.bigMapLabelSprites) {
      lbl.tex.dispose();
      lbl.mat.dispose();
    }
    this.bigMapLabelSprites = [];
    this.lastEmittedLabelCount = -1;
    this.insideTriggerIds.clear();
    this.npcHandles = [];

    if (this.composedScene) {
      this.composedScene.dispose();
      this.composedScene = null;
    }
    while (this.worldGroup.children.length > 0) {
      const c = this.worldGroup.children[0];
      this.worldGroup.remove(c);
      disposeObjectSubtree(c);
    }
  }

  // ===== BATTLE PASSTHROUGHS =====
  public setBattleSceneAssets(gltfUrl?: string, metaUrl?: string, battleId?: string): Promise<void> {
    return this.battleStage.setBattleSceneAssets(gltfUrl, metaUrl, {
      battleId,
      onLoading: this.callbacks.onSceneLoading,
      onConfigureLighting: (meta, center) => {
        if (meta) {
          this.env.applySceneAtmosphere(this.currentSceneDef?.theme ?? 'village', {
            sceneMeta: meta,
            center,
          });
          this.env.followFocusPoint(center);
        }
      },
    });
  }

  public setBattleSpeed(speed: 1 | 2): void {
    this.battleStage.setBattleSpeed(speed);
  }

  public recenterBattleCamera(): void {
    this.battleStage.recenterActiveUnit();
  }

  public focusBattleUnit(unitId: string): void {
    this.battleStage.focusUnitById(unitId);
  }

  public syncBattle(state: BattleState | null, overlay?: BattleGridOverlayState): void {
    this.battleStage.syncBattle(state, overlay, this.characterCatalog);
  }

  public updateBattleOverlay(overlay: BattleGridOverlayState): void {
    this.battleStage.updateOverlay(overlay);
  }

  public playSkillVfx(req: BattleVfxRequest | string, cells?: GridCoord[]): void {
    if (typeof req === 'string') {
      this.battleStage.playSkillVfx({ style: req, cells: cells ?? [] });
    } else {
      this.battleStage.playSkillVfx(req);
    }
  }

  public playBattleUnitPath(unitId: string, path: GridCoord[]): void {
    this.battleStage.setUnitMovePath(unitId, path);
  }

  public projectGridCell(coord: GridCoord): { x: number; y: number } | null {
    return this.battleStage.projectGridCell(
      coord,
      this.core.camera,
      this.core.container.clientWidth,
      this.core.container.clientHeight
    );
  }

  // ===== EDITOR PASSTHROUGHS =====
  public isEditorDragging(): boolean {
    return this.editor.isDragging();
  }

  public syncEditorEntities(sceneDef: SceneDef): void {
    this.currentSceneDef = sceneDef;
    this.editor.clearSelectionVisual();
    for (const entry of this.entityObjects.values()) {
      this.worldGroup.remove(entry.obj);
      disposeObjectSubtree(entry.obj);
    }
    this.entityObjects.clear();
    this.entityTargetPaths.clear();
    this.pickableEntities = [];
    this.interactProxyRings = [];
    this.chestLids.clear();
    this.portalsList = [];
    this.npcHandles = [];

    const hasRealGlb = Boolean(sceneDef.sceneGltfUrl);
    this.populateSceneEntities(sceneDef, hasRealGlb, this.loadSeq);
    this.applyVisibilityFlags();
  }

  public setGizmoMode(mode: 'translate' | 'rotate' | 'scale'): void {
    this.editor.setGizmoMode(mode);
  }

  public setGridSnap(enabled: boolean): void {
    this.editor.setGridSnap(enabled);
  }

  public focusSelection(): void {
    this.editor.focusSelection(this.entityObjects);
  }

  public setEditorSelection(target: SelectedEditorTarget | null): void {
    this.editor.setSelection(target, this.entityObjects, this.mode === 'editor');
  }

  public setEditorPaintActive(active: boolean): void {
    this.editor.setPaintActive(active, this.mode === 'editor');
  }

  public setEditorPlaceActive(active: boolean): void {
    this.editor.setPlaceActive(active);
  }

  public rebuildEditorGrid(): void {
    this.editor.rebuildBattleGrid(this.currentSceneDef);
  }

  public setSceneNodeVisibility(path: string, visible: boolean): void {
    const clean = path.replace(/^Level\//, '');
    const node =
      this.composedScene?.nodeByPath.get(path) ??
      this.composedScene?.nodeByPath.get(`Level/${clean}`);
    if (node) node.visible = visible;
  }

  // ===== INPUT & FRAME LOOP =====
  private bindInputEvents(): void {
    const dom = this.core.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private releasePointerState(): void {
    const dom = this.core.renderer.domElement;
    if (this.activeRmbPointerId !== null) {
      try {
        dom.releasePointerCapture?.(this.activeRmbPointerId);
      } catch {
        // Ignore if capture was already released
      }
      this.activeRmbPointerId = null;
    }
    this.isLmbDown = false;
    this.isRmbDown = false;
    dom.style.cursor = '';
  }

  private onPointerCancel = () => {
    this.releasePointerState();
  };

  private onWindowBlur = () => {
    this.releasePointerState();
    this.rotateKeys.clear();
    this.player.clearInputs();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (this.inputBlocked) return;
    const k = e.key.toLowerCase();
    this.player.onKeyChange(k, true);
    if (k === 'q' || k === 'e') {
      this.rotateKeys.add(k);
    }
    if (this.mode === 'editor') {
      if (k === 'f') this.focusSelection();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.player.onKeyChange(k, false);
    this.rotateKeys.delete(k);
  };

  private onWheel = (e: WheelEvent) => {
    if (this.inputBlocked) return;
    if (this.mode === 'explore' || this.mode === 'battle') {
      this.cameraRig.zoom(this.mode, e.deltaY);
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.mode === 'explore' || this.mode === 'battle') e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent) => {
    this.lastPointerPos = { x: e.clientX, y: e.clientY };
    if (this.inputBlocked) return;

    const dom = this.core.renderer.domElement;
    if (e.button === 2 && (this.mode === 'explore' || this.mode === 'battle')) {
      this.isRmbDown = true;
      this.rmbDragDistance = 0;
      this.rmbDownTime = performance.now();
      this.activeRmbPointerId = e.pointerId;
      if (e.target === dom) {
        try {
          dom.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore environments without pointer capture
        }
        if (this.mode === 'battle' || this.cameraRig.canRotateExplore()) {
          dom.style.cursor = 'grabbing';
        }
        if (this.mode === 'explore') {
          this.lastHoldWalkTime = 0;
          this.updatePointerNDC(e);
        }
      }
    } else if (
      e.button === 0 &&
      (this.mode === 'explore' || this.mode === 'editor' || this.mode === 'battle') &&
      e.target === dom
    ) {
      this.isLmbDown = true;
      this.lmbDragDistance = 0;
      this.lmbDownTime = performance.now();
      this.lastHoldWalkTime = 0;
      this.updatePointerNDC(e);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const dx = e.clientX - this.lastPointerPos.x;
    const dy = e.clientY - this.lastPointerPos.y;
    const stepDist = Math.hypot(dx, dy);
    if (this.isRmbDown) this.rmbDragDistance += stepDist;
    if (this.isLmbDown) this.lmbDragDistance += stepDist;
    this.lastPointerPos = { x: e.clientX, y: e.clientY };
    if (this.isLmbDown || this.isRmbDown) this.updatePointerNDC(e);

    if (this.inputBlocked) {
      this.releasePointerState();
      return;
    }

    if (this.mode === 'explore') {
      // BigMap NEVER rotates camera; regular scenes rotate immediately via RMB drag
      if (this.isRmbDown && this.cameraRig.canRotateExplore()) {
        this.cameraRig.orbitDrag('explore', dx, dy, true);
        if (this.cameraRig.isFollowMode()) {
          this.player.rotateFacingBy(-dx * 0.0065);
        }
      }
      return;
    }

    if (this.isRmbDown && this.mode === 'battle') {
      this.cameraRig.orbitDrag('battle', dx, dy, true);
      return;
    }

    if (this.mode === 'battle' && e.target === this.core.renderer.domElement) {
      const now = performance.now();
      if (now - this.hoverCooldown > 40) {
        this.hoverCooldown = now;
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        const hits = this.raycaster.intersectObjects(this.battleStage.getPickableTiles(), false);
        this.callbacks.onBattleCellHover?.(
          hits.length > 0 ? (hits[0].object.userData.battleCell as GridCoord) : null
        );
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const dom = this.core.renderer.domElement;

    if (e.button === 2) {
      const wasClick = this.isRmbDown && this.rmbDragDistance <= 6;
      const wasHoldWalk = performance.now() - this.rmbDownTime >= 240;
      if (this.activeRmbPointerId !== null) {
        try {
          dom.releasePointerCapture?.(this.activeRmbPointerId);
        } catch {
          // Ignore
        }
        this.activeRmbPointerId = null;
      }
      this.isRmbDown = false;
      dom.style.cursor = '';
      if (this.inputBlocked) return;
      if (this.mode === 'battle') {
        if (wasClick) this.callbacks.onBattleRightClick?.();
        return;
      }
      if (
        this.mode === 'explore' &&
        this.cameraRig.isWorldMapLocked() &&
        wasClick &&
        !wasHoldWalk &&
        e.target === dom
      ) {
        // BigMap only: RMB tap/walk moves on ground without rotating camera
        this.updatePointerNDC(e);
        const pt = this.raycastGroundUnderPointer();
        if (pt) this.player.navigateTo(pt, true);
      }
      return;
    }

    const lmbDrag = this.lmbDragDistance;
    const lmbDuration = performance.now() - this.lmbDownTime;
    const wasHoldWalk = lmbDuration >= 240;
    this.isLmbDown = false;

    if (this.inputBlocked) return;
    if (e.button !== 0) return;
    if (e.target !== dom) return;
    if (this.editor.isDragging()) return;

    this.updatePointerNDC(e);
    this.raycaster.setFromCamera(this.pointer, this.core.camera);

    if (this.mode === 'editor') {
      if (lmbDrag > 6) return;
      this.editor.handlePointerClick(
        this.raycaster,
        this.pickableEntities,
        this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh ?? null,
        this.groundPlane
      );
      return;
    }

    if (this.mode === 'battle') {
      if (lmbDrag > 6) return;
      const hits = this.raycaster.intersectObjects(this.battleStage.getPickableTiles(), false);
      if (hits.length > 0) {
        this.callbacks.onBattleCellClick?.(hits[0].object.userData.battleCell as GridCoord);
      }
      return;
    }

    if (wasHoldWalk || (lmbDrag > 10 && this.cameraRig.isFollowMode())) return;

    // Explore mode click: tap near interactable OR walk smoothly onto clicked point
    const visiblePickables = this.pickableEntities.filter((o) => o.visible);
    const entityHits = this.raycaster.intersectObjects(visiblePickables, true);
    if (entityHits.length > 0) {
      let cur: THREE.Object3D | null = entityHits[0].object;
      while (cur && !cur.userData?.entityKind) cur = cur.parent;
      if (cur?.userData?.entityKind && cur.userData.entityKind !== 'trigger') {
        const kind = cur.userData.entityKind as 'npc' | 'chest' | 'portal';
        const id = cur.userData.entityId as string;
        const canInteractEntity =
          kind !== 'npc' ||
          (() => {
            const npc = this.currentSceneDef?.npcs.find((n) => n.id === id);
            if (!npc || npc.eventIndex === undefined || !this.currentSceneDef) return true;
            const ov = this.eventOverrides[`${this.currentSceneDef.id}:${npc.eventIndex}`];
            const ev1 = ov?.interactiveEventId ?? npc.eventId;
            const ev2 = ov?.useItemEventId ?? npc.useItemEventId;
            return (
              (ev1 && ev1 !== '-1' && ev1 !== 'lua:-1') ||
              (ev2 && ev2 !== '-1' && ev2 !== 'lua:-1')
            );
          })();
        if (canInteractEntity && (kind === 'npc' || kind === 'chest' || kind === 'portal')) {
          const dist = Math.hypot(
            this.player.pos.x - cur.position.x,
            this.player.pos.z - cur.position.z
          );
          if (dist < 3.0) {
            this.player.stopMovement();
            this.player.lookAtPoint(cur.position);
            this.callbacks.onInteractClick?.({ kind, id });
          } else {
            const targetPos = cur.position.clone();
            this.player.navigateToWithCallback(
              targetPos,
              () => {
                this.player.lookAtPoint(targetPos);
                this.callbacks.onInteractClick?.({ kind, id });
              },
              1.95
            );
          }
          return;
        }
      }
    }

    const pt = this.raycastGroundUnderPointer();
    if (pt) this.player.navigateTo(pt, true);
  };

  private raycastGroundUnderPointer(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.pointer, this.core.camera);
    const floorTarget = this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh;
    if (floorTarget) {
      const hits = this.raycaster.intersectObject(floorTarget, true);
      for (const hit of hits) {
        const obj = hit.object as THREE.Mesh;
        if (obj.userData?.isJyx2Lightbeam) continue;
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (mat && mat.transparent && !mat.depthWrite) continue;
        return hit.point.clone();
      }
      if (hits.length > 0) return hits[0].point.clone();
    }
    const groundPt = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.groundPlane, groundPt) ? groundPt : null;
  }

  private updatePointerNDC(e: PointerEvent): void {
    const rect = this.core.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.core.clock.getDelta());
      const elapsed = this.core.clock.elapsedTime;

      this.env.update(dt, elapsed);
      for (const p of this.portalsList) {
        if (p.obj.children[0]) p.obj.children[0].rotation.z = elapsed * 0.9;
      }
      if (this.composedScene) {
        if (this.composedScene.sceneMixer && this.mode !== 'battle') {
          this.composedScene.sceneMixer.update(dt);
        }
        this.composedScene.waterSystem.update(
          elapsed,
          this.env.getSunDirection(),
          this.env.getSkyColor()
        );
        this.composedScene.matAnims.update(elapsed, this.env.getWindStrength());
      }
      for (const h of this.npcHandles) h.update(dt);

      if (this.mode === 'explore' && this.currentSceneDef) {
        // Keyboard Q/E smooth horizontal scene camera rotation (regular scenes only, never BigMap)
        if (!this.inputBlocked && this.cameraRig.canRotateExplore()) {
          if (this.rotateKeys.has('q')) {
            this.cameraRig.orbitDrag('explore', -280 * dt, 0, true);
          }
          if (this.rotateKeys.has('e')) {
            this.cameraRig.orbitDrag('explore', 280 * dt, 0, true);
          }
        }
        // Hold LMB (or RMB on locked BigMap) continuous walking toward cursor
        if (
          !this.inputBlocked &&
          (this.isLmbDown || (this.isRmbDown && this.cameraRig.isWorldMapLocked()))
        ) {
          const now = performance.now();
          const downAt = this.isLmbDown ? this.lmbDownTime : this.rmbDownTime;
          if (now - downAt > 120 && now - this.lastHoldWalkTime > 110) {
            this.lastHoldWalkTime = now;
            const pt = this.raycastGroundUnderPointer();
            if (pt) this.player.navigateTo(pt, false);
          }
        }
        const res = this.inputBlocked
          ? { moved: false }
          : this.player.update(dt, elapsed, this.currentSceneDef, this.cameraRig.yaw);
        if (this.inputBlocked) {
          if (this.activeCutscene.lookAround) {
            this.activeCutscene.lookAround.timer += dt;
            const sway = Math.sin(this.activeCutscene.lookAround.timer * 3.1) * 0.65;
            this.player.setTargetRotY(this.activeCutscene.lookAround.baseRotY + sway);
          }
          this.player.gltfHandleUpdateOnly(dt);
        }
        if (this.activeCutscene.dollAnim) {
          const d = this.activeCutscene.dollAnim;
          d.timer += dt;
          if (d.timer < d.duration) {
            if (d.kind === 'jump') {
              const hop = Math.abs(Math.sin(d.timer * Math.PI * 3.0)) * 0.32;
              d.node.position.y = d.baseY + hop;
            } else {
              d.node.position.y = d.baseY + Math.abs(Math.sin(d.timer * Math.PI * 2.0)) * 0.1;
              d.node.rotation.z = d.baseRotZ + Math.sin(d.timer * Math.PI * 4.5) * 0.16;
            }
          } else {
            d.node.position.y = d.baseY;
            d.node.rotation.z = d.baseRotZ;
            this.activeCutscene.dollAnim = undefined;
          }
        }
        this.cameraRig.updateExplore(dt, this.player.pos, this.player.rotY);
        this.env.followFocusPoint(this.player.pos);
        if (res.moved) {
          this.callbacks.onPlayerMove?.({
            x: this.player.pos.x,
            y: this.player.pos.y,
            z: this.player.pos.z,
            rotY: this.player.rotY,
          });
        }
        if (this.highlightedOutlineTargets.length > 0) {
          const wave = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
          for (const item of this.highlightedOutlineTargets) {
            const ndc = item.baseNdc * (0.9 + 0.2 * wave);
            item.mat.userData._targetOutlineNDC = ndc;
            const uNdc = item.mat.userData._uOutlineNDC as { value: number } | undefined;
            if (uNdc) uNdc.value = ndc;
            item.mat.color.setRGB(1.0, 0.12 + 0.14 * wave, 0.08 + 0.08 * wave);
          }
        }
        this.nearCooldown += dt;
        if (!this.inputBlocked && this.nearCooldown > 0.12) {
          this.nearCooldown = 0;
          this.checkProximity();
        }
      } else if (this.mode === 'battle') {
        if (!this.inputBlocked) {
          if (this.rotateKeys.has('q')) {
            this.cameraRig.orbitDrag('battle', -dt * 320, 0);
          }
          if (this.rotateKeys.has('e')) {
            this.cameraRig.orbitDrag('battle', dt * 320, 0);
          }
          const axes = this.player.getMoveAxes();
          if (Math.abs(axes.x) > 0.05 || Math.abs(axes.z) > 0.05) {
            this.cameraRig.panBattle(axes.x * dt * 16, axes.z * dt * 16);
          }
        }
        this.battleStage.update(dt, elapsed);
        this.cameraRig.updateBattle(dt);
      } else if (this.mode === 'editor') {
        this.cameraRig.orbitControls.update();
        this.editor.updateSelectionBox();
      }

      this.post.render();

      this.labelCooldown += dt;
      if (this.labelCooldown > 0.05) {
        this.labelCooldown = 0;
        this.emitScreenLabels();
      }
    };
    tick();
  }

  private resolveTargetNodes(paths: string[], refPos?: THREE.Vector3): THREE.Object3D[] {
    if (!this.composedScene || paths.length === 0) return [];
    const result: THREE.Object3D[] = [];
    const box = new THREE.Box3();
    const center = new THREE.Vector3();

    for (const p of paths) {
      const candidates =
        this.composedScene.findNodesByUnityPath?.(p) ??
        this.composedScene.nodesByPath?.get(p);
      if (!candidates || candidates.length === 0) {
        const single = this.composedScene.nodeByPath.get(p);
        if (single) result.push(single);
        continue;
      }
      if (candidates.length === 1 || !refPos) {
        if (candidates.length === 1) result.push(candidates[0]);
        else result.push(...candidates);
        continue;
      }

      let best = candidates[0];
      let bestDistSq = Infinity;
      for (const c of candidates) {
        c.updateWorldMatrix(true, true);
        box.setFromObject(c);
        if (!box.isEmpty()) {
          box.getCenter(center);
        } else {
          c.getWorldPosition(center);
        }
        const dx = center.x - refPos.x;
        const dz = center.z - refPos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          best = c;
        }
      }
      result.push(best);
    }
    return result;
  }

  private clearTargetHighlight(): void {
    for (const fn of this.highlightedRestore) fn();
    this.highlightedRestore = [];
    this.highlightedOutlineTargets = [];
    this.highlightedKey = null;
  }

  private applyTargetHighlight(key: string | null): void {
    if (this.highlightedKey === key) return;
    this.clearTargetHighlight();
    if (!key) return;
    this.highlightedKey = key;

    const ent = this.entityObjects.get(key);
    const paths = this.entityTargetPaths.get(key);
    const roots =
      paths && this.composedScene ? this.resolveTargetNodes(paths, ent?.obj.position) : [];
    if (ent && roots.length === 0) roots.push(ent.obj);

    const seenMeshes = new Set<THREE.Mesh>();
    for (const root of roots) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (
          !mesh.isMesh ||
          !mesh.visible ||
          mesh.userData?.isJyx2Outline ||
          mesh.userData?.isInteractProxy ||
          seenMeshes.has(mesh)
        ) {
          return;
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (!mats.some((m) => m && m.visible)) return;
        seenMeshes.add(mesh);

        const existingOutline = mesh.userData?._jyx2OutlineMesh as THREE.Mesh | undefined;
        if (existingOutline && existingOutline.material instanceof THREE.MeshBasicMaterial) {
          const outMat = existingOutline.material;
          const prevColor = outMat.color.clone();
          const prevTone = outMat.toneMapped;
          const prevVisible = existingOutline.visible;
          const prevNdc = Number(
            outMat.userData._targetOutlineNDC ?? outMat.userData._baseOutlineNDC ?? 0.002
          );
          const hlNdc = Math.max(prevNdc * 2.6, 0.0048);

          existingOutline.visible = true;
          outMat.color.setHex(0xff2418);
          outMat.toneMapped = false;
          outMat.userData._targetOutlineNDC = hlNdc;
          const uNdc = outMat.userData._uOutlineNDC as { value: number } | undefined;
          if (uNdc) uNdc.value = hlNdc;

          this.highlightedOutlineTargets.push({ mat: outMat, baseNdc: hlNdc });
          this.highlightedRestore.push(() => {
            existingOutline.visible = prevVisible;
            outMat.color.copy(prevColor);
            outMat.toneMapped = prevTone;
            outMat.userData._targetOutlineNDC = prevNdc;
            const uRestore = outMat.userData._uOutlineNDC as { value: number } | undefined;
            if (uRestore) uRestore.value = prevNdc;
          });
        } else if (mesh.parent && mesh.geometry) {
          const skinned = mesh as THREE.SkinnedMesh;
          const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
          const tmpMat = createOutlineMaterial('#ff2418', 0.0048);
          tmpMat.toneMapped = false;
          const tmpOut = isSkinned
            ? new THREE.SkinnedMesh(mesh.geometry, tmpMat)
            : new THREE.Mesh(mesh.geometry, tmpMat);
          if (isSkinned && tmpOut instanceof THREE.SkinnedMesh) {
            tmpOut.bind(skinned.skeleton, skinned.bindMatrix);
          }
          tmpOut.name = `${mesh.name}_HighlightOutline`;
          tmpOut.position.copy(mesh.position);
          tmpOut.rotation.copy(mesh.rotation);
          tmpOut.scale.copy(mesh.scale);
          tmpOut.castShadow = false;
          tmpOut.receiveShadow = false;
          tmpOut.userData = { isJyx2Outline: true, isTempHighlightOutline: true };
          mesh.parent.add(tmpOut);

          this.highlightedOutlineTargets.push({ mat: tmpMat, baseNdc: 0.0048 });
          this.highlightedRestore.push(() => {
            tmpOut.parent?.remove(tmpOut);
            tmpMat.dispose();
          });
        }
      });
    }
  }

  private checkProximity(): void {
    if (!this.currentSceneDef) return;
    const forward = this.player.getForwardDir();
    const isInConeOrClose = (tx: number, tz: number) => {
      const dx = tx - this.player.pos.x;
      const dz = tz - this.player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 1.45) return true;
      const dot = (dx * forward.x + dz * forward.z) / Math.max(0.001, dist);
      // 150-degree front cone (cos 75 deg ≈ 0.258) matching Jyx2Player.CanSee
      return dot >= 0.25;
    };

    let closest: {
      kind: 'npc' | 'chest' | 'portal';
      id: string;
      label: string;
      hasInteractive?: boolean;
      hasUseItem?: boolean;
      dist: number;
    } | null = null;

    for (const npc of this.currentSceneDef.npcs) {
      const entry = this.entityObjects.get(`npc:${npc.id}`);
      if (!entry || !entry.obj.visible) continue;

      const ov =
        npc.eventIndex !== undefined
          ? this.eventOverrides[`${this.currentSceneDef.id}:${npc.eventIndex}`]
          : undefined;
      const effInteractive = ov?.interactiveEventId ?? npc.eventId;
      const effUseItem = ov?.useItemEventId ?? npc.useItemEventId;
      const hasInteractive = Boolean(effInteractive && effInteractive !== '-1' && effInteractive !== 'lua:-1');
      const hasUseItem = Boolean(effUseItem && effUseItem !== '-1' && effUseItem !== 'lua:-1');
      // For imported jyx2 events, skip placeholder objects with no active events
      if (npc.eventIndex !== undefined && !hasInteractive && !hasUseItem) continue;

      const dist = Math.hypot(
        this.player.pos.x - entry.obj.position.x,
        this.player.pos.z - entry.obj.position.z
      );
      const maxRange = Math.max(2.3, Math.min(3.2, npc.interactRadius));
      if (dist <= maxRange && isInConeOrClose(entry.obj.position.x, entry.obj.position.z) && (!closest || dist < closest.dist)) {
        const ch = this.characterCatalog.get(npc.characterId);
        closest = {
          kind: 'npc',
          id: npc.id,
          label: `${npc.displayName ?? ch?.name ?? npc.characterId}`,
          hasInteractive,
          hasUseItem,
          dist,
        };
      }
    }

    for (const chest of this.currentSceneDef.chests) {
      if (this.openedChests.has(chest.id)) continue;
      const entry = this.entityObjects.get(`chest:${chest.id}`);
      if (!entry) continue;
      const dist = Math.hypot(
        this.player.pos.x - entry.obj.position.x,
        this.player.pos.z - entry.obj.position.z
      );
      if (dist <= 2.3 && isInConeOrClose(entry.obj.position.x, entry.obj.position.z) && (!closest || dist < closest.dist)) {
        closest = { kind: 'chest', id: chest.id, label: chest.name, hasInteractive: true, dist };
      }
    }

    for (const portal of this.currentSceneDef.portals) {
      const entry = this.entityObjects.get(`portal:${portal.id}`);
      if (!entry) continue;
      const dist = Math.hypot(
        this.player.pos.x - entry.obj.position.x,
        this.player.pos.z - entry.obj.position.z
      );
      if (dist <= portal.radius && (!closest || dist < closest.dist)) {
        closest = { kind: 'portal', id: portal.id, label: portal.label, hasInteractive: true, dist };
      }
    }

    this.applyTargetHighlight(
      closest && (closest.kind === 'npc' || closest.kind === 'chest')
        ? `${closest.kind}:${closest.id}`
        : null
    );

    this.callbacks.onNearInteractable?.(
      closest
        ? {
            kind: closest.kind,
            id: closest.id,
            label: closest.label,
            hasInteractive: closest.hasInteractive,
            hasUseItem: closest.hasUseItem,
          }
        : null
    );

    // Don't start GLB scene triggers until the 3D scene GLB finishes composing
    this.checkEnterTriggers(false);
  }

  private checkEnterTriggers(initialCheck: boolean): void {
    if (!this.currentSceneDef || this.inputBlocked) return;
    if (this.currentSceneDef.sceneGltfUrl && !this.composedScene) return;

    let firedOne = false;
    for (const trig of this.currentSceneDef.triggers) {
      if (!trig.autoTrigger) continue;
      if (trig.once && this.triggeredOnce.has(trig.id)) continue;

      if (trig.eventIndex !== undefined) {
        const ov = this.eventOverrides[`${this.currentSceneDef.id}:${trig.eventIndex}`];
        if (ov?.enterEventId === '-1') continue;
      }

      const dist = Math.hypot(
        this.player.pos.x - trig.position.x,
        this.player.pos.z - trig.position.z
      );
      if (dist <= trig.radius) {
        if (!firedOne && (!this.insideTriggerIds.has(trig.id) || initialCheck)) {
          this.insideTriggerIds.add(trig.id);
          if (trig.once) this.triggeredOnce.add(trig.id);
          this.callbacks.onTriggerEnter?.(trig.id);
          firedOne = true;
        }
      } else if (dist > trig.radius + 0.45) {
        this.insideTriggerIds.delete(trig.id);
      }
    }
  }

  private emitScreenLabels(): void {
    if (!this.callbacks.onScreenLabels || !this.currentSceneDef) return;
    const w = this.core.container.clientWidth;
    const h = this.core.container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const proj = (pos: THREE.Vector3) => {
      const v = pos.clone().project(this.core.camera);
      if (v.z < -1 || v.z > 1) return null;
      return { x: Math.round((v.x * 0.5 + 0.5) * w), y: Math.round((-v.y * 0.5 + 0.5) * h) };
    };

    let labels: ScreenLabelItem[] = [];
    if (this.mode === 'editor') {
      for (const npc of this.currentSceneDef.npcs) {
        const entry = this.entityObjects.get(`npc:${npc.id}`);
        if (!entry || !entry.obj.visible) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 2.25, 0)));
        if (!sc) continue;
        const ch = this.characterCatalog.get(npc.characterId);
        labels.push({
          id: `npc:${npc.id}`,
          x: sc.x,
          y: sc.y,
          title: npc.displayName ?? ch?.name ?? npc.characterId,
          kind: 'npc',
        });
      }
      for (const portal of this.currentSceneDef.portals) {
        const entry = this.entityObjects.get(`portal:${portal.id}`);
        if (!entry) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 1.9, 0)));
        if (!sc) continue;
        labels.push({
          id: `portal:${portal.id}`,
          x: sc.x,
          y: sc.y,
          title: portal.targetSceneId === '70' || portal.label === '小虾米居' ? `${this.playerName}居` : portal.label,
          kind: 'portal',
        });
      }
    } else if (this.mode === 'battle') {
      labels = this.battleStage.collectUnitLabels(proj);
    }

    if (labels.length === 0 && this.lastEmittedLabelCount === 0) return;
    this.lastEmittedLabelCount = labels.length;
    this.callbacks.onScreenLabels(labels);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);

    const dom = this.core.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    window.removeEventListener('blur', this.onWindowBlur);

    this.clearWorld();
    this.battleStage.syncBattle(null, undefined, this.characterCatalog);
    this.editor.dispose();
    this.cameraRig.dispose();
    this.env.dispose();
    this.post.dispose();
    this.core.dispose();
  }
}
