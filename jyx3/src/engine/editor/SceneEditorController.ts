import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  computeBattleGridRenderTiles,
  type GridCoord,
} from '../../core/battle/battleEngine';
import { isStructuralFolderName } from '../../core/editor/sceneAssetCatalog';
import {
  evaluateTerrainBrushProfile,
  type TerrainBrushProfileOptions,
} from '../../core/editor/terrainBrush';
import type { FoliageSpeciesRule } from '../../core/editor/foliageBrush';
import type { WaterElevationMode } from '../../core/editor/waterBrush';
import type {
  BattleGridConfig,
  GridCellType,
  ModelStyle,
  SceneDef,
  WalkableAreaConfig,
} from '../../core/schema/modSchema';
import type { CameraRig } from '../camera/CameraRig';
import type { NavMeshPathfinder } from '../character/NavMeshPathfinder';
import {
  getRuntimeAssetContextVersion,
  isLocalModAssetPath,
} from '../../assets/assetResolver';
import { disposeObjectSubtree, loadNativeModelAsset } from '../core/AssetCache';
import type { FoliageScatterSystem } from '../pipeline/FoliageScatterSystem';
import { isTerrainMeshNode } from '../pipeline/NativeMaterialSystem';
import { terrainGrid } from '../pipeline/TerrainGrid';
import type {
  EditorBatchTransformItem,
  EditorFoliageBrushMode,
  EditorGizmoMode,
  EditorGizmoSpace,
  EditorMarqueeRect,
  EditorPlacementGhostSpec,
  EditorTerrainBrushMode,
  EditorWalkablePaintMode,
  EditorWaterBrushMode,
  SelectedEditorTarget,
  WuxiaEngineCallbacks,
} from '../core/types';
import {
  createBedMesh,
  createCharacterRig,
  createChestMesh,
  createPortalMesh,
  createSpawnPointMarkerMesh,
  createSteleMesh,
  createTriggerMarkerMesh,
  createWaypointMarkerMesh,
} from '../pipeline/WuxiaPrefabs';

