import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Compass,
  Grid3X3,
  Maximize2,
  Move,
  Package,
  Plus,
  RotateCw,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react';
import type { PropKind, SceneTheme } from '../../core/schema/modSchema';
import { SceneRenderer } from '../../engine/SceneRenderer';
import { useEditorStore } from '../../store/editorStore';

const PROP_CATALOG: Array<{ kind: PropKind; label: string }> = [
  { kind: 'pavilion', label: '凉亭' },
  { kind: 'house', label: '民居/客栈' },
  { kind: 'gate', label: '山门牌楼' },
  { kind: 'pagoda', label: '古塔/剑阁' },
  { kind: 'bridge', label: '木石桥' },
  { kind: 'lantern', label: '石灯笼' },
  { kind: 'banner', label: '战旗' },
  { kind: 'altar', label: '祭坛' },
  { kind: 'pine', label: '松树' },
  { kind: 'bamboo', label: '翠竹' },
  { kind: 'rock', label: '山石' },
  { kind: 'water', label: '水池' },
  { kind: 'campfire', label: '篝火' },
  { kind: 'blossom_tree', label: '桃花树' },
];

const THEMES: SceneTheme[] = [
  'village',
  'bamboo',
  'manor',
  'world',
  'altar',
  'snow',
  'night_inn',
];

