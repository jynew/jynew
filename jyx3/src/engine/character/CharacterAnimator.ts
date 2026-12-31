import * as THREE from 'three';
import { isLocalModAssetPath, resolveModAssetUrlAsync } from '../../assets/assetResolver';
import { getCustomClips, parseCustomClipRef } from '../../assets/customClips';
import { getModelProfile, stripModelVariant } from '../../assets/modelProfiles';
import type { CustomSkillMotionClips, ModelProfile } from '../../core/schema/modSchema';
import { loadCachedTexture, loadNativeModelAsset } from '../core/AssetCache';
import type { AnimatedCharacterHandle, CharacterClipKey } from '../core/types';
import {
  applyCharacterClipMap,
  createCharacterMotion,
  findClipByName,
} from './CharacterMotion';
import {
  loadAndAdaptCustomClip,
  resolveCustomClipDef,
} from './CustomClipLibrary';
import { connectAvatarMotions } from './HumanoidRetargeter';
import {
  connectJyx2Motions,
  jyx2ModelName,
  loadJyx2MotionBank,
  peekJyx2MotionBank,
  type Jyx2MotionBank,
} from './Jyx2MotionBank';
import {
  applyNativeWuxiaMaterials,
  type NativeShaderUniformRef,
} from '../pipeline/NativeMaterialSystem';
import {
  createSpringBoneSolver,
  type SpringBoneSolverHandle,
} from './SpringBoneSolver';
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

/**
 * MOD-local texture paths resolved the way GLBs are. The sync resolver only knows assets that were
 * already cached, so a MOD installed from a zip or the workshop would load a missing texture and the
 * re-skinned model would render black.
 */
