import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { gridKey, gridToWorld, type GridCoord } from '../../core/battle/battleEngine';
import type { GridCellType, SceneDef } from '../../core/schema/modSchema';
import type { CameraRig } from '../camera/CameraRig';
import { disposeObjectSubtree } from '../core/AssetCache';
import type { SelectedEditorTarget, WuxiaEngineCallbacks } from '../core/types';

export class SceneEditorController {
  public readonly editorGridGroup = new THREE.Group();
  public alignmentGrid: THREE.GridHelper | null = null;

  private scene: THREE.Scene;
  private cameraRig: CameraRig;
  private callbacks: WuxiaEngineCallbacks;
  private transformControls: TransformControls;
  private transformHelper: THREE.Object3D;
  private selectionBox: THREE.BoxHelper | null = null;

  private selected: SelectedEditorTarget | null = null;
  private paintActive = false;
  private placeActive = false;
  private gridSnap = false;
  private battleCellTiles: THREE.Mesh[] = [];

  constructor(
    scene: THREE.Scene,
    cameraRig: CameraRig,
    domElement: HTMLElement,
    callbacks: WuxiaEngineCallbacks
  ) {
    this.scene = scene;
    this.cameraRig = cameraRig;
    this.callbacks = callbacks;

    this.editorGridGroup.name = 'NativeEditorBattleGrid';
    this.editorGridGroup.visible = false;
    this.scene.add(this.editorGridGroup);

    this.transformControls = new TransformControls(cameraRig.camera, domElement);
    this.transformHelper = this.transformControls.getHelper();
    this.transformHelper.visible = false;
    this.scene.add(this.transformHelper);

    this.transformControls.addEventListener('dragging-changed', (ev) => {
      this.cameraRig.orbitControls.enabled = !ev.value;
    });
    this.transformControls.addEventListener('objectChange', () => {
      const obj = this.transformControls.object;
      if (!obj || !this.selected) return;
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
      this.selectionBox?.update();
    });
  }

  public isDragging(): boolean {
    return this.transformControls.dragging;
  }

  public isPaintActive(): boolean {
    return this.paintActive;
  }

  public isPlaceActive(): boolean {
    return this.placeActive;
  }

  public setMode(isEditor: boolean): void {
    this.cameraRig.orbitControls.enabled = isEditor;
    this.transformHelper.visible = isEditor && Boolean(this.selected);
    this.editorGridGroup.visible = isEditor && this.paintActive;
    if (this.alignmentGrid) this.alignmentGrid.visible = isEditor;
    if (this.selectionBox) this.selectionBox.visible = isEditor;
    if (!isEditor) this.transformControls.detach();
  }

  public setGizmoMode(mode: 'translate' | 'rotate' | 'scale'): void {
    this.transformControls.setMode(mode);
  }

  public setGridSnap(enabled: boolean): void {
    this.gridSnap = enabled;
    this.transformControls.setTranslationSnap(enabled ? 0.5 : null);
    this.transformControls.setRotationSnap(enabled ? THREE.MathUtils.degToRad(15) : null);
    this.transformControls.setScaleSnap(enabled ? 0.1 : null);
  }

  public isGridSnap(): boolean {
    return this.gridSnap;
  }

  public setPaintActive(active: boolean, isEditor: boolean): void {
    this.paintActive = active;
    this.editorGridGroup.visible = isEditor && active;
  }

  public setPlaceActive(active: boolean): void {
    this.placeActive = active;
  }

  public setSelection(
    target: SelectedEditorTarget | null,
    entityObjects: Map<string, { obj: THREE.Object3D }>,
    isEditor: boolean
  ): void {
    this.selected = target;
    if (this.selectionBox) {
      this.scene.remove(this.selectionBox);
      this.selectionBox.dispose();
      this.selectionBox = null;
    }

    if (!target || !isEditor) {
      this.transformControls.detach();
      this.transformHelper.visible = false;
      return;
    }

    const entry = entityObjects.get(`${target.kind}:${target.id}`);
    if (entry) {
      this.transformControls.attach(entry.obj);
      this.transformHelper.visible = true;
      const b = new THREE.Box3().setFromObject(entry.obj);
      if (!b.isEmpty()) {
        this.selectionBox = new THREE.BoxHelper(entry.obj, 0xfbbf24);
        this.scene.add(this.selectionBox);
      }
    } else {
      this.transformControls.detach();
      this.transformHelper.visible = false;
    }
  }

