import * as THREE from 'three';
import { loadNativeModelAsset } from '../core/AssetCache';
import type { AnimatedCharacterHandle, CharacterClipKey, PlayClipOptions } from '../core/types';
import {
  applyNativeWuxiaMaterials,
  type NativeShaderUniformRef,
} from '../pipeline/NativeMaterialSystem';
import { createCharacterWeaponController } from './WeaponMountManager';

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
  let expectedFinishAction: THREE.AnimationAction | null = null;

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
      else if (lower === 'laying') actions.laying = action;
      else if (lower === 'standup') actions.stand_up = action;
      else if (lower === 'stun') actions.stun = action;
      else if (lower === 'mazelook') actions.maze_look = action;
      else if (lower === 'lookaround') actions.look_around = action;
      else if (lower === 'lookaroundidle') actions.look_around_idle = action;
      else if (lower === 'lookleft') actions.look_left = action;
      else if (lower === 'turnaround') actions.turn_around = action;
      else if (lower === 'faint') actions.faint = action;
      else if (lower === 'drink') actions.drink = action;
      else if (lower === 'search') actions.search = action;
      else if (lower === 'pullsword') actions.pull_sword = action;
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

    mixer.addEventListener('finished', (event: { action: THREE.AnimationAction }) => {
      if (finishCb && (!expectedFinishAction || event.action === expectedFinishAction)) {
        const cb = finishCb;
        finishCb = undefined;
        expectedFinishAction = null;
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
  const weaponController = createCharacterWeaponController(cloned, modelUrl);

  const handle: AnimatedCharacterHandle = {
    group: wrapper,
    modelRoot: cloned,
    ringMesh,
    contactShadow,
    mixer,
    actions,
    currentAnim: actions.idle ? 'idle' : '',
    modelUrl,
    mountWeapon(weaponCode, weaponOpts) {
      return weaponController.mountWeapon(weaponCode, {
        ...weaponOpts,
        modelUrl: weaponOpts?.modelUrl ?? modelUrl,
      });
    },
    unmountWeapon() {
      weaponController.unmountWeapon();
    },
    getMountedWeaponCode() {
      return weaponController.getCurrentWeaponCode();
    },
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
    play(
      name: CharacterClipKey,
      loopOnce = false,
      onFinished?: () => void,
      opts: PlayClipOptions = {}
    ) {
      if (!mixer) return;
      const mappedName: CharacterClipKey = name === 'run' ? 'walk' : name;
      const resolveFallback = (key: CharacterClipKey): THREE.AnimationAction | undefined => {
        if (actions[key]) return actions[key];
        switch (key) {
          case 'battle_idle':
          case 'bigmap_idle1':
          case 'bigmap_idle2':
          case 'look_around_idle':
          case 'turn_around':
            return actions.idle;
          case 'look_around':
          case 'maze_look':
          case 'look_left':
            return actions.look_around_idle ?? actions.bigmap_idle2 ?? actions.idle;
          case 'laying':
            return actions.faint ?? actions.die ?? actions.idle;
          case 'stand_up':
            return actions.bigmap_idle1 ?? actions.idle;
          case 'stun':
            return actions.hit ?? actions.idle;
          case 'faint':
            return actions.die ?? actions.idle;
          case 'pull_sword':
          case 'sword_attack':
          case 'use_item':
          case 'anqi':
            return actions.attack ?? actions.idle;
          case 'drink':
          case 'search':
            return actions.use_item ?? actions.idle;
          default:
            return actions.idle;
        }
      };
      const target = resolveFallback(mappedName);
      if (!target) return;
      if (handle.currentAnim === name && !loopOnce && !opts.forceRestart) return;

      const instantCut = opts.fadeDuration !== undefined && opts.fadeDuration <= 0.02;
      const fade = instantCut ? 0 : Math.max(0.02, opts.fadeDuration ?? 0.14);
      for (const a of allActions) {
        if (a !== target && (a.isRunning() || a.enabled || a.getEffectiveWeight() > 0.001)) {
          a.paused = false;
          if (instantCut) a.stop();
          else a.fadeOut(fade);
        }
      }
      finishCb = loopOnce ? onFinished : undefined;
      expectedFinishAction = loopOnce ? target : null;
      target.enabled = true;
      target.stopFading();
      target.setEffectiveWeight(1.0);
      target.reset();
      if (typeof opts.startTime === 'number' && opts.startTime > 0) {
        const dur = target.getClip()?.duration ?? 0;
        target.time = dur > 0 ? Math.min(opts.startTime, Math.max(0, dur - 0.05)) : 0;
      }
      target.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
      target.clampWhenFinished = opts.clampWhenFinished ?? loopOnce;
      target.timeScale = opts.timeScale ?? (name === 'run' ? 1.38 : 1.0);
      if (instantCut) {
        target.play();
      } else {
        target.fadeIn(fade).play();
      }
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
