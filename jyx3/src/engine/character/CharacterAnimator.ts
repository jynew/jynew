import * as THREE from 'three';
import { loadNativeModelAsset } from '../core/AssetCache';
import type {
  AnimatedCharacterHandle,
  CharacterClipKey,
  PlayClipOptions,
  VisualStyle,
} from '../core/types';
import {
  applyNativeWuxiaMaterials,
  type NativeShaderUniformRef,
} from '../pipeline/NativeMaterialSystem';
import {
  createWuxiaHeroSword,
  findHumanoidBones,
  VerletSilkRibbon,
  type WuxiaHeroSwordHandle,
} from './HeroAttachments';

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
  opts: {
    maxAnisotropy?: number;
    enableOutlines?: boolean;
    visualStyle?: VisualStyle;
    attachHeroGear?: boolean;
    startWeaponDrawn?: boolean;
  } = {}
): Promise<AnimatedCharacterHandle> {
  const loaded = await loadNativeModelAsset(modelUrl);
  const wrapper = new THREE.Group();
  const cloned = loaded.root;

  const hitFlashRefs: NativeShaderUniformRef[] = [];
  const visualStyle = opts.visualStyle ?? 'nextgen_aa';
  applyNativeWuxiaMaterials(cloned, {
    defaultShader: 'character',
    maxAnisotropy: opts.maxAnisotropy ?? 8,
    enableOutlines: opts.enableOutlines ?? visualStyle === 'classic',
    visualStyle,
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
  let animElapsed = 0;

  // Procedural motion & bespoke hero gear (active in nextgen_aa)
  const bones = findHumanoidBones(cloned);
  const isNextGen = visualStyle === 'nextgen_aa';
  let heroSword: WuxiaHeroSwordHandle | null = null;
  let silkRibbon: VerletSilkRibbon | null = null;
  if (isNextGen && opts.attachHeroGear) {
    heroSword = createWuxiaHeroSword();
    heroSword.attachToSkeleton(bones, cloned);
    heroSword.setDrawn(Boolean(opts.startWeaponDrawn));

    silkRibbon = new VerletSilkRibbon();
    wrapper.add(silkRibbon.mesh);
  }

  let speedRatio = 0;
  let turnRate = 0;
  let isGrounded = true;
  let windStrength = 1.0;
  let lookTarget: THREE.Vector3 | null = null;
  let onFootstepCb: ((worldPos: THREE.Vector3, foot: 'left' | 'right') => void) | null = null;

  let smoothLean = 0;
  let smoothBank = 0;
  let smoothLookYaw = 0;
  let smoothLookPitch = 0;
  let recoilAngle = 0;
  let recoilVel = 0;

  let walkPhase = 0;
  let prevLeftFootY = Infinity;
  let prevRightFootY = Infinity;
  let prevLeftDown = false;
  let prevRightDown = false;
  let leftFootCd = 0;
  let rightFootCd = 0;

  const prevWorldPos = new THREE.Vector3();
  const curWorldPos = new THREE.Vector3();
  const moveDeltaWorld = new THREE.Vector3();
  const localVel = new THREE.Vector3();
  const localWaistAnchor = new THREE.Vector3(0, 0.94, -0.14);
  const tmpFootPos = new THREE.Vector3();
  let hasPrevWorldPos = false;

  const handle: AnimatedCharacterHandle = {
    group: wrapper,
    modelRoot: cloned,
    ringMesh,
    contactShadow,
    mixer,
    actions,
    currentAnim: actions.idle ? 'idle' : '',
    weaponTipAnchor: heroSword?.tipAnchor ?? null,
    weaponBaseAnchor: heroSword?.baseAnchor ?? null,
    setWeaponDrawn(drawn: boolean) {
      heroSword?.setDrawn(drawn);
    },
    setMotionState(state) {
      speedRatio = state.speedRatio;
      turnRate = state.turnRate;
      isGrounded = state.isGrounded ?? true;
      lookTarget = state.lookTarget ?? null;
      if (state.windStrength !== undefined) windStrength = state.windStrength;
    },
    setOnFootstep(cb) {
      onFootstepCb = cb;
    },
    setTimeScale(scale: number) {
      if (mixer) mixer.timeScale = scale;
    },
    triggerHitFlash(colorHex = 0xfff0c0, duration = 0.28) {
      flashTimer = duration;
      flashDur = Math.max(0.05, duration);
      recoilVel = -4.2;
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
      animElapsed += dt;
      if (mixer) mixer.update(dt);
      if (flashTimer > 0) {
        flashTimer = Math.max(0, flashTimer - dt);
        const val = flashTimer / flashDur;
        for (const r of hitFlashRefs) {
          if (r.uHitFlash) r.uHitFlash.value = val * 0.85;
        }
      }

      if (!isNextGen) return;

      const isIncapacitated =
        handle.currentAnim === 'laying' ||
        handle.currentAnim === 'faint' ||
        handle.currentAnim === 'die';

      // Procedural Secondary Motion Layer (breathing, momentum lean/bank, spring recoil, look-at IK)
      if (!isIncapacitated) {
        const damp = 1 - Math.exp(-10 * Math.max(0.001, dt));
        smoothLean = THREE.MathUtils.lerp(smoothLean, THREE.MathUtils.clamp(speedRatio * 0.07, 0, 0.12), damp);
        smoothBank = THREE.MathUtils.lerp(smoothBank, THREE.MathUtils.clamp(-turnRate * 0.045, -0.15, 0.15), damp);

        // Damped spring hit-recoil
        const safeDt = Math.min(0.04, dt);
        const springForce = -48 * recoilAngle - 9.5 * recoilVel;
        recoilVel += springForce * safeDt;
        recoilAngle = THREE.MathUtils.clamp(recoilAngle + recoilVel * safeDt, -0.34, 0.22);

        const breath = Math.sin(animElapsed * 2.3) * 0.018;
        if (bones.spine) {
          bones.spine.rotation.x += smoothLean * 0.55;
          bones.spine.rotation.z += smoothBank * 0.45;
        }
        if (bones.spine1) {
          bones.spine1.rotation.x += breath + smoothLean * 0.45;
        }
        if (bones.spine2) {
          bones.spine2.rotation.x += breath * 0.6 + recoilAngle;
          bones.spine2.rotation.z += smoothBank * 0.55;
        }

        // Smooth Head / Neck Look-At IK toward near interactable or focus target
        let targetYaw = 0;
        let targetPitch = 0;
        wrapper.getWorldPosition(curWorldPos);
        if (lookTarget) {
          const dx = lookTarget.x - curWorldPos.x;
          const dz = lookTarget.z - curWorldPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.25 && dist < 8.5) {
            const worldYaw = Math.atan2(dx, dz);
            const diffYaw = Math.atan2(
              Math.sin(worldYaw - wrapper.rotation.y),
              Math.cos(worldYaw - wrapper.rotation.y)
            );
            targetYaw = THREE.MathUtils.clamp(diffYaw, -0.62, 0.62);
            const dy = lookTarget.y - (curWorldPos.y + 1.45);
            targetPitch = THREE.MathUtils.clamp(-Math.atan2(dy, dist), -0.25, 0.28);
          }
        }
        const lookDamp = 1 - Math.exp(-8.5 * Math.max(0.001, dt));
        smoothLookYaw = THREE.MathUtils.lerp(smoothLookYaw, targetYaw, lookDamp);
        smoothLookPitch = THREE.MathUtils.lerp(smoothLookPitch, targetPitch, lookDamp);
        if (Math.abs(smoothLookYaw) > 0.004 || Math.abs(smoothLookPitch) > 0.004) {
          if (bones.neck) {
            bones.neck.rotation.y += smoothLookYaw * 0.38;
            bones.neck.rotation.x += smoothLookPitch * 0.35;
          }
          if (bones.head) {
            bones.head.rotation.y += smoothLookYaw * 0.62;
            bones.head.rotation.x += smoothLookPitch * 0.65;
          }
        }

        // Footstep contact events while grounded & moving
        if (onFootstepCb && isGrounded && speedRatio > 0.22) {
          leftFootCd = Math.max(0, leftFootCd - dt);
          rightFootCd = Math.max(0, rightFootCd - dt);
          if (bones.leftFoot && bones.rightFoot) {
            bones.leftFoot.getWorldPosition(tmpFootPos);
            const ly = tmpFootPos.y;
            const leftDown = ly < prevLeftFootY;
            if (prevLeftDown && !leftDown && leftFootCd <= 0) {
              leftFootCd = 0.24;
              onFootstepCb(tmpFootPos.clone(), 'left');
            }
            prevLeftDown = leftDown;
            prevLeftFootY = ly;

            bones.rightFoot.getWorldPosition(tmpFootPos);
            const ry = tmpFootPos.y;
            const rightDown = ry < prevRightFootY;
            if (prevRightDown && !rightDown && rightFootCd <= 0) {
              rightFootCd = 0.24;
              onFootstepCb(tmpFootPos.clone(), 'right');
            }
            prevRightDown = rightDown;
            prevRightFootY = ry;
          } else {
            const prevStep = Math.floor(walkPhase);
            walkPhase += dt * (2.2 + speedRatio * 1.1);
            const nextStep = Math.floor(walkPhase);
            if (nextStep !== prevStep) {
              onFootstepCb(curWorldPos.clone(), nextStep % 2 === 0 ? 'left' : 'right');
            }
          }
        }
      }

      // Verlet flowing waist sash update (clamped teleport displacement)
      if (silkRibbon) {
        wrapper.getWorldPosition(curWorldPos);
        if (!hasPrevWorldPos) {
          prevWorldPos.copy(curWorldPos);
          hasPrevWorldPos = true;
        }
        moveDeltaWorld.subVectors(curWorldPos, prevWorldPos);
        prevWorldPos.copy(curWorldPos);
        const safeDt = Math.max(0.008, dt);
        if (moveDeltaWorld.lengthSq() > 0.36) {
          localVel.set(0, 0, 0);
        } else {
          const sinY = Math.sin(wrapper.rotation.y);
          const cosY = Math.cos(wrapper.rotation.y);
          localVel.set(
            (moveDeltaWorld.x * cosY - moveDeltaWorld.z * sinY) / safeDt,
            moveDeltaWorld.y / safeDt,
            (moveDeltaWorld.x * sinY + moveDeltaWorld.z * cosY) / safeDt
          );
        }
        localWaistAnchor.set(0, isIncapacitated ? 0.25 : 0.94, isIncapacitated ? -0.18 : -0.14);
        silkRibbon.update(dt, animElapsed, localWaistAnchor, localVel, turnRate, windStrength);
      }
    },
  };

  return handle;
}