  public focusSelection(entityObjects: Map<string, { obj: THREE.Object3D }>): void {
    if (!this.selected) return;
    const entry = entityObjects.get(`${this.selected.kind}:${this.selected.id}`);
    if (entry) {
      this.cameraRig.focusEditorOn(entry.obj.position);
    }
  }

  public rebuildBattleGrid(sceneDef: SceneDef | null): void {
    while (this.editorGridGroup.children.length > 0) {
      const c = this.editorGridGroup.children[0];
      this.editorGridGroup.remove(c);
      disposeObjectSubtree(c);
    }
    this.battleCellTiles = [];
    if (!sceneDef) return;

    const g = sceneDef.battleGrid;
    const cellGeo = new THREE.PlaneGeometry(g.cellSize * 0.9, g.cellSize * 0.9);
    const cellColor = (t?: GridCellType): number => {
      if (t === 'blocked') return 0xef4444;
      if (t === 'player_spawn') return 0x22c55e;
      if (t === 'enemy_spawn') return 0xf97316;
      return 0x38bdf8;
    };

    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const t = g.cells[gridKey(c, r)];
        const mat = new THREE.MeshBasicMaterial({
          color: cellColor(t),
          transparent: true,
          opacity: t && t !== 'walkable' ? 0.55 : 0.22,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(cellGeo, mat);
        mesh.rotation.x = -Math.PI / 2;
        const pos = gridToWorld(g, { col: c, row: r });
        mesh.position.set(pos.x, (sceneDef.spawnPoint.y || 0) + 0.12, pos.z);
        mesh.userData = { editorBattleCell: { col: c, row: r } };
        this.editorGridGroup.add(mesh);
        this.battleCellTiles.push(mesh);
      }
    }
  }

  public getPickableGridTiles(): THREE.Object3D[] {
    return this.battleCellTiles;
  }

  public clearSelectionVisual(): void {
    this.transformControls.detach();
    this.transformHelper.visible = false;
    if (this.selectionBox) {
      this.scene.remove(this.selectionBox);
      this.selectionBox.dispose();
      this.selectionBox = null;
    }
  }

  public updateSelectionBox(): void {
    this.selectionBox?.update();
  }

  public handlePointerClick(
    raycaster: THREE.Raycaster,
    pickableEntities: THREE.Object3D[],
    pickableFloor: THREE.Object3D | null,
    groundPlane: THREE.Plane
  ): void {
    if (this.paintActive) {
      const hits = raycaster.intersectObjects(this.battleCellTiles, false);
      if (hits.length > 0) {
        const coord = hits[0].object.userData.editorBattleCell as GridCoord;
        this.callbacks.onEditorPaintCell?.(coord);
      }
      return;
    }

    if (this.placeActive) {
      if (pickableFloor) {
        const hits = raycaster.intersectObject(pickableFloor, true);
        if (hits.length > 0) {
          this.callbacks.onEditorPlaceAt?.({
            x: Number(hits[0].point.x.toFixed(2)),
            y: Number(hits[0].point.y.toFixed(2)),
            z: Number(hits[0].point.z.toFixed(2)),
          });
          return;
        }
      }
      const out = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(groundPlane, out)) {
        this.callbacks.onEditorPlaceAt?.({
          x: Number(out.x.toFixed(2)),
          y: 0,
          z: Number(out.z.toFixed(2)),
        });
      }
      return;
    }

    const hits = raycaster.intersectObjects(pickableEntities, true);
    if (hits.length > 0) {
      let cur: THREE.Object3D | null = hits[0].object;
      while (cur && !cur.userData?.entityKind) cur = cur.parent;
      if (cur?.userData?.entityKind) {
        this.callbacks.onEditorSelect?.({
          kind: cur.userData.entityKind,
          id: cur.userData.entityId,
        });
      }
    }
  }

  public dispose(): void {
    this.clearSelectionVisual();
    this.transformControls.dispose();
  }
}