async function resolveMaterialTextures(
  textures: ModelProfile['materialTextures']
): Promise<ModelProfile['materialTextures']> {
  if (!textures) return textures;
  const entries = await Promise.all(
    Object.entries(textures).map(async ([name, url]) => {
      if (!isLocalModAssetPath(url)) return [name, url] as const;
      try {
        return [name, await resolveModAssetUrlAsync(url)] as const;
      } catch {
        return [name, url] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

/** Swap the base-colour map of the named materials (a MOD re-skin). Materials are cloned per actor. */
function applyMaterialTextures(root: THREE.Object3D, textures: ModelProfile['materialTextures']): void {
  if (!textures || Object.keys(textures).length === 0) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const swap = (mat: THREE.Material) => {
      const url = textures[mat.name] ?? textures['*'];
      if (!url || !('map' in mat)) return mat;
      const next = mat.clone() as THREE.Material & { map: THREE.Texture | null };
      next.map = loadCachedTexture(url);
      next.userData = { ...mat.userData, _sharedCachedMaterial: false };
      return next;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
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
  opts: { maxAnisotropy?: number; enableOutlines?: boolean; battle?: boolean } = {}
): Promise<AnimatedCharacterHandle> {
  const profile = getModelProfile(modelUrl);
  const model = profile?.motionRig ?? jyx2ModelName(modelUrl);
  const avatarCfg = profile?.humanoidAvatar;
  const hasAvatar = Boolean(
    avatarCfg && avatarCfg.enabled !== false && Object.keys(avatarCfg.boneMap ?? {}).length >= 3
  );
  const needsBank = Boolean(model || hasAvatar);
  // Never block character GLB visibility on the 3.7 MB motion.bin download (even in battle on slow
  // mobile networks): mount the character immediately and hot-attach the JYX2 motion bank on arrival.
  const bankNow = needsBank ? peekJyx2MotionBank() : null;
  if (needsBank && !bankNow) {
    void loadJyx2MotionBank();
  }
  const [loaded, bank, materialTextures] = await Promise.all([
    loadNativeModelAsset(stripModelVariant(modelUrl)),
    Promise.resolve(bankNow),
    resolveMaterialTextures(profile?.materialTextures),
  ]);
  const wrapper = new THREE.Group();
  const cloned = loaded.root;
  // The battle transform restores the exporter's outer transform of that exact GLB.
  const urlModel = jyx2ModelName(modelUrl);
  if (opts.battle && urlModel) bank?.applyBattleTransform(urlModel, cloned);
  applyMaterialTextures(cloned, materialTextures);

  const hitFlashRefs: NativeShaderUniformRef[] = [];
  applyNativeWuxiaMaterials(cloned, {
    defaultShader: 'character',
    maxAnisotropy: opts.maxAnisotropy ?? 16,
    enableOutlines: opts.enableOutlines ?? true,
    onShaderCreated: (_mat, refs) => {
      if (refs.uHitFlash) hitFlashRefs.push(refs);
    },
  });

  // `setFromObject` skins with each bone's world matrix but reaches a skin before the bones beside it:
  // on a fresh clone they are stale, and a rig with a scaled bind pose measured metres off the ground.
  cloned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  if (!box.isEmpty() && Number.isFinite(box.min.y) && Math.abs(box.min.y) > 0.08) {
    cloned.position.y -= box.min.y;
  }
  // A heavy contact shadow can swallow small ground-dwelling creatures.
  const lowProfile = opts.battle && model && !box.isEmpty() && box.max.y - box.min.y < 0.32;
  const posture = new THREE.Group();
  posture.name = 'CharacterPosture';
  posture.add(cloned);
  wrapper.add(posture);

  // Soft grounded contact shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: lowProfile ? 0.5 : 0.85,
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

  const needsExternalClipMixer = Boolean(
    profile?.clipMap || profile?.skillClipMap || getCustomClips().length > 0
  );
  const motion = createCharacterMotion(
    cloned,
    loaded.animations,
    profile?.clipMap,
    needsBank || needsExternalClipMixer
  );
  const { mixer, actions } = motion;
  const baseBuiltInActions: Partial<Record<CharacterClipKey, THREE.AnimationAction>> = { ...actions };
  const adaptedCustomClips = new Map<string, THREE.AnimationClip>();
  let equipSeq = 0;
  let idleSeq = 0;
  let clipMapSeq = 0;

  const bindCustomClipRef = (
    slot: CharacterClipKey,
    rawRef: string | undefined,
    isCurrent: () => boolean,
    opts?: { replayIfActive?: boolean }
  ): boolean => {
    if (!mixer || !rawRef) return false;
    const clipDef = resolveCustomClipDef(rawRef);
    if (!clipDef) return false;
    const cacheKey = `${clipDef.id}::${clipDef.glbPath}::${clipDef.clipName ?? ''}`;
    const cached = adaptedCustomClips.get(cacheKey);
    if (cached) {
      actions[slot] = mixer.clipAction(cached);
      if (opts?.replayIfActive && motion.currentAnim === slot) {
        motion.play(slot, false, undefined, { fadeDuration: 0.1 });
      }
      return true;
    }
    void loadAndAdaptCustomClip(clipDef, cloned, {
      targetAvatar: hasAvatar ? avatarCfg : undefined,
    }).then((adapted) => {
      if (!adapted || !mixer || !isCurrent()) return;
      adaptedCustomClips.set(cacheKey, adapted);
      actions[slot] = mixer.clipAction(adapted);
      if (opts?.replayIfActive && motion.currentAnim === slot) {
        motion.play(slot, false, undefined, { fadeDuration: 0.1 });
      }
    });
    return true;
  };

  const applyClipMapWithLibrary = () => {
    applyCharacterClipMap(mixer, loaded.animations, actions, profile?.clipMap);
    if (!profile?.clipMap || !mixer) return;
    const seq = ++clipMapSeq;
    for (const [slot, val] of Object.entries(profile.clipMap)) {
      if (parseCustomClipRef(val)) {
        bindCustomClipRef(slot as CharacterClipKey, val, () => clipMapSeq === seq, {
          replayIfActive: true,
        });
      }
    }
  };

  let source =
    bank && mixer
      ? model
        ? connectJyx2Motions(model, bank, mixer, actions)
        : hasAvatar && avatarCfg
          ? connectAvatarMotions(cloned, avatarCfg, bank, mixer, actions)
          : null
      : null;
  if (source) applyClipMapWithLibrary();
  else applyClipMapWithLibrary();
  if (source?.locomotion) motion.play('idle', false, undefined, { fadeDuration: 0 });
  let turn = 0;
  let preferredIdleClip: string | undefined;
  let customLoopAction: THREE.AnimationAction | null = null;
  let lastEquipArgs: Parameters<typeof equipBattleSkill> | null = null;

  const equipBattleSkill = (
    modId: string,
    id?: string,
    name?: string,
    skillMotion?: Partial<Record<'idle' | 'move' | 'attack' | 'hurt' | 'stun', number>>,
    customMotionClips?: CustomSkillMotionClips
  ): boolean => {
    const seq = ++equipSeq;
    lastEquipArgs = [modId, id, name, skillMotion, customMotionClips];
    let sampledAttack = false;
    if (source) {
      sampledAttack = source.equip(modId, id, name, skillMotion);
    } else {
      // Restore custom GLB base slots before applying skill overrides
      for (const k of ['battle_idle', 'run', 'attack', 'hit', 'stun'] as const) {
        if (baseBuiltInActions[k]) actions[k] = baseBuiltInActions[k];
        else delete actions[k];
      }
    }
    applyClipMapWithLibrary();
    const perModel = id ? profile?.skillClipMap?.[id] : undefined;
    const pickClip = (k: keyof CustomSkillMotionClips) => perModel?.[k] ?? customMotionClips?.[k];
    const bindCustom = (slot: CharacterClipKey, clipName?: string): boolean => {
      if (!mixer || !clipName) return false;
      if (parseCustomClipRef(clipName)) {
        return bindCustomClipRef(slot, clipName, () => equipSeq === seq, {
          replayIfActive: slot === 'battle_idle' || slot === 'run',
        });
      }
      const clip = findClipByName(loaded.animations, clipName);
      if (!clip) return false;
      actions[slot] = mixer.clipAction(clip);
      return true;
    };
    bindCustom('battle_idle', pickClip('idle'));
    bindCustom('run', pickClip('move'));
    bindCustom('hit', pickClip('hurt'));
    bindCustom('stun', pickClip('stun'));
    const customAttackBound = bindCustom('attack', pickClip('attack'));
    return customAttackBound || sampledAttack;
  };

  const applyIdleAnimation = (clipName?: string) => {
    const seq = ++idleSeq;
    preferredIdleClip = clipName?.trim() || undefined;
    if (!mixer) return;
    if (customLoopAction) {
      customLoopAction.stop();
      customLoopAction = null;
    }
    if (preferredIdleClip === 'none') {
      mixer.timeScale = 1;
      motion.play('idle', false, undefined, { fadeDuration: 0, startTime: 0 });
      mixer.setTime(0);
      mixer.timeScale = 0;
      return;
    }
    mixer.timeScale = 1;
    if (!preferredIdleClip) {
      motion.play('idle', false, undefined, { fadeDuration: 0.12 });
      return;
    }
    if (parseCustomClipRef(preferredIdleClip)) {
      const clipDef = resolveCustomClipDef(preferredIdleClip);
      if (clipDef) {
        const cacheKey = `${clipDef.id}::${clipDef.glbPath}::${clipDef.clipName ?? ''}`;
        const playLoop = (clip: THREE.AnimationClip) => {
          if (!mixer || idleSeq !== seq) return;
          mixer.stopAllAction();
          const act = mixer.clipAction(clip);
          act.setLoop(THREE.LoopRepeat, Infinity);
          act.reset().play();
          customLoopAction = act;
        };
        const cached = adaptedCustomClips.get(cacheKey);
        if (cached) {
          playLoop(cached);
        } else {
          void loadAndAdaptCustomClip(clipDef, cloned, {
            targetAvatar: hasAvatar ? avatarCfg : undefined,
          }).then((adapted) => {
            if (!adapted) return;
            adaptedCustomClips.set(cacheKey, adapted);
            playLoop(adapted);
          });
        }
        return;
      }
    }
    const asKey = preferredIdleClip as CharacterClipKey;
    if (actions[asKey]) {
      motion.play(asKey, false, undefined, { fadeDuration: 0.12 });
      return;
    }
    const lowerTarget = preferredIdleClip.toLowerCase();
    const rawClip = loaded.animations.find(
      (c) => c.name === preferredIdleClip || c.name.toLowerCase() === lowerTarget
    );
    if (rawClip) {
      mixer.stopAllAction();
      const act = mixer.clipAction(rawClip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.reset().play();
      customLoopAction = act;
      return;
    }
    if (handle.bindStoryController) {
      const bound = handle.bindStoryController(preferredIdleClip);
      if (bound) {
        motion.play('idle', false, undefined, { fadeDuration: 0.12 });
        return;
      }
    }
    motion.play(asKey, false, undefined, { fadeDuration: 0.12 });
  };

  let flashTimer = 0;
  let flashDur = 0.25;
  const weaponController = createCharacterWeaponController(cloned, modelUrl);
  let springSolver: SpringBoneSolverHandle | null = createSpringBoneSolver(
    cloned,
    profile?.springBones,
    profile?.springColliders
  );

  const handle: AnimatedCharacterHandle = {
    group: wrapper,
    modelRoot: cloned,
    ringMesh,
    contactShadow,
    mixer,
    actions,
    get currentAnim() { return motion.currentAnim; },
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
    listAnimations() {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const key of Object.keys(actions)) {
        if (actions[key as CharacterClipKey] && !seen.has(key)) {
          seen.add(key);
          out.push(key);
        }
      }
      for (const clip of loaded.animations) {
        const name = clip.name?.trim();
        if (name && !seen.has(name)) {
          seen.add(name);
          out.push(name);
        }
      }
      return out;
    },
    setIdleAnimation(clipName?: string) {
      applyIdleAnimation(clipName);
    },
    triggerHitFlash(colorHex = 0xfff0c0, duration = 0.28) {
      flashTimer = duration;
      flashDur = Math.max(0.05, duration);
      for (const r of hitFlashRefs) {
        r.uHitFlashColor?.value.setHex(colorHex);
        if (r.uHitFlash) r.uHitFlash.value = 1.0;
      }
    },
    equipBattleSkill: mixer ? equipBattleSkill : undefined,
    bindStoryController: source?.controller,
    play(name, once, cb, options) {
      if (name === 'die') source?.die();
      motion.play(name, once, cb, options);
    },
    setLocomotion(sprinting, speedRatio, turnAmount) {
      const clampedRatio = THREE.MathUtils.clamp(speedRatio, 0.25, 2.4);
      if (source?.locomotion) {
        const baseRate = sprinting ? 1.42 : 1;
        motion.play(sprinting ? 'run' : 'walk', false, undefined, {
          timeScale: baseRate * clampedRatio,
        });
        return;
      }
      turn = THREE.MathUtils.clamp(turnAmount, -1, 1);
      motion.play(sprinting ? 'run' : 'walk');
      const clip = sprinting ? actions.run ?? actions.walk : actions.walk ?? actions.run;
      const tempo = sprinting && !actions.run ? 1.42 : !sprinting && !actions.walk ? 0.8 : 1;
      clip?.setEffectiveTimeScale(tempo * clampedRatio);
    },
    setSpringConfig(springBones, springColliders) {
      springSolver?.dispose();
      springSolver = createSpringBoneSolver(cloned, springBones, springColliders);
    },
    resetSpringBones() {
      springSolver?.reset();
    },
    update(dt: number, windStrength?: number) {
      motion.update(dt);
      // Keep the contact patch, selection ring and gameplay root level.
      const sprint = motion.currentAnim === 'run';
      const moving = sprint || motion.currentAnim === 'walk';
      if (!moving) turn = 0;
      if (!source?.locomotion) posture.rotation.x = THREE.MathUtils.damp(posture.rotation.x, sprint ? 0.087 : moving ? 0.025 : 0, 14, dt);
      posture.rotation.z = THREE.MathUtils.damp(posture.rotation.z, -turn * (sprint ? 0.105 : 0.059), 12, dt);
      if (springSolver) {
        springSolver.update(dt, windStrength);
      }
      if (flashTimer > 0) {
        flashTimer = Math.max(0, flashTimer - dt);
        const val = flashTimer / flashDur;
        for (const r of hitFlashRefs) {
          if (r.uHitFlash) r.uHitFlash.value = val * 0.85;
        }
      }
    },
  };

  if (needsBank && !bank && mixer) {
    void loadJyx2MotionBank().then((loadedBank: Jyx2MotionBank | null) => {
      if (!loadedBank || !wrapper.parent) return;
      if (opts.battle && urlModel) {
        loadedBank.applyBattleTransform(urlModel, cloned);
      }
      source = model
        ? connectJyx2Motions(model, loadedBank, mixer, actions)
        : hasAvatar && avatarCfg
          ? connectAvatarMotions(cloned, avatarCfg, loadedBank, mixer, actions)
          : null;
      if (!source) return;
      applyClipMapWithLibrary();
      handle.equipBattleSkill = equipBattleSkill;
      handle.bindStoryController = source.controller;
      if (lastEquipArgs) equipBattleSkill(...lastEquipArgs);
      if (source.locomotion) {
        if (preferredIdleClip) {
          applyIdleAnimation(preferredIdleClip);
        } else {
          const cur = motion.currentAnim;
          if (opts.battle) {
            motion.play(cur === 'die' ? 'die' : 'battle_idle', cur === 'die', undefined, {
              fadeDuration: 0.12,
              clampWhenFinished: cur === 'die',
            });
          } else {
            motion.play(cur === 'walk' || cur === 'run' ? cur : 'idle', false, undefined, { fadeDuration: 0.15 });
          }
        }
      }
    });
  }

  return handle;
}
