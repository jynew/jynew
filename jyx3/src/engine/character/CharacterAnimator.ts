import * as THREE from 'three';
import { loadNativeModelAsset } from '../core/AssetCache';
import type { AnimatedCharacterHandle, CharacterClipKey } from '../core/types';
import {
  applyNativeWuxiaMaterials,
  type NativeShaderUniformRef,
} from '../pipeline/NativeMaterialSystem';

function createSoftContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(8, 10, 14, 0.58)');
  grad.addColorStop(0.55, 'rgba(8, 10, 14, 0.25)');
  grad.addColorStop(1, 'rgba(8, 10, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
function getContactShadowTexture(): THREE.CanvasTexture {
  if (!sharedShadowTex) sharedShadowTex = createSoftContactShadowTexture();
  return sharedShadowTex;
}

/**
 * Loads an animated GLB/FBX character onto the Three.js Native pipeline,
 * attaching a soft contact shadow, ground selection ring, and hit-flash uniform control.
 */
export async function loadNativeCharacter(
  modelUrl: string,
  ringColor = 0xf59e0b,
  opts: { maxAnisotropy?: number; enableOutlines?: boolean } = {}
): Promise<AnimatedCharacterHandle> {
  const loaded = await loadNativeModelAsset(modelUrl);
  const wrapper = new THREE.Group();
  const cloned = loaded.root;

  const hitFlashRefs: NativeShaderUniformRef[] = [];
  applyNativeWuxiaMaterials(cloned, {
    defaultShader: 'character',
    maxAnisotropy: opts.maxAnisotropy ?? 16,
    enableOutlines: opts.enableOutlines ?? true,
    onShaderCreated: (_mat, refs) => {
      if (refs.uHitFlash) hitFlashRefs.push(refs);
    },
  });

  const box = new THREE.Box3().setFromObject(cloned);
  if (!box.isEmpty() && Number.isFinite(box.min.y) && Math.abs(box.min.y) > 0.08) {
    cloned.position.y -= box.min.y;
  }
  wrapper.add(cloned);

  // Soft grounded contact shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.025;
  wrapper.add(contactShadow);

  // Optional selection / battle team indicator ring
  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.46, 0.58, 28),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.04;
  ringMesh.visible = false;
  wrapper.add(ringMesh);

  let mixer: THREE.AnimationMixer | null = null;
  const actions: AnimatedCharacterHandle['actions'] = {};
  const allActions: THREE.AnimationAction[] = [];
  let finishCb: (() => void) | undefined;

  if (loaded.animations.length > 0) {
    mixer = new THREE.AnimationMixer(cloned);
    for (const clip of loaded.animations) {
      const lower = clip.name.toLowerCase();
      const action = mixer.clipAction(clip);
      allActions.push(action);
      if (lower === 'bigmapidle1') actions.bigmap_idle1 = action;
      else if (lower === 'bigmapidle2') actions.bigmap_idle2 = action;
      else if (lower === 'battleidle') actions.battle_idle = action;
      else if (lower === 'swordattack') actions.sword_attack = action;
      else if (lower === 'useitem') actions.use_item = action;
      else if (lower === 'anqi') actions.anqi = action;
      else if (lower === 'idle' || lower.includes('idle') || lower.includes('stand')) {
        if (!actions.idle) actions.idle = action;
      } else if (
        lower === 'walk' ||
        lower.includes('walk') ||
        lower.includes('move') ||
        lower.includes('run')
      ) {
        if (!actions.walk) actions.walk = action;
      } else if (lower === 'attack' || lower.includes('attack') || lower.includes('magic')) {
        if (!actions.attack) actions.attack = action;
      } else if (lower === 'behit' || lower.includes('hit')) {
        if (!actions.hit) actions.hit = action;
      } else if (lower === 'die' || lower.includes('die') || lower.includes('death')) {
        if (!actions.die) actions.die = action;
      }
    }

    mixer.addEventListener('finished', () => {
      if (finishCb) {
        const cb = finishCb;
        finishCb = undefined;
        cb();
      }
    });

    if (actions.idle) {
      actions.idle.play();
    } else {
      mixer.clipAction(loaded.animations[0]).play();
    }
  }

  let flashTimer = 0;
  let flashDur = 0.25;

  const handle: AnimatedCharacterHandle = {
    group: wrapper,
    modelRoot: cloned,
    ringMesh,
    contactShadow,
    mixer,
    actions,
    currentAnim: actions.idle ? 'idle' : '',
    setTimeScale(scale: number) {
      if (mixer) mixer.timeScale = scale;
    },
    triggerHitFlash(colorHex = 0xfff0c0, duration = 0.28) {
      flashTimer = duration;
      flashDur = Math.max(0.05, duration);
      for (const r of hitFlashRefs) {
        r.uHitFlashColor?.value.setHex(colorHex);
        if (r.uHitFlash) r.uHitFlash.value = 1.0;
      }
    },
    play(name: CharacterClipKey, loopOnce = false, onFinished?: () => void) {
      if (!mixer) return;
      const mappedName: CharacterClipKey = name === 'run' ? 'walk' : name;
      const target =
        actions[mappedName] ??
        (mappedName === 'battle_idle' ||
        mappedName === 'bigmap_idle1' ||
        mappedName === 'bigmap_idle2'
          ? actions.idle
          : mappedName === 'sword_attack' || mappedName === 'use_item' || mappedName === 'anqi'
            ? actions.attack
            : actions.idle);
      if (!target) return;
      if (handle.currentAnim === name && !loopOnce) return;

      for (const a of allActions) {
        if (a !== target && a.isRunning()) {
          a.fadeOut(0.14);
        }
      }
      finishCb = loopOnce ? onFinished : undefined;
      target.enabled = true;
      target.stopFading();
      target.setEffectiveWeight(1.0);
      target.reset();
      target.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
      target.clampWhenFinished = loopOnce;
      target.timeScale = name === 'run' ? 1.38 : 1.0;
      target.fadeIn(0.14).play();
      handle.currentAnim = name;
    },
    update(dt: number) {
      if (mixer) mixer.update(dt);
      if (flashTimer > 0) {
        flashTimer = Math.max(0, flashTimer - dt);
        const val = flashTimer / flashDur;
        for (const r of hitFlashRefs) {
          if (r.uHitFlash) r.uHitFlash.value = val * 0.85;
        }
      }
    },
  };

  return handle;
}
