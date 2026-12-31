import * as THREE from 'three';
import { bladeTrail } from './BladeTrail';
import type { SkillVfxConfig, SkillVfxLayer } from '../../core/schema/modSchema';
import {
  disposeObjectSubtree,
  loadCachedTexture,
  loadNativeModelAsset,
  resolveAssetUrl,
} from '../core/AssetCache';
import {
  Jyx2VfxRuntime,
  preloadJyx2VfxCatalog,
  type SpawnJyx2PrefabOptions,
} from './Jyx2VfxPlayer';

interface ActiveVfx {
  mesh: THREE.Object3D;
  age: number;
  duration: number;
  update: (t: number) => void;
}

interface ScheduledPrefabSpawn {
  remainingSec: number;
  prefabId: string;
  worldPos: THREE.Vector3;
  tilePositions?: THREE.Vector3[];
  opts: SpawnJyx2PrefabOptions;
}

export interface AreaVfxSelection {
  targets: THREE.Vector3[];
  scaleBoost: number;
}

/**
 * Downsamples large-AoE block VFX target lists while preserving priority hit-unit tiles,
 * the geometric center tile, and evenly spaced coverage across the area.
 */
export function selectAreaVfxTargets(
  targets: THREE.Vector3[],
  priorityTargets: readonly THREE.Vector3[] | undefined,
  maxTiles: number
): AreaVfxSelection {
  if (targets.length === 0) return { targets: [], scaleBoost: 1 };
  const cap = Math.max(1, Math.floor(maxTiles));
  if (targets.length <= cap) {
    return { targets: targets.slice(), scaleBoost: 1 };
  }

  const selected: THREE.Vector3[] = [];
  const usedKeys = new Set<string>();
  const keyOf = (p: THREE.Vector3) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`;
  const tryAdd = (p: THREE.Vector3) => {
    if (selected.length >= cap) return;
    const k = keyOf(p);
    if (usedKeys.has(k)) return;
    usedKeys.add(k);
    selected.push(p);
  };

  if (priorityTargets && priorityTargets.length > 0) {
    const priorityBudget = Math.max(1, Math.floor(cap / 2));
    for (const p of priorityTargets) {
      if (selected.length >= priorityBudget) break;
      tryAdd(p);
    }
  }

  const center = new THREE.Vector3();
  for (const p of targets) center.add(p);
  center.divideScalar(targets.length);
  let closest = targets[0];
  let bestDistSq = closest.distanceToSquared(center);
  for (let i = 1; i < targets.length; i++) {
    const dSq = targets[i].distanceToSquared(center);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      closest = targets[i];
    }
  }
  tryAdd(closest);

  const remaining = cap - selected.length;
  if (remaining > 0) {
    const step = targets.length / remaining;
    for (let i = 0; i < remaining; i++) {
      const idx = Math.min(targets.length - 1, Math.floor((i + 0.5) * step));
      tryAdd(targets[idx]);
    }
    if (selected.length < cap) {
      for (const p of targets) {
        if (selected.length >= cap) break;
        tryAdd(p);
      }
    }
  }

  const scaleBoost = Math.min(1.45, Math.max(1, Math.sqrt(targets.length / selected.length) * 0.82));
  return { targets: selected, scaleBoost };
}

let sharedGlowTex: THREE.CanvasTexture | null = null;
function getGlowTexture(): THREE.CanvasTexture {
  if (sharedGlowTex) return sharedGlowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.88)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.32)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  sharedGlowTex = new THREE.CanvasTexture(c);
  sharedGlowTex.colorSpace = THREE.SRGBColorSpace;
  return sharedGlowTex;
}

let sharedSlashTex: THREE.CanvasTexture | null = null;
function getSlashArcTexture(): THREE.CanvasTexture {
  if (sharedSlashTex) return sharedSlashTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const cx = 128;
  const cy = 128;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(cx, cy, 88 - i * 4, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.42 - i * 0.055})`;
    ctx.lineWidth = 22 - i * 2.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 88, -Math.PI * 0.36, Math.PI * 0.36);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.stroke();
  sharedSlashTex = new THREE.CanvasTexture(c);
  sharedSlashTex.colorSpace = THREE.SRGBColorSpace;
  return sharedSlashTex;
}

