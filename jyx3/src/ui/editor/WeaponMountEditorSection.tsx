import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Crosshair, Plus, RotateCcw, Swords, Trash2 } from 'lucide-react';
import {
  eulerDegToQuat,
  extractModelFilenameKey,
  getWeaponMeshUrl,
  quatToEulerDeg,
  resolveEffectiveWeaponCode,
  resolveWeaponMountWithSource,
  type Jyx2WeaponCatalog,
  type Jyx2WeaponMountSpec,
  type WeaponCatalogOverlay,
  type WeaponCatalogOverlayMount,
} from '../../core/presets/classicWuxia/jyx2WeaponTypes';
import type { CharacterDef } from '../../core/schema/modSchema';
import {
  getResolvedWeaponCatalogWithOverlay,
  type AttachNodeInfo,
} from '../../engine/character/WeaponMountManager';
import { useEditorStore } from '../../store/editorStore';
import { t as tr } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { ModelSelectorField } from './ModelAssetLibrary';
import { SignedNumberInput } from './SignedNumberInput';

export interface WeaponPreviewState {
  weaponCode: number;
  specOverride?: Jyx2WeaponMountSpec;
  catalogOverlay?: WeaponCatalogOverlay | null;
  roleName?: string;
  characterId?: string;
  showSocketAxes?: boolean;
}

type MountScope = 'byCharacterId' | 'byRoleName' | 'byModel' | 'defaults';

const WEAPON_CODE_PRESETS = [
  { code: 1, label: '剑 (1)' },
  { code: 2, label: '刀 (2)' },
  { code: 3, label: '枪棍 (3)' },
];

function normalizeVec3Scale(s: WeaponCatalogOverlayMount['scale']): [number, number, number] {
  if (typeof s === 'number' && Number.isFinite(s)) return [s, s, s];
  if (Array.isArray(s) && s.length === 3) return [s[0], s[1], s[2]];
  return [1, 1, 1];
}

