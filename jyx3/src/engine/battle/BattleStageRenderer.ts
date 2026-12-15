import * as THREE from 'three';
import {
  gridKey,
  gridToWorld,
  type BattleState,
  type GridCoord,
} from '../../core/battle/battleEngine';
import {
  disposeObjectSubtree,
  fetchSceneMeta,
  loadCachedTexture,
  loadSceneGlb,
} from '../core/AssetCache';
import type {
  AnimatedCharacterHandle,
  BattleGridOverlayState,
  BattleVfxRequest,
  CharacterCatalogEntry,
  GraphicsQuality,
  ScreenLabelItem,
} from '../core/types';
import { loadNativeCharacter } from '../character/CharacterAnimator';
import {
  applyNativeWuxiaMaterials,
  createMaterialAnimationContext,
} from '../pipeline/NativeMaterialSystem';
import { upgradeTerrainMaterial } from '../pipeline/NativeTerrainSystem';
import { createCharacterRig, type CharacterRig } from '../pipeline/WuxiaPrefabs';
import type { CameraRig } from '../camera/CameraRig';
import { MartialArtsVfxEngine } from './MartialArtsVfxEngine';

interface BattleUnitEntry {
  rig: CharacterRig;
  gltf?: AnimatedCharacterHandle;
  targetPos: THREE.Vector3;
  moveQueue: THREE.Vector3[];
  baseRotY: number;
  lungeTimer: number;
  team: 'player' | 'enemy';
  col: number;
  row: number;
  name: string;
  hpPct: number;
  mpPct: number;
  poison: number;
  active: boolean;
}

let cachedBlockTextures: {
  blue: THREE.Texture;
  red: THREE.Texture;
  green: THREE.Texture;
} | null = null;

function getBlockTextures() {
  if (!cachedBlockTextures) {
    cachedBlockTextures = {
      blue: loadCachedTexture('/assets/jyx2/ui/Jyx2UI/block_blue.png'),
      red: loadCachedTexture('/assets/jyx2/ui/Jyx2UI/block_red.png'),
      green: loadCachedTexture('/assets/jyx2/ui/Jyx2UI/block_green.png'),
    };
  }
  return cachedBlockTextures;
}

/**
 * 1:1 Jyx2 BattleBlock shader using real block_blue/red/green.png textures.
 * uState: 0 = hidden (raycast-pickable only), 1 = move (blue), 2 = castable (red),
 *         3 = affected AOE (green), 4 = hover highlight (gold-green).
 */