let sharedShockRingTex: THREE.CanvasTexture | null = null;
function getShockRingTexture(): THREE.CanvasTexture {
  if (sharedShockRingTex) return sharedShockRingTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 24, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  g.addColorStop(0.76, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.88, 'rgba(255,255,255,0.45)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  sharedShockRingTex = new THREE.CanvasTexture(c);
  sharedShockRingTex.colorSpace = THREE.SRGBColorSpace;
  return sharedShockRingTex;
}

export class MartialArtsVfxEngine {
  private readonly hostGroup: THREE.Group;
  private readonly active: ActiveVfx[] = [];
  private readonly jyx2Vfx: Jyx2VfxRuntime;
  private readonly scheduled: ScheduledPrefabSpawn[] = [];
  /** Persistent slash flash light (avoids adding/removing PointLights which triggers full shader recompiles). */
  private readonly slashLight: THREE.PointLight;
  private slashLightAge = 0;
  private slashLightDuration = 0;
  private slashLightBaseIntensity = 0;

  constructor(hostGroup: THREE.Group) {
    this.hostGroup = hostGroup;
    this.jyx2Vfx = new Jyx2VfxRuntime(hostGroup);
    this.slashLight = new THREE.PointLight(0xffffff, 0, 7, 1.5);
    this.slashLight.name = 'MartialArtsSlashPooledLight';
    this.slashLight.userData._vfxPooledLight = true;
    this.hostGroup.add(this.slashLight);
    preloadJyx2VfxCatalog();
  }

  public setParticleDensity(value: number): void {
    this.jyx2Vfx.particleDensity = THREE.MathUtils.clamp(value, 0.25, 1);
  }

  public traceBlade(actor: THREE.Object3D, code: number, impact: number, fast: boolean, color?: string) {
    if (this.jyx2Vfx.particleDensity < 0.5 || (code !== 1 && code !== 2)) return;
    const tint = new THREE.Color(this.parseColorHex(color, code === 2 ? 0xffab52 : 0x67d9bd));
    const trail = bladeTrail(actor, code, impact, fast, tint);
    this.addEffect(trail.mesh, trail.duration, trail.update);
  }

  public spawnPrefab(
    prefabId: string,
    worldPos: THREE.Vector3,
    opts?: SpawnJyx2PrefabOptions
  ): void {
    this.jyx2Vfx.spawn(prefabId, worldPos, opts);
  }

  public spawnPrefabDef(
    def: import('../../core/vfx/jyx2VfxTypes').Jyx2VfxPrefabDef,
    worldPos: THREE.Vector3,
    opts?: SpawnJyx2PrefabOptions
  ): void {
    this.jyx2Vfx.spawnPrefabDef(def, worldPos, opts);
  }

  /**
   * 1:1 Authentic JYX2 SkillCastHelper 3-layer VFX playback:
   *  1. castVfx (partilePrefab) at caster position after castVfx.delay
   *  2. blockVfx (blockPartilePrefab) on every covered tile after blockVfx.delay
   *  3. blockVfxAdd (blockPartilePrefabAdd) on every covered tile after blockVfxAdd.delay
   */
  public spawnSkillLayers(params: {
    castVfx?: SkillVfxLayer;
    blockVfx?: SkillVfxLayer;
    blockVfxAdd?: SkillVfxLayer;
    fromWorld: THREE.Vector3;
    targets: THREE.Vector3[];
    priorityTargets?: THREE.Vector3[];
    rotY?: number;
    vfxConfig?: SkillVfxConfig;
    cellSize?: number;
  }): boolean {
    const { castVfx, blockVfx, blockVfxAdd, fromWorld, targets, priorityTargets, vfxConfig } = params;
    if (!castVfx && !blockVfx && !blockVfxAdd) return false;

    const speedMult = vfxConfig?.speed ? Math.max(0.25, Math.min(4, vfxConfig.speed)) : 1;
    const targetList = targets.length > 0 ? targets : [fromWorld];
    const center = targetList
      .reduce((acc, p) => acc.add(p), new THREE.Vector3())
      .divideScalar(targetList.length);
    const castRotY =
      params.rotY !== undefined
        ? params.rotY
        : Math.hypot(center.x - fromWorld.x, center.z - fromWorld.z) > 0.05
          ? Math.atan2(center.x - fromWorld.x, center.z - fromWorld.z)
          : 0;

    const scheduleOne = (
      delaySec: number,
      prefabId: string,
      worldPos: THREE.Vector3,
      opts: SpawnJyx2PrefabOptions
    ) => {
      const scaledDelay = Math.max(0, delaySec) / speedMult;
      if (scaledDelay <= 0.005) {
        this.jyx2Vfx.spawn(prefabId, worldPos, opts);
      } else {
        this.scheduled.push({
          remainingSec: scaledDelay,
          prefabId,
          worldPos: worldPos.clone(),
          opts,
        });
      }
    };

    const scheduleArea = (
      delaySec: number,
      prefabId: string,
      tilePositions: THREE.Vector3[],
      opts: SpawnJyx2PrefabOptions
    ) => {
      const scaledDelay = Math.max(0, delaySec) / speedMult;
      if (scaledDelay <= 0.005) {
        this.jyx2Vfx.spawnArea(prefabId, tilePositions, opts);
      } else {
        this.scheduled.push({
          remainingSec: scaledDelay,
          prefabId,
          worldPos: tilePositions[0]?.clone() ?? fromWorld.clone(),
          tilePositions: tilePositions.map((p) => p.clone()),
          opts,
        });
      }
    };

    if (castVfx) {
      scheduleOne(castVfx.delay ?? 0, castVfx.prefabId, fromWorld, {
        rotY: castRotY,
        isBlockLayer: false,
        scale: castVfx.scale ?? 1,
        offset: castVfx.offset,
        duration: castVfx.duration,
        vfxConfig,
      });
    }

    const density = this.jyx2Vfx.particleDensity;
    const maxAreaTiles = density >= 0.9 ? 36 : density >= 0.6 ? 24 : 16;
    const areaSelection = selectAreaVfxTargets(targetList, priorityTargets, maxAreaTiles);

    // Only the first tile of an area layer gets a flipbook light: one PointLight per tile (49 at
    // 7x7) recompiles every lit material and stalls the frame.
    if (blockVfx) {
      scheduleArea(blockVfx.delay ?? 0, blockVfx.prefabId, areaSelection.targets, {
        fromWorld: fromWorld.clone(),
        rotY: castRotY,
        isBlockLayer: true,
        multiTileCount: areaSelection.targets.length,
        scale: (blockVfx.scale ?? 1) * areaSelection.scaleBoost,
        offset: blockVfx.offset,
        duration: blockVfx.duration,
        vfxConfig,
      });
    }

    if (blockVfxAdd) {
      scheduleArea(blockVfxAdd.delay ?? 0, blockVfxAdd.prefabId, areaSelection.targets, {
        fromWorld: fromWorld.clone(),
        rotY: castRotY,
        isBlockLayer: true,
        multiTileCount: areaSelection.targets.length,
        scale: (blockVfxAdd.scale ?? 1) * areaSelection.scaleBoost,
        offset: blockVfxAdd.offset,
        duration: blockVfxAdd.duration,
        vfxConfig,
      });
    }

    // Optional user-imported texture/model overlay from SkillVfxConfig
    const s = Math.max(0.5, Math.min(3.5, (params.cellSize ?? 1.0) * (vfxConfig?.scale ?? 1)));
    if (vfxConfig?.textureUrl) {
      const tint = this.parseColorHex(vfxConfig.primaryColor, 0xffffff);
      this.spawnCustomTextureBurst(targetList, vfxConfig.textureUrl, tint, s, speedMult);
    }
    if (vfxConfig?.modelUrl) {
      const tint = vfxConfig.primaryColor ? this.parseColorHex(vfxConfig.primaryColor, 0xffffff) : null;
      this.spawnCustomModelBurst(targetList, vfxConfig.modelUrl, tint, s, speedMult);
    }
    return true;
  }

  private parseColorHex(hexStr: string | undefined, fallback: number): number {
    if (!hexStr) return fallback;
    try {
      return new THREE.Color(hexStr).getHex();
    } catch {
      return fallback;
    }
  }

  public spawn(
    style: string,
    targets: THREE.Vector3[],
    fromWorld?: THREE.Vector3,
    cellSize = 1.0,
    vfxConfig?: SkillVfxConfig
  ): void {
    const cfgScale = vfxConfig?.scale ? Math.max(0.25, Math.min(4, vfxConfig.scale)) : 1.0;
    const speedMult = vfxConfig?.speed ? Math.max(0.25, Math.min(4, vfxConfig.speed)) : 1.0;
    const s = Math.max(0.5, Math.min(3.5, Math.max(0.75, Math.min(1.65, cellSize)) * cfgScale));
    const center =
      targets.length > 0
        ? targets
            .reduce((acc, p) => acc.add(p), new THREE.Vector3())
            .divideScalar(targets.length)
        : new THREE.Vector3();
    const origin = fromWorld ? fromWorld.clone() : center.clone();
    const sparkCount = vfxConfig?.particleCount
      ? Math.max(4, Math.min(48, Math.round(vfxConfig.particleCount)))
      : undefined;

    if (style === 'beam' || style === 'frost') {
      const col = this.parseColorHex(
        vfxConfig?.primaryColor,
        style === 'frost' ? 0x67e8f9 : 0xc084fc
      );
      this.spawnBeamOrRune(origin, targets, style === 'frost', s, col, speedMult, sparkCount);
    } else if (style === 'anqi' || style === 'hidden_weapon') {
      const col = this.parseColorHex(vfxConfig?.primaryColor, 0xfef08a);
      const sec = this.parseColorHex(vfxConfig?.secondaryColor, 0x67e8f9);
      this.spawnAnqiDarts(origin, targets, s, col, sec, speedMult, sparkCount);
    } else if (style === 'sword_rain') {
      const col = this.parseColorHex(vfxConfig?.primaryColor, 0x7dd3fc);
      const sec = this.parseColorHex(vfxConfig?.secondaryColor, 0x38bdf8);
      this.spawnSwordRain(targets, s, col, sec, speedMult, sparkCount);
    } else if (style === 'palm' || style === 'neigong') {
      const col = this.parseColorHex(
        vfxConfig?.primaryColor,
        style === 'neigong' ? 0xfacc15 : 0xff9f1c
      );
      this.spawnShockwaveBurst(origin, center, targets, style === 'neigong', s, col, speedMult, sparkCount);
    } else if (style === 'golden_heal' || style === 'heal') {
      const col = this.parseColorHex(vfxConfig?.primaryColor, 0x6ee7b7);
      const sec = this.parseColorHex(vfxConfig?.secondaryColor, 0xfde047);
      this.spawnGoldenHeal(targets, s, col, sec, speedMult, sparkCount);
    } else if (style === 'poison_mist' || style === 'poison') {
      const col = this.parseColorHex(vfxConfig?.primaryColor, 0xc084fc);
      const sec = this.parseColorHex(vfxConfig?.secondaryColor, 0x4ade80);
      this.spawnPoisonMist(targets, s, col, sec, speedMult, sparkCount);
    } else if (style === 'flame' || style === 'shuadao') {
      const col = this.parseColorHex(vfxConfig?.primaryColor, 0xff6b2b);
      const sec = this.parseColorHex(vfxConfig?.secondaryColor, 0xfde047);
      this.spawnSlashArc(origin, center, col, true, s, sec, speedMult);
      for (const wp of targets) {
        this.spawnImpactFlash(wp, col, s, speedMult);
        this.spawnImpactSparks(wp, sec, sparkCount ?? 14, false, s, speedMult);
      }
    } else {
      // 'slash' / 'yujian' default jade-azure sword arc
      const col = this.parseColorHex(vfxConfig?.primaryColor, 0x38e8ff);
      const sec = this.parseColorHex(vfxConfig?.secondaryColor, 0xe0f2fe);
      this.spawnSlashArc(origin, center, col, false, s, sec, speedMult);
      for (const wp of targets) {
        this.spawnImpactFlash(wp, sec, s, speedMult);
        this.spawnImpactSparks(wp, col, sparkCount ?? 12, false, s, speedMult);
      }
    }

    if (vfxConfig?.textureUrl) {
      const tint = this.parseColorHex(vfxConfig.primaryColor, 0xffffff);
      this.spawnCustomTextureBurst(targets.length > 0 ? targets : [center], vfxConfig.textureUrl, tint, s, speedMult);
    }
    if (vfxConfig?.modelUrl) {
      const tint = vfxConfig.primaryColor ? this.parseColorHex(vfxConfig.primaryColor, 0xffffff) : null;
      this.spawnCustomModelBurst(targets.length > 0 ? targets : [center], vfxConfig.modelUrl, tint, s, speedMult);
    }
  }

  private spawnCustomTextureBurst(
    targets: THREE.Vector3[],
    textureUrl: string,
    tintHex: number,
    s: number,
    speedMult: number
  ): void {
    void resolveAssetUrl(textureUrl).then((resolved) => {
      if (!resolved) return;
      const tex = loadCachedTexture(resolved);
      for (const wp of targets.slice(0, 6)) {
        const mat = new THREE.SpriteMaterial({
          map: tex,
          color: new THREE.Color(tintHex),
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.position.set(wp.x, wp.y + 1.15, wp.z);
        sprite.scale.setScalar(1.3 * s);
        this.addEffect(sprite, 0.72 / speedMult, (t) => {
          const pulse = Math.sin(t * Math.PI);
          sprite.scale.setScalar((1.0 + t * 1.15) * s);
          sprite.position.y = wp.y + 1.0 + t * 0.55;
          mat.rotation = t * 1.8;
          mat.opacity = pulse * 0.95;
        });
      }
    });
  }

  private spawnCustomModelBurst(
    targets: THREE.Vector3[],
    modelUrl: string,
    tintHex: number | null,
    s: number,
    speedMult: number
  ): void {
    void loadNativeModelAsset(modelUrl)
      .then(({ root }) => {
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const normScale = (1.6 * s) / maxDim;
        const wp = targets[0] ?? new THREE.Vector3();

        const holder = new THREE.Group();
        holder.position.set(wp.x, wp.y + 0.1, wp.z);
        root.position.set(-center.x * normScale, -box.min.y * normScale, -center.z * normScale);
        root.scale.setScalar(normScale);

        const clonedMats: THREE.Material[] = [];
        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || !mesh.material) return;
          const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const nextMats = origMats.map((m) => {
            const c = m.clone();
            delete c.userData._sharedCachedMaterial;
            c.transparent = true;
            c.opacity = 0.9;
            if (tintHex !== null && 'color' in c && (c as THREE.MeshStandardMaterial).color) {
              (c as THREE.MeshStandardMaterial).color.lerp(new THREE.Color(tintHex), 0.35);
            }
            clonedMats.push(c);
            return c;
          });
          mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
        });

        holder.add(root);
        this.addEffect(holder, 0.85 / speedMult, (t) => {
          holder.rotation.y = t * Math.PI * 1.5;
          const sc = 0.65 + Math.sin(t * Math.PI) * 0.55;
          holder.scale.setScalar(sc);
          const fade = t < 0.7 ? 0.92 : Math.max(0, (1 - t) / 0.3) * 0.92;
          for (const m of clonedMats) {
            m.opacity = fade;
          }
        });
      })
      .catch(() => {
        // ignore missing custom model
      });
  }

  private addEffect(mesh: THREE.Object3D, duration: number, update: (t: number) => void): void {
    this.hostGroup.add(mesh);
    this.active.push({ mesh, age: 0, duration, update });
  }

  private spawnImpactFlash(wp: THREE.Vector3, colorHex: number, s: number, speedMult = 1): void {
    const mat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: new THREE.Color(colorHex).multiplyScalar(1.6),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(wp.x, wp.y + 1.0, wp.z);
    sprite.scale.setScalar(0.8 * s);
    this.addEffect(sprite, 0.36 / speedMult, (t) => {
      const k = Math.sin(t * Math.PI);
      sprite.scale.setScalar((0.75 + t * 1.45) * s);
      mat.opacity = k * 0.92;
    });
  }

  private spawnSlashArc(
    from: THREE.Vector3,
    target: THREE.Vector3,
    colorHex: number,
    isFlame: boolean,
    s: number,
    secondaryHex?: number,
    speedMult = 1
  ): void {
    const grp = new THREE.Group();
    grp.position.set(target.x, target.y + 1.05, target.z);
    const dirAngle = Math.atan2(target.x - from.x, target.z - from.z);
    grp.rotation.y = dirAngle;

    const arcGeo = new THREE.PlaneGeometry(2.3 * s, 2.3 * s);
    const arcMat = new THREE.MeshBasicMaterial({
      map: getSlashArcTexture(),
      color: new THREE.Color(colorHex).multiplyScalar(1.75),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arc1 = new THREE.Mesh(arcGeo, arcMat);
    arc1.rotation.set(Math.PI * 0.38, 0, -0.7);
    grp.add(arc1);

    const arcMat2 = arcMat.clone();
    arcMat2.color = new THREE.Color(secondaryHex ?? (isFlame ? 0xfde047 : 0xe0f2fe)).multiplyScalar(1.5);
    const arc2 = new THREE.Mesh(arcGeo, arcMat2);
    arc2.rotation.set(-Math.PI * 0.32, 0.4, 0.85);
    arc2.scale.setScalar(0.86);
    grp.add(arc2);

    const baseIntensity = isFlame ? 3.8 : 2.8;
    const duration = 0.46 / speedMult;
    this.slashLight.color.setHex(colorHex);
    this.slashLight.position.set(target.x, target.y + 1.05, target.z);
    this.slashLight.distance = 6.5 * s;
    this.slashLight.intensity = baseIntensity;
    this.slashLightAge = 0;
    this.slashLightDuration = duration;
    this.slashLightBaseIntensity = baseIntensity;

    this.addEffect(grp, duration, (t) => {
      arc1.rotation.z = -1.1 + t * 2.5;
      arc2.rotation.z = 1.15 - t * 2.4;
      grp.scale.setScalar(0.75 + t * 0.55);
      arcMat.opacity = (1 - t) * 0.96;
      arcMat2.opacity = (1 - t) * 0.84;
    });
  }

  private spawnSwordRain(
    targets: THREE.Vector3[],
    s: number,
    primaryHex = 0x7dd3fc,
    secondaryHex = 0x38bdf8,
    speedMult = 1,
    sparkCount?: number
  ): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const blades: Array<{
        sprite: THREE.Sprite;
        mat: THREE.SpriteMaterial;
        ox: number;
        oz: number;
        delay: number;
      }> = [];
      for (let i = 0; i < 4; i++) {
        const mat = new THREE.SpriteMaterial({
          map: getGlowTexture(),
          color: new THREE.Color(primaryHex).multiplyScalar(1.75),
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(0.28 * s, 1.85 * s, 1);
        const ox = (Math.random() - 0.5) * 0.65 * s;
        const oz = (Math.random() - 0.5) * 0.65 * s;
        sprite.position.set(wp.x + ox, wp.y + 5.2, wp.z + oz);
        grp.add(sprite);
        blades.push({ sprite, mat, ox, oz, delay: i * 0.1 });
      }
      const ringMat = new THREE.MeshBasicMaterial({
        map: getShockRingTexture(),
        color: new THREE.Color(secondaryHex).multiplyScalar(1.65),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.7 * s, 1.7 * s), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wp.x, wp.y + 0.12, wp.z);
      grp.add(ring);

      this.addEffect(grp, 0.62 / speedMult, (t) => {
        for (const b of blades) {
          const lt = Math.max(0, Math.min(1, (t - b.delay) / 0.52));
          b.sprite.position.set(wp.x + b.ox, wp.y + 5.2 - lt * 4.5, wp.z + b.oz);
          b.mat.opacity = Math.sin(lt * Math.PI);
        }
        ring.scale.setScalar(0.55 + t * 1.15);
        ringMat.opacity = (1 - t) * 0.85;
      });
      this.spawnImpactSparks(wp, primaryHex, sparkCount ?? 8, false, s, speedMult);
    }
  }

  private spawnAnqiDarts(
    origin: THREE.Vector3,
    targets: THREE.Vector3[],
    s: number,
    primaryHex = 0xfef08a,
    secondaryHex = 0x67e8f9,
    speedMult = 1,
    sparkCount?: number
  ): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const mat = new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: new THREE.Color(primaryHex).multiplyScalar(1.8),
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const dart = new THREE.Sprite(mat);
      dart.scale.set(0.32 * s, 0.32 * s, 1);
      const trailMat = mat.clone();
      trailMat.color = new THREE.Color(secondaryHex).multiplyScalar(1.5);
      const trail = new THREE.Sprite(trailMat);
      trail.scale.set(0.24 * s, 0.24 * s, 1);

      const start = new THREE.Vector3(origin.x, origin.y + 1.15, origin.z);
      const end = new THREE.Vector3(wp.x, wp.y + 1.0, wp.z);
      dart.position.copy(start);
      trail.position.copy(start);
      grp.add(dart, trail);

      this.addEffect(grp, 0.38 / speedMult, (t) => {
        dart.position.lerpVectors(start, end, t);
        dart.position.y += Math.sin(t * Math.PI) * 0.45 * s;
        const tt = Math.max(0, t - 0.08);
        trail.position.lerpVectors(start, end, tt);
        trail.position.y += Math.sin(tt * Math.PI) * 0.45 * s;
        mat.opacity = t < 0.86 ? 1 : (1 - t) / 0.14;
        trailMat.opacity = mat.opacity * 0.7;
      });
      this.spawnImpactFlash(wp, primaryHex, s * 0.85, speedMult);
      this.spawnImpactSparks(wp, primaryHex, sparkCount ?? 8, false, s, speedMult);
    }
  }

  private spawnBeamOrRune(
    origin: THREE.Vector3,
    targets: THREE.Vector3[],
    isFrost: boolean,
    s: number,
    primaryHex?: number,
    speedMult = 1,
    sparkCount?: number
  ): void {
    const col = primaryHex ?? (isFrost ? 0x67e8f9 : 0xc084fc);
    for (const wp of targets) {
      const grp = new THREE.Group();
      const pillarMat = new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: new THREE.Color(col).multiplyScalar(1.7),
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pillar = new THREE.Sprite(pillarMat);
      pillar.scale.set(0.95 * s, 3.2 * s, 1);
      pillar.position.set(wp.x, wp.y + 1.5, wp.z);
      grp.add(pillar);

      const ringMat = new THREE.MeshBasicMaterial({
        map: getShockRingTexture(),
        color: new THREE.Color(col).multiplyScalar(1.7),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const rune = new THREE.Mesh(new THREE.PlaneGeometry(1.65 * s, 1.65 * s), ringMat);
      rune.rotation.x = -Math.PI / 2;
      rune.position.set(wp.x, wp.y + 0.12, wp.z);
      grp.add(rune);

      this.addEffect(grp, 0.54 / speedMult, (t) => {
        const w = (1.1 - t * 0.45) * s;
        pillar.scale.set(w, (1.4 + t * 2.2) * s, 1);
        rune.rotation.z = t * 4.2;
        rune.scale.setScalar(0.7 + t * 0.65);
        pillarMat.opacity = (1 - t) * 0.92;
        ringMat.opacity = (1 - t) * 0.86;
      });
      this.spawnImpactSparks(wp, col, sparkCount ?? 10, true, s, speedMult);
    }
    this.spawnImpactFlash(origin, col, s * 0.8, speedMult);
  }

  private spawnShockwaveBurst(
    origin: THREE.Vector3,
    center: THREE.Vector3,
    targets: THREE.Vector3[],
    isNeigong: boolean,
    s: number,
    primaryHex?: number,
    speedMult = 1,
    sparkCount?: number
  ): void {
    const col = primaryHex ?? (isNeigong ? 0xfacc15 : 0xff9f1c);
    const mat = new THREE.MeshBasicMaterial({
      map: getShockRingTexture(),
      color: new THREE.Color(col).multiplyScalar(1.85),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const wave = new THREE.Mesh(new THREE.PlaneGeometry(1.6 * s, 1.6 * s), mat);
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(center.x, center.y + 0.45, center.z);
    this.addEffect(wave, 0.54 / speedMult, (t) => {
      wave.scale.setScalar(0.55 + t * (isNeigong ? 2.1 : 1.65));
      mat.opacity = (1 - t) * 0.95;
    });

    if (origin.distanceToSquared(center) > 0.25) {
      this.spawnImpactFlash(origin, col, s * 0.7, speedMult);
    }
    for (const wp of targets) {
      this.spawnImpactFlash(wp, col, s, speedMult);
      this.spawnImpactSparks(wp, col, sparkCount ?? 12, false, s, speedMult);
    }
  }

  private spawnGoldenHeal(
    targets: THREE.Vector3[],
    s: number,
    primaryHex = 0x6ee7b7,
    secondaryHex = 0xfde047,
    speedMult = 1,
    sparkCount?: number
  ): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const beamMat = new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: new THREE.Color(primaryHex).multiplyScalar(1.55),
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beam = new THREE.Sprite(beamMat);
      beam.scale.set(1.15 * s, 3.0 * s, 1);
      beam.position.set(wp.x, wp.y + 1.4, wp.z);
      grp.add(beam);

      const ringMat = new THREE.MeshBasicMaterial({
        map: getShockRingTexture(),
        color: new THREE.Color(secondaryHex).multiplyScalar(1.5),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.35 * s, 1.35 * s), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wp.x, wp.y + 0.14, wp.z);
      grp.add(ring);

      this.addEffect(grp, 0.78 / speedMult, (t) => {
        const pulse = Math.sin(t * Math.PI);
        beam.scale.set((1.0 + pulse * 0.35) * s, (2.2 + t * 1.1) * s, 1);
        ring.scale.setScalar(0.75 + t * 0.7);
        beamMat.opacity = pulse * 0.85;
        ringMat.opacity = pulse * 0.85;
      });
      this.spawnImpactSparks(wp, secondaryHex, sparkCount ?? 10, true, s, speedMult);
    }
  }

  private spawnPoisonMist(
    targets: THREE.Vector3[],
    s: number,
    primaryHex = 0xc084fc,
    secondaryHex = 0x4ade80,
    speedMult = 1,
    sparkCount?: number
  ): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const puffs: Array<{ sprite: THREE.Sprite; mat: THREE.SpriteMaterial; ox: number; oz: number }> = [];
      for (let i = 0; i < 4; i++) {
        const mat = new THREE.SpriteMaterial({
          map: getGlowTexture(),
          color: new THREE.Color(i % 2 === 0 ? primaryHex : secondaryHex).multiplyScalar(1.25),
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        const a = (i / 4) * Math.PI * 2;
        const ox = Math.cos(a) * 0.28 * s;
        const oz = Math.sin(a) * 0.28 * s;
        sprite.position.set(wp.x + ox, wp.y + 0.75, wp.z + oz);
        sprite.scale.setScalar(0.9 * s);
        grp.add(sprite);
        puffs.push({ sprite, mat, ox, oz });
      }
      this.addEffect(grp, 0.78 / speedMult, (t) => {
        for (let i = 0; i < puffs.length; i++) {
          const p = puffs[i];
          p.sprite.scale.setScalar((0.75 + t * 0.95) * s);
          p.sprite.position.y = wp.y + 0.7 + t * 0.75 + i * 0.08;
          p.mat.opacity = Math.sin(t * Math.PI) * 0.68;
        }
      });
      this.spawnImpactSparks(wp, primaryHex, sparkCount ?? 8, true, s, speedMult);
    }
  }

  private spawnImpactSparks(
    wp: THREE.Vector3,
    colorHex: number,
    count: number,
    riseUp = false,
    s = 1.0,
    speedMult = 1
  ): void {
    count = Math.max(3, Math.round(count * this.jyx2Vfx.particleDensity));
    const positions = new Float32Array(count * 3);
    const velocities: number[] = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = wp.x;
      positions[i * 3 + 1] = wp.y + (riseUp ? 0.25 : 0.95);
      positions[i * 3 + 2] = wp.z;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (riseUp ? 0.55 + Math.random() * 0.65 : 1.55 + Math.random() * 1.65) * s;
      velocities.push(
        Math.cos(a) * spd,
        riseUp ? 2.0 + Math.random() * 1.6 : 0.9 + Math.random() * 1.9,
        Math.sin(a) * spd
      );
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: getGlowTexture(),
      color: new THREE.Color(colorHex).multiplyScalar(1.75),
      size: 0.26 * s,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    this.addEffect(pts, 0.52 / speedMult, (t) => {
      const attr = geo.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        arr[i * 3] = wp.x + velocities[i * 3] * t * 0.58;
        arr[i * 3 + 1] =
          wp.y + (riseUp ? 0.25 : 0.95) + velocities[i * 3 + 1] * t * 0.62 - (riseUp ? 0 : t * t * 1.35);
        arr[i * 3 + 2] = wp.z + velocities[i * 3 + 2] * t * 0.58;
      }
      attr.needsUpdate = true;
      mat.opacity = 1 - t;
    });
  }

  /** Battle-wide looping effects (weather…) centred on `pos`; an empty list stops them. */
  public setAmbient(ids: readonly string[], pos: THREE.Vector3): void {
    this.jyx2Vfx.setAmbient(ids, pos);
  }

  public update(dt: number, camera?: THREE.Camera): void {
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const s = this.scheduled[i];
      s.remainingSec -= dt;
      if (s.remainingSec <= 0) {
        if (s.tilePositions && s.tilePositions.length > 0) {
          this.jyx2Vfx.spawnArea(s.prefabId, s.tilePositions, s.opts);
        } else {
          this.jyx2Vfx.spawn(s.prefabId, s.worldPos, s.opts);
        }
        this.scheduled.splice(i, 1);
      }
    }
    this.jyx2Vfx.update(dt, camera);

    if (this.slashLightDuration > 0) {
      this.slashLightAge += dt;
      if (this.slashLightAge >= this.slashLightDuration) {
        this.slashLight.intensity = 0;
        this.slashLightDuration = 0;
      } else {
        const t = this.slashLightAge / this.slashLightDuration;
        this.slashLight.intensity = (1 - t) * this.slashLightBaseIntensity;
      }
    }

    for (let i = this.active.length - 1; i >= 0; i--) {
      const vfx = this.active[i];
      vfx.age += dt;
      const t = Math.min(1, vfx.age / vfx.duration);
      vfx.update(t);
      if (vfx.age >= vfx.duration) {
        this.hostGroup.remove(vfx.mesh);
        disposeObjectSubtree(vfx.mesh);
        this.active.splice(i, 1);
      }
    }
  }

  public clear(): void {
    this.scheduled.length = 0;
    this.jyx2Vfx.clear();
    this.slashLight.intensity = 0;
    this.slashLightDuration = 0;
    this.slashLightAge = 0;
    for (const vfx of this.active) {
      this.hostGroup.remove(vfx.mesh);
      disposeObjectSubtree(vfx.mesh);
    }
    this.active.length = 0;
  }
}