function convertSubtreeToPlacementGhost(root: THREE.Object3D, tintHex: number): void {
  const tint = new THREE.Color(tintHex);
  root.traverse((obj) => {
    obj.raycast = () => {};
    if (obj.userData?.isJyx2Outline || obj.userData?.isJyx2GhostDepth) {
      obj.visible = false;
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const ghostMats = origMats.map((m) => {
      const std = m as THREE.MeshStandardMaterial;
      const cloned = new THREE.MeshStandardMaterial({
        color: std.color ? std.color.clone().lerp(tint, 0.28) : tint.clone(),
        map: std.map ?? null,
        emissive: tint.clone(),
        emissiveIntensity: 0.28,
        roughness: 0.65,
        metalness: 0.1,
        transparent: true,
        opacity: 0.64,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      return cloned;
    });
    mesh.material = Array.isArray(mesh.material) ? ghostMats : ghostMats[0];
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 10;
  });
}

function isVisibleHierarchy(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function isTerrainOrBackdropNode(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const lower = (cur.name || '').toLowerCase();
    if (
      isTerrainMeshNode(cur) ||
      lower === 'customsceneterrain' ||
      lower.includes('skybox') ||
      cur.userData?.isNativeWater
    ) {
      return true;
    }
    if (cur.userData?._jyx3NodePath && cur.parent && isStructuralFolderName(cur.parent.name || '')) {
      break;
    }
    cur = cur.parent;
  }
  return false;
}

function resolvePickableSceneNodePath(hitObj: THREE.Object3D, glbRoot: THREE.Object3D): string | null {
  if (isTerrainOrBackdropNode(hitObj)) return null;
  const mesh = hitObj as THREE.Mesh;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const matKind = (mat?.userData?.jyx2Converted as string | undefined) ?? '';
  if (matKind === 'terrain' || matKind === 'water') return null;

  const chain: THREE.Object3D[] = [];
  let cur: THREE.Object3D | null = hitObj;
  while (cur && cur !== glbRoot) {
    if (cur.userData?._jyx3NodePath) {
      chain.push(cur);
    }
    cur = cur.parent;
  }
  if (chain.length === 0) return null;

  // Walk from outermost ancestor down to hit object, skipping structural/category folders
  // (e.g. Level/Bake/Static/Wall1 or Bamboo) so clicking lands on the individual wall/table/chair/tree.
  for (let i = chain.length - 1; i >= 0; i--) {
    const node = chain[i];
    const hasOwnMesh = Boolean((node as THREE.Mesh).isMesh);
    if (!hasOwnMesh && isStructuralFolderName(node.name || '')) continue;
    if (!hasOwnMesh && i > 0 && chain.length > 2 && isStructuralFolderName(chain[i - 1].name || '')) {
      // Unlisted container wrapping another category folder (skip only if it has deeper folders)
      continue;
    }
    return String(node.userData._jyx3NodePath);
  }
  return String(chain[0].userData._jyx3NodePath);
}

interface GroupTransformMember {
  target: SelectedEditorTarget;
  obj: THREE.Object3D;
  startWorldMat: THREE.Matrix4;
  parentInvMat: THREE.Matrix4;
}

export class SceneEditorController {
  public readonly editorGridGroup = new THREE.Group();
  public readonly walkableOverlayGroup = new THREE.Group();
  public readonly colliderWireframeGroup = new THREE.Group();
  public alignmentGrid: THREE.GridHelper | null = null;

  private scene: THREE.Scene;
  private cameraRig: CameraRig;
  private callbacks: WuxiaEngineCallbacks;
  private onLocalTransformSync?: (target: SelectedEditorTarget, obj: THREE.Object3D) => void;
  private transformControls: TransformControls;
  private transformHelper: THREE.Object3D;
  private selectionBoxes: THREE.BoxHelper[] = [];
  private groupPivot: THREE.Group;
  private groupMembers: GroupTransformMember[] = [];
  private pivotStartInvMat = new THREE.Matrix4();
  private placementCursorGroup: THREE.Group;
  private placementGhostContainer: THREE.Group;
  private placementRingMesh: THREE.Mesh;
  private placementArrowMesh: THREE.Mesh;
  private placementPinMesh: THREE.Mesh;
  private placementRingMat: THREE.MeshBasicMaterial;
  private placementPinMat: THREE.MeshBasicMaterial;
  private placementYaw = 0;
  private ghostLoadSeq = 0;
  private activeGhostSig = '';

  private walkableBrushRing: THREE.Mesh;
  private walkableBrushMat: THREE.MeshBasicMaterial;
  private walkablePaintMode: EditorWalkablePaintMode = 'off';
  private walkableBrushRadius = 1.2;
  private showWalkableOverlay = false;
  private showColliders = false;
  private walkableVisualsDirty = true;
  private manualWalkableMesh: THREE.InstancedMesh | null = null;
  private manualCellYCache = new Map<string, number>();
  private manualCellYCacheSceneId = '';

  private terrainBrushGroup: THREE.Group;
  private terrainBrushOuterMat: THREE.MeshBasicMaterial;
  private terrainBrushFillMat: THREE.MeshBasicMaterial;
  private terrainBrushMaskMesh: THREE.Mesh;
  private terrainBrushMaskMat: THREE.MeshBasicMaterial;
  private terrainBrushMaskTex: THREE.CanvasTexture | null = null;
  private terrainBrushDirArrow: THREE.Mesh;
  private terrainBrushMode: EditorTerrainBrushMode = 'off';
  private terrainBrushRadius = 4;
  private terrainBrushStrength = 0.55;
  private terrainBrushLayer: string = 'dirt';
  private terrainBrushProfile: TerrainBrushProfileOptions = {
    shape: 'dome',
    falloffCurve: 'smooth',
    angleDeg: 0,
    aspect: 1,
    noiseIntensity: 0,
    noiseScale: 2.2,
    plateauTopRatio: 0.55,
    stampMode: false,
    customMask: null,
  };
  private terrainBrushPreviewSig = '';
  private cachedHoverTerrainMesh: THREE.Mesh | null = null;
  private cachedHoverTerrainGrid: ReturnType<typeof terrainGrid> = null;
  private cachedHoverTerrainBox = new THREE.Box3();

  private foliageBrushGroup: THREE.Group;
  private foliageBrushOuterMat: THREE.MeshBasicMaterial;
  private foliageBrushFillMat: THREE.MeshBasicMaterial;
  private foliageBrushMode: EditorFoliageBrushMode = 'off';
  private foliageBrushRadius = 3.5;
  private foliageBrushDensity = 5;
  private foliageScaleMin = 0.75;
  private foliageScaleMax = 1.35;
  private foliageSpeciesIds: string[] = ['grass_short', 'flower_yellow'];
  private foliageCustomGltfUrls: Record<string, string> = {};
  private foliageSpeciesRules: Record<string, FoliageSpeciesRule> = {};
  private foliageAntiClump = true;

  private waterBrushGroup: THREE.Group;
  private waterBrushOuterMat: THREE.MeshBasicMaterial;
  private waterBrushFillMat: THREE.MeshBasicMaterial;
  private waterBrushMode: EditorWaterBrushMode = 'off';
  private waterBrushRadius = 4.5;
  private waterElevationMode: WaterElevationMode = 'auto_surface';
  private waterFixedY = 0;
  private waterAutoCarve = true;
  private waterCarveDepth = 1.2;
  private waterPaintBankSand = true;
  private waterRestoreTerrainOnErase = true;

  private selected: SelectedEditorTarget | null = null;
  private selectedTargets: SelectedEditorTarget[] = [];
  private isEditorActive = false;
  private paintActive = false;
  private showBattleGrid = false;
  private showAlignmentGrid = true;
  private placeActive = false;
  private handToolActive = false;
  private gridSnap = false;
  private gridSnapStep = 0.5;
  private gizmoDragging = false;
  private gizmoInteracted = false;
  private battleCellTiles: THREE.Mesh[] = [];

  constructor(
    scene: THREE.Scene,
    cameraRig: CameraRig,
    domElement: HTMLElement,
    callbacks: WuxiaEngineCallbacks,
    onLocalTransformSync?: (target: SelectedEditorTarget, obj: THREE.Object3D) => void
  ) {
    this.scene = scene;
    this.cameraRig = cameraRig;
    this.callbacks = callbacks;
    this.onLocalTransformSync = onLocalTransformSync;

    this.editorGridGroup.name = 'NativeEditorBattleGrid';
    this.editorGridGroup.visible = false;
    this.scene.add(this.editorGridGroup);

    this.walkableOverlayGroup.name = 'EditorWalkableOverlay';
    this.walkableOverlayGroup.visible = false;
    this.scene.add(this.walkableOverlayGroup);

    this.colliderWireframeGroup.name = 'EditorColliderWireframes';
    this.colliderWireframeGroup.visible = false;
    this.scene.add(this.colliderWireframeGroup);

    this.groupPivot = new THREE.Group();
    this.groupPivot.name = 'EditorMultiSelectPivot';
    this.groupPivot.raycast = () => {};
    this.scene.add(this.groupPivot);

    this.walkableBrushMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.walkableBrushRing = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 1.0, 40),
      this.walkableBrushMat
    );
    this.walkableBrushRing.rotation.x = -Math.PI / 2;
    this.walkableBrushRing.visible = false;
    this.walkableBrushRing.renderOrder = 16;
    this.walkableBrushRing.raycast = () => {};
    this.scene.add(this.walkableBrushRing);

    this.terrainBrushGroup = new THREE.Group();
    this.terrainBrushGroup.name = 'EditorTerrainBrushCursor';
    this.terrainBrushGroup.visible = false;
    this.terrainBrushOuterMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    this.terrainBrushFillMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const tOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 48),
      this.terrainBrushOuterMat
    );
    tOuter.rotation.x = -Math.PI / 2;
    tOuter.renderOrder = 19;
    tOuter.raycast = () => {};
    const tFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 48),
      this.terrainBrushFillMat
    );
    tFill.rotation.x = -Math.PI / 2;
    tFill.renderOrder = 18;
    tFill.raycast = () => {};
    this.terrainBrushMaskMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    this.terrainBrushMaskMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      this.terrainBrushMaskMat
    );
    this.terrainBrushMaskMesh.rotation.x = -Math.PI / 2;
    this.terrainBrushMaskMesh.position.y = 0.02;
    this.terrainBrushMaskMesh.renderOrder = 18;
    this.terrainBrushMaskMesh.visible = false;
    this.terrainBrushMaskMesh.raycast = () => {};

    const dirConeGeo = new THREE.ConeGeometry(0.11, 0.28, 8);
    dirConeGeo.rotateZ(-Math.PI / 2);
    this.terrainBrushDirArrow = new THREE.Mesh(dirConeGeo, this.terrainBrushOuterMat);
    this.terrainBrushDirArrow.position.set(1.16, 0.04, 0);
    this.terrainBrushDirArrow.renderOrder = 20;
    this.terrainBrushDirArrow.visible = false;
    this.terrainBrushDirArrow.raycast = () => {};

    const tCenter = new THREE.Mesh(
      new THREE.CircleGeometry(0.06, 16),
      this.terrainBrushOuterMat
    );
    tCenter.rotation.x = -Math.PI / 2;
    tCenter.renderOrder = 19;
    tCenter.raycast = () => {};
    this.terrainBrushGroup.add(
      tFill,
      this.terrainBrushMaskMesh,
      tOuter,
      tCenter,
      this.terrainBrushDirArrow
    );
    this.scene.add(this.terrainBrushGroup);

    this.foliageBrushGroup = new THREE.Group();
    this.foliageBrushGroup.name = 'EditorFoliageBrushCursor';
    this.foliageBrushGroup.visible = false;
    this.foliageBrushOuterMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    this.foliageBrushFillMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const fOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 48),
      this.foliageBrushOuterMat
    );
    fOuter.rotation.x = -Math.PI / 2;
    fOuter.renderOrder = 19;
    fOuter.raycast = () => {};
    const fFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 48),
      this.foliageBrushFillMat
    );
    fFill.rotation.x = -Math.PI / 2;
    fFill.renderOrder = 18;
    fFill.raycast = () => {};
    const fCenter = new THREE.Mesh(
      new THREE.CircleGeometry(0.06, 16),
      this.foliageBrushOuterMat
    );
    fCenter.rotation.x = -Math.PI / 2;
    fCenter.renderOrder = 19;
    fCenter.raycast = () => {};
    this.foliageBrushGroup.add(fFill, fOuter, fCenter);
    this.scene.add(this.foliageBrushGroup);

    this.waterBrushGroup = new THREE.Group();
    this.waterBrushGroup.name = 'EditorWaterBrushCursor';
    this.waterBrushGroup.visible = false;
    this.waterBrushOuterMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    this.waterBrushFillMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const wOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 48),
      this.waterBrushOuterMat
    );
    wOuter.rotation.x = -Math.PI / 2;
    wOuter.renderOrder = 19;
    wOuter.raycast = () => {};
    const wFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 48),
      this.waterBrushFillMat
    );
    wFill.rotation.x = -Math.PI / 2;
    wFill.renderOrder = 18;
    wFill.raycast = () => {};
    const wCenter = new THREE.Mesh(
      new THREE.CircleGeometry(0.06, 16),
      this.waterBrushOuterMat
    );
    wCenter.rotation.x = -Math.PI / 2;
    wCenter.renderOrder = 19;
    wCenter.raycast = () => {};
    this.waterBrushGroup.add(wFill, wOuter, wCenter);
    this.scene.add(this.waterBrushGroup);

    this.placementCursorGroup = new THREE.Group();
    this.placementCursorGroup.name = 'EditorPlacementCursor';
    this.placementCursorGroup.visible = false;
    this.placementRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.placementRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.78, 32),
      this.placementRingMat
    );
    this.placementRingMesh.rotation.x = -Math.PI / 2;
    this.placementRingMesh.position.y = 0.08;
    this.placementRingMesh.raycast = () => {};
    this.placementCursorGroup.add(this.placementRingMesh);

    // Forward direction indicator cone (+Z) rotated along with ghost yaw
    const arrowGeo = new THREE.ConeGeometry(0.16, 0.42, 10);
    arrowGeo.rotateX(Math.PI / 2);
    this.placementArrowMesh = new THREE.Mesh(arrowGeo, this.placementRingMat);
    this.placementArrowMesh.position.set(0, 0.14, 0.96);
    this.placementArrowMesh.raycast = () => {};

    this.placementGhostContainer = new THREE.Group();
    this.placementGhostContainer.name = 'EditorPlacementGhostContainer';
    this.placementGhostContainer.add(this.placementArrowMesh);
    this.placementCursorGroup.add(this.placementGhostContainer);

    this.placementPinMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    this.placementPinMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8),
      this.placementPinMat
    );
    this.placementPinMesh.position.y = 0.62;
    this.placementPinMesh.raycast = () => {};
    this.placementCursorGroup.add(this.placementPinMesh);
    this.scene.add(this.placementCursorGroup);

    this.transformControls = new TransformControls(cameraRig.camera, domElement);
    this.transformHelper = this.transformControls.getHelper();
    this.transformHelper.visible = false;
    this.scene.add(this.transformHelper);

    this.transformControls.addEventListener('mouseDown' as never, () => {
      this.gizmoInteracted = true;
    });
    this.transformControls.addEventListener('dragging-changed', (ev) => {
      const dragging = Boolean(ev.value);
      this.gizmoDragging = dragging;
      if (dragging) {
        this.gizmoInteracted = true;
        if (this.selectedTargets.length > 1 && this.transformControls.object === this.groupPivot) {
          this.groupPivot.updateMatrixWorld(true);
          this.pivotStartInvMat.copy(this.groupPivot.matrixWorld).invert();
          for (const m of this.groupMembers) {
            m.obj.updateMatrixWorld(true);
            m.startWorldMat.copy(m.obj.matrixWorld);
            if (m.obj.parent) {
              m.obj.parent.updateMatrixWorld(true);
              m.parentInvMat.copy(m.obj.parent.matrixWorld).invert();
            } else {
              m.parentInvMat.identity();
            }
          }
        }
      }
      this.cameraRig.orbitControls.enabled = false;
      if (dragging) {
        this.callbacks.onEditorTransformStart?.();
      } else {
        if (this.selectedTargets.length > 1 && this.groupMembers.length > 0) {
          this.recenterGroupPivot();
        }
        this.callbacks.onEditorTransformEnd?.();
      }
    });
    this.transformControls.addEventListener('objectChange', () => {
      const obj = this.transformControls.object;
      if (!obj) return;
      if (obj === this.groupPivot && this.groupMembers.length > 1) {
        this.groupPivot.updateMatrixWorld(true);
        const deltaWorld = new THREE.Matrix4().multiplyMatrices(
          this.groupPivot.matrixWorld,
          this.pivotStartInvMat
        );
        const targetWorld = new THREE.Matrix4();
        const localMat = new THREE.Matrix4();
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const euler = new THREE.Euler();
        const batch: EditorBatchTransformItem[] = [];

        for (const m of this.groupMembers) {
          targetWorld.multiplyMatrices(deltaWorld, m.startWorldMat);
          localMat.multiplyMatrices(m.parentInvMat, targetWorld);
          localMat.decompose(pos, quat, scale);
          euler.setFromQuaternion(quat, 'XYZ');
          m.obj.position.copy(pos);
          m.obj.rotation.copy(euler);
          m.obj.scale.copy(scale);
          m.obj.updateMatrixWorld(true);
          this.onLocalTransformSync?.(m.target, m.obj);
          batch.push({
            target: m.target,
            position: {
              x: Number(pos.x.toFixed(2)),
              y: Number(pos.y.toFixed(2)),
              z: Number(pos.z.toFixed(2)),
            },
            rotation: {
              x: Number(euler.x.toFixed(3)),
              y: Number(euler.y.toFixed(3)),
              z: Number(euler.z.toFixed(3)),
            },
            scale: {
              x: Number(scale.x.toFixed(2)),
              y: Number(scale.y.toFixed(2)),
              z: Number(scale.z.toFixed(2)),
            },
          });
        }
        this.callbacks.onEditorMultiTransform?.(batch);
        this.updateSelectionBox();
        return;
      }

      if (!this.selected) return;
      this.onLocalTransformSync?.(this.selected, obj);
      this.callbacks.onEditorTransform?.(
        this.selected,
        {
          x: Number(obj.position.x.toFixed(2)),
          y: Number(obj.position.y.toFixed(2)),
          z: Number(obj.position.z.toFixed(2)),
        },
        {
          x: Number(obj.rotation.x.toFixed(3)),
          y: Number(obj.rotation.y.toFixed(3)),
          z: Number(obj.rotation.z.toFixed(3)),
        },
        {
          x: Number(obj.scale.x.toFixed(2)),
          y: Number(obj.scale.y.toFixed(2)),
          z: Number(obj.scale.z.toFixed(2)),
        }
      );
      this.updateSelectionBox();
    });
  }

  public isDragging(): boolean {
    return this.gizmoDragging || this.transformControls.dragging;
  }

  public isGizmoActive(): boolean {
    return Boolean(this.gizmoDragging || this.transformControls.dragging || this.transformControls.axis !== null);
  }

  public consumeGizmoInteraction(): boolean {
    const val = this.gizmoInteracted;
    this.gizmoInteracted = false;
    return val;
  }

  public resetGizmoInteraction(): void {
    this.gizmoInteracted = false;
  }

  public getSelectedObject(): THREE.Object3D | null {
    return this.transformControls.object ?? null;
  }

  public isPaintActive(): boolean {
    return this.paintActive;
  }

  public isWalkablePaintActive(): boolean {
    return this.walkablePaintMode !== 'off';
  }

  public isTerrainBrushActive(): boolean {
    return this.terrainBrushMode !== 'off';
  }

  public isFoliageBrushActive(): boolean {
    return this.foliageBrushMode !== 'off';
  }

  public isWaterBrushActive(): boolean {
    return this.waterBrushMode !== 'off';
  }

  public isPlaceActive(): boolean {
    return this.placeActive;
  }

  public isHandToolActive(): boolean {
    return this.handToolActive;
  }

  private syncGizmoAvailability(): void {
    const allow =
      this.isEditorActive &&
      !this.handToolActive &&
      !this.placeActive &&
      !this.paintActive &&
      this.walkablePaintMode === 'off' &&
      this.terrainBrushMode === 'off' &&
      this.foliageBrushMode === 'off' &&
      this.waterBrushMode === 'off';
    this.transformControls.enabled = allow;
    this.transformHelper.visible = allow && Boolean(this.transformControls.object);
  }

  public setMode(isEditor: boolean): void {
    this.isEditorActive = isEditor;
    this.cameraRig.orbitControls.enabled = false;
    this.editorGridGroup.visible = isEditor && (this.showBattleGrid || this.paintActive);
    this.walkableOverlayGroup.visible =
      isEditor && (this.showWalkableOverlay || this.walkablePaintMode !== 'off');
    this.colliderWireframeGroup.visible =
      isEditor && (this.showColliders || this.walkablePaintMode !== 'off');
    if (!isEditor || !this.placeActive) {
      this.placementCursorGroup.visible = false;
    }
    if (!isEditor || this.walkablePaintMode === 'off') {
      this.walkableBrushRing.visible = false;
    }
    if (!isEditor || this.terrainBrushMode === 'off') {
      this.terrainBrushGroup.visible = false;
    }
    if (!isEditor || this.foliageBrushMode === 'off') {
      this.foliageBrushGroup.visible = false;
    }
    if (!isEditor || this.waterBrushMode === 'off') {
      this.waterBrushGroup.visible = false;
    }
    if (this.alignmentGrid) {
      this.alignmentGrid.visible = isEditor && this.showAlignmentGrid && !this.showBattleGrid;
    }
    for (const box of this.selectionBoxes) box.visible = isEditor;
    if (!isEditor) {
      this.gizmoDragging = false;
      this.gizmoInteracted = false;
      this.transformControls.detach();
    }
    this.syncGizmoAvailability();
  }

  public setWalkablePaintMode(
    mode: EditorWalkablePaintMode,
    radius: number,
    isEditor: boolean
  ): void {
    this.isEditorActive = isEditor;
    this.walkablePaintMode = mode;
    this.walkableBrushRadius = Math.max(0.4, radius);
    this.walkableBrushRing.scale.setScalar(this.walkableBrushRadius);
    if (mode === 'walkable') {
      this.walkableBrushMat.color.setHex(0x10b981);
    } else if (mode === 'blocked') {
      this.walkableBrushMat.color.setHex(0xef4444);
    } else {
      this.walkableBrushMat.color.setHex(0xe7e5e4);
    }
    if (mode === 'off') {
      this.walkableBrushRing.visible = false;
    }
    this.walkableOverlayGroup.visible =
      isEditor && (this.showWalkableOverlay || mode !== 'off');
    this.colliderWireframeGroup.visible =
      isEditor && (this.showColliders || mode !== 'off');
    this.syncGizmoAvailability();
  }

  public setWalkableVisualOptions(
    showWalkable: boolean,
    showColliders: boolean,
    isEditor: boolean
  ): void {
    this.isEditorActive = isEditor;
    this.showWalkableOverlay = showWalkable;
    this.showColliders = showColliders;
    this.walkableOverlayGroup.visible =
      isEditor && (showWalkable || this.walkablePaintMode !== 'off');
    this.colliderWireframeGroup.visible =
      isEditor && (showColliders || this.walkablePaintMode !== 'off');
  }

  public updateWalkableBrushHover(
    raycaster: THREE.Raycaster,
    pickableFloor: THREE.Object3D | null,
    groundPlane: THREE.Plane
  ): { x: number; y: number; z: number } | null {
    if (this.walkablePaintMode === 'off') {
      this.walkableBrushRing.visible = false;
      return null;
    }
    const pt = this.raycastPlacementPoint(raycaster, pickableFloor, groundPlane);
    if (pt) {
      this.walkableBrushRing.position.set(pt.x, pt.y + 0.12, pt.z);
      this.walkableBrushRing.scale.setScalar(this.walkableBrushRadius);
      this.walkableBrushRing.visible = true;
      return pt;
    }
    this.walkableBrushRing.visible = false;
    return null;
  }

  public getWalkablePaintMode(): EditorWalkablePaintMode {
    return this.walkablePaintMode;
  }

  public getWalkableBrushRadius(): number {
    return this.walkableBrushRadius;
  }

  public getTerrainBrushMode(): EditorTerrainBrushMode {
    return this.terrainBrushMode;
  }

  public getTerrainBrushRadius(): number {
    return this.terrainBrushRadius;
  }

  public getTerrainBrushStrength(): number {
    return this.terrainBrushStrength;
  }

  public getTerrainBrushLayer(): string {
    return this.terrainBrushLayer;
  }

  public getTerrainBrushProfile(): TerrainBrushProfileOptions {
    return this.terrainBrushProfile;
  }

  public getFoliageBrushMode(): EditorFoliageBrushMode {
    return this.foliageBrushMode;
  }

  public getFoliageBrushRadius(): number {
    return this.foliageBrushRadius;
  }

  public getFoliageBrushDensity(): number {
    return this.foliageBrushDensity;
  }

  public getFoliageScaleRange(): { min: number; max: number } {
    return { min: this.foliageScaleMin, max: this.foliageScaleMax };
  }

  public getFoliageSpeciesIds(): string[] {
    return this.foliageSpeciesIds;
  }

  public getFoliageCustomGltfUrls(): Record<string, string> {
    return this.foliageCustomGltfUrls;
  }

  public getFoliageSpeciesRules(): Record<string, FoliageSpeciesRule> {
    return this.foliageSpeciesRules;
  }

  public getFoliageAntiClump(): boolean {
    return this.foliageAntiClump;
  }

  public getWaterBrushMode(): EditorWaterBrushMode {
    return this.waterBrushMode;
  }

  public getWaterBrushRadius(): number {
    return this.waterBrushRadius;
  }

  public getWaterBrushOptions(): {
    elevationMode: WaterElevationMode;
    fixedY: number;
    autoCarve: boolean;
    carveDepth: number;
    paintBankSand: boolean;
    restoreTerrainOnErase: boolean;
  } {
    return {
      elevationMode: this.waterElevationMode,
      fixedY: this.waterFixedY,
      autoCarve: this.waterAutoCarve,
      carveDepth: this.waterCarveDepth,
      paintBankSand: this.waterPaintBankSand,
      restoreTerrainOnErase: this.waterRestoreTerrainOnErase,
    };
  }

  public setWaterBrushMode(
    mode: EditorWaterBrushMode,
    radius: number,
    isEditor: boolean,
    opts?: {
      elevationMode?: WaterElevationMode;
      fixedY?: number;
      autoCarve?: boolean;
      carveDepth?: number;
      paintBankSand?: boolean;
      restoreTerrainOnErase?: boolean;
    }
  ): void {
    this.isEditorActive = isEditor;
    this.waterBrushMode = mode;
    this.waterBrushRadius = Math.max(0.8, Math.min(24, radius));
    if (opts?.elevationMode) this.waterElevationMode = opts.elevationMode;
    if (typeof opts?.fixedY === 'number' && Number.isFinite(opts.fixedY)) {
      this.waterFixedY = opts.fixedY;
    }
    if (typeof opts?.autoCarve === 'boolean') this.waterAutoCarve = opts.autoCarve;
    if (typeof opts?.carveDepth === 'number' && Number.isFinite(opts.carveDepth)) {
      this.waterCarveDepth = Math.max(0.2, Math.min(6.0, opts.carveDepth));
    }
    if (typeof opts?.paintBankSand === 'boolean') this.waterPaintBankSand = opts.paintBankSand;
    if (typeof opts?.restoreTerrainOnErase === 'boolean') {
      this.waterRestoreTerrainOnErase = opts.restoreTerrainOnErase;
    }

    this.waterBrushGroup.scale.setScalar(this.waterBrushRadius);
    const hex =
      mode === 'erase' ? 0xf43f5e : mode === 'level' ? 0x38bdf8 : 0x06b6d4;
    this.waterBrushOuterMat.color.setHex(hex);
    this.waterBrushFillMat.color.setHex(hex);
    if (mode === 'off' || !isEditor) {
      this.waterBrushGroup.visible = false;
    }
    this.syncGizmoAvailability();
  }

  public updateWaterBrushHover(
    raycaster: THREE.Raycaster,
    terrainMesh: THREE.Mesh | null,
    groundPlane: THREE.Plane
  ): { x: number; y: number; z: number } | null {
    if (this.waterBrushMode === 'off') {
      this.waterBrushGroup.visible = false;
      return null;
    }
    const prevMode = this.terrainBrushMode;
    const prevVisible = this.terrainBrushGroup.visible;
    this.terrainBrushMode = 'raise';
    const pt = this.updateTerrainBrushHover(raycaster, terrainMesh, groundPlane);
    this.terrainBrushMode = prevMode;
    this.terrainBrushGroup.visible = prevVisible && prevMode !== 'off';
    if (pt) {
      this.waterBrushGroup.position.set(pt.x, pt.y + 0.14, pt.z);
      this.waterBrushGroup.scale.setScalar(this.waterBrushRadius);
      this.waterBrushGroup.visible = true;
      return pt;
    }
    this.waterBrushGroup.visible = false;
    return null;
  }

  public setFoliageBrushMode(
    mode: EditorFoliageBrushMode,
    radius: number,
    isEditor: boolean,
    opts?: {
      density?: number;
      scaleMin?: number;
      scaleMax?: number;
      speciesIds?: string[];
      customGltfUrls?: Record<string, string>;
      speciesRules?: Record<string, FoliageSpeciesRule>;
      antiClump?: boolean;
    }
  ): void {
    this.isEditorActive = isEditor;
    this.foliageBrushMode = mode;
    this.foliageBrushRadius = Math.max(0.8, Math.min(20, radius));
    if (typeof opts?.density === 'number' && Number.isFinite(opts.density)) {
      this.foliageBrushDensity = Math.max(0.5, Math.min(10, opts.density));
    }
    if (typeof opts?.scaleMin === 'number' && Number.isFinite(opts.scaleMin)) {
      this.foliageScaleMin = Math.max(0.3, Math.min(2.5, opts.scaleMin));
    }
    if (typeof opts?.scaleMax === 'number' && Number.isFinite(opts.scaleMax)) {
      this.foliageScaleMax = Math.max(this.foliageScaleMin, Math.min(3.0, opts.scaleMax));
    }
    if (Array.isArray(opts?.speciesIds) && opts.speciesIds.length > 0) {
      this.foliageSpeciesIds = opts.speciesIds.slice();
    }
    if (opts?.customGltfUrls) {
      this.foliageCustomGltfUrls = { ...opts.customGltfUrls };
    }
    if (opts?.speciesRules) {
      this.foliageSpeciesRules = { ...opts.speciesRules };
    }
    if (typeof opts?.antiClump === 'boolean') {
      this.foliageAntiClump = opts.antiClump;
    }
    this.foliageBrushGroup.scale.setScalar(this.foliageBrushRadius);
    const hex = mode === 'erase' ? 0xf43f5e : 0x22c55e;
    this.foliageBrushOuterMat.color.setHex(hex);
    this.foliageBrushFillMat.color.setHex(hex);
    if (mode === 'off' || !isEditor) {
      this.foliageBrushGroup.visible = false;
    }
    this.syncGizmoAvailability();
  }

  public updateFoliageBrushHover(
    raycaster: THREE.Raycaster,
    terrainMesh: THREE.Mesh | null,
    pickableFloor: THREE.Object3D | null,
    groundPlane: THREE.Plane,
    foliageSystem?: FoliageScatterSystem | null
  ): { x: number; y: number; z: number } | null {
    if (this.foliageBrushMode === 'off') {
      this.foliageBrushGroup.visible = false;
      return null;
    }
    let pt: { x: number; y: number; z: number } | null = null;
    if (terrainMesh) {
      // Reuse fast O(1) heightfield raymarch on terrain meshes
      if (this.cachedHoverTerrainMesh !== terrainMesh) {
        this.cachedHoverTerrainMesh = terrainMesh;
        this.cachedHoverTerrainGrid = terrainGrid(terrainMesh);
        this.cachedHoverTerrainBox.setFromObject(terrainMesh);
        this.cachedHoverTerrainBox.min.y -= 18;
        this.cachedHoverTerrainBox.max.y += 28;
      }
      const grid = this.cachedHoverTerrainGrid;
      if (grid) {
        const ray = raycaster.ray;
        const entry = new THREE.Vector3();
        if (ray.intersectBox(this.cachedHoverTerrainBox, entry)) {
          const tStart = Math.max(0, entry.distanceTo(ray.origin) - 1);
          const diag = this.cachedHoverTerrainBox.min.distanceTo(this.cachedHoverTerrainBox.max);
          const tEnd = tStart + diag + 4;
          const steps = 64;
          const dt = (tEnd - tStart) / steps;
          let prevT = tStart;
          let prevAbove = true;
          const sampleP = new THREE.Vector3();
          for (let i = 0; i <= steps; i++) {
            const t = tStart + i * dt;
            sampleP.copy(ray.origin).addScaledVector(ray.direction, t);
            const gy = grid.sample(sampleP.x, sampleP.z);
            const above = gy === null ? true : sampleP.y >= gy;
            if (gy !== null && !above && prevAbove && i > 0) {
              let lo = prevT;
              let hi = t;
              for (let k = 0; k < 7; k++) {
                const mid = (lo + hi) * 0.5;
                sampleP.copy(ray.origin).addScaledVector(ray.direction, mid);
                const my = grid.sample(sampleP.x, sampleP.z);
                if (my !== null && sampleP.y < my) hi = mid;
                else lo = mid;
              }
              const hitT = (lo + hi) * 0.5;
              sampleP.copy(ray.origin).addScaledVector(ray.direction, hitT);
              const fy = grid.sample(sampleP.x, sampleP.z);
              pt = {
                x: Number(sampleP.x.toFixed(3)),
                y: Number((fy ?? sampleP.y).toFixed(3)),
                z: Number(sampleP.z.toFixed(3)),
              };
              break;
            }
            prevT = t;
            prevAbove = above;
          }
        }
      }
    }
    if (!pt) {
      pt = this.raycastPlacementPoint(raycaster, pickableFloor, groundPlane);
    }
    // In erase mode, pick the actual rendered foliage instance under the cursor (canopy/trunk)
    // rather than the ground behind tall trees (#1573).
    if (this.foliageBrushMode === 'erase' && foliageSystem) {
      const groundDist = pt
        ? raycaster.ray.origin.distanceTo(new THREE.Vector3(pt.x, pt.y, pt.z))
        : Infinity;
      const hit = foliageSystem.pickInstance(raycaster, groundDist);
      if (hit) {
        pt = { x: hit.x, y: hit.y, z: hit.z };
      }
    }
    if (pt) {
      this.foliageBrushGroup.position.set(pt.x, pt.y + 0.14, pt.z);
      this.foliageBrushGroup.scale.setScalar(this.foliageBrushRadius);
      this.foliageBrushGroup.visible = true;
      return pt;
    }
    this.foliageBrushGroup.visible = false;
    return null;
  }

  public needsWalkableOrColliderVisuals(): boolean {
    return (
      this.isEditorActive &&
      (this.showWalkableOverlay || this.showColliders || this.walkablePaintMode !== 'off')
    );
  }

  public markWalkableVisualsDirty(): void {
    this.walkableVisualsDirty = true;
  }

  public isWalkableVisualsDirty(): boolean {
    return this.walkableVisualsDirty;
  }

  public clearHoverTerrainCache(): void {
    this.cachedHoverTerrainMesh = null;
    this.cachedHoverTerrainGrid = null;
    this.manualCellYCache.clear();
    this.manualCellYCacheSceneId = '';
  }

  private refreshTerrainBrushMaskTexture(accentHex: number): void {
    const p = this.terrainBrushProfile;
    const isComplex =
      (p.shape && p.shape !== 'dome') ||
      Math.abs((p.aspect ?? 1) - 1) > 0.05 ||
      (p.noiseIntensity ?? 0) > 0.02 ||
      (p.falloffCurve && p.falloffCurve !== 'smooth');

    const aspect = Math.max(0.25, Math.min(3.0, p.aspect ?? 1));
    const span = Math.max(1, aspect);
    const angleRad = -((p.angleDeg ?? 0) * Math.PI) / 180;
    this.terrainBrushDirArrow.visible = Boolean(
      isComplex && (p.shape === 'ridge' || p.shape === 'cliff' || p.shape === 'ravine' || Math.abs(aspect - 1) > 0.05 || p.shape === 'custom')
    );
    this.terrainBrushDirArrow.position.set(
      Math.cos(-angleRad) * (span + 0.16),
      0.04,
      Math.sin(-angleRad) * (span + 0.16)
    );
    this.terrainBrushDirArrow.rotation.set(0, angleRad, 0);

    if (!isComplex || typeof document === 'undefined') {
      this.terrainBrushMaskMesh.visible = false;
      return;
    }

    const sig = `${accentHex}|${p.shape}|${p.falloffCurve}|${Math.round(p.angleDeg ?? 0)}|${aspect.toFixed(2)}|${(p.noiseIntensity ?? 0).toFixed(2)}|${(p.noiseScale ?? 2.2).toFixed(1)}|${(p.plateauTopRatio ?? 0.55).toFixed(2)}|${p.customMask?.id ?? ''}`;
    if (sig === this.terrainBrushPreviewSig && this.terrainBrushMaskTex) {
      this.terrainBrushMaskMesh.scale.set(span, span, 1);
      this.terrainBrushMaskMesh.visible = true;
      return;
    }
    this.terrainBrushPreviewSig = sig;

    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(size, size);
    const data = img.data;
    const ar = (accentHex >> 16) & 0xff;
    const ag = (accentHex >> 8) & 0xff;
    const ab = accentHex & 0xff;

    for (let py = 0; py < size; py++) {
      const nz = ((py / (size - 1)) * 2 - 1) * span;
      for (let px = 0; px < size; px++) {
        const nx = ((px / (size - 1)) * 2 - 1) * span;
        const v = evaluateTerrainBrushProfile(nx, nz, p);
        const idx = (py * size + px) * 4;
        if (v <= 0.01) {
          data[idx + 3] = 0;
          continue;
        }
        const band = Math.abs(((v * 5) % 1) - 0.5);
        const contour = band < 0.06 ? 0.35 : 0;
        data[idx] = Math.min(255, Math.round(ar * (0.45 + 0.55 * v) + contour * 180));
        data[idx + 1] = Math.min(255, Math.round(ag * (0.45 + 0.55 * v) + contour * 180));
        data[idx + 2] = Math.min(255, Math.round(ab * (0.45 + 0.55 * v) + contour * 180));
        data[idx + 3] = Math.min(220, Math.round((0.15 + 0.65 * v + contour * 0.4) * 255));
      }
    }
    ctx.putImageData(img, 0, 0);

    if (this.terrainBrushMaskTex) {
      this.terrainBrushMaskTex.dispose();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.terrainBrushMaskTex = tex;
    this.terrainBrushMaskMat.map = tex;
    this.terrainBrushMaskMat.needsUpdate = true;
    this.terrainBrushMaskMesh.scale.set(span, span, 1);
    this.terrainBrushMaskMesh.visible = true;
  }

  public setTerrainBrushMode(
    mode: EditorTerrainBrushMode,
    radius: number,
    isEditor: boolean,
    strength?: number,
    layer?: string,
    profile?: TerrainBrushProfileOptions
  ): void {
    this.isEditorActive = isEditor;
    this.terrainBrushMode = mode;
    this.terrainBrushRadius = Math.max(0.6, radius);
    if (typeof strength === 'number' && Number.isFinite(strength)) {
      this.terrainBrushStrength = Math.max(0.05, Math.min(1, strength));
    }
    if (layer) {
      this.terrainBrushLayer = layer;
    }
    if (profile) {
      this.terrainBrushProfile = {
        ...this.terrainBrushProfile,
        ...profile,
      };
    }
    this.terrainBrushGroup.scale.setScalar(this.terrainBrushRadius);

    const colorMap: Record<EditorTerrainBrushMode, number> = {
      off: 0xf59e0b,
      raise: 0xf59e0b,
      lower: 0x38bdf8,
      flatten: 0x22d3ee,
      smooth: 0x818cf8,
      paint: 0x10b981,
      blend: 0xc084fc,
      erase: 0xf43f5e,
    };
    const hex = colorMap[mode] ?? 0xf59e0b;
    this.terrainBrushOuterMat.color.setHex(hex);
    this.terrainBrushFillMat.color.setHex(hex);
    this.refreshTerrainBrushMaskTexture(hex);
    if (mode === 'off' || !isEditor) {
      this.terrainBrushGroup.visible = false;
    }
    this.syncGizmoAvailability();
  }

  public updateTerrainBrushHover(
    raycaster: THREE.Raycaster,
    terrainMesh: THREE.Mesh | null,
    groundPlane: THREE.Plane
  ): { x: number; y: number; z: number } | null {
    if (this.terrainBrushMode === 'off') {
      this.terrainBrushGroup.visible = false;
      return null;
    }
    let pt: THREE.Vector3 | null = null;
    if (terrainMesh) {
      if (this.cachedHoverTerrainMesh !== terrainMesh) {
        this.cachedHoverTerrainMesh = terrainMesh;
        this.cachedHoverTerrainGrid = terrainGrid(terrainMesh);
        this.cachedHoverTerrainBox.setFromObject(terrainMesh);
        this.cachedHoverTerrainBox.min.y -= 18;
        this.cachedHoverTerrainBox.max.y += 28;
      }
      const grid = this.cachedHoverTerrainGrid;
      if (grid) {
        // Fast O(1) raymarch against the regular terrain height grid instead of intersecting
        // 73k+ triangles on every pointermove (fixes #1546 terrain brush stutter on world maps).
        const ray = raycaster.ray;
        const entry = new THREE.Vector3();
        if (ray.intersectBox(this.cachedHoverTerrainBox, entry)) {
          const tStart = Math.max(0, entry.distanceTo(ray.origin) - 1);
          const diag = this.cachedHoverTerrainBox.min.distanceTo(this.cachedHoverTerrainBox.max);
          const tEnd = tStart + diag + 4;
          const steps = 64;
          const dt = (tEnd - tStart) / steps;
          let prevT = tStart;
          let prevAbove = true;
          const sampleP = new THREE.Vector3();
          for (let i = 0; i <= steps; i++) {
            const t = tStart + i * dt;
            sampleP.copy(ray.origin).addScaledVector(ray.direction, t);
            const gy = grid.sample(sampleP.x, sampleP.z);
            const above = gy === null ? true : sampleP.y >= gy;
            if (gy !== null && !above && prevAbove && i > 0) {
              // Binary refine to sub-centimeter accuracy
              let lo = prevT;
              let hi = t;
              for (let k = 0; k < 7; k++) {
                const mid = (lo + hi) * 0.5;
                sampleP.copy(ray.origin).addScaledVector(ray.direction, mid);
                const my = grid.sample(sampleP.x, sampleP.z);
                if (my !== null && sampleP.y < my) hi = mid;
                else lo = mid;
              }
              const hitT = (lo + hi) * 0.5;
              sampleP.copy(ray.origin).addScaledVector(ray.direction, hitT);
              const fy = grid.sample(sampleP.x, sampleP.z);
              pt = new THREE.Vector3(sampleP.x, fy ?? sampleP.y, sampleP.z);
              break;
            }
            prevT = t;
            prevAbove = above;
          }
        }
      } else {
        const hits = raycaster.intersectObject(terrainMesh, false);
        if (hits.length > 0) {
          pt = hits[0].point;
        }
      }
    }
    if (!pt) {
      const out = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(groundPlane, out)) {
        pt = out;
      }
    }
    if (pt) {
      this.terrainBrushGroup.position.set(pt.x, pt.y + 0.14, pt.z);
      this.terrainBrushGroup.scale.setScalar(this.terrainBrushRadius);
      this.terrainBrushGroup.visible = true;
      return {
        x: Number(pt.x.toFixed(3)),
        y: Number(pt.y.toFixed(3)),
        z: Number(pt.z.toFixed(3)),
      };
    }
    this.terrainBrushGroup.visible = false;
    return null;
  }

  public rebuildWalkableAndColliderVisuals(
    nav: NavMeshPathfinder | null,
    sceneDef: SceneDef | null
  ): void {
    this.walkableVisualsDirty = false;
    this.manualWalkableMesh = null;
    while (this.colliderWireframeGroup.children.length > 0) {
      const ch = this.colliderWireframeGroup.children[0];
      this.colliderWireframeGroup.remove(ch);
      disposeObjectSubtree(ch);
    }
    while (this.walkableOverlayGroup.children.length > 0) {
      const ch = this.walkableOverlayGroup.children[0];
      this.walkableOverlayGroup.remove(ch);
      disposeObjectSubtree(ch);
    }
    if (!nav || !sceneDef) return;
    if (this.manualCellYCacheSceneId !== sceneDef.id) {
      this.manualCellYCache.clear();
      this.manualCellYCacheSceneId = sceneDef.id;
    }

    // 1. Live Obstacle Collider Wireframes (moved/placed walls, props & active doors)
    const activeObstacles = nav.getActiveObstacles();
    const dynamicSet = new Set(nav.getDynamicObstacles().map((d) => d.nodePath));
    for (const o of activeObstacles) {
      const hx = Math.max(0.15, o.halfExtents[0]);
      const hy = Math.max(0.2, o.halfExtents[1]);
      const hz = Math.max(0.15, o.halfExtents[2]);
      const boxGeo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
      const edgesGeo = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const isDyn = dynamicSet.has(o.nodePath);
      const mat = new THREE.LineBasicMaterial({
        color: isDyn ? 0xf97316 : 0xef4444,
        transparent: true,
        opacity: 0.92,
      });
      const wire = new THREE.LineSegments(edgesGeo, mat);
      wire.position.set(o.center[0], o.center[1], o.center[2]);
      wire.rotation.y = Math.atan2(-o.axisX[1], o.axisX[0]);
      wire.renderOrder = 18;
      wire.raycast = () => {};
      this.colliderWireframeGroup.add(wire);
    }

    // 2. Effective Live Walkable Surface Overlay (InstancedMesh for crisp 60fps updates)
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const expand = (x: number, z: number) => {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    };
    for (const tri of nav.tris) {
      expand(tri.minX, tri.minZ);
      expand(tri.maxX, tri.maxZ);
    }
    const baseBounds = nav.getBaseGroundBounds();
    if (baseBounds) {
      expand(-baseBounds.halfSize, -baseBounds.halfSize);
      expand(baseBounds.halfSize, baseBounds.halfSize);
    }
    for (const op of nav.getVacatedOpenings()) {
      expand(op.center[0] - op.halfExtents[0], op.center[2] - op.halfExtents[2]);
      expand(op.center[0] + op.halfExtents[0], op.center[2] + op.halfExtents[2]);
    }
    const manualCfg = nav.getWalkableOverrides();
    const csManual = manualCfg?.cellSize ?? 1.0;
    if (manualCfg?.cells) {
      for (const key of Object.keys(manualCfg.cells)) {
        const [gxStr, gzStr] = key.split(',');
        const gx = Number(gxStr);
        const gz = Number(gzStr);
        if (Number.isFinite(gx) && Number.isFinite(gz)) {
          expand(gx * csManual, gz * csManual);
          expand((gx + 1) * csManual, (gz + 1) * csManual);
        }
      }
    }
    if (!Number.isFinite(minX)) {
      const hs = Math.min(32, (sceneDef.groundSize || 40) * 0.5);
      minX = -hs;
      maxX = hs;
      minZ = -hs;
      maxZ = hs;
    }

    const spanX = Math.max(2, maxX - minX);
    const spanZ = Math.max(2, maxZ - minZ);
    // Keep total sample cells <= ~6400 for instant real-time rebuilds even on giant maps
    let step = csManual;
    while ((spanX / step) * (spanZ / step) > 6400) {
      step *= 1.5;
    }
    step = Number(step.toFixed(2));

    const cellsToDraw: Array<{ x: number; y: number; z: number; color: number }> = [];
    const gx0 = Math.floor(minX / step);
    const gx1 = Math.ceil(maxX / step);
    const gz0 = Math.floor(minZ / step);
    const gz1 = Math.ceil(maxZ / step);
    const refY = sceneDef.spawnPoint.y || 0;

    for (let gx = gx0; gx <= gx1; gx++) {
      const wx = (gx + 0.5) * step;
      for (let gz = gz0; gz <= gz1; gz++) {
        const wz = (gz + 0.5) * step;
        const mKey = `${Math.floor(wx / csManual)},${Math.floor(wz / csManual)}`;
        const manualVal = manualCfg?.cells[mKey];
        if (manualVal === 'blocked' || manualVal === 'walkable') {
          // Manual painted cells are rendered at full csManual resolution in the dedicated manual layer below
          continue;
        }
        const hit = nav.sampleAt(wx, wz, refY);
        if (hit.inside) {
          const color = hit.triIdx === -3 ? 0x34d399 : 0x22c55e;
          cellsToDraw.push({ x: wx, y: hit.y + 0.14, z: wz, color });
        }
      }
    }

    if (cellsToDraw.length > 0) {
      const tileGeo = new THREE.PlaneGeometry(step * 0.9, step * 0.9);
      tileGeo.rotateX(-Math.PI / 2);
      const tileMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const inst = new THREE.InstancedMesh(tileGeo, tileMat, cellsToDraw.length);
      inst.raycast = () => {};
      inst.renderOrder = 8;
      const mat4 = new THREE.Matrix4();
      const col = new THREE.Color();
      for (let i = 0; i < cellsToDraw.length; i++) {
        const c = cellsToDraw[i];
        mat4.makeTranslation(c.x, c.y, c.z);
        inst.setMatrixAt(i, mat4);
        col.setHex(c.color);
        inst.setColorAt(i, col);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.walkableOverlayGroup.add(inst);
    }

    // Dedicated crisp high-contrast layer for manually painted walkable (cyan) & blocked (red) cells
    this.updateManualWalkableVisual(nav, sceneDef, manualCfg);
  }

  /**
   * Incrementally updates ONLY the manually painted walkable/blocked overlay cells without
   * rebuilding the base NavMesh overlay or re-sampling unchanged cells (fixes #1544 drag stutter).
   */
  public updateManualWalkableVisual(
    nav: NavMeshPathfinder | null,
    sceneDef: SceneDef | null,
    manualCfg: WalkableAreaConfig | null | undefined,
    hintY?: number
  ): void {
    if (this.manualWalkableMesh) {
      this.walkableOverlayGroup.remove(this.manualWalkableMesh);
      disposeObjectSubtree(this.manualWalkableMesh);
      this.manualWalkableMesh = null;
    }
    if (!nav || !sceneDef || !manualCfg?.cells) return;
    if (this.manualCellYCacheSceneId !== sceneDef.id) {
      this.manualCellYCache.clear();
      this.manualCellYCacheSceneId = sceneDef.id;
    }
    const csManual = manualCfg.cellSize ?? 1.0;
    const refY = hintY ?? manualCfg.defaultY ?? sceneDef.spawnPoint.y ?? 0;
    const entries = Object.entries(manualCfg.cells);
    if (entries.length === 0) return;

    const manualDraw: Array<{ x: number; y: number; z: number; color: number }> = [];
    for (const [key, val] of entries) {
      const comma = key.indexOf(',');
      if (comma <= 0) continue;
      const gx = Number(key.slice(0, comma));
      const gz = Number(key.slice(comma + 1));
      if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
      const wx = (gx + 0.5) * csManual;
      const wz = (gz + 0.5) * csManual;
      let baseY = this.manualCellYCache.get(key);
      if (baseY === undefined) {
        const floorY = nav.sampleFloorHeight(wx, refY, wz);
        const navHit = val === 'walkable' ? nav.sampleAt(wx, wz, refY) : null;
        baseY =
          floorY !== null
            ? navHit?.inside
              ? Math.max(floorY, navHit.y)
              : floorY
            : navHit?.inside
              ? navHit.y
              : manualCfg.defaultY ?? refY;
        this.manualCellYCache.set(key, baseY);
      }
      manualDraw.push({
        x: wx,
        y: baseY + 0.22,
        z: wz,
        color: val === 'blocked' ? 0xef4444 : 0x06b6d4,
      });
    }
    if (manualDraw.length === 0) return;

    const mGeo = new THREE.PlaneGeometry(csManual * 0.92, csManual * 0.92);
    mGeo.rotateX(-Math.PI / 2);
    const mMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const mInst = new THREE.InstancedMesh(mGeo, mMat, manualDraw.length);
    mInst.raycast = () => {};
    mInst.renderOrder = 12;
    const mat4 = new THREE.Matrix4();
    const col = new THREE.Color();
    for (let i = 0; i < manualDraw.length; i++) {
      const c = manualDraw[i];
      mat4.makeTranslation(c.x, c.y, c.z);
      mInst.setMatrixAt(i, mat4);
      col.setHex(c.color);
      mInst.setColorAt(i, col);
    }
    mInst.instanceMatrix.needsUpdate = true;
    if (mInst.instanceColor) mInst.instanceColor.needsUpdate = true;
    this.manualWalkableMesh = mInst;
    this.walkableOverlayGroup.add(mInst);
  }

  public setGizmoMode(mode: EditorGizmoMode): void {
    if (mode === 'hand') {
      this.handToolActive = true;
      this.syncGizmoAvailability();
      return;
    }
    this.handToolActive = false;
    this.transformControls.setMode(mode);
    this.syncGizmoAvailability();
  }

  public setGizmoSpace(space: EditorGizmoSpace): void {
    this.transformControls.setSpace(space);
  }

  public setGridSnap(
    enabled: boolean,
    translateStep = 0.5,
    rotateDegStep = 15,
    scaleStep = 0.1
  ): void {
    this.gridSnap = enabled;
    this.gridSnapStep = Math.max(0.05, translateStep);
    this.transformControls.setTranslationSnap(enabled ? this.gridSnapStep : null);
    this.transformControls.setRotationSnap(enabled ? THREE.MathUtils.degToRad(rotateDegStep) : null);
    this.transformControls.setScaleSnap(enabled ? scaleStep : null);
  }

  public setAlignmentGridVisible(visible: boolean, isEditor: boolean): void {
    this.showAlignmentGrid = visible;
    if (this.alignmentGrid) {
      this.alignmentGrid.visible = isEditor && visible && !this.showBattleGrid;
    }
  }

  public isGridSnap(): boolean {
    return this.gridSnap;
  }

  public setPaintActive(active: boolean, isEditor: boolean): void {
    this.isEditorActive = isEditor;
    this.paintActive = active;
    this.editorGridGroup.visible = isEditor && (this.showBattleGrid || active);
    this.syncGizmoAvailability();
  }

  public setBattleGridVisible(visible: boolean, isEditor: boolean): void {
    this.isEditorActive = isEditor;
    this.showBattleGrid = visible;
    this.editorGridGroup.visible = isEditor && (visible || this.paintActive);
    if (this.alignmentGrid) {
      this.alignmentGrid.visible = isEditor && this.showAlignmentGrid && !visible;
    }
  }

  public pickBattleGridCell(raycaster: THREE.Raycaster): GridCoord | null {
    if (this.battleCellTiles.length === 0) return null;
    const hits = raycaster.intersectObjects(this.battleCellTiles, false);
    if (hits.length > 0) {
      return hits[0].object.userData.editorBattleCell as GridCoord;
    }
    return null;
  }

  public focusBattleGrid(): void {
    if (this.battleCellTiles.length === 0) return;
    const box = new THREE.Box3().setFromObject(this.editorGridGroup);
    if (box.isEmpty()) return;
    const center = new THREE.Vector3();
    const sphere = new THREE.Sphere();
    box.getCenter(center);
    box.getBoundingSphere(sphere);
    this.cameraRig.focusEditorOn(center, Math.max(4, sphere.radius));
  }

  public setPlaceActive(active: boolean): void {
    this.placeActive = active;
    if (!active) {
      this.placementCursorGroup.visible = false;
    }
    this.syncGizmoAvailability();
  }

  public setPlacePreviewColor(colorHex: number): void {
    this.placementRingMat.color.setHex(colorHex);
    this.placementPinMat.color.setHex(colorHex);
  }

  public setPlacementRotationY(rotY: number): void {
    const normalized = ((rotY % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    this.placementYaw = Number(normalized.toFixed(3));
    this.placementGhostContainer.rotation.y = this.placementYaw;
  }

  public rotatePlacementBy(deltaRad: number): number {
    this.setPlacementRotationY(this.placementYaw + deltaRad);
    return this.placementYaw;
  }

  public getPlacementRotationY(): number {
    return this.placementYaw;
  }

  private clearPlacementGhostMesh(): void {
    for (let i = this.placementGhostContainer.children.length - 1; i >= 0; i--) {
      const ch = this.placementGhostContainer.children[i];
      if (ch === this.placementArrowMesh) continue;
      this.placementGhostContainer.remove(ch);
      disposeObjectSubtree(ch);
    }
    this.placementPinMesh.visible = true;
    this.placementRingMesh.scale.setScalar(1);
    this.placementArrowMesh.position.set(0, 0.14, 0.96);
  }

  private fitPlacementRingToObject(obj: THREE.Object3D): void {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const size = new THREE.Vector3();
    box.getSize(size);
    const footprint = Math.max(0.75, Math.min(8, Math.max(size.x, size.z) * 0.62));
    this.placementRingMesh.scale.setScalar(footprint / 0.78);
    this.placementArrowMesh.position.set(0, 0.14, footprint + 0.25);
  }

  public setPlacementGhost(spec: EditorPlacementGhostSpec | null): void {
    const localRev =
      spec?.gltfUrl && isLocalModAssetPath(spec.gltfUrl) ? getRuntimeAssetContextVersion() : 0;
    const sig = spec
      ? `${spec.kind}|${spec.gltfUrl ?? ''}|rev=${localRev}|${spec.modelStyle ?? ''}|${spec.entityKind ?? ''}|${spec.colorHex ?? ''}|${spec.radius ?? ''}`
      : '';
    if (sig === this.activeGhostSig) return;
    this.activeGhostSig = sig;
    const seq = ++this.ghostLoadSeq;
    this.clearPlacementGhostMesh();

    if (!spec) return;
    const tintHex = spec.colorHex ?? 0xfbbf24;
    this.setPlacePreviewColor(tintHex);

    if (spec.gltfUrl) {
      void loadNativeModelAsset(spec.gltfUrl)
        .then(({ root }) => {
          if (seq !== this.ghostLoadSeq) {
            disposeObjectSubtree(root);
            return;
          }
          // Sit external models flush at y=0 if not already normalized by #node= extractor
          root.updateMatrixWorld(true);
          const b = new THREE.Box3().setFromObject(root);
          if (!b.isEmpty() && Math.abs(b.min.y) > 0.05 && !spec.gltfUrl?.includes('#node=')) {
            const c = new THREE.Vector3();
            b.getCenter(c);
            root.position.set(-c.x, -b.min.y, -c.z);
          }
          convertSubtreeToPlacementGhost(root, tintHex);
          this.placementGhostContainer.add(root);
          this.placementPinMesh.visible = false;
          this.fitPlacementRingToObject(root);
        })
        .catch(() => {
          if (seq === this.ghostLoadSeq) {
            this.placementPinMesh.visible = true;
          }
        });
      return;
    }

    let previewObj: THREE.Object3D | null = null;
    if (spec.kind === 'npc') {
      if (spec.entityKind === 'bed') {
        previewObj = createBedMesh();
      } else if (spec.entityKind === 'object') {
        previewObj = createSteleMesh();
      } else {
        const rig = createCharacterRig((spec.modelStyle as ModelStyle) || 'hero', tintHex);
        rig.ringMesh.visible = false;
        previewObj = rig.group;
      }
    } else if (spec.kind === 'chest') {
      previewObj = createChestMesh(false).group;
    } else if (spec.kind === 'portal') {
      previewObj = createPortalMesh();
    } else if (spec.kind === 'trigger') {
      previewObj = createTriggerMarkerMesh(spec.radius ?? 3);
    } else if (spec.kind === 'spawn') {
      previewObj = createSpawnPointMarkerMesh();
    } else if (spec.kind === 'waypoint') {
      previewObj = createWaypointMarkerMesh(true, true);
    }

    if (previewObj) {
      convertSubtreeToPlacementGhost(previewObj, tintHex);
      this.placementGhostContainer.add(previewObj);
      this.placementPinMesh.visible = false;
      this.fitPlacementRingToObject(previewObj);
    }
  }

  private snapPlacementPoint(raw: THREE.Vector3): { x: number; y: number; z: number } {
    const step = this.gridSnapStep || 0.5;
    const x = this.gridSnap
      ? Number((Math.round(raw.x / step) * step).toFixed(2))
      : Number(raw.x.toFixed(2));
    const y = Number(raw.y.toFixed(2));
    const z = this.gridSnap
      ? Number((Math.round(raw.z / step) * step).toFixed(2))
      : Number(raw.z.toFixed(2));
    return { x, y, z };
  }

  public raycastPlacementPoint(
    raycaster: THREE.Raycaster,
    pickableFloor: THREE.Object3D | null,
    groundPlane: THREE.Plane
  ): { x: number; y: number; z: number } | null {
    if (pickableFloor) {
      const candidates: THREE.Object3D[] = [];
      pickableFloor.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (
          !m.isMesh ||
          (m as THREE.SkinnedMesh).isSkinnedMesh ||
          m.userData?.isJyx2Outline ||
          m.userData?.isJyx2GhostDepth ||
          m.userData?.isJyx2Lightbeam ||
          m.userData?.isShadowsOnly
        ) {
          return;
        }
        candidates.push(m);
      });
      const hits = raycaster.intersectObjects(candidates, false);
      if (hits.length > 0) {
        return this.snapPlacementPoint(hits[0].point);
      }
    }
    const out = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(groundPlane, out)) {
      return this.snapPlacementPoint(out);
    }
    return null;
  }

  public updatePlacementHover(
    raycaster: THREE.Raycaster,
    pickableFloor: THREE.Object3D | null,
    groundPlane: THREE.Plane
  ): void {
    if (!this.placeActive) {
      this.placementCursorGroup.visible = false;
      return;
    }
    const pt = this.raycastPlacementPoint(raycaster, pickableFloor, groundPlane);
    if (pt) {
      this.placementCursorGroup.position.set(pt.x, pt.y, pt.z);
      this.placementCursorGroup.visible = true;
    } else {
      this.placementCursorGroup.visible = false;
    }
  }

  private recenterGroupPivot(): void {
    if (this.groupMembers.length === 0) return;
    const centroid = new THREE.Vector3();
    const wp = new THREE.Vector3();
    for (const m of this.groupMembers) {
      m.obj.updateWorldMatrix(true, false);
      m.obj.getWorldPosition(wp);
      centroid.add(wp);
    }
    centroid.divideScalar(this.groupMembers.length);
    this.groupPivot.position.copy(centroid);
    this.groupPivot.rotation.set(0, 0, 0);
    this.groupPivot.scale.set(1, 1, 1);
    this.groupPivot.updateMatrixWorld(true);
  }

  public setSelection(
    target: SelectedEditorTarget | null,
    entityObjects: Map<string, { obj: THREE.Object3D }>,
    isEditor: boolean,
    sceneNodeResolver?: (nodePath: string) => THREE.Object3D | null
  ): void {
    this.setSelectionTargets(target ? [target] : [], entityObjects, isEditor, sceneNodeResolver);
  }

  public setSelectionTargets(
    targets: SelectedEditorTarget[],
    entityObjects: Map<string, { obj: THREE.Object3D }>,
    isEditor: boolean,
    sceneNodeResolver?: (nodePath: string) => THREE.Object3D | null
  ): void {
    this.isEditorActive = isEditor;
    this.selectedTargets = targets;
    this.selected = targets.length > 0 ? targets[targets.length - 1] : null;

    if (this.gizmoDragging || this.transformControls.dragging) {
      this.updateSelectionBox();
      return;
    }

    for (const box of this.selectionBoxes) {
      this.scene.remove(box);
      box.dispose();
    }
    this.selectionBoxes = [];
    this.groupMembers = [];

    if (targets.length === 0 || !isEditor) {
      this.transformControls.detach();
      this.syncGizmoAvailability();
      return;
    }

    const resolved: Array<{ target: SelectedEditorTarget; obj: THREE.Object3D }> = [];
    for (const t of targets) {
      const obj =
        t.kind === 'sceneNode'
          ? sceneNodeResolver?.(t.id) ?? null
          : entityObjects.get(`${t.kind}:${t.id}`)?.obj ?? null;
      if (obj) resolved.push({ target: t, obj });
    }

    if (resolved.length === 0) {
      this.transformControls.detach();
      this.syncGizmoAvailability();
      return;
    }

    for (const r of resolved) {
      // Count descendants capped at 257 so massive container groups (e.g. TerrainTrees with 3,088
      // children) don't run BoxHelper.update() across thousands of meshes every frame (#1546).
      let descCount = 0;
      const stack: THREE.Object3D[] = [r.obj];
      while (stack.length > 0 && descCount <= 256) {
        const cur = stack.pop()!;
        descCount++;
        for (let i = 0; i < cur.children.length; i++) stack.push(cur.children[i]);
      }
      if (descCount > 256) continue;
      const b = new THREE.Box3().setFromObject(r.obj);
      if (!b.isEmpty()) {
        const helper = new THREE.BoxHelper(
          r.obj,
          r.target.kind === 'sceneNode' ? 0x38bdf8 : 0xfbbf24
        );
        helper.userData._jyx3HeavyTarget = descCount > 64;
        this.scene.add(helper);
        this.selectionBoxes.push(helper);
      }
    }

    if (resolved.length === 1) {
      const onlyObj = resolved[0].obj;
      if (this.transformControls.object !== onlyObj) {
        this.transformControls.attach(onlyObj);
      }
    } else {
      this.groupMembers = resolved.map((r) => ({
        target: r.target,
        obj: r.obj,
        startWorldMat: new THREE.Matrix4(),
        parentInvMat: new THREE.Matrix4(),
      }));
      this.recenterGroupPivot();
      if (this.transformControls.object !== this.groupPivot) {
        this.transformControls.attach(this.groupPivot);
      }
    }
    this.syncGizmoAvailability();
  }

  public focusSelection(
    entityObjects: Map<string, { obj: THREE.Object3D }>,
    sceneNodeResolver?: (nodePath: string) => THREE.Object3D | null
  ): void {
    const targets =
      this.selectedTargets.length > 0
        ? this.selectedTargets
        : this.selected
          ? [this.selected]
          : [];
    if (targets.length === 0) return;

    const unionBox = new THREE.Box3();
    let fallbackPt: THREE.Vector3 | null = null;
    for (const t of targets) {
      const obj =
        t.kind === 'sceneNode'
          ? sceneNodeResolver?.(t.id) ?? null
          : entityObjects.get(`${t.kind}:${t.id}`)?.obj ?? null;
      if (!obj) continue;
      obj.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(obj);
      if (!b.isEmpty()) {
        unionBox.union(b);
      } else if (!fallbackPt) {
        fallbackPt = new THREE.Vector3();
        obj.getWorldPosition(fallbackPt);
      }
    }

    if (!unionBox.isEmpty()) {
      const center = new THREE.Vector3();
      const sphere = new THREE.Sphere();
      unionBox.getCenter(center);
      unionBox.getBoundingSphere(sphere);
      this.cameraRig.focusEditorOn(center, sphere.radius);
    } else if (fallbackPt) {
      this.cameraRig.focusEditorOn(fallbackPt);
    }
  }

  public rebuildBattleGrid(
    sceneDef: SceneDef | null,
    gridOverride?: BattleGridConfig | null
  ): void {
    while (this.editorGridGroup.children.length > 0) {
      const c = this.editorGridGroup.children[0];
      this.editorGridGroup.remove(c);
      disposeObjectSubtree(c);
    }
    this.battleCellTiles = [];
    const g = gridOverride ?? sceneDef?.battleGrid;
    if (!g) return;

    const cellGeo = new THREE.PlaneGeometry(g.cellSize * 0.9, g.cellSize * 0.9);
    const cellColor = (t?: GridCellType): number => {
      if (t === 'blocked') return 0xef4444;
      if (t === 'player_spawn') return 0x22c55e;
      if (t === 'enemy_spawn') return 0xf97316;
      return 0x38bdf8;
    };

    const tiles = computeBattleGridRenderTiles(g, sceneDef?.spawnPoint.y || 0);
    for (const tile of tiles) {
      const t = tile.cellType;
      const mat = new THREE.MeshBasicMaterial({
        color: cellColor(t),
        transparent: true,
        opacity:
          t === 'player_spawn' || t === 'enemy_spawn'
            ? 0.68
            : t === 'blocked'
              ? 0.56
              : 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(cellGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(tile.x, tile.y, tile.z);
      mesh.renderOrder = 14;
      mesh.userData = { editorBattleCell: { col: tile.col, row: tile.row } };
      this.editorGridGroup.add(mesh);
      this.battleCellTiles.push(mesh);
    }
  }

  public getPickableGridTiles(): THREE.Object3D[] {
    return this.battleCellTiles;
  }

  public clearSelectionVisual(): void {
    this.gizmoDragging = false;
    this.transformControls.detach();
    this.transformHelper.visible = false;
    this.groupMembers = [];
    for (const box of this.selectionBoxes) {
      this.scene.remove(box);
      box.dispose();
    }
    this.selectionBoxes = [];
  }

  public updateSelectionBox(force = false): void {
    for (const box of this.selectionBoxes) {
      if (!force && !this.gizmoDragging && box.userData._jyx3HeavyTarget) continue;
      box.update();
    }
  }

  public collectTargetsInScreenRect(
    rect: EditorMarqueeRect,
    viewportW: number,
    viewportH: number,
    entityObjects: Map<string, { obj: THREE.Object3D }>,
    opts?: { glbRoot?: THREE.Object3D | null; allowSceneNodePicking?: boolean }
  ): SelectedEditorTarget[] {
    if (viewportW <= 1 || viewportH <= 1) return [];
    const minX = Math.min(rect.x1, rect.x2);
    const maxX = Math.max(rect.x1, rect.x2);
    const minY = Math.min(rect.y1, rect.y2);
    const maxY = Math.max(rect.y1, rect.y2);
    if (maxX - minX < 4 && maxY - minY < 4) return [];

    const cam = this.cameraRig.camera;
    cam.updateMatrixWorld();
    const tmpV = new THREE.Vector3();
    const box = new THREE.Box3();

    const pointInsideRect = (worldPt: THREE.Vector3): boolean => {
      tmpV.copy(worldPt).project(cam);
      if (tmpV.z < -1 || tmpV.z > 1) return false;
      const sx = (tmpV.x * 0.5 + 0.5) * viewportW;
      const sy = (-tmpV.y * 0.5 + 0.5) * viewportH;
      return sx >= minX && sx <= maxX && sy >= minY && sy <= maxY;
    };

    const objIntersectsRect = (obj: THREE.Object3D): boolean => {
      if (!isVisibleHierarchy(obj)) return false;
      obj.updateWorldMatrix(true, false);
      box.setFromObject(obj);
      if (box.isEmpty()) {
        obj.getWorldPosition(tmpV);
        return pointInsideRect(tmpV);
      }
      const center = new THREE.Vector3();
      box.getCenter(center);
      if (pointInsideRect(center)) return true;
      // Also check screen-space AABB overlap against marquee rect for large walls
      let sMinX = Infinity;
      let sMaxX = -Infinity;
      let sMinY = Infinity;
      let sMaxY = -Infinity;
      let anyInFront = false;
      const xs = [box.min.x, box.max.x];
      const ys = [box.min.y, box.max.y];
      const zs = [box.min.z, box.max.z];
      for (const x of xs) {
        for (const y of ys) {
          for (const z of zs) {
            tmpV.set(x, y, z).project(cam);
            if (tmpV.z >= -1 && tmpV.z <= 1) {
              anyInFront = true;
              const sx = (tmpV.x * 0.5 + 0.5) * viewportW;
              const sy = (-tmpV.y * 0.5 + 0.5) * viewportH;
              if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) return true;
              if (sx < sMinX) sMinX = sx;
              if (sx > sMaxX) sMaxX = sx;
              if (sy < sMinY) sMinY = sy;
              if (sy > sMaxY) sMaxY = sy;
            }
          }
        }
      }
      if (!anyInFront) return false;
      // Only match if object's center is inside or the marquee overlaps a reasonably-sized object
      return (
        sMaxX >= minX &&
        sMinX <= maxX &&
        sMaxY >= minY &&
        sMinY <= maxY &&
        sMaxX - sMinX < viewportW * 0.75 &&
        sMaxY - sMinY < viewportH * 0.75
      );
    };

    const hits: SelectedEditorTarget[] = [];
    const seen = new Set<string>();
    const addHit = (t: SelectedEditorTarget) => {
      const k = `${t.kind}:${t.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        hits.push(t);
      }
    };

    for (const [key, entry] of entityObjects.entries()) {
      const colon = key.indexOf(':');
      if (colon < 0) continue;
      const kind = key.slice(0, colon) as SelectedEditorTarget['kind'];
      const id = key.slice(colon + 1);
      if (objIntersectsRect(entry.obj)) {
        addHit({ kind, id });
      }
    }

    if (opts?.allowSceneNodePicking && opts.glbRoot) {
      const glbRoot = opts.glbRoot;
      const walk = (node: THREE.Object3D) => {
        if (!node.visible) return;
        const name = node.name || '';
        const lower = name.toLowerCase();
        if (
          isTerrainMeshNode(node) ||
          lower === 'npc' ||
          lower === 'fx' ||
          lower === 'gaswalls' ||
          node.userData?.isJyx2Outline ||
          node.userData?.isJyx2GhostDepth ||
          node.userData?.isJyx2Lightbeam ||
          node.userData?.isShadowsOnly ||
          node.userData?.isNativeWater ||
          node.userData?.jyx3EntityRef
        ) {
          return;
        }
        const hasOwnMesh = Boolean((node as THREE.Mesh).isMesh);
        if (!hasOwnMesh && isStructuralFolderName(name)) {
          for (const ch of node.children) walk(ch);
          return;
        }
        const nodePath = node.userData?._jyx3NodePath as string | undefined;
        if (!nodePath) {
          for (const ch of node.children) walk(ch);
          return;
        }
        if (isTerrainOrBackdropNode(node)) return;
        if (
          /(^|\/)(ground|floor|terrain|road|water|river|lake|pond)([/_#(]|$)/i.test(nodePath)
        ) {
          return;
        }
        let hasMesh = hasOwnMesh;
        if (!hasMesh) {
          node.traverse((c) => {
            if ((c as THREE.Mesh).isMesh && !c.userData?.isJyx2Outline && !c.userData?.isJyx2GhostDepth && !c.userData?.isShadowsOnly) {
              hasMesh = true;
            }
          });
        }
        if (!hasMesh) return;
        if (objIntersectsRect(node)) {
          addHit({ kind: 'sceneNode', id: nodePath });
        }
      };
      for (const ch of glbRoot.children) walk(ch);
    }

    return hits;
  }

  public handlePointerClick(
    raycaster: THREE.Raycaster,
    pickableEntities: THREE.Object3D[],
    pickableFloor: THREE.Object3D | null,
    groundPlane: THREE.Plane,
    opts?: { glbRoot?: THREE.Object3D | null; allowSceneNodePicking?: boolean; additive?: boolean }
  ): void {
    if (this.foliageBrushMode !== 'off') {
      return;
    }

    if (this.walkablePaintMode !== 'off') {
      const pt = this.raycastPlacementPoint(raycaster, pickableFloor, groundPlane);
      if (pt) {
        this.callbacks.onEditorPaintWalkable?.(pt);
      }
      return;
    }

    if (this.paintActive) {
      const hits = raycaster.intersectObjects(this.battleCellTiles, false);
      if (hits.length > 0) {
        const coord = hits[0].object.userData.editorBattleCell as GridCoord;
        this.callbacks.onEditorPaintCell?.(coord);
      }
      return;
    }

    if (this.placeActive) {
      const pt = this.raycastPlacementPoint(raycaster, pickableFloor, groundPlane);
      if (pt) {
        this.callbacks.onEditorPlaceAt?.(pt, this.placementYaw);
      }
      return;
    }

    const selOpts = opts?.additive ? { additive: true } : undefined;

    const hits = raycaster.intersectObjects(pickableEntities, true);
    for (const h of hits) {
      if (!isVisibleHierarchy(h.object) || h.object.userData?.isJyx2Outline || h.object.userData?.isJyx2GhostDepth) continue;
      let cur: THREE.Object3D | null = h.object;
      while (cur && !cur.userData?.entityKind) cur = cur.parent;
      if (cur?.userData?.entityKind) {
        this.callbacks.onEditorSelect?.(
          {
            kind: cur.userData.entityKind,
            id: cur.userData.entityId,
          },
          selOpts
        );
        return;
      }
    }

    if (opts?.glbRoot) {
      const glbTargets: THREE.Object3D[] = [];
      opts.glbRoot.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (
          !m.isMesh ||
          m.userData?.isJyx2Outline ||
          m.userData?.isJyx2GhostDepth ||
          m.userData?.isJyx2Lightbeam ||
          m.userData?.isShadowsOnly
        ) {
          return;
        }
        // Skip non-entity SkinnedMeshes in massive scenes to prevent CPU bone-skinning raycast stalls.
        if ((m as THREE.SkinnedMesh).isSkinnedMesh && !opts.allowSceneNodePicking) {
          let cur: THREE.Object3D | null = m;
          let hasRef = false;
          while (cur && cur !== opts.glbRoot) {
            if (cur.userData?.jyx3EntityRef) {
              hasRef = true;
              break;
            }
            cur = cur.parent;
          }
          if (!hasRef) return;
        }
        glbTargets.push(m);
      });
      const glbHits = raycaster.intersectObjects(glbTargets, false);
      for (const h of glbHits) {
        if (
          !isVisibleHierarchy(h.object) ||
          h.object.userData?.isJyx2Outline ||
          h.object.userData?.isJyx2GhostDepth ||
          h.object.userData?.isJyx2Lightbeam ||
          h.object.userData?.isShadowsOnly
        ) {
          continue;
        }
        const m = h.object as THREE.Mesh;
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        if (mat && mat.transparent && !mat.depthWrite) continue;

        let cur: THREE.Object3D | null = h.object;
        while (cur && cur !== opts.glbRoot && !cur.userData?.jyx3EntityRef) {
          cur = cur.parent;
        }
        if (cur?.userData?.jyx3EntityRef) {
          const ref = cur.userData.jyx3EntityRef as SelectedEditorTarget;
          this.callbacks.onEditorSelect?.({ kind: ref.kind, id: ref.id }, selOpts);
          return;
        }

        if (opts.allowSceneNodePicking) {
          const nodePath = resolvePickableSceneNodePath(h.object, opts.glbRoot);
          if (nodePath) {
            this.callbacks.onEditorSelect?.({ kind: 'sceneNode', id: nodePath }, selOpts);
            return;
          }
        }
        break;
      }
    }

    if (!opts?.additive) {
      this.callbacks.onEditorSelect?.(null);
    }
  }

  public dispose(): void {
    this.clearSelectionVisual();
    this.scene.remove(this.groupPivot);
    this.scene.remove(this.walkableBrushRing);
    this.walkableBrushRing.geometry.dispose();
    this.walkableBrushMat.dispose();
    this.scene.remove(this.terrainBrushGroup);
    if (this.terrainBrushMaskTex) {
      this.terrainBrushMaskTex.dispose();
      this.terrainBrushMaskTex = null;
    }
    disposeObjectSubtree(this.terrainBrushGroup);
    this.scene.remove(this.foliageBrushGroup);
    disposeObjectSubtree(this.foliageBrushGroup);
    this.scene.remove(this.waterBrushGroup);
    disposeObjectSubtree(this.waterBrushGroup);
    this.scene.remove(this.walkableOverlayGroup);
    disposeObjectSubtree(this.walkableOverlayGroup);
    this.scene.remove(this.colliderWireframeGroup);
    disposeObjectSubtree(this.colliderWireframeGroup);
    this.scene.remove(this.placementCursorGroup);
    disposeObjectSubtree(this.placementCursorGroup);
    this.transformControls.dispose();
  }
}
