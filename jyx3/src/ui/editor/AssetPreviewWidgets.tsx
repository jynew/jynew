import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Box,
  Grid2X2,
  Image as ImageIcon,
  Music,
  Pause,
  Play,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Upload,
  Volume2,
  Wind,
  X,
} from 'lucide-react';
import {
  isLocalModAssetPath,
  useResolvedAsset,
  useRuntimeAssetVersion,
} from '../../assets/assetResolver';
import { audioEngine, resolveModMusicPrefix } from '../../assets/audioEngine';
import {
  loadBuiltinAssetCatalog,
  type BuiltinAssetsManifest,
} from '../../assets/builtinCatalog';
import {
  getFallbackItemIconUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getPortraitUrl,
  resolveImageAssetUrl,
} from '../../assets/jyx2Assets';
import { useEscapeKey } from '../common/useEscapeKey';
import { withBasePath } from '../../platform/basePath';
import { getAffectedCells } from '../../core/battle/battleEngine';
import type {
  BattleGridConfig,
  CustomAnimationClipDef,
  CustomMaterialDef,
  HumanoidAvatarConfig,
  MaterialSlotOverride,
  ModelStyle,
  SkillDef,
  SkillVfxLayer,
  SpringBoneConfig,
  SpringColliderConfig,
} from '../../core/schema/modSchema';
import { stripModelVariant } from '../../assets/modelProfiles';
import {
  applyNativeWuxiaMaterials,
  inspectModelMaterials,
  resolveAndPrepareModelMaterials,
  type InspectedModelMaterialSlot,
} from '../../engine/pipeline/NativeMaterialSystem';
import { loadAndAdaptCustomClip } from '../../engine/character/CustomClipLibrary';
import {
  collectModelAttachNodes,
  createCharacterWeaponController,
  getResolvedWeaponCatalogWithOverlay,
  type AttachNodeInfo,
  type CharacterWeaponController,
} from '../../engine/character/WeaponMountManager';
import type { Jyx2WeaponMountSpec, WeaponCatalogOverlay } from '../../core/presets/classicWuxia/jyx2WeaponTypes';
import {
  DONOR_RIG_NAME,
  applyCalibratedTPoseToObject,
  captureRestPose,
  computeCalibratedTPose,
  restoreRestPose,
  retargetJyx2ClipToAvatar,
  type CapturedRestPose,
} from '../../engine/character/HumanoidRetargeter';
import { loadJyx2MotionBank, peekJyx2MotionBank } from '../../engine/character/Jyx2MotionBank';
import {
  collectModelBoneNames,
  createSpringBoneSolver,
  detectCandidateBodyColliders,
  detectCandidateSpringBoneRoots,
  type SpringBoneCandidate,
  type SpringBoneSolverHandle,
} from '../../engine/character/SpringBoneSolver';
import type { Jyx2VfxCatalog, Jyx2VfxPrefabDef } from '../../core/vfx/jyx2VfxTypes';
import { setEditorCustomVfxSource } from '../../assets/customVfx';
import {
  getCachedJyx2VfxPrefab,
  loadJyx2VfxCatalog,
  loadModVfxCatalog,
} from '../../engine/battle/Jyx2VfxPlayer';
import { MartialArtsVfxEngine } from '../../engine/battle/MartialArtsVfxEngine';
import {
  disposeObjectSubtree,
  loadNativeModelAsset,
} from '../../engine/core/AssetCache';
import {
  getCachedModelThumbnail,
  getCachedVfxThumbnail,
  requestModelStyleThumbnail,
  requestModelThumbnail,
  requestVfxThumbnail,
  type ThumbnailPreset,
} from '../../engine/editor/AssetThumbnailRenderer';
import {
  createGhostDepthMaterial,
  createGhostShadowMaterial,
} from '../../engine/pipeline/NativeMaterialSystem';
import { createCharacterRig } from '../../engine/pipeline/WuxiaPrefabs';
import {
  importModAssetFiles,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const SVG_PORTRAIT_PRESETS = [
  'hero_azure',
  'swordswoman',
  'iron_hero',
  'elder_sage',
  'sect_master',
  'bandit_chief',
  'shadow_lord',
  'merchant',
];

const SVG_ITEM_PRESETS = ['sword', 'blade', 'armor', 'pill', 'scroll', 'dart', 'herb', 'quest'];

const SYNTH_BGM_PRESETS = [
  { value: 'title', label: '内置古风·标题' },
  { value: 'world', label: '内置古风·大地图' },
  { value: 'village', label: '内置古风·村庄' },
  { value: 'manor', label: '内置古风·庄园' },
  { value: 'bamboo', label: '内置古风·竹林' },
  { value: 'battle', label: '内置古风·战斗' },
  { value: 'boss', label: '内置古风·首领战' },
  { value: 'altar', label: '内置古风·祭坛' },
];

// ============================================================================
// 1. Lazy Offscreen 3D Thumbnail (Single Shared WebGL Context)
// ============================================================================

export const Model3DThumbnail: React.FC<{
  url?: string;
  modelStyle?: ModelStyle;
  preset?: ThumbnailPreset;
  className?: string;
  alt?: string;
}> = ({ url, modelStyle, preset = 'prop', className = 'h-16 w-16', alt = t('3D 预览') }) => {
  useLocale();
  const assetVersion = useRuntimeAssetVersion();
  const localRev = isLocalModAssetPath(url) ? assetVersion : 0;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [dataUrl, setDataUrl] = useState<string | null>(() =>
    url ? getCachedModelThumbnail(url, preset) : null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    setFailed(false);
    if (url) {
      const hit = getCachedModelThumbnail(url, preset);
      if (hit) {
        setDataUrl(hit);
        return;
      }
    }
    setDataUrl(null);
    if (!visible) return;
    let alive = true;
    const req = url
      ? requestModelThumbnail(url, preset)
      : modelStyle
        ? requestModelStyleThumbnail(modelStyle)
        : Promise.resolve(null);
    void req.then((res) => {
      if (!alive) return;
      if (res) setDataUrl(res);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [url, modelStyle, preset, visible, localRev]);

  return (
    <div
      ref={hostRef}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-800 bg-[radial-gradient(circle_at_50%_35%,#292524,#0c0a09)] ${className}`}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={alt}
          draggable={false}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-0.5 text-[9px] text-stone-500">
          <Box className={`h-4 w-4 ${failed ? 'text-stone-600' : 'animate-pulse text-amber-500/60'}`} />
          {!failed && <span>{t('渲染中')}</span>}
        </div>
      )}
    </div>
  );
};

export const VfxPrefabThumbnail: React.FC<{
  prefabId: string;
  groupLabel?: string;
  className?: string;
  alt?: string;
}> = ({ prefabId, groupLabel, className = 'h-24 w-full', alt = t('战斗特效预览') }) => {
  useLocale();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [dataUrl, setDataUrl] = useState<string | null>(() =>
    prefabId ? getCachedVfxThumbnail(prefabId) : null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    setFailed(false);
    if (!prefabId) {
      setDataUrl(null);
      return;
    }
    const hit = getCachedVfxThumbnail(prefabId);
    if (hit) {
      setDataUrl(hit);
      return;
    }
    setDataUrl(null);
    if (!visible) return;
    let alive = true;
    void requestVfxThumbnail(prefabId).then((res) => {
      if (!alive) return;
      if (res) setDataUrl(res);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [prefabId, visible]);

  return (
    <div
      ref={hostRef}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-[#090b10] ${className}`}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={alt}
          draggable={false}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[radial-gradient(circle_at_50%_40%,rgba(16,185,129,0.2),rgba(9,11,16,0.96))] px-2 text-center">
          <Sparkles
            className={`h-5 w-5 ${failed ? 'text-stone-600' : 'animate-pulse text-emerald-400/80'}`}
          />
          <span className="truncate text-[10px] text-stone-400">
            {failed ? groupLabel || t('战斗特效') : t('生成预览帧…')}
          </span>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. Interactive Orbitable 3D Model Preview (with Animation Clip Switcher)
// ============================================================================

export const Model3DInteractivePreview: React.FC<{
  url?: string;
  modelStyle?: ModelStyle;
  height?: number;
  title?: string;
  preset?: ThumbnailPreset;
  springBones?: SpringBoneConfig[];
  springColliders?: SpringColliderConfig[];
  onBonesInspected?: (info: {
    allBones: string[];
    candidates: SpringBoneCandidate[];
    bodyColliders: SpringColliderConfig[];
  }) => void;
  onClipsInspected?: (clipNames: string[]) => void;
  selectedClipOverride?: string;
  avatarConfig?: HumanoidAvatarConfig;
  previewBuiltInClipId?: number | null;
  previewCustomClip?: CustomAnimationClipDef | null;
  showCalibratedTPose?: boolean;
  onNodesInspected?: (nodes: AttachNodeInfo[]) => void;
  materialProfileRev?: number;
  materialInstanceOverrides?: Record<string, MaterialSlotOverride>;
  customMaterialsOverride?: Record<string, CustomMaterialDef>;
  onMaterialsInspected?: (slots: InspectedModelMaterialSlot[]) => void;
  previewWindStrength?: number;
  weaponPreview?: {
    weaponCode: number;
    specOverride?: Jyx2WeaponMountSpec;
    catalogOverlay?: WeaponCatalogOverlay | null;
    roleName?: string;
    characterId?: string;
    showSocketAxes?: boolean;
  } | null;
}> = ({
  url,
  modelStyle = 'hero',
  height = 220,
  title,
  preset = 'prop',
  springBones,
  springColliders,
  onBonesInspected,
  onClipsInspected,
  selectedClipOverride,
  avatarConfig,
  previewBuiltInClipId,
  previewCustomClip,
  showCalibratedTPose,
  onNodesInspected,
  materialProfileRev = 0,
  materialInstanceOverrides,
  customMaterialsOverride,
  onMaterialsInspected,
  previewWindStrength = 1.0,
  weaponPreview,
}) => {
  useLocale();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const weaponCtrlRef = useRef<CharacterWeaponController | null>(null);
  const socketAxesRef = useRef<THREE.AxesHelper | null>(null);
  const onNodesInspectedRef = useRef(onNodesInspected);
  onNodesInspectedRef.current = onNodesInspected;
  const onMaterialsInspectedRef = useRef(onMaterialsInspected);
  onMaterialsInspectedRef.current = onMaterialsInspected;
  const previewWindStrengthRef = useRef(previewWindStrength);
  previewWindStrengthRef.current = previewWindStrength;
  const previewWindRefsRef = useRef<
    Array<{ uTime: { value: number }; uWindStrength: { value: number } }>
  >([]);
  const materialInstOvKey = materialInstanceOverrides
    ? JSON.stringify(materialInstanceOverrides)
    : '';
  const customMatsKey = customMaterialsOverride
    ? JSON.stringify(customMaterialsOverride)
    : '';
  const actionsRef = useRef<Array<{ name: string; action: THREE.AnimationAction }>>([]);
  const retargetActionRef = useRef<THREE.AnimationAction | null>(null);
  const restPoseRef = useRef<CapturedRestPose | null>(null);
  const poseDirtyRef = useRef(false);
  const loadedRootRef = useRef<THREE.Object3D | null>(null);
  const springSolverRef = useRef<SpringBoneSolverHandle | null>(null);
  const springCfgRef = useRef<{
    bones?: SpringBoneConfig[];
    colliders?: SpringColliderConfig[];
  }>({ bones: springBones, colliders: springColliders });
  springCfgRef.current = { bones: springBones, colliders: springColliders };
  const onBonesInspectedRef = useRef(onBonesInspected);
  onBonesInspectedRef.current = onBonesInspected;
  const onClipsInspectedRef = useRef(onClipsInspected);
  onClipsInspectedRef.current = onClipsInspected;
  const [modelReadyTick, setModelReadyTick] = useState(0);
  const autoRotateRef = useRef(true);
  const testSwayRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const assetVersion = useRuntimeAssetVersion();
  const localRev = isLocalModAssetPath(url) ? assetVersion : 0;
  const [autoRotate, setAutoRotate] = useState(true);
  const [testSway, setTestSway] = useState(false);
  const [clipNames, setClipNames] = useState<string[]>([]);
  const [activeClip, setActiveClip] = useState<string>('');
  const [stats, setStats] = useState<{ size: string; meshes: number } | null>(null);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    testSwayRef.current = testSway;
  }, [testSway]);

  useEffect(() => {
    const root = loadedRootRef.current;
    if (!root) return;
    springSolverRef.current?.dispose();
    springSolverRef.current = createSpringBoneSolver(root, springBones, springColliders);
  }, [springBones, springColliders]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    setLoading(true);
    setError(null);
    setClipNames([]);
    setActiveClip('');
    setStats(null);

    const width = Math.max(160, container.clientWidth || 280);
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = `${height}px`;
    renderer.domElement.style.cursor = 'grab';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 500);

    const hemi = new THREE.HemisphereLight(0xfff5e4, 0x262f3f, 1.35);
    const key = new THREE.DirectionalLight(0xfff0d4, 1.85);
    key.position.set(5, 8, 6);
    const rim = new THREE.DirectionalLight(0x93c5fd, 0.85);
    rim.position.set(-5, 4, -5);
    scene.add(hemi, key, rim);

    const grid = new THREE.GridHelper(6, 12, 0x57534e, 0x292524);
    scene.add(grid);

    const pivot = new THREE.Group();
    scene.add(pivot);

    let yaw = preset === 'character' ? 0.35 : 0.72;
    let pitch = preset === 'character' ? 0.16 : 0.38;
    let distance = 4.2;
    const lookTarget = new THREE.Vector3(0, 0.9, 0);

    const updateCamera = () => {
      const cosP = Math.cos(pitch);
      camera.position.set(
        lookTarget.x + Math.sin(yaw) * cosP * distance,
        lookTarget.y + Math.sin(pitch) * distance,
        lookTarget.z + Math.cos(yaw) * cosP * distance
      );
      camera.lookAt(lookTarget);
    };
    updateCamera();

    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.style.cursor = 'grabbing';
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      yaw -= dx * 0.012;
      pitch = Math.max(-0.4, Math.min(1.25, pitch + dy * 0.01));
      updateCamera();
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      distance = Math.max(0.6, Math.min(80, distance * (e.deltaY > 0 ? 1.1 : 0.91)));
      updateCamera();
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const mountObject = (root: THREE.Object3D, animations: THREE.AnimationClip[]) => {
      if (disposed) {
        disposeObjectSubtree(root);
        return;
      }
      let meshes = 0;
      root.traverse((obj) => {
        obj.visible = true;
        if (obj.userData?.isJyx2Outline) {
          obj.visible = false;
          return;
        }
        if ((obj as THREE.Mesh).isMesh) meshes++;
      });

      pivot.add(root);
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      if (!box.isEmpty()) {
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        root.position.x -= center.x;
        root.position.y -= box.min.y;
        root.position.z -= center.z;
        root.updateMatrixWorld(true);

        const normBox = new THREE.Box3().setFromObject(root);
        const sphere = new THREE.Sphere();
        normBox.getBoundingSphere(sphere);
        const radius = Math.max(0.25, sphere.radius);
        lookTarget.copy(sphere.center);
        distance = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.25;
        camera.near = Math.max(0.01, distance * 0.01);
        camera.far = Math.max(120, distance * 12);
        camera.updateProjectionMatrix();
        updateCamera();
        setStats({
          size: `${size.x.toFixed(1)}×${size.y.toFixed(1)}×${size.z.toFixed(1)}`,
          meshes,
        });
      }

      if (animations.length > 0) {
        const mixer = new THREE.AnimationMixer(root);
        mixerRef.current = mixer;
        const list = animations.map((clip, idx) => ({
          name: clip.name || `Clip_${idx + 1}`,
          action: mixer.clipAction(clip),
        }));
        actionsRef.current = list;
        const names = list.map((x) => x.name);
        setClipNames(names);
        onClipsInspectedRef.current?.(names);
        const preferred =
          list.find((x) => /idle|stand|breath/i.test(x.name)) ?? list[0];
        if (preferred) {
          preferred.action.play();
          setActiveClip(preferred.name);
        }
      } else {
        onClipsInspectedRef.current?.([]);
      }
      loadedRootRef.current = root;
      restPoseRef.current = captureRestPose(root);
      poseDirtyRef.current = false;
      springSolverRef.current?.dispose();
      springSolverRef.current = createSpringBoneSolver(
        root,
        springCfgRef.current.bones,
        springCfgRef.current.colliders
      );
      if (onBonesInspectedRef.current) {
        onBonesInspectedRef.current({
          allBones: collectModelBoneNames(root),
          candidates: detectCandidateSpringBoneRoots(root),
          bodyColliders: detectCandidateBodyColliders(root),
        });
      }
      if (onNodesInspectedRef.current) {
        onNodesInspectedRef.current(collectModelAttachNodes(root));
      }
      weaponCtrlRef.current = createCharacterWeaponController(root, url);
      setModelReadyTick((n) => n + 1);
      setLoading(false);
    };

    const previewWindRefs: Array<{ uTime: { value: number }; uWindStrength: { value: number } }> = [];
    previewWindRefsRef.current = previewWindRefs;

    if (url) {
      void loadNativeModelAsset(stripModelVariant(url))
        .then(async ({ root, animations }) => {
          if (disposed) {
            disposeObjectSubtree(root);
            return;
          }
          if (onMaterialsInspectedRef.current) {
            onMaterialsInspectedRef.current(inspectModelMaterials(root));
          }
          await resolveAndPrepareModelMaterials(root, url, {
            instanceOverrides: materialInstanceOverrides,
            ...(customMaterialsOverride ? { materials: customMaterialsOverride } : {}),
          });
          if (disposed) {
            disposeObjectSubtree(root);
            return;
          }
          applyNativeWuxiaMaterials(root, {
            defaultShader: preset === 'character' ? 'character' : 'static',
            enableOutlines: false,
            maxAnisotropy: 4,
            onShaderCreated: (_m, refs) => {
              if (refs.uTime && refs.uWindStrength) {
                previewWindRefs.push({ uTime: refs.uTime, uWindStrength: refs.uWindStrength });
              }
            },
          });
          mountObject(root, animations);
        })
        .catch((err) => {
          if (!disposed) {
            setError((err as Error).message || t('加载 3D 模型失败'));
            setLoading(false);
          }
        });
    } else {
      const rig = createCharacterRig(modelStyle, 0x38bdf8);
      rig.ringMesh.visible = false;
      mountObject(rig.group, []);
    }

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (disposed || !container) return;
            const w = Math.max(160, container.clientWidth);
            camera.aspect = w / height;
            camera.updateProjectionMatrix();
            renderer.setSize(w, height);
          })
        : null;
    ro?.observe(container);

    let rafId = 0;
    let prevTs = performance.now();
    let swayPhase = 0;
    let windElapsed = 0;
    const tick = (ts: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (ts - prevTs) / 1000);
      prevTs = ts;
      windElapsed += dt;
      if (previewWindRefsRef.current.length > 0) {
        const ws = previewWindStrengthRef.current;
        for (const entry of previewWindRefsRef.current) {
          entry.uTime.value = windElapsed;
          entry.uWindStrength.value = ws;
        }
      }
      if (autoRotateRef.current && !dragging) {
        yaw += dt * 0.55;
        updateCamera();
      }
      if (testSwayRef.current) {
        swayPhase += dt * 3.4;
        pivot.position.x = Math.sin(swayPhase) * 0.24;
        pivot.rotation.y = Math.sin(swayPhase * 0.65) * 0.28;
      } else if (pivot.position.x !== 0 || pivot.rotation.y !== 0) {
        pivot.position.x = THREE.MathUtils.damp(pivot.position.x, 0, 10, dt);
        pivot.rotation.y = THREE.MathUtils.damp(pivot.rotation.y, 0, 10, dt);
      }
      mixerRef.current?.update(dt);
      springSolverRef.current?.update(dt, testSwayRef.current ? 1.8 : 0.7);
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      springSolverRef.current?.dispose();
      springSolverRef.current = null;
      loadedRootRef.current = null;
      restPoseRef.current = null;
      retargetActionRef.current = null;
      poseDirtyRef.current = false;
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
      actionsRef.current = [];
      previewWindRefsRef.current = [];
      disposeObjectSubtree(pivot);
      renderer.dispose();
    };
  }, [url, modelStyle, height, preset, localRev, materialProfileRev, materialInstOvKey, customMatsKey]);

  const selectClip = (name: string) => {
    setActiveClip(name);
    if (retargetActionRef.current) {
      retargetActionRef.current.stop();
      retargetActionRef.current = null;
    }
    const root = loadedRootRef.current;
    if (poseDirtyRef.current && root && restPoseRef.current) {
      restoreRestPose(root, restPoseRef.current);
      poseDirtyRef.current = false;
    }
    for (const item of actionsRef.current) {
      if (item.name === name) {
        item.action.reset().fadeIn(0.12).play();
      } else {
        item.action.fadeOut(0.12);
      }
    }
  };

  useEffect(() => {
    if (!selectedClipOverride) return;
    const match = actionsRef.current.find((a) => a.name === selectedClipOverride);
    if (match) selectClip(match.name);
  }, [selectedClipOverride, modelReadyTick]);

  useEffect(() => {
    const root = loadedRootRef.current;
    const rest = restPoseRef.current;
    if (!root || !rest) return;

    const mappedCount = Object.keys(avatarConfig?.boneMap ?? {}).length;
    const canRetarget = Boolean(avatarConfig && mappedCount >= 3);
    let cancelled = false;

    const stopAllAndRestore = () => {
      if (retargetActionRef.current) {
        retargetActionRef.current.stop();
        const prevClip = retargetActionRef.current.getClip();
        mixerRef.current?.uncacheClip(prevClip);
        retargetActionRef.current = null;
      }
      mixerRef.current?.stopAllAction();
      restoreRestPose(root, rest);
      poseDirtyRef.current = false;
    };

    if (showCalibratedTPose && canRetarget && avatarConfig) {
      stopAllAndRestore();
      const calibrated = computeCalibratedTPose(root, avatarConfig);
      applyCalibratedTPoseToObject(root, calibrated);
      poseDirtyRef.current = true;
      return;
    }

    if (previewCustomClip) {
      stopAllAndRestore();
      void loadAndAdaptCustomClip(previewCustomClip, root, {
        targetAvatar: canRetarget ? avatarConfig : undefined,
      }).then((adapted) => {
        if (cancelled || !adapted) return;
        if (!mixerRef.current) {
          mixerRef.current = new THREE.AnimationMixer(root);
        }
        const act = mixerRef.current.clipAction(adapted);
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.reset().play();
        retargetActionRef.current = act;
        poseDirtyRef.current = true;
      });
      return () => {
        cancelled = true;
      };
    }

    if (
      previewBuiltInClipId !== null &&
      previewBuiltInClipId !== undefined &&
      canRetarget &&
      avatarConfig
    ) {
      stopAllAndRestore();
      const applyBank = (bank: NonNullable<ReturnType<typeof peekJyx2MotionBank>>) => {
        if (cancelled) return;
        const donor = bank.clip(DONOR_RIG_NAME, previewBuiltInClipId);
        if (!donor) return;
        const retargeted = retargetJyx2ClipToAvatar(donor, root, avatarConfig);
        if (!mixerRef.current) {
          mixerRef.current = new THREE.AnimationMixer(root);
        }
        const act = mixerRef.current.clipAction(retargeted);
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.reset().play();
        retargetActionRef.current = act;
        poseDirtyRef.current = true;
      };
      const cached = peekJyx2MotionBank();
      if (cached) {
        applyBank(cached);
      } else {
        void loadJyx2MotionBank().then((bank) => {
          if (bank) applyBank(bank);
        });
      }
      return () => {
        cancelled = true;
      };
    }

    if (poseDirtyRef.current || retargetActionRef.current) {
      stopAllAndRestore();
      const resume =
        actionsRef.current.find((a) => a.name === activeClip) ??
        actionsRef.current.find((a) => /idle|stand|breath/i.test(a.name)) ??
        actionsRef.current[0];
      resume?.action.reset().play();
    }
  }, [avatarConfig, previewBuiltInClipId, previewCustomClip, showCalibratedTPose, modelReadyTick]);

  useEffect(() => {
    const clearAxes = () => {
      if (socketAxesRef.current) {
        socketAxesRef.current.parent?.remove(socketAxesRef.current);
        socketAxesRef.current.dispose();
        socketAxesRef.current = null;
      }
    };
    const ctrl = weaponCtrlRef.current;
    if (!ctrl || !weaponPreview || weaponPreview.weaponCode <= 0) {
      clearAxes();
      ctrl?.unmountWeapon();
      return;
    }
    let cancelled = false;
    void getResolvedWeaponCatalogWithOverlay(weaponPreview.catalogOverlay).then(async (cat) => {
      if (cancelled || !cat || weaponCtrlRef.current !== ctrl) return;
      await ctrl.mountWeapon(weaponPreview.weaponCode, {
        roleName: weaponPreview.roleName,
        characterId: weaponPreview.characterId,
        modelUrl: url,
        overrideSpec: weaponPreview.specOverride,
        overrideCatalog: cat,
      });
      if (cancelled) return;
      clearAxes();
      const mounted = ctrl.getCurrentWeaponObject();
      if (weaponPreview.showSocketAxes && mounted?.parent) {
        const axes = new THREE.AxesHelper(0.28);
        axes.name = '__jyx3_preview_socket_axes';
        mounted.parent.add(axes);
        socketAxesRef.current = axes;
      }
    });
    return () => {
      cancelled = true;
      clearAxes();
    };
  }, [weaponPreview, modelReadyTick, url]);

  return (
    <div className="overflow-hidden rounded-xl border border-stone-800 bg-stone-950">
      <div className="flex items-center justify-between border-b border-stone-800 bg-stone-900/90 px-2.5 py-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <Box className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="truncate font-semibold text-amber-200">
            {title ?? (url ? t('3D 模型实时预览') : t('程序化模型 ({modelStyle})', { modelStyle }))}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {stats && (
            <span className="hidden text-[10px] text-stone-400 sm:inline">
              {stats.size} · {stats.meshes} {t('网格')}
            </span>
          )}
          {springBones && springBones.length > 0 && (
            <button
              type="button"
              onClick={() => setTestSway((v) => !v)}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${
                testSway
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                  : 'border-stone-700 bg-stone-950 text-stone-400'
              }`}
              title={t('开启模拟晃动与风场，实时预览头发与衣摆骨骼物理')}
            >
              <Wind className="h-2.5 w-2.5" /> {testSway ? t('晃动中') : t('测物理')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${
              autoRotate
                ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                : 'border-stone-700 bg-stone-950 text-stone-400'
            }`}
            title={t('切换自动旋转（也可鼠标左键拖拽旋转、滚轮缩放）')}
          >
            <RotateCw className="h-2.5 w-2.5" /> {autoRotate ? t('旋转') : t('静止')}
          </button>
        </div>
      </div>

      <div className="relative" style={{ height }}>
        <div
          ref={mountRef}
          className="h-full w-full bg-[radial-gradient(circle_at_50%_30%,#292524,#0c0a09)]"
        />
        {loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-stone-950/60 text-xs text-amber-200">
            {t('正在加载 3D 预览…')}
          </div>
        )}
        {error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-stone-950/80 p-3 text-center text-[11px] text-red-300">
            {error}
          </div>
        )}
        <div className="pointer-events-none absolute bottom-1.5 left-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-stone-400">
          {t('拖拽旋转 · 滚轮缩放')}
        </div>
      </div>

      {clipNames.length > 0 && (
        <div className="flex items-center gap-2 border-t border-stone-800 bg-stone-900/70 px-2.5 py-1.5 text-[11px]">
          <span className="shrink-0 text-stone-400">{t('动作预览 (')}{clipNames.length})</span>
          <select
            value={activeClip}
            onChange={(e) => selectClip(e.target.value)}
            className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[11px] text-stone-100"
          >
            {clipNames.map((cn) => (
              <option key={cn} value={cn}>
                {cn}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};

export const ModelPreviewModal: React.FC<{
  title: string;
  url: string;
  preset?: ThumbnailPreset;
  onClose: () => void;
  onUseBrush?: () => void;
  onPlaceCenter?: () => void;
}> = ({ title, url, preset = 'prop', onClose, onUseBrush, onPlaceCenter }) => {
  useLocale();
  useEscapeKey(onClose);
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg space-y-3 rounded-2xl border border-stone-700 bg-stone-900 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-amber-200">{title}</div>
            <div className="truncate text-[10px] text-stone-500">{url}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 p-1 text-stone-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <Model3DInteractivePreview url={url} preset={preset} height={320} title={title} />
        {(onUseBrush || onPlaceCenter) && (
          <div className="flex justify-end gap-2 text-xs">
            {onUseBrush && (
              <button
                type="button"
                onClick={() => {
                  onUseBrush();
                  onClose();
                }}
                className="rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-stone-950 hover:bg-amber-400"
              >
                {t('使用画笔摆放')}
              </button>
            )}
            {onPlaceCenter && (
              <button
                type="button"
                onClick={() => {
                  onPlaceCenter();
                  onClose();
                }}
                className="rounded-lg border border-emerald-600/60 bg-emerald-950/70 px-3 py-1.5 text-emerald-200 hover:bg-emerald-900/70"
              >
                {t('直接放到视口中心')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 3. Live 3D Skill VFX Preview Canvas (Real MartialArtsVfxEngine)
// ============================================================================

const PREVIEW_CELL_SIZE = 1.85;

function computeSkillPreviewLoopSec(sk: SkillDef): number {
  const speedMult = sk.vfxConfig?.speed ? Math.max(0.25, Math.min(4, sk.vfxConfig.speed)) : 1;
  let endTime = sk.duration ? Math.max(1.6, sk.duration) : 2.0;
  for (const layer of [sk.castVfx, sk.blockVfx, sk.blockVfxAdd]) {
    if (!layer) continue;
    const def = getCachedJyx2VfxPrefab(layer.prefabId);
    const layerDur = layer.duration ?? def?.duration ?? 1.6;
    endTime = Math.max(endTime, (layer.delay ?? 0) + Math.min(3.5, layerDur));
  }
  return Math.max(2.1, Math.min(6.2, endTime / speedMult + 0.55));
}

export const SkillVfxPreviewCanvas: React.FC<{
  skill: SkillDef;
  height?: number;
}> = ({ skill, height = 250 }) => {
  useLocale();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const vfxRef = useRef<MartialArtsVfxEngine | null>(null);
  const tilesGroupRef = useRef<THREE.Group | null>(null);
  const ghostGroupRef = useRef<THREE.Group | null>(null);
  const [autoLoop, setAutoLoop] = useState(true);
  const autoLoopRef = useRef(true);
  const loopTimerRef = useRef<number>(2.5);
  const skillRef = useRef(skill);
  skillRef.current = skill;

  useEffect(() => {
    autoLoopRef.current = autoLoop;
  }, [autoLoop]);

  const affectedCells = useMemo(() => {
    const grid: BattleGridConfig = {
      cols: 9,
      rows: 9,
      cellSize: 1,
      originX: 0,
      originZ: 0,
      cells: {},
    };
    return getAffectedCells({ col: 2, row: 4 }, { col: 5, row: 4 }, skill, grid);
  }, [skill]);

  const affectedRef = useRef(affectedCells);
  affectedRef.current = affectedCells;

  const triggerBurst = () => {
    const engine = vfxRef.current;
    if (!engine) return;
    const sk = skillRef.current;
    const cells = affectedRef.current;
    const toWorld = (col: number, row: number) =>
      new THREE.Vector3((col - 4) * PREVIEW_CELL_SIZE, 0, (row - 4) * PREVIEW_CELL_SIZE);
    const fromWorld = toWorld(2, 4);
    const targets =
      cells.length > 0 ? cells.map((c) => toWorld(c.col, c.row)) : [toWorld(5, 4)];
    engine.clear();
    loopTimerRef.current = computeSkillPreviewLoopSec(sk);

    const playedJyx2 = engine.spawnSkillLayers({
      castVfx: sk.castVfx,
      blockVfx: sk.blockVfx,
      blockVfxAdd: sk.blockVfxAdd,
      fromWorld,
      targets,
      rotY: Math.PI / 2,
      vfxConfig: sk.vfxConfig,
      cellSize: PREVIEW_CELL_SIZE,
    });
    if (!playedJyx2) {
      engine.spawn(sk.vfxStyle, targets, fromWorld, PREVIEW_CELL_SIZE, sk.vfxConfig);
    }

    // Optional GhostShadow preview strip
    const ghostHost = ghostGroupRef.current;
    if (ghostHost) {
      while (ghostHost.children.length > 0) {
        const ch = ghostHost.children[0];
        ghostHost.remove(ch);
        disposeObjectSubtree(ch);
      }
      if (sk.isGhostShadowOn) {
        const gColor = new THREE.Color(sk.ghostShadowColor || '#38bdf8');
        const capGeo = new THREE.CapsuleGeometry(0.24, 0.85, 6, 12);
        for (let k = 1; k <= 3; k++) {
          const depthMat = createGhostDepthMaterial(THREE.FrontSide, 'PreviewGhostDepth');
          const depthMesh = new THREE.Mesh(capGeo, depthMat);
          depthMesh.position.set(fromWorld.x + k * 0.52, 0.85, fromWorld.z);
          depthMesh.renderOrder = 10;
          ghostHost.add(depthMesh);

          const mat = createGhostShadowMaterial({
            name: 'PreviewGhostShadow',
            rimColor: gColor,
            rimIntensity: 0.4,
            alpha: 0.9 - k * 0.18,
          });
          const body = new THREE.Mesh(capGeo, mat);
          body.position.set(fromWorld.x + k * 0.52, 0.85, fromWorld.z);
          body.renderOrder = 11;
          ghostHost.add(body);
        }
      }
    }
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    let disposed = false;

    const width = Math.max(220, container.clientWidth || 360);
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = `${height}px`;
    renderer.domElement.style.cursor = 'grab';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
    let orbitYaw = 0.08;
    let orbitPitch = 0.6;
    let orbitDist = 14.8;
    const lookTarget = new THREE.Vector3(-0.3, 0.9, 0);
    const updateCam = () => {
      const cp = Math.cos(orbitPitch);
      camera.position.set(
        lookTarget.x + Math.sin(orbitYaw) * cp * orbitDist,
        lookTarget.y + Math.sin(orbitPitch) * orbitDist,
        lookTarget.z + Math.cos(orbitYaw) * cp * orbitDist
      );
      camera.lookAt(lookTarget);
    };
    updateCam();

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.style.cursor = 'grabbing';
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      orbitYaw -= (e.clientX - lastX) * 0.01;
      orbitPitch = Math.max(0.12, Math.min(1.35, orbitPitch + (e.clientY - lastY) * 0.008));
      lastX = e.clientX;
      lastY = e.clientY;
      updateCam();
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitDist = Math.max(5, Math.min(34, orbitDist * (e.deltaY > 0 ? 1.08 : 0.92)));
      updateCam();
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    scene.add(new THREE.HemisphereLight(0xfff4e0, 0x1c1917, 1.1));
    const dir = new THREE.DirectionalLight(0xffeed4, 1.3);
    dir.position.set(6, 12, 8);
    scene.add(dir);

    const gridHelper = new THREE.GridHelper(9 * PREVIEW_CELL_SIZE, 9, 0x57534e, 0x292524);
    scene.add(gridHelper);

    const tilesGroup = new THREE.Group();
    tilesGroupRef.current = tilesGroup;
    scene.add(tilesGroup);

    const ghostGroup = new THREE.Group();
    ghostGroupRef.current = ghostGroup;
    scene.add(ghostGroup);

    // Caster (blue) & target (amber) stylized pawns at authentic JYX2 3-cell separation
    const casterRig = createCharacterRig('hero', 0x38bdf8);
    casterRig.group.position.set(-2 * PREVIEW_CELL_SIZE, 0, 0);
    casterRig.group.rotation.y = Math.PI / 2;
    scene.add(casterRig.group);

    const targetRig = createCharacterRig('bandit', 0xf97316);
    targetRig.group.position.set(1 * PREVIEW_CELL_SIZE, 0, 0);
    targetRig.group.rotation.y = -Math.PI / 2;
    scene.add(targetRig.group);

    const vfxHost = new THREE.Group();
    scene.add(vfxHost);
    const vfxEngine = new MartialArtsVfxEngine(vfxHost);
    vfxRef.current = vfxEngine;

    setEditorCustomVfxSource(() => useEditorStore.getState().mod.customVfx);
    void Promise.all([loadJyx2VfxCatalog(), loadModVfxCatalog()]).then(() => {
      if (!disposed) {
        triggerBurst();
      }
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (disposed || !container) return;
            const w = Math.max(220, container.clientWidth);
            camera.aspect = w / height;
            camera.updateProjectionMatrix();
            renderer.setSize(w, height);
          })
        : null;
    ro?.observe(container);

    let rafId = 0;
    let prevTs = performance.now();
    loopTimerRef.current = computeSkillPreviewLoopSec(skillRef.current);
    const tick = (ts: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (ts - prevTs) / 1000);
      prevTs = ts;
      vfxEngine.update(dt, camera);
      if (autoLoopRef.current) {
        loopTimerRef.current -= dt;
        if (loopTimerRef.current <= 0) {
          triggerBurst();
        }
      }
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      vfxEngine.clear();
      vfxRef.current = null;
      disposeObjectSubtree(scene);
      renderer.dispose();
    };
  }, [height]);

  const castSig = skill.castVfx
    ? `${skill.castVfx.prefabId}:${skill.castVfx.delay}:${skill.castVfx.scale}:${skill.castVfx.offset.x},${skill.castVfx.offset.y},${skill.castVfx.offset.z}`
    : '';
  const blockSig = skill.blockVfx
    ? `${skill.blockVfx.prefabId}:${skill.blockVfx.delay}:${skill.blockVfx.scale}:${skill.blockVfx.offset.x},${skill.blockVfx.offset.y},${skill.blockVfx.offset.z}`
    : '';
  const blockAddSig = skill.blockVfxAdd
    ? `${skill.blockVfxAdd.prefabId}:${skill.blockVfxAdd.delay}:${skill.blockVfxAdd.scale}:${skill.blockVfxAdd.offset.x},${skill.blockVfxAdd.offset.y},${skill.blockVfxAdd.offset.z}`
    : '';
  const hasJyx2Layers = Boolean(skill.castVfx || skill.blockVfx || skill.blockVfxAdd);

  // Update highlighted 3D AoE tiles & replay when skill VFX config changes
  useEffect(() => {
    const group = tilesGroupRef.current;
    if (group) {
      while (group.children.length > 0) {
        const ch = group.children[0];
        group.remove(ch);
        disposeObjectSubtree(ch);
      }
      const geo = new THREE.PlaneGeometry(PREVIEW_CELL_SIZE * 0.9, PREVIEW_CELL_SIZE * 0.9);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      for (const cell of affectedCells) {
        const tile = new THREE.Mesh(geo, mat);
        tile.rotation.x = -Math.PI / 2;
        tile.position.set(
          (cell.col - 4) * PREVIEW_CELL_SIZE,
          0.03,
          (cell.row - 4) * PREVIEW_CELL_SIZE
        );
        group.add(tile);
      }
    }
    triggerBurst();
  }, [
    skill.id,
    skill.vfxStyle,
    skill.coverType,
    skill.coverSize,
    skill.castRange,
    skill.isGhostShadowOn,
    skill.ghostShadowColor,
    skill.vfxConfig?.primaryColor,
    skill.vfxConfig?.secondaryColor,
    skill.vfxConfig?.scale,
    skill.vfxConfig?.speed,
    skill.vfxConfig?.particleCount,
    skill.vfxConfig?.textureUrl,
    skill.vfxConfig?.modelUrl,
    castSig,
    blockSig,
    blockAddSig,
    affectedCells,
  ]);

  return (
    <div className="overflow-hidden rounded-2xl border border-stone-800 bg-stone-950">
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-stone-800 bg-stone-900 px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 font-bold text-amber-200">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          {t('3D 技能特效预览')}
          {hasJyx2Layers ? (
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-normal text-emerald-300">
              {t('1:1 JYX2 原版粒子')}
            </span>
          ) : (
            <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] font-normal text-stone-400">
              {skill.vfxStyle}
            </span>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoLoop((v) => !v)}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
              autoLoop
                ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                : 'border-stone-700 bg-stone-950 text-stone-400'
            }`}
          >
            {autoLoop ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {autoLoop ? t('循环中') : t('已暂停')}
          </button>
          <button
            type="button"
            onClick={triggerBurst}
            className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold text-stone-950 hover:bg-amber-400"
          >
            <Play className="h-3 w-3" /> {t('施放预览')}
          </button>
        </div>
      </div>
      <div
        ref={mountRef}
        style={{ height }}
        className="w-full bg-[radial-gradient(circle_at_50%_20%,#1c1917,#09090b)]"
      />
    </div>
  );
};

// ============================================================================
// 3B. Single JYX2 VFX Prefab Preview Canvas + 3-Layer Editor Picker
// ============================================================================

export const VfxPrefabPreviewCanvas: React.FC<{
  prefabId: string;
  prefabDef?: Jyx2VfxPrefabDef | null;
  scale?: number;
  height?: number;
}> = ({ prefabId, prefabDef, scale = 1, height = 240 }) => {
  useLocale();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const vfxRef = useRef<MartialArtsVfxEngine | null>(null);
  const [autoLoop, setAutoLoop] = useState(true);
  const autoLoopRef = useRef(true);
  const timerRef = useRef<number>(2.4);
  const prefabRef = useRef(prefabId);
  const prefabDefRef = useRef<Jyx2VfxPrefabDef | null | undefined>(prefabDef);
  const scaleRef = useRef(scale);
  prefabRef.current = prefabId;
  prefabDefRef.current = prefabDef;
  scaleRef.current = scale;

  useEffect(() => {
    autoLoopRef.current = autoLoop;
  }, [autoLoop]);

  const replay = () => {
    const eng = vfxRef.current;
    if (!eng) return;
    const inlineDef = prefabDefRef.current;
    if (!inlineDef && !prefabRef.current) return;
    eng.clear();
    const def = inlineDef ?? getCachedJyx2VfxPrefab(prefabRef.current);
    timerRef.current = Math.max(2.0, Math.min(8.0, (def?.duration ?? 1.8) + 0.55));
    const opts = {
      fromWorld: new THREE.Vector3(-2.5, 0.2, 0),
      rotY: Math.PI / 2,
      scale: scaleRef.current,
    };
    if (inlineDef) {
      eng.spawnPrefabDef(inlineDef, new THREE.Vector3(0, 0.2, 0), opts);
    } else {
      eng.spawnPrefab(prefabRef.current, new THREE.Vector3(0, 0.2, 0), opts);
    }
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    let disposed = false;

    const width = Math.max(200, container.clientWidth || 320);
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = `${height}px`;
    renderer.domElement.style.cursor = 'grab';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    let yaw = 0.55;
    let pitch = 0.45;
    let dist = 7.4;
    const target = new THREE.Vector3(0, 0.9, 0);
    const updateCam = () => {
      const cp = Math.cos(pitch);
      camera.position.set(
        target.x + Math.sin(yaw) * cp * dist,
        target.y + Math.sin(pitch) * dist,
        target.z + Math.cos(yaw) * cp * dist
      );
      camera.lookAt(target);
    };
    updateCam();

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      yaw -= (e.clientX - lastX) * 0.01;
      pitch = Math.max(0.08, Math.min(1.35, pitch + (e.clientY - lastY) * 0.008));
      lastX = e.clientX;
      lastY = e.clientY;
      updateCam();
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      dist = Math.max(2.5, Math.min(24, dist * (e.deltaY > 0 ? 1.08 : 0.92)));
      updateCam();
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    scene.add(new THREE.HemisphereLight(0xfff4e0, 0x1c1917, 1.1));
    scene.add(new THREE.GridHelper(8, 8, 0x57534e, 0x292524));

    const host = new THREE.Group();
    scene.add(host);
    const eng = new MartialArtsVfxEngine(host);
    vfxRef.current = eng;

    setEditorCustomVfxSource(() => useEditorStore.getState().mod.customVfx);
    void Promise.all([loadJyx2VfxCatalog(), loadModVfxCatalog()]).then(() => {
      if (!disposed) replay();
    });

    let rafId = 0;
    let prevTs = performance.now();
    timerRef.current = 2.4;
    const tick = (ts: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (ts - prevTs) / 1000);
      prevTs = ts;
      eng.update(dt, camera);
      if (autoLoopRef.current) {
        timerRef.current -= dt;
        if (timerRef.current <= 0) {
          replay();
        }
      }
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      eng.clear();
      vfxRef.current = null;
      disposeObjectSubtree(scene);
      renderer.dispose();
    };
  }, [height]);

  useEffect(() => {
    replay();
  }, [prefabId, prefabDef, scale]);

  return (
    <div className="overflow-hidden rounded-xl border border-stone-800 bg-stone-950">
      <div className="flex items-center justify-between border-b border-stone-800 bg-stone-900/90 px-3 py-1.5 text-[11px]">
        <span className="flex items-center gap-1.5 font-semibold text-amber-200">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          {t('战斗特效预制体：')}{prefabId}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoLoop((v) => !v)}
            className="rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[10px] text-stone-300 hover:border-amber-500"
          >
            {autoLoop ? t('暂停循环') : t('开启循环')}
          </button>
          <button
            type="button"
            onClick={replay}
            className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-stone-950 hover:bg-amber-400"
          >
            {t('重播')}
          </button>
        </div>
      </div>
      <div
        ref={mountRef}
        style={{ height }}
        className="w-full bg-[radial-gradient(circle_at_50%_20%,#1c1917,#09090b)]"
      />
    </div>
  );
};

export const Jyx2VfxLayerPicker: React.FC<{
  title: string;
  subtitle: string;
  layer?: SkillVfxLayer;
  showDuration?: boolean;
  onChange: (next: SkillVfxLayer | undefined) => void;
  onOpenCustomEditor?: (prefabId?: string) => void;
}> = ({ title, subtitle, layer, showDuration = false, onChange, onOpenCustomEditor }) => {
  useLocale();
  const customVfx = useEditorStore((s) => s.mod.customVfx) ?? [];
  const [catalog, setCatalog] = useState<Jyx2VfxCatalog | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    setEditorCustomVfxSource(() => useEditorStore.getState().mod.customVfx);
    void Promise.all([loadJyx2VfxCatalog(), loadModVfxCatalog()]).then(([cat]) => setCatalog(cat));
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, Jyx2VfxCatalog['prefabs']>();
    for (const p of catalog?.prefabs ?? []) {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    }
    return Array.from(map.entries());
  }, [catalog]);

  return (
    <div className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/75 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div>
          <span className="font-semibold text-amber-200">{title}</span>
          <span className="ml-2 text-[10px] text-stone-500">{subtitle}</span>
        </div>
        <div className="flex items-center gap-1">
          {onOpenCustomEditor && (
            <button
              type="button"
              onClick={() => onOpenCustomEditor(layer?.prefabId)}
              className="rounded border border-emerald-700/60 bg-emerald-950/40 px-2 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-900/50"
            >
              {t('自定义编辑')}
            </button>
          )}
          {layer?.prefabId && (
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              className="rounded border border-sky-700/60 bg-sky-950/50 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/50"
            >
              {previewOpen ? t('收起单层预览') : t('单独预览')}
            </button>
          )}
          {layer && (
            <button
              type="button"
              onClick={() => {
                setPreviewOpen(false);
                onChange(undefined);
              }}
              className="rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-400 hover:text-red-300"
            >
              {t('清空')}
            </button>
          )}
        </div>
      </div>

      <select
        value={layer?.prefabId ?? ''}
        onChange={(e) => {
          const id = e.target.value;
          if (!id) {
            onChange(undefined);
            return;
          }
          onChange({
            prefabId: id,
            delay: layer?.delay ?? 0,
            scale: layer?.scale ?? 1,
            offset: layer?.offset ?? { x: 0, y: 0, z: 0 },
            ...(showDuration && layer?.duration !== undefined ? { duration: layer.duration } : {}),
          });
        }}
        className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-[11px] text-stone-100"
      >
        <option value="">{t('（未绑定 JYX2 原版粒子预制体）')}</option>
        {customVfx.length > 0 && (
          <optgroup label={`${t('MOD 自定义粒子特效')} (${customVfx.length})`}>
            {customVfx.map((p) => (
              <option key={`custom-${p.id}`} value={p.id}>
                ★ {p.name} ({p.emitters.length} {t('发射器')}
                {p.meshes?.length ? t(' · 3D模型') : ''}
                {p.flipbooks?.length ? t(' · 序列帧') : ''})
              </option>
            ))}
          </optgroup>
        )}
        {grouped.map(([group, list]) => (
          <optgroup key={group} label={`${group} (${list.length})`}>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.emitters.length} {t('发射器')}{p.meshes?.length ? t(' · 3D模型') : ''}
                {p.flipbooks?.length ? t(' · 序列帧') : ''})
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {layer && (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
          <div>
            <label className="mb-0.5 block text-[10px] text-stone-500">{t('延迟(s)')}</label>
            <input
              type="number"
              step={0.05}
              min={0}
              value={layer.delay}
              onChange={(e) =>
                onChange({ ...layer, delay: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11px] text-stone-100"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] text-stone-500">{t('缩放')}</label>
            <input
              type="number"
              step={0.1}
              min={0.05}
              max={30}
              value={layer.scale}
              onChange={(e) =>
                onChange({
                  ...layer,
                  scale: Math.max(0.05, Math.min(30, Number(e.target.value) || 1)),
                })
              }
              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11px] text-stone-100"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] text-stone-500">{t('偏移 X')}</label>
            <input
              type="number"
              step={0.1}
              value={layer.offset.x}
              onChange={(e) =>
                onChange({
                  ...layer,
                  offset: { ...layer.offset, x: Number(e.target.value) || 0 },
                })
              }
              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11px] text-stone-100"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] text-stone-500">{t('偏移 Y')}</label>
            <input
              type="number"
              step={0.1}
              value={layer.offset.y}
              onChange={(e) =>
                onChange({
                  ...layer,
                  offset: { ...layer.offset, y: Number(e.target.value) || 0 },
                })
              }
              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11px] text-stone-100"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] text-stone-500">{t('偏移 Z')}</label>
            <input
              type="number"
              step={0.1}
              value={layer.offset.z}
              onChange={(e) =>
                onChange({
                  ...layer,
                  offset: { ...layer.offset, z: Number(e.target.value) || 0 },
                })
              }
              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11px] text-stone-100"
            />
          </div>
          {showDuration && (
            <div>
              <label className="mb-0.5 block text-[10px] text-stone-500">{t('持续(s)')}</label>
              <input
                type="number"
                step={0.1}
                min={0}
                value={layer.duration ?? 0}
                onChange={(e) => {
                  const v = Number(e.target.value) || 0;
                  onChange({ ...layer, duration: v > 0 ? v : undefined });
                }}
                className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-[11px] text-stone-100"
              />
            </div>
          )}
        </div>
      )}

      {previewOpen && layer?.prefabId && (
        <VfxPrefabPreviewCanvas prefabId={layer.prefabId} scale={Math.min(3, layer.scale)} height={180} />
      )}
    </div>
  );
};

// ============================================================================
// 4. Image Asset Picker + Uploader (Portraits / Icons / UI / VFX Textures)
// ============================================================================

export const ImageAssetField: React.FC<{
  label: string;
  value: string;
  category: 'portrait' | 'icon' | 'ui' | 'vfx' | 'terrain' | 'texture';
  headPrefix?: string;
  fallbackName?: string;
  placeholder?: string;
  onChange: (nextVal: string) => void;
}> = ({
  label,
  value,
  category,
  headPrefix = 'head',
  fallbackName = t('侠'),
  placeholder,
  onChange,
}) => {
  useLocale();
  const { mod, activeProject, registerModelAssets } = useEditorStore();
  const { pushToast } = useGameStore();
  const [importing, setImporting] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryQuery, setGalleryQuery] = useState('');
  const [builtin, setBuiltin] = useState<BuiltinAssetsManifest | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const { url: resolvedAsync, pending: resolvedPending } = useResolvedAsset(value);

  useEffect(() => {
    if (!galleryOpen || builtin) return;
    void loadBuiltinAssetCatalog().then((cat) => setBuiltin(cat.builtinAssets));
  }, [galleryOpen, builtin]);

  const previewSrc = useMemo(() => {
    if (!value) return '';
    if (resolvedPending && isLocalModAssetPath(value)) return '';
    if (category === 'portrait') {
      if (resolvedAsync && resolvedAsync !== value) return resolvedAsync;
      return getPortraitUrl(value, fallbackName, headPrefix);
    }
    if (category === 'icon') {
      if (resolvedAsync && resolvedAsync !== value) return resolvedAsync;
      return getItemIconUrl(value);
    }
    return resolvedAsync || resolveImageAssetUrl(value);
  }, [category, value, resolvedAsync, resolvedPending, fallbackName, headPrefix]);

  const importedOfCategory = useMemo(
    () =>
      (mod.assets ?? []).filter(
        (a) =>
          a.category === category &&
          (a.format === 'png' || a.format === 'jpg' || a.format === 'webp' || a.format === 'svg')
      ),
    [mod.assets, category]
  );

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setImporting(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await importModAssetFiles(activeProject, mod.meta.id, files, category);
      if (!res.ok || !res.primaryEntry) {
        pushToast(res.error || t('导入图片失败'), 'warn');
        return;
      }
      registerModelAssets(res.entries);
      onChange(res.primaryEntry.path);
      pushToast(t('已导入图片【{name}】', { name: res.primaryEntry.name }), 'success');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const galleryItems = useMemo(() => {
    const q = galleryQuery.trim().toLowerCase();
    const list: Array<{ id: string; label: string; src: string; badge?: string }> = [];

    for (const imp of importedOfCategory) {
      list.push({
        id: imp.path,
        label: imp.name,
        src: resolveImageAssetUrl(imp.path),
        badge: t('已导入'),
      });
    }

    if (category === 'portrait') {
      for (const preset of SVG_PORTRAIT_PRESETS) {
        list.push({
          id: preset,
          label: preset,
          src: getPortraitUrl(preset, fallbackName, headPrefix),
          badge: t('矢量'),
        });
      }
      const heads = headPrefix === 'sample-head' ? builtin?.sampleHeads ?? [] : builtin?.heads ?? [];
      for (const h of heads) {
        list.push({
          id: h,
          label: t('头像 #{h}', { h }),
          src: withBasePath(`/assets/jyx2/${headPrefix}/${h}.png`),
        });
      }
    } else if (category === 'icon') {
      for (const preset of SVG_ITEM_PRESETS) {
        list.push({
          id: preset,
          label: preset,
          src: getItemIconUrl(preset),
          badge: t('矢量'),
        });
      }
      for (const it of builtin?.items ?? []) {
        list.push({
          id: it,
          label: t('图标 #{it}', { it }),
          src: withBasePath(`/assets/jyx2/items/${it}.png`),
        });
      }
    } else if (category === 'ui') {
      for (const u of builtin?.uiImages ?? []) {
        list.push({
          id: u,
          label: u.split('/').pop() ?? u,
          src: withBasePath(u),
        });
      }
    } else if (category === 'vfx') {
      for (const v of builtin?.vfxTextures ?? []) {
        list.push({
          id: v,
          label: v.split('/').pop() ?? v,
          src: withBasePath(v),
        });
      }
    }

    return list.filter((it) => !q || `${it.id} ${it.label}`.toLowerCase().includes(q));
  }, [category, galleryQuery, importedOfCategory, builtin, headPrefix, fallbackName]);

  useEscapeKey(() => setGalleryOpen(false), galleryOpen);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className="min-w-0 text-[11px] text-stone-400">{label}</label>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
          >
            <Upload className="h-2.5 w-2.5 shrink-0" />
            {importing ? t('导入中...') : t('上传图片')}
          </button>
          <button
            type="button"
            onClick={() => setGalleryOpen(true)}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-sky-700/60 bg-sky-950/60 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/60"
          >
            <Grid2X2 className="h-2.5 w-2.5 shrink-0" /> {t('内置图库')}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="shrink-0 whitespace-nowrap rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-400 hover:text-white"
            >
              {t('清除')}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950">
          {previewSrc ? (
            <img
              src={previewSrc}
              alt={label}
              onError={(e) => {
                if (category === 'portrait') {
                  (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                    value,
                    fallbackName
                  );
                } else if (category === 'icon') {
                  (e.currentTarget as HTMLImageElement).src = getFallbackItemIconUrl(value);
                }
              }}
              className="h-full w-full object-contain"
            />
          ) : (
            <ImageIcon className="h-4 w-4 text-stone-600" />
          )}
        </div>
        <input
          value={value}
          placeholder={placeholder ?? t('编号、内置路径或上传的 assets/...')}
          onChange={(e) => onChange(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
        />
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.svg"
        onChange={(e) => void handleUpload(e)}
        className="hidden"
      />

      {galleryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setGalleryOpen(false)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-3xl flex-col rounded-2xl border border-stone-700 bg-stone-900 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="font-bold text-amber-200">{t('选择图片素材 —')} {label}</div>
              <button
                type="button"
                onClick={() => setGalleryOpen(false)}
                className="rounded border border-stone-700 p-1 text-stone-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
              <input
                value={galleryQuery}
                onChange={(e) => setGalleryQuery(e.target.value)}
                placeholder={t('搜索编号或名称...')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 py-1.5 pr-3 pl-8 text-xs text-stone-100"
              />
            </div>
            <div className="grid flex-1 grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6 md:grid-cols-8">
              {galleryItems.slice(0, 240).map((it) => {
                const selected = it.id === value;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      onChange(it.id);
                      setGalleryOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 text-center transition ${
                      selected
                        ? 'border-amber-400 bg-amber-500/20'
                        : 'border-stone-800 bg-stone-950 hover:border-stone-600'
                    }`}
                  >
                    <GalleryThumbImg src={it.src} id={it.id} label={it.label} />
                    <span className="w-full truncate text-[10px] text-stone-300">{it.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 5. Audio Asset Field (BGM / SFX Upload + Built-in Picker + Audition)
// ============================================================================

const GalleryThumbImg: React.FC<{ id: string; src: string; label: string }> = ({
  id,
  src,
  label,
}) => {
  const isLocal = isLocalModAssetPath(id);
  const { url, pending } = useResolvedAsset(isLocal ? id : '');
  const finalSrc = isLocal ? (pending ? '' : url) : src;
  if (!finalSrc) {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded bg-stone-900 text-stone-600">
        <ImageIcon className="h-4 w-4" />
      </div>
    );
  }
  return (
    <img
      src={finalSrc}
      alt={label}
      loading="lazy"
      className="h-14 w-14 rounded object-contain"
    />
  );
};

export const AudioAssetField: React.FC<{
  label: string;
  value: string;
  kind: 'bgm' | 'sfx';
  placeholder?: string;
  onChange: (nextVal: string) => void;
}> = ({ label, value, kind, placeholder, onChange }) => {
  useLocale();
  const { mod, activeProject, registerModelAssets } = useEditorStore();
  const { pushToast } = useGameStore();
  const [importing, setImporting] = useState(false);
  const [builtin, setBuiltin] = useState<BuiltinAssetsManifest | null>(null);
  const [playing, setPlaying] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadBuiltinAssetCatalog().then((cat) => setBuiltin(cat.builtinAssets));
  }, []);

  const importedAudio = useMemo(
    () =>
      (mod.assets ?? []).filter(
        (a) =>
          a.category === 'audio' ||
          a.format === 'mp3' ||
          a.format === 'wav' ||
          a.format === 'ogg'
      ),
    [mod.assets]
  );

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setImporting(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await importModAssetFiles(activeProject, mod.meta.id, files, 'audio');
      if (!res.ok || !res.primaryEntry) {
        pushToast(res.error || t('导入音频失败'), 'warn');
        return;
      }
      registerModelAssets(res.entries);
      onChange(res.primaryEntry.path);
      pushToast(t('已导入音频【{name}】', { name: res.primaryEntry.name }), 'success');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleAudition = () => {
    if (playing) {
      audioEngine.stopPreview();
      setPlaying(false);
      return;
    }
    if (!value) return;
    audioEngine.previewAudio(value, kind, resolveModMusicPrefix(mod));
    setPlaying(true);
    window.setTimeout(() => setPlaying(false), kind === 'bgm' ? 5000 : 1800);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className="flex min-w-0 items-center gap-1 text-[11px] text-stone-400">
          <Music className="h-3 w-3 shrink-0 text-amber-400/80" /> {label}
        </label>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!value}
            onClick={handleAudition}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-emerald-700/60 bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-900/60 disabled:opacity-40"
            title={audioEngine.isMuted() ? t('当前静音状态（试听不会发声）') : t('试听音频')}
          >
            {playing ? <Square className="h-2.5 w-2.5 shrink-0" /> : <Volume2 className="h-2.5 w-2.5 shrink-0" />}
            {playing ? t('停止') : t('试听')}
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
          >
            <Upload className="h-2.5 w-2.5 shrink-0" />
            {importing ? t('导入中...') : t('上传音频')}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="shrink-0 whitespace-nowrap rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-400 hover:text-white"
            >
              {t('清除')}
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-1.5">
        <select
          value={value}
          onChange={(e) => {
            if (e.target.value) onChange(e.target.value);
          }}
          className="w-40 shrink-0 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-[11px] text-stone-200"
        >
          <option value="">{t('— 选择音频 —')}</option>
          {importedAudio.length > 0 && (
            <optgroup label={t('已导入工程音频')}>
              {importedAudio.map((a) => (
                <option key={a.path} value={a.path}>
                  {t('[自定义]')} {a.name}.{a.format}
                </option>
              ))}
            </optgroup>
          )}
          {kind === 'bgm' ? (
            <>
              <optgroup label={t('内置 JYX2 乐曲 (MP3)')}>
                {(builtin?.musics ?? []).map((m) => (
                  <option key={m} value={m}>
                    {t('乐曲 #')}{m} ({m}.mp3)
                  </option>
                ))}
              </optgroup>
              <optgroup label={t('合成五声配乐')}>
                {SYNTH_BGM_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {t(p.label)}
                  </option>
                ))}
              </optgroup>
            </>
          ) : (
            <optgroup label={t('内置 JYX2 招式音效 (WAV)')}>
              {(builtin?.sfx ?? []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <input
          value={value}
          placeholder={placeholder ?? (kind === 'bgm' ? t('如 16 或 assets/audio/bgm.mp3') : t('如 atk01.wav 或 assets/audio/hit.wav'))}
          onChange={(e) => onChange(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
        />
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".mp3,.wav,.ogg"
        onChange={(e) => void handleUpload(e)}
        className="hidden"
      />
    </div>
  );
};