export const SceneEditorPanel: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);

  const {
    mod,
    selectedSceneId,
    selectedTarget,
    gizmoMode,
    paintTool,
    placePropKind,
    setSelectedSceneId,
    setSelectedTarget,
    setGizmoMode,
    setPaintTool,
    setPlacePropKind,
    mutateMod,
    updateEntityTransform,
    deleteSelectedEntity,
    createNewScene,
    addPropAt,
    addNpcToScene,
    addChestToScene,
    addPortalToScene,
    addTriggerToScene,
    paintBattleCell,
  } = useEditorStore();

  const scene = mod.scenes.find((s) => s.id === selectedSceneId) ?? mod.scenes[0];

  const callbacksRef = useRef({
    setSelectedTarget,
    updateEntityTransform,
    addPropAt,
    paintBattleCell,
  });
  callbacksRef.current = {
    setSelectedTarget,
    updateEntityTransform,
    addPropAt,
    paintBattleCell,
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const renderer = new SceneRenderer(el, {
      onEditorSelect: (t) => callbacksRef.current.setSelectedTarget(t),
      onEditorTransform: (t, pos, rot, sc) =>
        callbacksRef.current.updateEntityTransform(t, pos, rot, sc),
      onEditorPlaceAt: (pos) => {
        const kind = useEditorStore.getState().placePropKind;
        if (kind) callbacksRef.current.addPropAt(kind, pos);
      },
      onEditorPaintCell: (coord) => callbacksRef.current.paintBattleCell(coord.col, coord.row),
      onSceneLoading: (loading) => setSceneLoading(loading),
    });
    renderer.setMode('editor');
    rendererRef.current = renderer;
    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !scene) return;
    renderer.setCharacterCatalog(
      mod.characters.map((c) => ({
        id: c.id,
        name: c.name,
        modelStyle: c.modelStyle,
        gltfUrl: c.gltfUrl,
      }))
    );
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId);
    renderer.loadScene(scene, protDef?.modelStyle ?? 'hero', protDef?.gltfUrl);
    renderer.setMode('editor');
    renderer.setEditorSelection(selectedTarget);
    renderer.setEditorPaintActive(paintTool !== 'off');
    renderer.setEditorPlaceActive(Boolean(placePropKind));
  }, [scene, mod.characters]);

  useEffect(() => {
    rendererRef.current?.setGizmoMode(gizmoMode);
  }, [gizmoMode]);

  useEffect(() => {
    rendererRef.current?.setEditorSelection(selectedTarget);
  }, [selectedTarget]);

  useEffect(() => {
    rendererRef.current?.setEditorPaintActive(paintTool !== 'off');
    rendererRef.current?.rebuildEditorGrid();
  }, [paintTool, scene?.battleGrid]);

  useEffect(() => {
    rendererRef.current?.setEditorPlaceActive(Boolean(placePropKind));
  }, [placePropKind]);

  if (!scene) return null;

  const selectedProp =
    selectedTarget?.kind === 'prop'
      ? scene.props.find((p) => p.id === selectedTarget.id)
      : undefined;
  const selectedNpc =
    selectedTarget?.kind === 'npc'
      ? scene.npcs.find((n) => n.id === selectedTarget.id)
      : undefined;
  const selectedChest =
    selectedTarget?.kind === 'chest'
      ? scene.chests.find((c) => c.id === selectedTarget.id)
      : undefined;
  const selectedPortal =
    selectedTarget?.kind === 'portal'
      ? scene.portals.find((p) => p.id === selectedTarget.id)
      : undefined;
  const selectedTrigger =
    selectedTarget?.kind === 'trigger'
      ? scene.triggers.find((t) => t.id === selectedTarget.id)
      : undefined;

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Left Outliner & Asset Palette */}
      <div className="flex w-64 shrink-0 flex-col border-r border-stone-800 bg-stone-900/95">
        <div className="border-b border-stone-800 p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-400">场景列表</span>
            <button
              onClick={createNewScene}
              className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
            >
              <Plus className="h-3 w-3" /> 新建场景
            </button>
          </div>
          <select
            value={scene.id}
            onChange={(e) => setSelectedSceneId(e.target.value)}
            className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100"
          >
            {mod.scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.id})
              </option>
            ))}
          </select>
        </div>

        {/* Click-to-place Palette */}
        <div className="border-b border-stone-800 p-3">
          <div className="mb-2 text-xs font-semibold text-stone-400">
            3D 资产放置（点击后在场景落点）
          </div>
          <div className="grid grid-cols-2 gap-1">
            {PROP_CATALOG.map((item) => (
              <button
                key={item.kind}
                onClick={() =>
                  setPlacePropKind(placePropKind === item.kind ? null : item.kind)
                }
                className={`rounded border px-2 py-1 text-left text-[11px] transition ${
                  placePropKind === item.kind
                    ? 'border-amber-400 bg-amber-500 text-stone-950 font-bold'
                    : 'border-stone-800 bg-stone-950 text-stone-300 hover:border-stone-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-1">
            <button
              onClick={() =>
                addNpcToScene(mod.characters[0]?.id ?? 'protagonist', { x: 0, y: 0, z: 0 })
              }
              className="flex items-center justify-center gap-1 rounded border border-sky-700/60 bg-sky-950/50 py-1.5 text-[11px] text-sky-200 hover:bg-sky-900/60"
            >
              <UserPlus className="h-3 w-3" /> +NPC
            </button>
            <button
              onClick={() => addChestToScene({ x: 2, y: 0, z: 0 })}
              className="flex items-center justify-center gap-1 rounded border border-amber-700/60 bg-amber-950/50 py-1.5 text-[11px] text-amber-200 hover:bg-amber-900/60"
            >
              <Package className="h-3 w-3" /> +宝箱
            </button>
            <button
              onClick={() =>
                addPortalToScene(mod.scenes[0]?.id ?? scene.id, { x: 0, y: 0, z: 12 })
              }
              className="flex items-center justify-center gap-1 rounded border border-emerald-700/60 bg-emerald-950/50 py-1.5 text-[11px] text-emerald-200 hover:bg-emerald-900/60"
            >
              <Compass className="h-3 w-3" /> +传送点
            </button>
            <button
              onClick={() =>
                addTriggerToScene(mod.events[0]?.id ?? '', { x: 0, y: 0, z: 4 })
              }
              className="flex items-center justify-center gap-1 rounded border border-purple-700/60 bg-purple-950/50 py-1.5 text-[11px] text-purple-200 hover:bg-purple-900/60"
            >
              <Zap className="h-3 w-3" /> +触发器
            </button>
          </div>
        </div>

        {/* Scene Entity Outliner */}
        <div className="flex-1 overflow-y-auto p-3 text-xs">
          <div className="mb-1.5 font-semibold text-stone-400">场景实体大纲</div>
          <div className="space-y-1">
            {scene.npcs.map((n) => (
              <button
                key={n.id}
                onClick={() => setSelectedTarget({ kind: 'npc', id: n.id })}
                className={`block w-full truncate rounded px-2 py-1 text-left ${
                  selectedTarget?.kind === 'npc' && selectedTarget.id === n.id
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                [NPC] {n.displayName || mod.characters.find((c) => c.id === n.characterId)?.name || n.id}
              </button>
            ))}
            {scene.chests.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelectedTarget({ kind: 'chest', id: c.id })}
                className={`block w-full truncate rounded px-2 py-1 text-left ${
                  selectedTarget?.kind === 'chest' && selectedTarget.id === c.id
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                [宝箱] {c.name}
              </button>
            ))}
            {scene.portals.map((p) => (
              <button
                key={p.id}
                onClick={() => setSelectedTarget({ kind: 'portal', id: p.id })}
                className={`block w-full truncate rounded px-2 py-1 text-left ${
                  selectedTarget?.kind === 'portal' && selectedTarget.id === p.id
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                [传送] {p.label}
              </button>
            ))}
            {scene.triggers.map((t) => (
              <button
                key={t.id}
                onClick={() => setSelectedTarget({ kind: 'trigger', id: t.id })}
                className={`block w-full truncate rounded px-2 py-1 text-left ${
                  selectedTarget?.kind === 'trigger' && selectedTarget.id === t.id
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                [触发] {t.name}
              </button>
            ))}
            {scene.props.map((p) => (
              <button
                key={p.id}
                onClick={() => setSelectedTarget({ kind: 'prop', id: p.id })}
                className={`block w-full truncate rounded px-2 py-1 text-left ${
                  selectedTarget?.kind === 'prop' && selectedTarget.id === p.id
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-stone-400 hover:bg-stone-800'
                }`}
              >
                [摆件] {p.name} ({p.kind})
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Center 3D Viewport */}
      <div className="relative flex-1 bg-stone-950">
        {sceneLoading && (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
            <div className="rounded border border-amber-500/50 bg-stone-950/90 px-4 py-1 text-xs text-amber-200 shadow">
              正在载入 1:1 实景模型 ({scene.unitySceneName ?? scene.name})…
            </div>
          </div>
        )}
        {/* Top Floating Viewport Toolbar */}
        <div className="absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/90 p-1 backdrop-blur">
            <button
              onClick={() => setGizmoMode('translate')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'translate'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Move className="h-3.5 w-3.5" /> 移动
            </button>
            <button
              onClick={() => setGizmoMode('rotate')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'rotate'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" /> 旋转
            </button>
            <button
              onClick={() => setGizmoMode('scale')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'scale'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" /> 缩放
            </button>
          </div>

          {/* Battle Grid Paint Toolbar */}
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/90 p-1 text-xs backdrop-blur">
            <span className="flex items-center gap-1 px-2 text-stone-400">
              <Grid3X3 className="h-3.5 w-3.5 text-sky-400" /> 战棋格刷:
            </span>
            {(
              [
                ['off', '关闭'],
                ['walkable', '可走'],
                ['blocked', '障碍'],
                ['player_spawn', '我方出生'],
                ['enemy_spawn', '敌方出生'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                onClick={() => setPaintTool(val)}
                className={`rounded-lg px-2 py-1 ${
                  paintTool === val
                    ? 'bg-sky-500 font-bold text-stone-950'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {placePropKind && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full border border-amber-400 bg-amber-500/90 px-4 py-1.5 text-xs font-bold text-stone-950">
            左键点击地面即可放置【{placePropKind}】（再次点击左侧按钮取消）
          </div>
        )}

        <div ref={containerRef} className="h-full w-full" />
      </div>

      {/* Right Property Inspector */}
      <div className="w-72 shrink-0 overflow-y-auto border-l border-stone-800 bg-stone-900/95 p-4 text-xs">
        {selectedTarget ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-800 pb-2">
              <span className="flex items-center gap-1.5 font-bold text-amber-200">
                <Box className="h-4 w-4" />
                属性检视 ({selectedTarget.kind})
              </span>
              <button
                onClick={deleteSelectedEntity}
                className="flex items-center gap-1 rounded bg-red-950/70 px-2 py-1 text-red-300 hover:bg-red-900"
              >
                <Trash2 className="h-3.5 w-3.5" /> 删除
              </button>
            </div>

            {selectedProp && (
              <>
                <Field label="名称">
                  <input
                    value={selectedProp.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="类型">
                  <select
                    value={selectedProp.kind}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.kind = e.target.value as PropKind;
                      })
                    }
                    className="inp"
                  >
                    {PROP_CATALOG.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.label} ({k.kind})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="自定义 glTF URL（可选）">
                  <input
                    value={selectedProp.gltfUrl ?? ''}
                    placeholder="https://.../model.glb"
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.gltfUrl = e.target.value || undefined;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Vec3Fields
                  label="位置"
                  val={selectedProp.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.props.find((x) => x.id === selectedProp.id);
                      if (p) p.position = v;
                    })
                  }
                />
                <Vec3Fields
                  label="缩放"
                  val={selectedProp.scale}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.props.find((x) => x.id === selectedProp.id);
                      if (p) p.scale = v;
                    })
                  }
                />
              </>
            )}

            {selectedNpc && (
              <>
                <Field label="绑定角色">
                  <select
                    value={selectedNpc.characterId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.characterId = e.target.value;
                      })
                    }
                    className="inp"
                  >
                    {mod.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="绑定剧情事件">
                  <select
                    value={selectedNpc.eventId ?? ''}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.eventId = e.target.value || undefined;
                      })
                    }
                    className="inp"
                  >
                    <option value="">（默认简介对话）</option>
                    {mod.events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Vec3Fields
                  label="位置"
                  val={selectedNpc.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const n = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.npcs.find((x) => x.id === selectedNpc.id);
                      if (n) n.position = v;
                    })
                  }
                />
              </>
            )}

            {selectedChest && (
              <>
                <Field label="宝箱名称">
                  <input
                    value={selectedChest.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="内含银两">
                  <input
                    type="number"
                    value={selectedChest.silver}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.silver = Number(e.target.value) || 0;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="解锁 Flag（可选）">
                  <input
                    value={selectedChest.requiredFlag ?? ''}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.requiredFlag = e.target.value || undefined;
                      })
                    }
                    className="inp"
                  />
                </Field>
              </>
            )}

            {selectedPortal && (
              <>
                <Field label="传送点标题">
                  <input
                    value={selectedPortal.label}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.portals.find((x) => x.id === selectedPortal.id);
                        if (p) p.label = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="目标场景">
                  <select
                    value={selectedPortal.targetSceneId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.portals.find((x) => x.id === selectedPortal.id);
                        if (p) p.targetSceneId = e.target.value;
                      })
                    }
                    className="inp"
                  >
                    {mod.scenes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}

            {selectedTrigger && (
              <>
                <Field label="触发器名称">
                  <input
                    value={selectedTrigger.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="触发事件">
                  <select
                    value={selectedTrigger.eventId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.eventId = e.target.value;
                      })
                    }
                    className="inp"
                  >
                    {mod.events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="border-b border-stone-800 pb-2 font-bold text-amber-200">
              场景全局属性
            </div>
            <Field label="场景名称">
              <input
                value={scene.name}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.name = e.target.value;
                  })
                }
                className="inp"
              />
            </Field>
            <Field label="副标题">
              <input
                value={scene.subtitle}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.subtitle = e.target.value;
                  })
                }
                className="inp"
              />
            </Field>
            <Field label="场景主题">
              <select
                value={scene.theme}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.theme = e.target.value as SceneTheme;
                  })
                }
                className="inp"
              >
                {THEMES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="背景音乐 Track">
              <select
                value={scene.bgmId}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.bgmId = e.target.value;
                  })
                }
                className="inp"
              >
                {['village', 'world', 'bamboo', 'manor', 'altar', 'battle', 'boss'].map(
                  (b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  )
                )}
              </select>
            </Field>
            <Field label="地面边长 (m)">
              <input
                type="number"
                value={scene.groundSize}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.groundSize = Math.max(24, Number(e.target.value) || 64);
                  })
                }
                className="inp"
              />
            </Field>
            <p className="rounded-lg bg-stone-950 p-2.5 text-[11px] leading-relaxed text-stone-400">
              提示：点击 3D 视口中的任意建筑、NPC、宝箱或传送阵，即可拖拽坐标轴所见即所得修改其空间位置、旋转与缩放。
            </p>
          </div>
        )}
      </div>

      <style>{`.inp{width:100%;border-radius:0.5rem;border:1px solid #44403c;background:#0c0a09;padding:0.35rem 0.5rem;color:#f5f5f4;font-size:12px;}`}</style>
    </div>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div>
    <label className="mb-1 block text-[11px] text-stone-400">{label}</label>
    {children}
  </div>
);

const Vec3Fields: React.FC<{
  label: string;
  val: { x: number; y: number; z: number };
  onChange: (v: { x: number; y: number; z: number }) => void;
}> = ({ label, val, onChange }) => (
  <div>
    <label className="mb-1 block text-[11px] text-stone-400">{label} (X / Y / Z)</label>
    <div className="grid grid-cols-3 gap-1">
      {(['x', 'y', 'z'] as const).map((axis) => (
        <input
          key={axis}
          type="number"
          step="0.25"
          value={val[axis]}
          onChange={(e) =>
            onChange({ ...val, [axis]: Number(e.target.value) || 0 })
          }
          className="inp text-center"
        />
      ))}
    </div>
  </div>
);