export const WeaponMountEditorSection: React.FC<{
  modelUrl?: string;
  modelName?: string;
  character?: CharacterDef;
  attachNodes: AttachNodeInfo[];
  onPreviewChange: (preview: WeaponPreviewState | null) => void;
  embedded?: boolean;
}> = ({ modelUrl: propModelUrl, modelName, character: propCharacter, attachNodes, onPreviewChange, embedded = false }) => {
  useLocale();
  const { mod, mutateMod } = useEditorStore();
  const [open, setOpen] = useState(embedded);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [showSocketAxes, setShowSocketAxes] = useState(true);
  const modelUrl = (propModelUrl ?? propCharacter?.gltfUrl ?? '').trim();
  const modelKey = extractModelFilenameKey(modelUrl);
  const linkedCharacters = useMemo(
    () => (modelUrl ? mod.characters.filter((c) => c.gltfUrl?.trim() === modelUrl) : []),
    [mod.characters, modelUrl]
  );
  const [selectedLinkedCharId, setSelectedLinkedCharId] = useState<string>('');
  const activeCharacter =
    propCharacter ??
    linkedCharacters.find((c) => c.id === selectedLinkedCharId) ??
    linkedCharacters[0];
  const [scope, setScope] = useState<MountScope>(
    propCharacter ? 'byCharacterId' : modelKey ? 'byModel' : 'defaults'
  );
  const [weaponCode, setWeaponCode] = useState(1);
  const [uniformScale, setUniformScale] = useState(true);
  const [mergedCatalog, setMergedCatalog] = useState<Jyx2WeaponCatalog | null>(null);
  const [newWeaponId, setNewWeaponId] = useState('');
  const [newWeaponUrl, setNewWeaponUrl] = useState('');
  const overlay = mod.weaponCatalog;

  useEffect(() => {
    if (embedded) setOpen(true);
  }, [embedded]);

  useEffect(() => {
    if ((scope === 'byCharacterId' || scope === 'byRoleName') && !activeCharacter) {
      setScope(modelKey ? 'byModel' : 'defaults');
    } else if (scope === 'byModel' && !modelKey) {
      setScope(activeCharacter ? 'byCharacterId' : 'defaults');
    }
  }, [scope, activeCharacter, modelKey]);

  useEffect(() => {
    let cancelled = false;
    void getResolvedWeaponCatalogWithOverlay(overlay).then((cat) => {
      if (!cancelled) setMergedCatalog(cat);
    });
    return () => {
      cancelled = true;
    };
  }, [overlay]);

  const scopeKey =
    scope === 'byCharacterId'
      ? activeCharacter?.id ?? ''
      : scope === 'byRoleName'
        ? activeCharacter?.name ?? ''
        : scope === 'byModel'
          ? modelKey
          : String(weaponCode);

  const codeStr = String(weaponCode);
  const currentOverrideMount: WeaponCatalogOverlayMount | undefined = useMemo(() => {
    if (scope === 'defaults' || !scopeKey) return undefined;
    return overlay?.[scope]?.[scopeKey]?.[codeStr];
  }, [overlay, scope, scopeKey, codeStr]);

  const resolvedAuto = useMemo(() => {
    if (!mergedCatalog) return null;
    return resolveWeaponMountWithSource(mergedCatalog, weaponCode, {
      characterId: activeCharacter?.id,
      roleName: activeCharacter?.name ?? modelName,
      modelUrl,
    });
  }, [mergedCatalog, weaponCode, activeCharacter?.id, activeCharacter?.name, modelName, modelUrl]);

  const weaponIds = useMemo(() => {
    const ids = Object.keys(mergedCatalog?.weapons ?? {});
    return ids.sort();
  }, [mergedCatalog]);

  const activeWeaponId =
    scope === 'defaults'
      ? (overlay?.defaults?.[codeStr] ?? mergedCatalog?.defaults?.[codeStr] ?? weaponIds[0] ?? '')
      : (currentOverrideMount?.weaponId ??
        resolvedAuto?.spec.weaponId ??
        mergedCatalog?.defaults?.[codeStr] ??
        weaponIds[0] ??
        '');

  const activeBindBone =
    currentOverrideMount?.bindBone ?? resolvedAuto?.spec.bindBone ?? '';
  const activePos: [number, number, number] =
    currentOverrideMount?.position ?? resolvedAuto?.spec.position ?? [0, 0, 0];
  const activeQuat: [number, number, number, number] =
    currentOverrideMount?.quaternion ?? resolvedAuto?.spec.quaternion ?? [0, 0, 0, 1];
  const activeEuler = quatToEulerDeg(activeQuat);
  const activeScale = normalizeVec3Scale(
    currentOverrideMount?.scale ?? resolvedAuto?.spec.scale
  );

  const activeNodeInfo = attachNodes.find(
    (n) => n.name === activeBindBone || n.name.toLowerCase() === activeBindBone.toLowerCase()
  );

  useEffect(() => {
    if (!open || !previewEnabled || !activeWeaponId) {
      onPreviewChange(null);
      return;
    }
    const specOverride: Jyx2WeaponMountSpec | undefined =
      scope !== 'defaults' && currentOverrideMount
        ? {
            weaponCode,
            bindBone: currentOverrideMount.bindBone ?? '',
            weaponId: currentOverrideMount.weaponId,
            position: currentOverrideMount.position ?? [0, 0, 0],
            quaternion: currentOverrideMount.quaternion ?? [0, 0, 0, 1],
            scale: normalizeVec3Scale(currentOverrideMount.scale),
          }
        : undefined;
    onPreviewChange({
      weaponCode,
      specOverride,
      catalogOverlay: overlay,
      roleName: activeCharacter?.name ?? modelName,
      characterId: activeCharacter?.id,
      showSocketAxes,
    });
  }, [
    open,
    previewEnabled,
    activeWeaponId,
    scope,
    currentOverrideMount,
    weaponCode,
    overlay,
    activeCharacter?.name,
    activeCharacter?.id,
    modelName,
    showSocketAxes,
    onPreviewChange,
  ]);

  const mutateMount = (patch: Partial<WeaponCatalogOverlayMount>) => {
    if (scope === 'defaults' || !scopeKey) return;
    mutateMod((d) => {
      const cat: WeaponCatalogOverlay = d.weaponCatalog ? { ...d.weaponCatalog } : { version: 1 };
      const table = { ...(cat[scope] ?? {}) };
      const byCode = { ...(table[scopeKey] ?? {}) };
      const base: WeaponCatalogOverlayMount = byCode[codeStr] ?? {
        weaponId: activeWeaponId || mergedCatalog?.defaults?.[codeStr] || '',
        bindBone: activeBindBone,
        position: [...activePos],
        quaternion: [...activeQuat],
        scale: [...activeScale],
      };
      byCode[codeStr] = { ...base, ...patch };
      table[scopeKey] = byCode;
      cat[scope] = table;
      d.weaponCatalog = cat;
    });
  };

  const clearCurrentOverride = () => {
    if (scope === 'defaults') {
      mutateMod((d) => {
        if (!d.weaponCatalog?.defaults) return;
        const defs = { ...d.weaponCatalog.defaults };
        delete defs[codeStr];
        if (Object.keys(defs).length > 0) d.weaponCatalog.defaults = defs;
        else delete d.weaponCatalog.defaults;
      });
      return;
    }
    mutateMod((d) => {
      const table = d.weaponCatalog?.[scope];
      if (!table?.[scopeKey]?.[codeStr]) return;
      const nextTable = { ...table };
      const nextByCode = { ...nextTable[scopeKey] };
      delete nextByCode[codeStr];
      if (Object.keys(nextByCode).length > 0) nextTable[scopeKey] = nextByCode;
      else delete nextTable[scopeKey];
      if (Object.keys(nextTable).length > 0) d.weaponCatalog![scope] = nextTable;
      else delete d.weaponCatalog![scope];
    });
  };

  const recommendedNodes = attachNodes.filter((n) => n.recommended);
  const otherNodes = attachNodes.filter((n) => !n.recommended);
  const customWeapons = Object.entries(overlay?.weapons ?? {});

  const kindLabel = (kind: AttachNodeInfo['kind']) =>
    kind === 'bone' ? tr('骨骼') : kind === 'empty' ? tr('空物体') : tr('网格');

  return (
    <div className={embedded ? 'space-y-3 text-[11px]' : 'rounded-2xl border border-stone-800 bg-stone-900'}>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Swords className="h-4 w-4 text-amber-400" />
            <span className="font-bold text-amber-200">{tr('武器挂载与目录 (weaponCatalog)')}</span>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
              {attachNodes.length} {tr('个节点')} · {customWeapons.length} {tr('件自定义武器')}
            </span>
          </div>
          {!propCharacter && linkedCharacters.length > 0 && (
            <select
              value={activeCharacter?.id ?? ''}
              onChange={(e) => setSelectedLinkedCharId(e.target.value)}
              className="rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[10px] text-stone-200"
            >
              {linkedCharacters.map((c) => (
                <option key={c.id} value={c.id}>
                  {tr('关联角色：')}{c.name} ({c.id})
                </option>
              ))}
            </select>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-stone-800/60"
        >
          <div className="flex items-center gap-2">
            {open ? (
              <ChevronDown className="h-4 w-4 text-amber-400" />
            ) : (
              <ChevronRight className="h-4 w-4 text-stone-400" />
            )}
            <Swords className="h-4 w-4 text-amber-400" />
            <span className="font-bold text-amber-200">{tr('武器挂载与目录 (weaponCatalog)')}</span>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
              {attachNodes.length} {tr('个节点')} · {customWeapons.length} {tr('件自定义武器')}
            </span>
          </div>
          <span className="text-[10px] text-stone-400">
            {tr('挂点可选骨骼或空物体，实时预览并保存在 data/weapon-catalog.json')}
          </span>
        </button>
      )}

      {(embedded || open) && (
        <div className={embedded ? 'space-y-4 text-[11px]' : 'space-y-4 border-t border-stone-800 p-4 text-[11px]'}>
          {/* Preview & Scope bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
                <input
                  type="checkbox"
                  checked={previewEnabled}
                  onChange={(e) => setPreviewEnabled(e.target.checked)}
                  className="accent-amber-400"
                />
                {tr('在 3D 预览中挂载武器')}
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-stone-300">
                <input
                  type="checkbox"
                  checked={showSocketAxes}
                  onChange={(e) => setShowSocketAxes(e.target.checked)}
                  className="accent-sky-400"
                />
                <Crosshair className="h-3 w-3 text-sky-400" /> {tr('显示挂点坐标轴')}
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {WEAPON_CODE_PRESETS.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => setWeaponCode(p.code)}
                  className={`rounded border px-2 py-0.5 text-[10px] ${
                    weaponCode === p.code
                      ? 'border-amber-400 bg-amber-500/20 font-semibold text-amber-200'
                      : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {tr(p.label)}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={99}
                value={weaponCode}
                onChange={(e) => setWeaponCode(Math.max(1, Math.trunc(Number(e.target.value) || 1)))}
                className="w-14 rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 font-mono text-[10px] text-stone-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-stone-800 bg-stone-950/70 p-3 md:grid-cols-2">
            <label className="space-y-1 text-[10px] text-stone-400">
              <span>{tr('配置作用域')}</span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as MountScope)}
                className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100"
              >
                <option value="byModel" disabled={!modelKey}>
                  {tr('按模型文件')} ({modelKey || tr('未设置模型')})
                </option>
                <option value="byCharacterId" disabled={!activeCharacter}>
                  {tr('按角色 ID')} ({activeCharacter?.id || tr('无关联角色')})
                </option>
                <option value="byRoleName" disabled={!activeCharacter}>
                  {tr('按角色名')} ({activeCharacter?.name || tr('无关联角色')})
                </option>
                <option value="defaults">{tr('兵器类别默认')} (code={weaponCode})</option>
              </select>
            </label>

            <label className="space-y-1 text-[10px] text-stone-400">
              <span>{tr('武器模型')}</span>
              <select
                value={activeWeaponId}
                onChange={(e) => {
                  const id = e.target.value;
                  if (scope === 'defaults') {
                    mutateMod((d) => {
                      const cat: WeaponCatalogOverlay = d.weaponCatalog ? { ...d.weaponCatalog } : { version: 1 };
                      cat.defaults = { ...(cat.defaults ?? {}), [codeStr]: id };
                      d.weaponCatalog = cat;
                    });
                  } else {
                    mutateMount({ weaponId: id });
                  }
                }}
                className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100"
              >
                {weaponIds.map((id) => (
                  <option key={id} value={id}>
                    {id} {overlay?.weapons?.[id] ? `(${tr('自定义')})` : ''}
                  </option>
                ))}
              </select>
            </label>

            {scope !== 'defaults' && (
              <div className="space-y-1 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-stone-400">
                  <div className="flex items-center gap-2">
                    <span>{tr('挂点节点（骨骼或空物体）')}</span>
                    {activeBindBone && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                          activeNodeInfo?.kind === 'empty'
                            ? 'bg-sky-500/20 text-sky-200'
                            : activeNodeInfo?.kind === 'bone'
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-stone-800 text-stone-300'
                        }`}
                      >
                        {activeNodeInfo ? kindLabel(activeNodeInfo.kind) : tr('未在当前模型找到')}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={clearCurrentOverride}
                    className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300 hover:text-amber-200"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> {tr('移除此项覆盖')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {attachNodes.length > 0 && (
                    <select
                      value={activeBindBone}
                      onChange={(e) => mutateMount({ bindBone: e.target.value })}
                      className="min-w-[200px] flex-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 font-mono text-[10px] text-stone-100"
                    >
                      <option value="">{tr('自动推荐右手骨骼')}</option>
                      {recommendedNodes.length > 0 && (
                        <optgroup label={tr('推荐挂点（手部骨骼 / 挂点空物体）')}>
                          {recommendedNodes.map((n) => (
                            <option key={`rec-${n.name}`} value={n.name}>
                              [{kindLabel(n.kind)}] {n.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label={tr('全部模型节点')}>
                        {otherNodes.map((n) => (
                          <option key={`all-${n.name}`} value={n.name}>
                            {'  '.repeat(Math.min(4, n.depth))}[{kindLabel(n.kind)}] {n.name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  )}
                  <input
                    value={activeBindBone}
                    placeholder={tr('输入骨骼或空物体名称')}
                    onChange={(e) => mutateMount({ bindBone: e.target.value.trim() })}
                    className="w-52 rounded border border-stone-700 bg-stone-900 px-2 py-1 font-mono text-[10px] text-stone-100"
                  />
                </div>

                {/* Transform offsets */}
                <div className="mt-2 grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                  <div className="space-y-1 rounded border border-stone-800 bg-stone-900/70 p-2">
                    <div className="text-[10px] text-stone-400">{tr('位置偏移 (m)')}</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <SignedNumberInput
                          key={`pos-${axis}`}
                          min={-10}
                          max={10}
                          step={0.01}
                          precision={3}
                          emptyFallback={0}
                          aria-label={`pos-${axis}`}
                          value={activePos[idx]}
                          onChange={(val) => {
                            const next: [number, number, number] = [...activePos];
                            next[idx] = val ?? 0;
                            mutateMount({ position: next });
                          }}
                          className="w-full rounded border border-stone-700 bg-stone-950 px-1 py-0.5 text-right font-mono text-[10px] text-stone-100"
                        />
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1 rounded border border-stone-800 bg-stone-900/70 p-2">
                    <div className="text-[10px] text-stone-400">{tr('旋转偏移 (°)')}</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <SignedNumberInput
                          key={`rot-${axis}`}
                          min={-180}
                          max={180}
                          step={5}
                          precision={1}
                          emptyFallback={0}
                          aria-label={`rot-${axis}`}
                          value={activeEuler[idx]}
                          onChange={(val) => {
                            const nextE: [number, number, number] = [...activeEuler];
                            nextE[idx] = val ?? 0;
                            mutateMount({ quaternion: eulerDegToQuat(nextE[0], nextE[1], nextE[2]) });
                          }}
                          className="w-full rounded border border-stone-700 bg-stone-950 px-1 py-0.5 text-right font-mono text-[10px] text-stone-100"
                        />
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1 rounded border border-stone-800 bg-stone-900/70 p-2">
                    <div className="flex items-center justify-between text-[10px] text-stone-400">
                      <span>{tr('缩放偏移')}</span>
                      <label className="flex cursor-pointer items-center gap-1">
                        <input
                          type="checkbox"
                          checked={uniformScale}
                          onChange={(e) => setUniformScale(e.target.checked)}
                          className="accent-amber-400"
                        />
                        {tr('等比')}
                      </label>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <input
                          key={`scl-${axis}`}
                          type="number"
                          step={0.05}
                          aria-label={`scl-${axis}`}
                          value={Number(activeScale[idx].toFixed(3))}
                          onChange={(e) => {
                            const v = Math.max(0.001, Number(e.target.value) || 1);
                            const next: [number, number, number] = uniformScale
                              ? [v, v, v]
                              : [...activeScale];
                            next[idx] = v;
                            mutateMount({ scale: next });
                          }}
                          className="w-full rounded border border-stone-700 bg-stone-950 px-1 py-0.5 font-mono text-[10px] text-stone-100"
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Per-skill resolved weapon readout */}
          {activeCharacter && activeCharacter.skills.length > 0 && mergedCatalog && (
            <div className="space-y-1.5 rounded-xl border border-stone-800 bg-stone-950/50 p-3">
              <div className="text-[10px] font-semibold text-stone-300">
                {tr('该角色武学出手武器解析预览')}
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto">
                {activeCharacter.skills.map((cs) => {
                  const sk = mod.skills.find((s) => s.id === cs.skillId);
                  if (!sk) return null;
                  const effCode = resolveEffectiveWeaponCode(sk.weaponCode, sk.category);
                  const res =
                    effCode > 0
                      ? resolveWeaponMountWithSource(mergedCatalog, effCode, {
                          characterId: activeCharacter.id,
                          roleName: activeCharacter.name,
                          modelUrl,
                        })
                      : null;
                  return (
                    <div
                      key={sk.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-stone-800/70 bg-stone-900/60 px-2 py-1 text-[10px]"
                    >
                      <span className="font-medium text-stone-200">{sk.name}</span>
                      <span className="font-mono text-stone-400">
                        {effCode <= 0
                          ? tr('空手')
                          : `code=${effCode} → ${res?.spec.weaponId ?? mergedCatalog.defaults[String(effCode)] ?? '?'} @ ${res?.spec.bindBone || tr('自动右手')} (${res?.source ?? 'auto'})`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Custom Weapon GLB Registration */}
          <div className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/50 p-3">
            <div className="text-[10px] font-semibold text-amber-200">
              {tr('自定义武器模型库 (GLB / GLTF / FBX)')}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <input
                type="text"
                value={newWeaponId}
                onChange={(e) => setNewWeaponId(e.target.value)}
                placeholder={tr('武器 ID（如 custom_sabre）')}
                className="rounded border border-stone-700 bg-stone-900 px-2 py-1 font-mono text-[10px] text-stone-100 sm:col-span-4"
              />
              <div className="sm:col-span-6">
                <ModelSelectorField
                  label={tr('选择或导入武器模型')}
                  value={newWeaponUrl}
                  category="prop"
                  onChange={setNewWeaponUrl}
                  placeholder={tr('选择或导入武器模型')}
                />
              </div>
              <button
                type="button"
                disabled={!newWeaponId.trim() || !newWeaponUrl.trim()}
                onClick={() => {
                  const id = newWeaponId.trim();
                  const url = newWeaponUrl.trim();
                  mutateMod((d) => {
                    const cat: WeaponCatalogOverlay = d.weaponCatalog ? { ...d.weaponCatalog } : { version: 1 };
                    cat.weapons = {
                      ...(cat.weapons ?? {}),
                      [id]: { id, url, stripRootTransform: false, bladeAxisZ: -1 },
                    };
                    d.weaponCatalog = cat;
                  });
                  setNewWeaponId('');
                  setNewWeaponUrl('');
                }}
                className="flex items-center justify-center gap-1 rounded border border-emerald-600/60 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40 sm:col-span-2"
              >
                <Plus className="h-3 w-3" /> {tr('加入武器库')}
              </button>
            </div>
            {customWeapons.length > 0 && (
              <div className="space-y-1">
                {customWeapons.map(([id, def]) => (
                  <div
                    key={id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-stone-800 bg-stone-900/70 px-2 py-1 text-[10px]"
                  >
                    <span className="font-mono font-semibold text-amber-200">{id}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-stone-400">
                      {getWeaponMeshUrl({ url: def.url, fbxUrl: def.fbxUrl })}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          if (!d.weaponCatalog?.weapons) return;
                          const w = { ...d.weaponCatalog.weapons };
                          delete w[id];
                          if (Object.keys(w).length > 0) d.weaponCatalog.weapons = w;
                          else delete d.weaponCatalog.weapons;
                        })
                      }
                      className="rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-0.5 text-rose-300"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