function createTacticalTileMaterial(): THREE.ShaderMaterial {
  const tex = getBlockTextures();
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTexBlue: { value: tex.blue },
      uTexRed: { value: tex.red },
      uTexGreen: { value: tex.green },
      uState: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTexBlue;
      uniform sampler2D uTexRed;
      uniform sampler2D uTexGreen;
      uniform float uState;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        if (uState < 0.5) discard;
        vec4 s;
        float pulse = 0.88 + 0.12 * sin(uTime * 4.5);
        if (uState < 1.5) {
          s = texture2D(uTexBlue, vUv);
        } else if (uState < 2.5) {
          s = texture2D(uTexRed, vUv);
        } else {
          s = texture2D(uTexGreen, vUv);
          if (uState > 3.5) {
            s.rgb *= vec3(1.18, 1.15, 0.72);
            pulse = 0.96 + 0.14 * sin(uTime * 6.0);
          }
        }
        float a = s.a * 0.86 * pulse;
        if (a < 0.03) discard;
        gl_FragColor = vec4(s.rgb, a);
      }
    `,
  });
}

export class BattleStageRenderer {
  public readonly battleGroup = new THREE.Group();
  private readonly backdropGroup = new THREE.Group();
  private readonly vfx: MartialArtsVfxEngine;
  private readonly backdropMatAnims = createMaterialAnimationContext();

  private tiles = new Map<string, THREE.Mesh>();
  private units = new Map<string, BattleUnitEntry>();
  private focusRing: THREE.Mesh | null = null;
  private lastActiveUnitId: string | null = null;
  private state: BattleState | null = null;
  private overlay: BattleGridOverlayState = {
    reachable: [],
    castable: [],
    affected: [],
    hoverCell: null,
  };

  private loadedSceneUrl: string | null = null;
  private loadSeq = 0;
  private floorRaycaster = new THREE.Raycaster();
  private cameraRig: CameraRig;
  private quality: GraphicsQuality = 'extreme';

  constructor(cameraRig: CameraRig) {
    this.cameraRig = cameraRig;
    this.battleGroup.name = 'NativeBattleStage';
    this.battleGroup.visible = false;
    this.backdropGroup.name = 'BattleBackdrop';
    this.battleGroup.add(this.backdropGroup);
    this.vfx = new MartialArtsVfxEngine(this.battleGroup);
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
  }

  public setVisible(visible: boolean): void {
    this.battleGroup.visible = visible;
  }

  public getPickableTiles(): THREE.Object3D[] {
    return Array.from(this.tiles.values());
  }

  public async setBattleSceneAssets(
    gltfUrl: string | undefined,
    metaUrl: string | undefined,
    opts: {
      onLoading?: (loading: boolean, name?: string) => void;
      onConfigureLighting?: (meta: NonNullable<Awaited<ReturnType<typeof fetchSceneMeta>>> | null) => void;
    } = {}
  ): Promise<void> {
    const seq = ++this.loadSeq;
    if (!gltfUrl) {
      this.loadedSceneUrl = null;
      this.clearBackdrop();
      opts.onConfigureLighting?.(null);
      return;
    }
    if (this.loadedSceneUrl === gltfUrl) return;

    this.clearBackdrop();
    this.loadedSceneUrl = gltfUrl;
    opts.onLoading?.(true, '战场载入');
    try {
      const [gltf, meta] = await Promise.all([
        loadSceneGlb(gltfUrl),
        metaUrl ? fetchSceneMeta(metaUrl) : Promise.resolve(null),
      ]);
      if (this.loadSeq !== seq) return;

      const bRoot = gltf.scene;
      let terrainMesh: THREE.Mesh | null = null;
      bRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const n = (obj.name || '').toLowerCase();
          if (n === 'terrain' || n.includes('terrainmesh')) {
            terrainMesh = obj as THREE.Mesh;
          }
        }
      });

      const aniso =
        this.quality === 'extreme'
          ? 16
          : this.quality === 'high'
            ? 8
            : this.quality === 'medium'
              ? 4
              : 1;
      applyNativeWuxiaMaterials(bRoot, {
        defaultShader: 'static',
        terrainSplat: meta?.terrainSplat,
        maxAnisotropy: aniso,
        enableOutlines: this.quality !== 'low',
        onShaderCreated: (_mat, refs) => {
          if (refs.uTime && refs.uWindStrength) {
            this.backdropMatAnims.windMaterials.push({
              uTime: refs.uTime,
              uWindStrength: refs.uWindStrength,
            });
          } else if (refs.uTime) {
            this.backdropMatAnims.timeMaterials.push({ uTime: refs.uTime });
          }
        },
      });
      if (terrainMesh && meta?.terrainSplat) {
        upgradeTerrainMaterial(terrainMesh, meta.terrainSplat);
      }

      if (this.state) {
        const grid = this.state.grid;
        const gcx = grid.originX + (grid.cols * grid.cellSize) / 2;
        const gcz = grid.originZ + (grid.rows * grid.cellSize) / 2;
        let ax = 0, ay = 0, az = 0;
        if (meta && meta.battleCells.length > 0) {
          for (const c of meta.battleCells) {
            ax += c.x;
            ay += c.y;
            az += c.z;
          }
          ax /= meta.battleCells.length;
          ay /= meta.battleCells.length;
          az /= meta.battleCells.length;
        }
        bRoot.position.set(gcx - ax, -ay, gcz - az);
      }

      this.backdropGroup.add(bRoot);

      // Snap tiles and units onto loaded battle GLB floor heights
      for (const mesh of this.tiles.values()) {
        const fy = this.sampleFloor(mesh.position.x, 0, mesh.position.z);
        if (fy !== null) mesh.position.y = fy + 0.08;
      }
      for (const u of this.units.values()) {
        const fy = this.sampleFloor(u.targetPos.x, 0, u.targetPos.z);
        if (fy !== null) {
          u.targetPos.y = fy;
          u.rig.group.position.y = fy;
        }
      }

      opts.onConfigureLighting?.(meta);
    } catch (err) {
      console.warn(`[BattleStageRenderer] Failed loading battle GLB ${gltfUrl}:`, err);
    } finally {
      if (this.loadSeq === seq) {
        opts.onLoading?.(false);
      }
    }
  }

  public syncBattle(
    state: BattleState | null,
    overlay: BattleGridOverlayState | undefined,
    charCatalog: Map<string, CharacterCatalogEntry>
  ): void {
    this.state = state;
    if (overlay) this.overlay = overlay;
    if (!state) {
      this.loadedSceneUrl = null;
      this.lastActiveUnitId = null;
      this.focusRing = null;
      this.vfx.clear();
      this.clearBackdrop();
      this.clearForeground();
      this.tiles.clear();
      this.units.clear();
      return;
    }

    if (this.tiles.size !== state.grid.cols * state.grid.rows) {
      this.clearForeground();
      this.tiles.clear();
      this.units.clear();
      this.lastActiveUnitId = null;

      this.focusRing = new THREE.Mesh(
        new THREE.RingGeometry(0.62, 0.82, 32),
        new THREE.MeshBasicMaterial({
          color: 0xffd166,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      );
      this.focusRing.rotation.x = -Math.PI / 2;
      this.focusRing.visible = false;
      this.battleGroup.add(this.focusRing);

      const tileGeo = new THREE.PlaneGeometry(
        state.grid.cellSize * 0.94,
        state.grid.cellSize * 0.94
      );
      for (let r = 0; r < state.grid.rows; r++) {
        for (let c = 0; c < state.grid.cols; c++) {
          const mat = createTacticalTileMaterial();
          const mesh = new THREE.Mesh(tileGeo, mat);
          mesh.rotation.x = -Math.PI / 2;
          const pos = gridToWorld(state.grid, { col: c, row: r });
          const fy = this.sampleFloor(pos.x, 0, pos.z) ?? 0;
          mesh.position.set(pos.x, fy + 0.08, pos.z);
          mesh.userData = { battleCell: { col: c, row: r } };
          this.battleGroup.add(mesh);
          this.tiles.set(gridKey(c, r), mesh);
        }
      }

      const cx = state.grid.originX + (state.grid.cols * state.grid.cellSize) / 2;
      const cz = state.grid.originZ + (state.grid.rows * state.grid.cellSize) / 2;
      this.cameraRig.configureBattle(new THREE.Vector3(cx, 0, cz));
    }

    const activeUnitId = state.turnOrder[state.activeUnitIndex];
    for (const unit of state.units) {
      const worldPos = gridToWorld(state.grid, { col: unit.col, row: unit.row });
      const groundY = this.sampleFloor(worldPos.x, 0, worldPos.z) ?? 0;
      let entry = this.units.get(unit.unitId);
      if (!entry) {
        const ringColor = unit.team === 'player' ? 0x38bdf8 : 0xef4444;
        const rig = createCharacterRig(unit.role.modelStyle as never, ringColor);
        rig.group.position.set(worldPos.x, groundY, worldPos.z);
        rig.group.rotation.y = unit.facingRotY;
        this.battleGroup.add(rig.group);
        entry = {
          rig,
          targetPos: new THREE.Vector3(worldPos.x, groundY, worldPos.z),
          moveQueue: [],
          baseRotY: unit.facingRotY,
          lungeTimer: 0,
          team: unit.team,
          col: unit.col,
          row: unit.row,
          name: unit.role.name,
          hpPct: unit.role.hp / Math.max(1, unit.role.maxHp),
          mpPct: unit.role.mp / Math.max(1, unit.role.maxMp),
          poison: unit.role.poison,
          active: unit.unitId === activeUnitId,
        };
        this.units.set(unit.unitId, entry);

        const charGltf = charCatalog.get(unit.role.characterId)?.gltfUrl;
        if (charGltf) {
          const targetEntry = entry;
          const bId = state.battleId;
          void loadNativeCharacter(charGltf, ringColor)
            .then((handle) => {
              if (this.state?.battleId !== bId) return;
              targetEntry.rig.group.clear();
              targetEntry.rig.group.add(handle.group);
              handle.ringMesh.visible = true;
              targetEntry.rig.ringMesh = handle.ringMesh;
              targetEntry.gltf = handle;
              handle.play('battle_idle');
            })
            .catch(() => {});
        }
      } else {
        entry.targetPos.set(worldPos.x, groundY, worldPos.z);
        entry.baseRotY = unit.facingRotY;
        if (entry.moveQueue.length === 0) {
          entry.rig.group.rotation.y = unit.facingRotY;
        }
        entry.col = unit.col;
        entry.row = unit.row;
        entry.hpPct = unit.role.hp / Math.max(1, unit.role.maxHp);
        entry.mpPct = unit.role.mp / Math.max(1, unit.role.maxMp);
        entry.poison = unit.role.poison;
        entry.active = unit.unitId === activeUnitId;
      }

      entry.rig.group.visible = unit.alive;
      const ringMat = entry.rig.ringMesh.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(
        unit.unitId === activeUnitId
          ? 0xfacc15
          : unit.team === 'player'
            ? 0x38bdf8
            : 0xef4444
      );
      ringMat.opacity = unit.unitId === activeUnitId ? 0.95 : 0.65;
    }

    if (activeUnitId && activeUnitId !== this.lastActiveUnitId) {
      this.lastActiveUnitId = activeUnitId;
      const activeEntry = this.units.get(activeUnitId);
      if (activeEntry) {
        this.cameraRig.setBattleFocusTarget(activeEntry.targetPos);
      }
    }

    this.refreshTileColors();
  }

  public setUnitMovePath(unitId: string, path: GridCoord[]): void {
    if (!this.state || path.length < 2) return;
    const entry = this.units.get(unitId);
    if (!entry) return;
    entry.moveQueue = path.slice(1).map((c) => {
      const wp = gridToWorld(this.state!.grid, c);
      const fy = this.sampleFloor(wp.x, 0, wp.z) ?? 0;
      return new THREE.Vector3(wp.x, fy, wp.z);
    });
  }

  public updateOverlay(overlay: BattleGridOverlayState): void {
    this.overlay = overlay;
    this.refreshTileColors();
  }

  private refreshTileColors(): void {
    const reachSet = new Set(this.overlay.reachable.map((c) => gridKey(c.col, c.row)));
    const castSet = new Set(this.overlay.castable.map((c) => gridKey(c.col, c.row)));
    const affSet = new Set(this.overlay.affected.map((c) => gridKey(c.col, c.row)));
    const hoverK = this.overlay.hoverCell
      ? gridKey(this.overlay.hoverCell.col, this.overlay.hoverCell.row)
      : null;

    for (const [k, mesh] of this.tiles.entries()) {
      const mat = mesh.material as THREE.ShaderMaterial;
      if (!mat.uniforms?.uState) continue;
      if (affSet.has(k)) {
        mat.uniforms.uState.value = 3.0;
      } else if (k === hoverK && (reachSet.has(k) || castSet.has(k))) {
        mat.uniforms.uState.value = 4.0;
      } else if (castSet.has(k)) {
        mat.uniforms.uState.value = 2.0;
      } else if (reachSet.has(k)) {
        mat.uniforms.uState.value = 1.0;
      } else {
        mat.uniforms.uState.value = 0.0;
      }
    }
  }

  public playSkillVfx(req: BattleVfxRequest): void {
    if (!this.state) return;
    const targets = req.cells.map((c) => {
      const wp = gridToWorld(this.state!.grid, c);
      return new THREE.Vector3(wp.x, this.sampleFloor(wp.x, 0, wp.z) ?? 0, wp.z);
    });
    const center =
      targets.length > 0
        ? targets.reduce((acc, v) => acc.add(v), new THREE.Vector3()).divideScalar(targets.length)
        : undefined;

    let fromWorld: THREE.Vector3 | undefined;
    if (req.fromCell) {
      const fp = gridToWorld(this.state.grid, req.fromCell);
      fromWorld = new THREE.Vector3(fp.x, this.sampleFloor(fp.x, 0, fp.z) ?? 0, fp.z);
    }

    // Attacker choreography (face target + attack anim + brief lunge)
    const activeId = req.attackerUnitId ?? this.state.turnOrder[this.state.activeUnitIndex];
    const attacker = activeId ? this.units.get(activeId) : undefined;
    if (attacker) {
      if (center) {
        attacker.rig.group.rotation.y = Math.atan2(
          center.x - attacker.rig.group.position.x,
          center.z - attacker.rig.group.position.z
        );
      }
      attacker.lungeTimer = 0.24;
      const clip =
        req.category === 'yujian' || req.category === 'shuadao' || req.style === 'slash' || req.style === 'sword_rain'
          ? 'sword_attack'
          : req.category === 'anqi' || req.style === 'anqi'
            ? 'anqi'
            : req.style === 'golden_heal' || req.style === 'heal'
              ? 'use_item'
              : 'attack';
      attacker.gltf?.play(clip, true, () => attacker.gltf?.play('battle_idle'));
    }

    // Target hit-flash & hit reaction
    const isHarmful = req.style !== 'golden_heal' && req.style !== 'heal';
    if (isHarmful) {
      for (const u of this.state.units) {
        if (!u.alive) continue;
        if (req.cells.some((c) => c.col === u.col && c.row === u.row)) {
          const targetEntry = this.units.get(u.unitId);
          if (targetEntry && targetEntry !== attacker) {
            targetEntry.gltf?.triggerHitFlash(
              req.style === 'poison_mist' ? 0xc084fc : 0xfff0c0,
              0.3
            );
            targetEntry.gltf?.play('hit', true, () => targetEntry.gltf?.play('battle_idle'));
          }
        }
      }
      if (center) this.cameraRig.focusBattleSlightly(center);
      this.cameraRig.shake(0.24, 0.22);
    }

    this.vfx.spawn(req.style, targets, fromWorld);
  }

  public projectGridCell(
    coord: GridCoord,
    camera: THREE.Camera,
    w: number,
    h: number
  ): { x: number; y: number } | null {
    if (!this.state) return null;
    const world = gridToWorld(this.state.grid, coord);
    const v = new THREE.Vector3(world.x, 2.2, world.z).project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
    };
  }

  public collectUnitLabels(
    proj: (pos: THREE.Vector3) => { x: number; y: number } | null
  ): ScreenLabelItem[] {
    const out: ScreenLabelItem[] = [];
    const hover = this.overlay.hoverCell;
    for (const [unitId, entry] of this.units.entries()) {
      if (!entry.rig.group.visible) continue;
      const sc = proj(entry.rig.group.position.clone().add(new THREE.Vector3(0, 2.35, 0)));
      if (!sc) continue;
      const hovered = Boolean(hover && hover.col === entry.col && hover.row === entry.row);
      out.push({
        id: unitId,
        x: sc.x,
        y: sc.y,
        title: entry.name,
        kind: 'unit',
        team: entry.team,
        hpPct: entry.hpPct,
        mpPct: entry.mpPct,
        active: entry.active,
        hovered,
        poison: entry.poison,
      });
    }
    return out;
  }

  public update(dt: number, elapsed: number): void {
    for (const mesh of this.tiles.values()) {
      const mat = mesh.material as THREE.ShaderMaterial;
      if (mat.uniforms?.uTime) mat.uniforms.uTime.value = elapsed;
    }

    let activeEntry: BattleUnitEntry | null = null;
    for (const entry of this.units.values()) {
      if (!entry.rig.group.visible) continue;
      if (entry.active) activeEntry = entry;
      entry.gltf?.update(dt);

      if (entry.moveQueue.length > 0 && entry.lungeTimer <= 0) {
        const nextWp = entry.moveQueue[0];
        const dx = nextWp.x - entry.rig.group.position.x;
        const dz = nextWp.z - entry.rig.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.08) {
          const step = Math.min(dist, dt * 11.5);
          entry.rig.group.position.x += (dx / dist) * step;
          entry.rig.group.position.z += (dz / dist) * step;
          entry.rig.group.position.y = THREE.MathUtils.lerp(
            entry.rig.group.position.y,
            nextWp.y,
            Math.min(1, dt * 14)
          );
          entry.rig.group.rotation.y = Math.atan2(dx, dz);
          if (entry.gltf) {
            entry.gltf.play('walk');
          } else {
            const swing = Math.sin(elapsed * 14) * 0.55;
            entry.rig.leftLeg.rotation.x = swing;
            entry.rig.rightLeg.rotation.x = -swing;
          }
        } else {
          entry.rig.group.position.copy(nextWp);
          entry.moveQueue.shift();
          if (entry.moveQueue.length === 0) {
            entry.rig.group.rotation.y = entry.baseRotY;
            entry.gltf?.play('battle_idle');
          }
        }
        continue;
      }

      const desired = entry.targetPos.clone();
      if (entry.lungeTimer > 0) {
        entry.lungeTimer = Math.max(0, entry.lungeTimer - dt);
        const f = Math.sin((entry.lungeTimer / 0.24) * Math.PI) * 0.42;
        desired.x += Math.sin(entry.rig.group.rotation.y) * f;
        desired.z += Math.cos(entry.rig.group.rotation.y) * f;
      }

      const dist = entry.rig.group.position.distanceTo(desired);
      if (dist > 0.06 && entry.lungeTimer <= 0) {
        entry.rig.group.position.lerp(desired, Math.min(1, dt * 11));
        if (entry.gltf) {
          entry.gltf.play('walk');
        } else {
          const swing = Math.sin(elapsed * 13) * 0.55;
          entry.rig.leftLeg.rotation.x = swing;
          entry.rig.rightLeg.rotation.x = -swing;
        }
      } else {
        if (entry.lungeTimer > 0) {
          entry.rig.group.position.lerp(desired, Math.min(1, dt * 20));
        } else if (entry.gltf && entry.gltf.currentAnim === 'walk') {
          entry.gltf.play('battle_idle');
        } else {
          entry.rig.leftLeg.rotation.x *= 0.8;
          entry.rig.rightLeg.rotation.x *= 0.8;
        }
      }
    }

    if (this.focusRing) {
      if (activeEntry) {
        this.focusRing.visible = true;
        this.focusRing.position.set(
          activeEntry.rig.group.position.x,
          activeEntry.rig.group.position.y + 0.12,
          activeEntry.rig.group.position.z
        );
        const pulse = 1.0 + Math.sin(elapsed * 5.0) * 0.09;
        this.focusRing.scale.setScalar(pulse);
      } else {
        this.focusRing.visible = false;
      }
    }

    this.vfx.update(dt);
    this.backdropMatAnims.update(elapsed, 0.35);
  }

  private sampleFloor(x: number, refY: number, z: number): number | null {
    if (this.backdropGroup.children.length === 0) return null;
    this.floorRaycaster.set(new THREE.Vector3(x, refY + 4.5, z), new THREE.Vector3(0, -1, 0));
    const hits = this.floorRaycaster.intersectObject(this.backdropGroup, true);
    for (const h of hits) {
      if (Math.abs(h.point.y - refY) <= 4.0) return h.point.y;
    }
    return hits.length > 0 ? hits[0].point.y : null;
  }

  private clearBackdrop(): void {
    this.backdropMatAnims.clear();
    while (this.backdropGroup.children.length > 0) {
      const c = this.backdropGroup.children[0];
      this.backdropGroup.remove(c);
      disposeObjectSubtree(c);
    }
  }

  private clearForeground(): void {
    for (const child of [...this.battleGroup.children]) {
      if (child !== this.backdropGroup) {
        this.battleGroup.remove(child);
        disposeObjectSubtree(child);
      }
    }
  }
}
