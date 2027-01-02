import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Backpack,
  Check,
  Code2,
  Columns3,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  Filter,
  Flame,
  FolderArchive,
  FolderOpen,
  LayoutList,
  MousePointerClick,
  PanelRight,
  Plus,
  ScrollText,
  Search,
  Settings2,
  Shield,
  Sparkles,
  Store,
  Swords,
  Table2,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  getFallbackItemIconUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getPortraitUrl,
} from '../../../assets/jyx2Assets';
import { isLocalModAssetPath, useResolvedAsset } from '../../../assets/assetResolver';
import {
  applyTableCsvPreviewToMod,
  exportBuiltinTableToCsv,
  exportCustomTableToCsv,
  type BuiltinConfigTableKey,
  type ConfigImportMode,
  type ParsedTableImportPreview,
} from '../../../core/editor/configTableCsv';
import {
  createDefaultRowForTable,
  generateCustomTableUsageSnippet,
} from '../../../core/editor/customTables';
import {
  exportAllModTablesToSingleXlsx,
  exportModTablesToExcelFiles,
  exportSingleTableToXlsx,
  importExcelFilesIntoModDraft,
} from '../../../core/editor/configTableExcel';
import {
  canOpenLocalProjectDirectory,
  openLocalProjectDirectory,
  readProjectExcelFiles,
  saveLocalModProject,
  supportsProjectExcelDirectory,
  writeProjectExcelFiles,
} from '../../../platform/localWorkspace';
import { saveExportedBlob } from '../../../platform/storage';
import { dispatchEditorCommand } from '../../../store/editorCommandBus';
import { editorLog } from '../../../store/editorConsoleStore';
import type {
  BattleDef,
  CharacterDef,
  CustomTableDef,
  CustomTableRow,
  ItemDef,
  ItemType,
  ModelStyle,
  ShopDef,
  SkillCategory,
  SkillCoverType,
  SkillDef,
  SkillVfxStyle,
} from '../../../core/schema/modSchema';
import {
  useEditorStore,
  type BuiltinDataTableKey,
  type DataConfigTableKey,
} from '../../../store/editorStore';
import { useGameStore } from '../../../store/gameStore';
import { useModStore } from '../../../store/modStore';
import {
  BattlesAndShopsEditor,
  CharactersEditor,
  ItemsEditor,
  SkillsEditor,
} from '../DataEditorsPanel';
import { CustomSchemaDesignerModal } from './CustomSchemaDesignerModal';
import { CustomTableDetailInspector } from './CustomTableDetailInspector';
import { SingleTableCsvImportModal } from './TableImportExportModals';
import {
  SpreadsheetTableEditor,
  type SpreadsheetBatchUpdate,
  type SpreadsheetColumn,
  type SpreadsheetGridActions,
  type SpreadsheetRowDensity,
} from './SpreadsheetTableEditor';
import { t as tr } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

type DataViewMode = 'table' | 'split' | 'form';

const BUILTIN_NAV: Array<{
  key: BuiltinDataTableKey;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}> = [
  { key: 'characters', label: '角色库', subtitle: '属性·门派·3D模型', icon: Users, accent: 'text-amber-300' },
  { key: 'skills', label: '武学库', subtitle: '威力·范围·特效', icon: Wand2, accent: 'text-purple-300' },
  { key: 'items', label: '道具秘籍', subtitle: '装备·丹药·秘笈', icon: Backpack, accent: 'text-emerald-300' },
  { key: 'battles', label: '战斗配置', subtitle: '敌人·掉落·场景', icon: Swords, accent: 'text-rose-300' },
  { key: 'shops', label: '商店货架', subtitle: '掌柜·商品·定价', icon: Store, accent: 'text-orange-300' },
];

const MODEL_STYLE_OPTIONS: Array<{ value: ModelStyle; label: string }> = [
  { value: 'hero', label: '侠客 (hero)' },
  { value: 'swordswoman', label: '女侠 (swordswoman)' },
  { value: 'elder', label: '长老 (elder)' },
  { value: 'monk', label: '高僧 (monk)' },
  { value: 'bandit', label: '贼寇 (bandit)' },
  { value: 'villain', label: '魔头 (villain)' },
  { value: 'scholar', label: '书生 (scholar)' },
  { value: 'merchant', label: '商贾 (merchant)' },
  { value: 'none', label: '空模型（不可见）' },
];

const SKILL_CATEGORY_OPTIONS: Array<{ value: SkillCategory; label: string }> = [
  { value: 'quanzhang', label: '拳掌' },
  { value: 'yujian', label: '御剑' },
  { value: 'shuadao', label: '耍刀' },
  { value: 'qimen', label: '奇门' },
  { value: 'anqi', label: '暗器' },
  { value: 'neigong', label: '内功' },
  { value: 'heal', label: '医疗' },
  { value: 'poison', label: '用毒' },
];

const SKILL_COVER_OPTIONS: Array<{ value: SkillCoverType; label: string }> = [
  { value: 'POINT', label: '单体 POINT' },
  { value: 'LINE', label: '直线 LINE' },
  { value: 'CROSS', label: '十字 CROSS' },
  { value: 'RECT', label: '矩形 RECT' },
  { value: 'RHOMBUS', label: '菱形 RHOMBUS' },
];

const SKILL_VFX_OPTIONS: Array<{ value: SkillVfxStyle; label: string }> = [
  { value: 'slash', label: '剑气斩 (slash)' },
  { value: 'palm', label: '掌风波 (palm)' },
  { value: 'flame', label: '烈焰焚 (flame)' },
  { value: 'beam', label: '气劲柱 (beam)' },
  { value: 'frost', label: '寒冰气 (frost)' },
  { value: 'sword_rain', label: '万剑雨 (sword_rain)' },
  { value: 'poison_mist', label: '剧毒瘴 (poison_mist)' },
  { value: 'golden_heal', label: '金光疗 (golden_heal)' },
];

const ITEM_TYPE_OPTIONS: Array<{ value: ItemType; label: string }> = [
  { value: 'weapon', label: '武器' },
  { value: 'armor', label: '防具' },
  { value: 'consumable', label: '丹药/消耗' },
  { value: 'manual', label: '武学秘籍' },
  { value: 'hidden_weapon', label: '暗器' },
  { value: 'quest', label: '剧情物品' },
];

function renderCustomTableIcon(icon?: string): React.ComponentType<{ className?: string }> {
  switch (icon) {
    case 'sparkles':
      return Sparkles;
    case 'scroll':
      return ScrollText;
    case 'flame':
      return Flame;
    case 'shield':
      return Shield;
    default:
      return Database;
  }
}

async function downloadCsvFile(filename: string, csvContent: string) {
  return saveExportedBlob(filename, new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }));
}

export const DataConfigHubPanel: React.FC = () => {
  const locale = useLocale();
  const {
    mod,
    activeProject,
    activeDataTable,
    selectedCharacterId,
    selectedSkillId,
    selectedItemId,
    selectedBattleId,
    selectedShopId,
    selectedCustomRowId,
    setActiveDataTable,
    setSelectedCharacterId,
    setSelectedSkillId,
    setSelectedItemId,
    setSelectedBattleId,
    setSelectedShopId,
    setSelectedCustomRowId,
    mutateMod,
  } = useEditorStore();
  const pushToast = useGameStore((s) => s.pushToast);

  const [viewMode, setViewMode] = useState<DataViewMode>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterChip, setFilterChip] = useState<string>('all');
  const [checkedRowIds, setCheckedRowIds] = useState<Set<string>>(new Set());
  const [hiddenColsByTable, setHiddenColsByTable] = useState<Record<string, Set<string>>>({});
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [showFloatingFilter, setShowFloatingFilter] = useState(false);
  const [singleClickEdit, setSingleClickEdit] = useState(false);
  const [rowDensity, setRowDensity] = useState<SpreadsheetRowDensity>('standard');
  const gridActionsRef = useRef<SpreadsheetGridActions | null>(null);
  const [schemaModal, setSchemaModal] = useState<
    { open: false } | { open: true; mode: 'create' } | { open: true; mode: 'edit'; table: CustomTableDef }
  >({ open: false });
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [excelBusy, setExcelBusy] = useState<'export' | 'import' | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const excelPickerRef = useRef<HTMLInputElement | null>(null);
  const hasExcelDir = supportsProjectExcelDirectory(activeProject);
  const canOpenExcelDir = canOpenLocalProjectDirectory(activeProject);

  const customTables = mod.customTables ?? [];
  const headPrefix = mod.jyx2Meta?.assetHeadPrefix || 'head';

  const activeCustomTable = useMemo(() => {
    if (!activeDataTable.startsWith('custom:')) return undefined;
    const tid = activeDataTable.slice('custom:'.length);
    return customTables.find((t) => t.id === tid);
  }, [activeDataTable, customTables]);

  // Guard if an active custom table was removed via Undo
  useEffect(() => {
    if (activeDataTable.startsWith('custom:') && !activeCustomTable) {
      setActiveDataTable('characters');
    }
  }, [activeDataTable, activeCustomTable, setActiveDataTable]);

  // Reset per-table transient UI state when switching table and keep viewMode valid for table kind
  useEffect(() => {
    setSearchQuery('');
    setFilterChip('all');
    setCheckedRowIds(new Set());
    setColMenuOpen(false);
    setViewMode((prev) => {
      if (activeDataTable.startsWith('custom:')) {
        return prev === 'form' ? 'split' : prev;
      }
      return prev === 'split' ? 'form' : prev;
    });
  }, [activeDataTable]);

  // Close column menu on outside pointerdown
  useEffect(() => {
    if (!colMenuOpen) return;
    const close = () => setColMenuOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [colMenuOpen]);

  const refOptionsByTarget = useMemo<Record<string, Array<{ value: string; label: string }>>>(() => {
    const map: Record<string, Array<{ value: string; label: string }>> = {
      characters: mod.characters.map((c) => ({ value: c.id, label: `${c.name} (${c.id})` })),
      skills: mod.skills.map((s) => ({ value: s.id, label: `${s.name} (${s.id})` })),
      items: mod.items.map((i) => ({ value: i.id, label: `${i.name} (${i.id})` })),
      scenes: mod.scenes.map((sc) => ({ value: sc.id, label: `${sc.name} (${sc.id})` })),
      battles: mod.battles.map((b) => ({ value: b.id, label: `${b.name} (${b.id})` })),
      shops: mod.shops.map((sh) => ({ value: sh.id, label: `${sh.name} (${sh.id})` })),
    };
    for (const ct of customTables) {
      map[ct.id] = ct.rows.map((r) => ({
        value: r.id,
        label: `${String(r.name ?? r.title ?? r.id)} (${r.id})`,
      }));
    }
    return map;
  }, [mod.characters, mod.skills, mod.items, mod.scenes, mod.battles, mod.shops, customTables]);

  // ============================================================================
  // Column Definitions for All 5 Built-in Tables + Dynamic Custom Tables
  // ============================================================================

  const characterColumns = useMemo<SpreadsheetColumn<CharacterDef>[]>(
    () => [
      {
        key: '_avatar',
        label: tr('头像'),
        kind: 'avatar',
        widthClass: 'w-12',
        sortable: false,
        getValue: (c) => c.portraitId,
        renderCustom: (c) => (
          <HubAvatarImg
            raw={c.portraitId}
            name={c.name}
            headPrefix={headPrefix}
            kind="portrait"
          />
        ),
      },
      {
        key: 'id',
        label: 'ID',
        schemaKey: 'id',
        kind: 'id',
        widthClass: 'w-24',
        sticky: true,
        getValue: (c) => c.id,
      },
      {
        key: 'name',
        label: tr('姓名'),
        schemaKey: 'name',
        kind: 'string',
        widthClass: 'w-32',
        getValue: (c) => c.name,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.name = String(v);
          }, true, `char:${c.id}:name`),
      },
      {
        key: 'title',
        label: tr('称号'),
        schemaKey: 'title',
        kind: 'string',
        widthClass: 'w-28',
        getValue: (c) => c.title,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.title = String(v);
          }, true, `char:${c.id}:title`),
      },
      {
        key: 'level',
        label: tr('等级'),
        schemaKey: 'level',
        kind: 'number',
        widthClass: 'w-20',
        min: 1,
        getValue: (c) => c.level,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.level = Math.max(1, Math.round(Number(v) || 1));
          }, true, `char:${c.id}:level`),
      },
      {
        key: 'maxHp',
        label: tr('生命'),
        schemaKey: 'maxHp',
        kind: 'number',
        widthClass: 'w-24',
        min: 1,
        getValue: (c) => c.maxHp,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.maxHp = Math.max(1, Math.round(Number(v) || 1));
          }, true, `char:${c.id}:maxHp`),
      },
      {
        key: 'maxMp',
        label: tr('内力'),
        schemaKey: 'maxMp',
        kind: 'number',
        widthClass: 'w-24',
        min: 0,
        getValue: (c) => c.maxMp,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.maxMp = Math.max(0, Math.round(Number(v) || 0));
          }, true, `char:${c.id}:maxMp`),
      },
      {
        key: 'attack',
        label: tr('攻击'),
        schemaKey: 'attack',
        kind: 'number',
        widthClass: 'w-20',
        min: 1,
        getValue: (c) => c.attack,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.attack = Math.max(1, Math.round(Number(v) || 1));
          }, true, `char:${c.id}:attack`),
      },
      {
        key: 'defence',
        label: tr('防御'),
        schemaKey: 'defence',
        kind: 'number',
        widthClass: 'w-20',
        min: 0,
        getValue: (c) => c.defence,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.defence = Math.max(0, Math.round(Number(v) || 0));
          }, true, `char:${c.id}:defence`),
      },
      {
        key: 'qinggong',
        label: tr('轻功'),
        schemaKey: 'qinggong',
        kind: 'number',
        widthClass: 'w-20',
        min: 1,
        getValue: (c) => c.qinggong,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.qinggong = Math.max(1, Math.round(Number(v) || 1));
          }, true, `char:${c.id}:qinggong`),
      },
      {
        key: 'iq',
        label: tr('资质'),
        schemaKey: 'iq',
        kind: 'number',
        widthClass: 'w-20',
        min: 1,
        getValue: (c) => c.iq,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.iq = Math.max(1, Math.round(Number(v) || 1));
          }, true, `char:${c.id}:iq`),
      },
      {
        key: 'modelStyle',
        label: tr('3D 体型'),
        schemaKey: 'modelStyle',
        kind: 'enum',
        widthClass: 'w-32',
        options: MODEL_STYLE_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) })),
        getValue: (c) => c.modelStyle,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.modelStyle = v as ModelStyle;
          }),
      },
      {
        key: 'weaponId',
        label: tr('装备武器'),
        schemaKey: 'weaponId',
        kind: 'ref',
        widthClass: 'w-36',
        defaultHidden: true,
        options: refOptionsByTarget.items,
        getValue: (c) => c.weaponId ?? '',
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.weaponId = String(v) || undefined;
          }),
      },
      {
        key: 'armorId',
        label: tr('装备防具'),
        schemaKey: 'armorId',
        kind: 'ref',
        widthClass: 'w-36',
        defaultHidden: true,
        options: refOptionsByTarget.items,
        getValue: (c) => c.armorId ?? '',
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.armorId = String(v) || undefined;
          }),
      },
      {
        key: 'quanzhang',
        label: tr('拳掌'),
        schemaKey: 'quanzhang',
        kind: 'number',
        widthClass: 'w-20',
        defaultHidden: true,
        getValue: (c) => c.quanzhang,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.quanzhang = Math.max(0, Math.round(Number(v) || 0));
          }, true, `char:${c.id}:qz`),
      },
      {
        key: 'yujian',
        label: tr('御剑'),
        schemaKey: 'yujian',
        kind: 'number',
        widthClass: 'w-20',
        defaultHidden: true,
        getValue: (c) => c.yujian,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.yujian = Math.max(0, Math.round(Number(v) || 0));
          }, true, `char:${c.id}:yj`),
      },
      {
        key: 'shuadao',
        label: tr('耍刀'),
        schemaKey: 'shuadao',
        kind: 'number',
        widthClass: 'w-20',
        defaultHidden: true,
        getValue: (c) => c.shuadao,
        setValue: (c, v) =>
          mutateMod((d) => {
            const x = d.characters.find((r) => r.id === c.id);
            if (x) x.shuadao = Math.max(0, Math.round(Number(v) || 0));
          }, true, `char:${c.id}:sd`),
      },
      {
        key: '_skills',
        label: tr('已学武功'),
        kind: 'summary',
        widthClass: 'w-28',
        sortable: true,
        getValue: (c) => c.skills.length,
        renderCustom: (c) => (
          <span className="inline-flex items-center rounded-md border border-purple-700/40 bg-purple-950/40 px-2 py-0.5 font-mono text-[10px] text-purple-200">
            {c.skills.length} {tr('门武功')}
          </span>
        ),
      },
    ],
    [headPrefix, mutateMod, refOptionsByTarget.items, locale]
  );

  const skillColumns = useMemo<SpreadsheetColumn<SkillDef>[]>(
    () => [
      {
        key: 'id',
        label: 'ID',
        schemaKey: 'id',
        kind: 'id',
        widthClass: 'w-24',
        sticky: true,
        getValue: (s) => s.id,
      },
      {
        key: 'name',
        label: tr('武学名称'),
        schemaKey: 'name',
        kind: 'string',
        widthClass: 'w-36',
        getValue: (s) => s.name,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.name = String(v);
          }, true, `skill:${s.id}:name`),
      },
      {
        key: 'category',
        label: tr('类别'),
        schemaKey: 'category',
        kind: 'enum',
        widthClass: 'w-24',
        options: SKILL_CATEGORY_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) })),
        getValue: (s) => s.category,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.category = v as SkillCategory;
          }),
      },
      {
        key: 'coverType',
        label: tr('范围形状'),
        schemaKey: 'coverType',
        kind: 'enum',
        widthClass: 'w-32',
        options: SKILL_COVER_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) })),
        getValue: (s) => s.coverType,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.coverType = v as SkillCoverType;
          }),
      },
      {
        key: 'castRange',
        label: tr('施法距离'),
        schemaKey: 'castRange',
        kind: 'number',
        widthClass: 'w-20',
        min: 0,
        max: 20,
        getValue: (s) => s.castRange,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.castRange = Math.max(0, Math.min(20, Math.round(Number(v) || 0)));
          }, true, `skill:${s.id}:range`),
      },
      {
        key: 'coverSize',
        label: tr('溅射半径'),
        schemaKey: 'coverSize',
        kind: 'number',
        widthClass: 'w-20',
        min: 0,
        max: 12,
        getValue: (s) => s.coverSize,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.coverSize = Math.max(0, Math.min(12, Math.round(Number(v) || 0)));
          }, true, `skill:${s.id}:size`),
      },
      {
        key: 'basePower',
        label: tr('基础威力'),
        schemaKey: 'basePower',
        kind: 'number',
        widthClass: 'w-24',
        min: 0,
        getValue: (s) => s.basePower,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.basePower = Math.max(0, Math.round(Number(v) || 0));
          }, true, `skill:${s.id}:power`),
      },
      {
        key: 'levelBonus',
        label: tr('每级成长'),
        schemaKey: 'levelBonus',
        kind: 'number',
        widthClass: 'w-20',
        min: 0,
        getValue: (s) => s.levelBonus,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.levelBonus = Math.max(0, Math.round(Number(v) || 0));
          }, true, `skill:${s.id}:bonus`),
      },
      {
        key: 'mpCost',
        label: tr('耗内'),
        schemaKey: 'mpCost',
        kind: 'number',
        widthClass: 'w-20',
        min: 0,
        getValue: (s) => s.mpCost,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.mpCost = Math.max(0, Math.round(Number(v) || 0));
          }, true, `skill:${s.id}:mp`),
      },
      {
        key: 'tiliCost',
        label: tr('耗体'),
        schemaKey: 'tiliCost',
        kind: 'number',
        widthClass: 'w-20',
        min: 0,
        getValue: (s) => s.tiliCost,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.tiliCost = Math.max(0, Math.round(Number(v) || 0));
          }, true, `skill:${s.id}:tili`),
      },
      {
        key: 'vfxStyle',
        label: tr('招式特效'),
        schemaKey: 'vfxStyle',
        kind: 'enum',
        widthClass: 'w-36',
        options: SKILL_VFX_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) })),
        getValue: (s) => s.vfxStyle,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.vfxStyle = v as SkillVfxStyle;
          }),
      },
      {
        key: 'poisonPower',
        label: tr('施毒'),
        schemaKey: 'poisonPower',
        kind: 'number',
        widthClass: 'w-20',
        defaultHidden: true,
        getValue: (s) => s.poisonPower,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.poisonPower = Math.max(0, Math.round(Number(v) || 0));
          }, true, `skill:${s.id}:poison`),
      },
      {
        key: 'healPower',
        label: tr('疗伤'),
        schemaKey: 'healPower',
        kind: 'number',
        widthClass: 'w-20',
        defaultHidden: true,
        getValue: (s) => s.healPower,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.healPower = Math.max(0, Math.round(Number(v) || 0));
          }, true, `skill:${s.id}:heal`),
      },
      {
        key: 'description',
        label: tr('招式说明'),
        schemaKey: 'description',
        kind: 'string',
        widthClass: 'min-w-[220px]',
        getValue: (s) => s.description,
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.description = String(v);
          }, true, `skill:${s.id}:desc`),
      },
      {
        key: 'iconUrl',
        label: tr('武学图标'),
        schemaKey: 'iconUrl',
        kind: 'string',
        widthClass: 'w-44',
        defaultHidden: true,
        getValue: (s) => s.iconUrl ?? '',
        setValue: (s, v) =>
          mutateMod((d) => {
            const x = d.skills.find((r) => r.id === s.id);
            if (x) x.iconUrl = String(v ?? '').trim() || undefined;
          }, true, `skill:${s.id}:iconUrl`),
      },
    ],
    [mutateMod, locale]
  );

  const itemColumns = useMemo<SpreadsheetColumn<ItemDef>[]>(
    () => [
      {
        key: '_icon',
        label: tr('图标'),
        kind: 'avatar',
        widthClass: 'w-12',
        sortable: false,
        getValue: (it) => it.iconId,
        renderCustom: (it) => (
          <HubAvatarImg raw={it.iconId} name={it.name} kind="icon" />
        ),
      },
      {
        key: 'id',
        label: 'ID',
        schemaKey: 'id',
        kind: 'id',
        widthClass: 'w-24',
        sticky: true,
        getValue: (it) => it.id,
      },
      {
        key: 'name',
        label: tr('物品名称'),
        schemaKey: 'name',
        kind: 'string',
        widthClass: 'w-36',
        getValue: (it) => it.name,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.name = String(v);
          }, true, `item:${it.id}:name`),
      },
      {
        key: 'type',
        label: tr('类型'),
        schemaKey: 'type',
        kind: 'enum',
        widthClass: 'w-28',
        options: ITEM_TYPE_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) })),
        getValue: (it) => it.type,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.type = v as ItemType;
          }),
      },
      {
        key: 'price',
        label: tr('价格'),
        schemaKey: 'price',
        kind: 'number',
        widthClass: 'w-24',
        min: 0,
        getValue: (it) => it.price,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.price = Math.max(0, Math.round(Number(v) || 0));
          }, true, `item:${it.id}:price`),
      },
      {
        key: 'consumable',
        label: tr('消耗品'),
        schemaKey: 'consumable',
        kind: 'boolean',
        widthClass: 'w-16',
        getValue: (it) => it.consumable,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.consumable = Boolean(v);
          }),
      },
      {
        key: 'attack',
        label: tr('加攻'),
        schemaKey: 'attack',
        kind: 'number',
        widthClass: 'w-20',
        getValue: (it) => it.attack,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.attack = Math.round(Number(v) || 0);
          }, true, `item:${it.id}:atk`),
      },
      {
        key: 'defence',
        label: tr('加防'),
        schemaKey: 'defence',
        kind: 'number',
        widthClass: 'w-20',
        getValue: (it) => it.defence,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.defence = Math.round(Number(v) || 0);
          }, true, `item:${it.id}:def`),
      },
      {
        key: 'qinggong',
        label: tr('加轻'),
        schemaKey: 'qinggong',
        kind: 'number',
        widthClass: 'w-20',
        getValue: (it) => it.qinggong,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.qinggong = Math.round(Number(v) || 0);
          }, true, `item:${it.id}:qg`),
      },
      {
        key: 'hpRestore',
        label: tr('回血'),
        schemaKey: 'hpRestore',
        kind: 'number',
        widthClass: 'w-20',
        getValue: (it) => it.hpRestore,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.hpRestore = Math.round(Number(v) || 0);
          }, true, `item:${it.id}:hp`),
      },
      {
        key: 'mpRestore',
        label: tr('回内'),
        schemaKey: 'mpRestore',
        kind: 'number',
        widthClass: 'w-20',
        getValue: (it) => it.mpRestore,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.mpRestore = Math.round(Number(v) || 0);
          }, true, `item:${it.id}:mp`),
      },
      {
        key: 'teachesSkillId',
        label: tr('传授武功'),
        schemaKey: 'teachesSkillId',
        kind: 'ref',
        widthClass: 'w-36',
        options: refOptionsByTarget.skills,
        getValue: (it) => it.teachesSkillId ?? '',
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.teachesSkillId = String(v) || undefined;
          }),
      },
      {
        key: 'description',
        label: tr('物品说明'),
        schemaKey: 'description',
        kind: 'string',
        widthClass: 'min-w-[220px]',
        getValue: (it) => it.description,
        setValue: (it, v) =>
          mutateMod((d) => {
            const x = d.items.find((r) => r.id === it.id);
            if (x) x.description = String(v);
          }, true, `item:${it.id}:desc`),
      },
    ],
    [mutateMod, refOptionsByTarget.skills, locale]
  );

  const battleColumns = useMemo<SpreadsheetColumn<BattleDef>[]>(
    () => [
      {
        key: 'id',
        label: 'ID',
        schemaKey: 'id',
        kind: 'id',
        widthClass: 'w-28',
        sticky: true,
        getValue: (b) => b.id,
      },
      {
        key: 'name',
        label: tr('战斗名称'),
        schemaKey: 'name',
        kind: 'string',
        widthClass: 'w-40',
        getValue: (b) => b.name,
        setValue: (b, v) =>
          mutateMod((d) => {
            const x = d.battles.find((r) => r.id === b.id);
            if (x) x.name = String(v);
          }, true, `battle:${b.id}:name`),
      },
      {
        key: 'sceneId',
        label: tr('战场场景'),
        schemaKey: 'sceneId',
        kind: 'ref',
        widthClass: 'w-44',
        options: refOptionsByTarget.scenes,
        getValue: (b) => b.sceneId,
        setValue: (b, v) =>
          mutateMod((d) => {
            const x = d.battles.find((r) => r.id === b.id);
            if (x && String(v)) x.sceneId = String(v);
          }),
      },
      {
        key: 'bgmId',
        label: tr('战斗 BGM'),
        schemaKey: 'bgmId',
        kind: 'string',
        widthClass: 'w-28',
        getValue: (b) => b.bgmId ?? '',
        setValue: (b, v) =>
          mutateMod((d) => {
            const x = d.battles.find((r) => r.id === b.id);
            if (x) x.bgmId = String(v);
          }, true, `battle:${b.id}:bgm`),
      },
      {
        key: 'canRetreat',
        label: tr('可撤退'),
        schemaKey: 'canRetreat',
        kind: 'boolean',
        widthClass: 'w-16',
        getValue: (b) => b.canRetreat,
        setValue: (b, v) =>
          mutateMod((d) => {
            const x = d.battles.find((r) => r.id === b.id);
            if (x) x.canRetreat = Boolean(v);
          }),
      },
      {
        key: 'maxPartySize',
        label: tr('上阵上限'),
        schemaKey: 'maxPartySize',
        kind: 'number',
        widthClass: 'w-20',
        min: 1,
        max: 30,
        getValue: (b) => b.maxPartySize,
        setValue: (b, v) =>
          mutateMod((d) => {
            const x = d.battles.find((r) => r.id === b.id);
            if (x) x.maxPartySize = Math.max(1, Math.min(30, Math.round(Number(v) || 1)));
          }, true, `battle:${b.id}:maxParty`),
      },
      {
        key: 'rewardExp',
        label: tr('奖励经验'),
        schemaKey: 'rewardExp',
        kind: 'number',
        widthClass: 'w-24',
        min: 0,
        getValue: (b) => b.rewardExp,
        setValue: (b, v) =>
          mutateMod((d) => {
            const x = d.battles.find((r) => r.id === b.id);
            if (x) x.rewardExp = Math.max(0, Math.round(Number(v) || 0));
          }, true, `battle:${b.id}:exp`),
      },
      {
        key: 'rewardSilver',
        label: tr('奖励银两'),
        schemaKey: 'rewardSilver',
        kind: 'number',
        widthClass: 'w-24',
        min: 0,
        getValue: (b) => b.rewardSilver,
        setValue: (b, v) =>
          mutateMod((d) => {
            const x = d.battles.find((r) => r.id === b.id);
            if (x) x.rewardSilver = Math.max(0, Math.round(Number(v) || 0));
          }, true, `battle:${b.id}:silver`),
      },
      {
        key: '_enemies',
        label: tr('敌方阵容'),
        kind: 'summary',
        widthClass: 'min-w-[180px]',
        getValue: (b) => b.enemies.length,
        renderCustom: (b) => (
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 rounded border border-rose-700/40 bg-rose-950/40 px-1.5 py-0.5 font-mono text-[10px] text-rose-200">
              {b.enemies.length} {tr('敌')}
            </span>
            <span className="truncate text-[10px] text-stone-400">
              {b.enemies
                .slice(0, 3)
                .map((e) => mod.characters.find((c) => c.id === e.characterId)?.name ?? e.characterId)
                .join('、')}
              {b.enemies.length > 3 ? '…' : ''}
            </span>
          </div>
        ),
      },
    ],
    [mutateMod, refOptionsByTarget.scenes, mod.characters, locale]
  );

  const shopColumns = useMemo<SpreadsheetColumn<ShopDef>[]>(
    () => [
      {
        key: 'id',
        label: 'ID',
        schemaKey: 'id',
        kind: 'id',
        widthClass: 'w-28',
        sticky: true,
        getValue: (sh) => sh.id,
      },
      {
        key: 'name',
        label: tr('商店名称'),
        schemaKey: 'name',
        kind: 'string',
        widthClass: 'w-44',
        getValue: (sh) => sh.name,
        setValue: (sh, v) =>
          mutateMod((d) => {
            const x = d.shops.find((r) => r.id === sh.id);
            if (x) x.name = String(v);
          }, true, `shop:${sh.id}:name`),
      },
      {
        key: 'keeperName',
        label: tr('掌柜姓名'),
        schemaKey: 'keeperName',
        kind: 'string',
        widthClass: 'w-36',
        getValue: (sh) => sh.keeperName,
        setValue: (sh, v) =>
          mutateMod((d) => {
            const x = d.shops.find((r) => r.id === sh.id);
            if (x) x.keeperName = String(v);
          }, true, `shop:${sh.id}:keeper`),
      },
      {
        key: '_items',
        label: tr('货架商品预览'),
        kind: 'summary',
        widthClass: 'min-w-[260px]',
        getValue: (sh) => sh.items.length,
        renderCustom: (sh) => (
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 rounded border border-orange-700/40 bg-orange-950/40 px-1.5 py-0.5 font-mono text-[10px] text-orange-200">
              {sh.items.length} {tr('件商品')}
            </span>
            <span className="truncate text-[10px] text-stone-400">
              {sh.items
                .slice(0, 4)
                .map((it) => {
                  const def = mod.items.find((m) => m.id === it.itemId);
                  return tr('{itemId}({price}两)', { itemId: def?.name ?? it.itemId, price: it.price });
                })
                .join(' · ')}
              {sh.items.length > 4 ? '…' : ''}
            </span>
          </div>
        ),
      },
    ],
    [mutateMod, mod.items, locale]
  );

  const customColumns = useMemo<SpreadsheetColumn<CustomTableRow>[]>(() => {
    if (!activeCustomTable) return [];
    const tid = activeCustomTable.id;
    const cols: SpreadsheetColumn<CustomTableRow>[] = [
      {
        key: 'id',
        label: tr('行 ID'),
        schemaKey: 'id',
        kind: 'id',
        widthClass: 'w-32',
        sticky: true,
        getValue: (r) => r.id,
        setValue: (r, nextVal) => {
          const nextId = String(nextVal).trim();
          if (!nextId || nextId === r.id) return;
          mutateMod((d) => {
            const t = (d.customTables ?? []).find((x) => x.id === tid);
            if (!t || t.rows.some((x) => x.id === nextId)) return;
            const target = t.rows.find((x) => x.id === r.id);
            if (target) target.id = nextId;
          }, true, `ct:${tid}:id:${r.id}`);
          if (useEditorStore.getState().selectedCustomRowId === r.id) {
            setSelectedCustomRowId(nextId);
          }
        },
      },
    ];
    for (const f of activeCustomTable.fields) {
      cols.push({
        key: f.key,
        label: f.label,
        schemaKey: f.key,
        kind: f.type,
        widthClass:
          f.type === 'boolean'
            ? 'w-16'
            : f.type === 'number'
              ? 'w-24'
              : f.key.toLowerCase().includes('desc') || f.key.toLowerCase().includes('summary')
                ? 'min-w-[260px]'
                : 'w-36',
        options:
          f.type === 'enum'
            ? (f.options ?? []).map((o) => ({ value: o, label: o }))
            : f.type === 'ref'
              ? refOptionsByTarget[f.refTarget ?? ''] ?? []
              : undefined,
        getValue: (r) => r[f.key],
        setValue: (r, nextVal) =>
          mutateMod((d) => {
            const t = (d.customTables ?? []).find((x) => x.id === tid);
            const target = t?.rows.find((x) => x.id === r.id);
            if (target) target[f.key] = nextVal;
          }, true, `ct:${tid}:${r.id}:${f.key}`),
      });
    }
    return cols;
  }, [activeCustomTable, mutateMod, refOptionsByTarget, setSelectedCustomRowId, locale]);

  // Active table columns + rows + filter pills
  const activeMeta = useMemo(() => {
    if (activeCustomTable) {
      const firstEnum = activeCustomTable.fields.find(
        (f) => f.type === 'enum' && (f.options?.length ?? 0) > 0
      );
      const q = searchQuery.trim().toLowerCase();
      const filteredRows = activeCustomTable.rows.filter((r) => {
        if (filterChip !== 'all' && firstEnum && String(r[firstEnum.key] ?? '') !== filterChip) {
          return false;
        }
        if (!q) return true;
        return JSON.stringify(r).toLowerCase().includes(q);
      });
      return {
        title: activeCustomTable.name,
        codeId: activeCustomTable.id,
        subtitle: activeCustomTable.description || tr('自定义数据结构 · 可在 TS 脚本通过 sdk.data.table(\'{id}\') 访问', { id: activeCustomTable.id }),
        totalCount: activeCustomTable.rows.length,
        rows: filteredRows as Array<{ id: string }>,
        columns: customColumns as SpreadsheetColumn<{ id: string }>[],
        selectedRowId:
          activeCustomTable.rows.some((r) => r.id === selectedCustomRowId)
            ? selectedCustomRowId
            : activeCustomTable.rows[0]?.id ?? '',
        filterChips: firstEnum
          ? [{ value: 'all', label: tr('全部') }, ...(firstEnum.options ?? []).map((o) => ({ value: o, label: o }))]
          : [],
      };
    }

    const q = searchQuery.trim().toLowerCase();
    if (activeDataTable === 'characters') {
      const rows = mod.characters.filter(
        (c) =>
          !q ||
          `${c.id} ${c.name} ${c.title} ${c.modelStyle}`.toLowerCase().includes(q)
      );
      return {
        title: tr('角色库'),
        codeId: 'characters',
        subtitle: tr('角色基础属性、兵器系数、3D 模型与初始武学配置'),
        totalCount: mod.characters.length,
        rows,
        columns: characterColumns as unknown as SpreadsheetColumn<{ id: string }>[],
        filterChips: [],
      };
    }
    if (activeDataTable === 'skills') {
      const rows = mod.skills.filter((s) => {
        if (filterChip !== 'all' && s.category !== filterChip) return false;
        return !q || `${s.id} ${s.name} ${s.category} ${s.description}`.toLowerCase().includes(q);
      });
      return {
        title: tr('武学库'),
        codeId: 'skills',
        subtitle: tr('武功招式威力、范围形状、消耗与 3D 特效配置'),
        totalCount: mod.skills.length,
        rows,
        columns: skillColumns as unknown as SpreadsheetColumn<{ id: string }>[],
        filterChips: [
          { value: 'all', label: tr('全部') },
          ...SKILL_CATEGORY_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) })),
        ],
      };
    }
    if (activeDataTable === 'items') {
      const rows = mod.items.filter((it) => {
        if (filterChip !== 'all' && it.type !== filterChip) return false;
        return !q || `${it.id} ${it.name} ${it.type} ${it.description}`.toLowerCase().includes(q);
      });
      return {
        title: tr('道具秘籍'),
        codeId: 'items',
        subtitle: tr('神兵利器、护甲防具、回复丹药与武学秘籍配置'),
        totalCount: mod.items.length,
        rows,
        columns: itemColumns as unknown as SpreadsheetColumn<{ id: string }>[],
        filterChips: [
          { value: 'all', label: tr('全部') },
          ...ITEM_TYPE_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) })),
        ],
      };
    }
    if (activeDataTable === 'battles') {
      const rows = mod.battles.filter(
        (b) => !q || `${b.id} ${b.name} ${b.sceneId}`.toLowerCase().includes(q)
      );
      return {
        title: tr('战斗配置'),
        codeId: 'battles',
        subtitle: tr('战棋遭遇战、敌方阵容、战场场景与通关奖励配置'),
        totalCount: mod.battles.length,
        rows,
        columns: battleColumns as unknown as SpreadsheetColumn<{ id: string }>[],
        filterChips: [],
      };
    }
    const rows = mod.shops.filter(
      (sh) => !q || `${sh.id} ${sh.name} ${sh.keeperName}`.toLowerCase().includes(q)
    );
    return {
      title: tr('商店货架'),
      codeId: 'shops',
      subtitle: tr('城镇商铺、掌柜信息与在售道具定价配置'),
      totalCount: mod.shops.length,
      rows,
      columns: shopColumns as unknown as SpreadsheetColumn<{ id: string }>[],
      filterChips: [],
    };
  }, [
    activeCustomTable,
    activeDataTable,
    searchQuery,
    filterChip,
    customColumns,
    mod.characters,
    mod.skills,
    mod.items,
    mod.battles,
    mod.shops,
    characterColumns,
    skillColumns,
    itemColumns,
    battleColumns,
    shopColumns,
    locale,
  ]);

  const activeSelectedRowId = useMemo(() => {
    if (activeCustomTable) {
      return activeCustomTable.rows.some((r) => r.id === selectedCustomRowId)
        ? selectedCustomRowId
        : activeCustomTable.rows[0]?.id ?? '';
    }
    if (activeDataTable === 'characters') return selectedCharacterId;
    if (activeDataTable === 'skills') return selectedSkillId;
    if (activeDataTable === 'items') return selectedItemId;
    if (activeDataTable === 'battles') return selectedBattleId;
    return selectedShopId;
  }, [
    activeCustomTable,
    activeDataTable,
    selectedCustomRowId,
    selectedCharacterId,
    selectedSkillId,
    selectedItemId,
    selectedBattleId,
    selectedShopId,
  ]);

  const hiddenCols = useMemo(() => {
    const existing = hiddenColsByTable[activeDataTable];
    if (existing) return existing;
    return new Set(activeMeta.columns.filter((c) => c.defaultHidden).map((c) => c.key));
  }, [hiddenColsByTable, activeDataTable, activeMeta.columns]);

  const toggleColumnVisibility = (colKey: string) => {
    setHiddenColsByTable((prev) => {
      const base =
        prev[activeDataTable] ??
        new Set(activeMeta.columns.filter((c) => c.defaultHidden).map((c) => c.key));
      const next = new Set(base);
      if (next.has(colKey)) next.delete(colKey);
      else next.add(colKey);
      return { ...prev, [activeDataTable]: next };
    });
  };

  // ============================================================================
  // CRUD Handlers (Add / Duplicate / Delete / Batch Delete / Select / Inspect)
  // ============================================================================

  const handleSelectRow = (rowId: string) => {
    if (activeCustomTable) setSelectedCustomRowId(rowId);
    else if (activeDataTable === 'characters') setSelectedCharacterId(rowId);
    else if (activeDataTable === 'skills') setSelectedSkillId(rowId);
    else if (activeDataTable === 'items') setSelectedItemId(rowId);
    else if (activeDataTable === 'battles') setSelectedBattleId(rowId);
    else if (activeDataTable === 'shops') setSelectedShopId(rowId);
  };

  const handleInspectRow = (rowId: string) => {
    handleSelectRow(rowId);
    if (activeCustomTable) {
      setViewMode('split');
    } else {
      setViewMode('form');
    }
  };

  const handleAddRow = () => {
    if (activeCustomTable) {
      const newRow = createDefaultRowForTable(activeCustomTable);
      mutateMod((d) => {
        const t = (d.customTables ?? []).find((x) => x.id === activeCustomTable.id);
        t?.rows.push(newRow);
      });
      setSelectedCustomRowId(newRow.id);
      pushToast(tr('已新增行 {id}', { id: newRow.id }), 'success');
      return;
    }

    const suffix = Date.now().toString(36);
    if (activeDataTable === 'characters') {
      const id = `char_${suffix}`;
      mutateMod((d) => {
        d.characters.push({
          id,
          name: tr('新侠客'),
          title: tr('江湖新人'),
          portraitId: 'hero_azure',
          modelStyle: 'hero',
          sex: 0,
          level: 1,
          exp: 0,
          maxHp: 120,
          maxMp: 80,
          attack: 30,
          defence: 20,
          qinggong: 28,
          iq: 60,
          mpType: 'harmony',
          antiPoison: 10,
          heal: 0,
          usePoison: 0,
          dePoison: 0,
          quanzhang: 25,
          yujian: 25,
          shuadao: 15,
          qimen: 10,
          anqi: 10,
          wuxuechangshi: 10,
          pinde: 50,
          shengwang: 0,
          attackPoison: 0,
          zuoyouhubo: false,
          hpInc: 6,
          skills: d.skills[0] ? [{ skillId: d.skills[0].id, level: 1 }] : [],
          items: [],
          bio: '',
        });
      });
      setSelectedCharacterId(id);
    } else if (activeDataTable === 'skills') {
      const id = `skill_${suffix}`;
      mutateMod((d) => {
        d.skills.push({
          id,
          name: tr('新创绝学'),
          category: 'yujian',
          coverType: 'POINT',
          castRange: 2,
          coverSize: 0,
          mpCost: 15,
          tiliCost: 2,
          basePower: 180,
          levelBonus: 35,
          poisonPower: 0,
          healPower: 0,
          detoxPower: 0,
          vfxStyle: 'slash',
          description: tr('招式凌厉，势如破竹。'),
        });
      });
      setSelectedSkillId(id);
    } else if (activeDataTable === 'items') {
      const id = `item_${suffix}`;
      mutateMod((d) => {
        d.items.push({
          id,
          name: tr('新江湖物品'),
          type: 'consumable',
          iconId: 'pill',
          price: 100,
          description: '',
          consumable: true,
          attack: 0,
          defence: 0,
          qinggong: 0,
          maxHp: 0,
          maxMp: 0,
          hpRestore: 100,
          mpRestore: 0,
          tiliRestore: 0,
          hurtRestore: 0,
          poisonRestore: 0,
          poisonAttack: 0,
          expNeeded: 0,
        });
      });
      setSelectedItemId(id);
    } else if (activeDataTable === 'battles') {
      const id = `battle_${suffix}`;
      mutateMod((d) => {
        d.battles.push({
          id,
          name: tr('新江湖切磋'),
          sceneId: d.scenes[0]?.id ?? '',
          bgmId: '5',
          canRetreat: true,
          maxPartySize: 6,
          enemies: d.characters[0] ? [{ characterId: d.characters[0].id }] : [],
          rewardExp: 120,
          rewardSilver: 100,
          rewardItems: [],
        });
      });
      setSelectedBattleId(id);
    } else if (activeDataTable === 'shops') {
      const id = `shop_${suffix}`;
      mutateMod((d) => {
        d.shops.push({
          id,
          name: tr('新江湖商铺'),
          keeperName: tr('掌柜'),
          items: d.items[0] ? [{ itemId: d.items[0].id, price: Math.max(10, d.items[0].price), stock: -1 }] : [],
        });
      });
      setSelectedShopId(id);
    }
    pushToast(tr('已新增一条数据记录'), 'success');
  };

  const handleDuplicateRow = (rowId: string) => {
    const suffix = Date.now().toString(36).slice(-4);
    if (activeCustomTable) {
      const src = activeCustomTable.rows.find((r) => r.id === rowId);
      if (!src) return;
      const copy: CustomTableRow = { ...structuredClone(src), id: `${src.id}_copy_${suffix}` };
      if (typeof copy.name === 'string') copy.name = tr('{name} (复制)', { name: copy.name });
      mutateMod((d) => {
        const t = (d.customTables ?? []).find((x) => x.id === activeCustomTable.id);
        t?.rows.push(copy);
      });
      setSelectedCustomRowId(copy.id);
      return;
    }

    if (activeDataTable === 'characters') {
      const src = mod.characters.find((c) => c.id === rowId);
      if (!src) return;
      const id = `${src.id}_${suffix}`;
      mutateMod((d) => {
        d.characters.push({ ...structuredClone(src), id, name: tr('{name} (复制)', { name: src.name }) });
      });
      setSelectedCharacterId(id);
    } else if (activeDataTable === 'skills') {
      const src = mod.skills.find((s) => s.id === rowId);
      if (!src) return;
      const id = `${src.id}_${suffix}`;
      mutateMod((d) => {
        d.skills.push({ ...structuredClone(src), id, name: tr('{name} (复制)', { name: src.name }) });
      });
      setSelectedSkillId(id);
    } else if (activeDataTable === 'items') {
      const src = mod.items.find((i) => i.id === rowId);
      if (!src) return;
      const id = `${src.id}_${suffix}`;
      mutateMod((d) => {
        d.items.push({ ...structuredClone(src), id, name: tr('{name} (复制)', { name: src.name }) });
      });
      setSelectedItemId(id);
    } else if (activeDataTable === 'battles') {
      const src = mod.battles.find((b) => b.id === rowId);
      if (!src) return;
      const id = `${src.id}_${suffix}`;
      mutateMod((d) => {
        d.battles.push({ ...structuredClone(src), id, name: tr('{name} (复制)', { name: src.name }) });
      });
      setSelectedBattleId(id);
    } else if (activeDataTable === 'shops') {
      const src = mod.shops.find((s) => s.id === rowId);
      if (!src) return;
      const id = `${src.id}_${suffix}`;
      mutateMod((d) => {
        d.shops.push({ ...structuredClone(src), id, name: tr('{name} (复制)', { name: src.name }) });
      });
      setSelectedShopId(id);
    }
    pushToast(tr('已复制选中行'), 'info');
  };

  const handleDeleteRowIds = (idsToDelete: string[]) => {
    if (idsToDelete.length === 0) return;
    const delSet = new Set(idsToDelete);
    if (activeCustomTable) {
      mutateMod((d) => {
        const t = (d.customTables ?? []).find((x) => x.id === activeCustomTable.id);
        if (t) t.rows = t.rows.filter((r) => !delSet.has(r.id));
      });
      setCheckedRowIds(new Set());
      pushToast(tr('已删除 {idsToDeleteCount} 行', { idsToDeleteCount: idsToDelete.length }), 'info');
      return;
    }

    if (activeDataTable === 'characters') {
      if (mod.characters.length - delSet.size < 1) {
        pushToast(tr('角色库至少需保留 1 名角色'), 'warn');
        return;
      }
      mutateMod((d) => {
        d.characters = d.characters.filter((c) => !delSet.has(c.id));
      });
    } else if (activeDataTable === 'skills') {
      if (mod.skills.length - delSet.size < 1) {
        pushToast(tr('武学库至少需保留 1 门武学'), 'warn');
        return;
      }
      mutateMod((d) => {
        d.skills = d.skills.filter((s) => !delSet.has(s.id));
      });
    } else if (activeDataTable === 'items') {
      mutateMod((d) => {
        d.items = d.items.filter((i) => !delSet.has(i.id));
      });
    } else if (activeDataTable === 'battles') {
      mutateMod((d) => {
        d.battles = d.battles.filter((b) => !delSet.has(b.id));
      });
    } else if (activeDataTable === 'shops') {
      mutateMod((d) => {
        d.shops = d.shops.filter((s) => !delSet.has(s.id));
      });
    }
    setCheckedRowIds(new Set());
    pushToast(tr('已删除 {idsToDeleteCount} 条记录', { idsToDeleteCount: idsToDelete.length }), 'info');
  };

  const handleBatchUpdateCells = useCallback(
    (updates: SpreadsheetBatchUpdate[]) => {
      if (updates.length === 0) return;
      mutateMod((d) => {
        if (activeCustomTable) {
          const tbl = (d.customTables ?? []).find((t) => t.id === activeCustomTable.id);
          if (!tbl) return;
          for (const u of updates) {
            if (u.colKey === 'id') continue;
            const row = tbl.rows.find((r) => r.id === u.rowId);
            if (row) row[u.colKey] = u.value;
          }
          return;
        }
        const assignField = (
          list: Array<{ id: string } & Record<string, unknown>>,
          u: SpreadsheetBatchUpdate
        ) => {
          const row = list.find((r) => r.id === u.rowId);
          if (!row || u.colKey === 'id' || u.colKey.startsWith('_')) return;
          if (
            (u.colKey === 'weaponId' ||
              u.colKey === 'armorId' ||
              u.colKey === 'teachesSkillId') &&
            !String(u.value ?? '')
          ) {
            row[u.colKey] = undefined;
          } else {
            row[u.colKey] = u.value;
          }
        };
        if (activeDataTable === 'characters') {
          for (const u of updates)
            assignField(d.characters as unknown as Array<{ id: string } & Record<string, unknown>>, u);
        } else if (activeDataTable === 'skills') {
          for (const u of updates)
            assignField(d.skills as unknown as Array<{ id: string } & Record<string, unknown>>, u);
        } else if (activeDataTable === 'items') {
          for (const u of updates)
            assignField(d.items as unknown as Array<{ id: string } & Record<string, unknown>>, u);
        } else if (activeDataTable === 'battles') {
          for (const u of updates)
            assignField(d.battles as unknown as Array<{ id: string } & Record<string, unknown>>, u);
        } else if (activeDataTable === 'shops') {
          for (const u of updates)
            assignField(d.shops as unknown as Array<{ id: string } & Record<string, unknown>>, u);
        }
      });
    },
    [activeCustomTable, activeDataTable, mutateMod]
  );

  const handleExportCsv = async () => {
    const csv = activeCustomTable
      ? exportCustomTableToCsv(activeCustomTable)
      : exportBuiltinTableToCsv(activeDataTable as BuiltinConfigTableKey, mod);
    const rowCount = activeCustomTable ? activeCustomTable.rows.length : activeMeta.totalCount;
    const filename = `${mod.meta.id}_${activeMeta.codeId}.csv`;
    try {
      const res = await downloadCsvFile(filename, csv);
      if (!res.saved) return;
      pushToast(
        res.savedPath
          ? tr('已保存到 {path}', { path: res.savedPath })
          : tr('已导出 {title} CSV ({rowCount} 行 · 无损完整字段)', { title: activeMeta.title, rowCount }),
        'success'
      );
      editorLog(
        tr('已导出配置表 CSV：{filename} ({rowCount} 行)', {
          filename: res.savedPath || filename,
          rowCount,
        }),
        { level: 'info', source: 'Editor' }
      );
    } catch (err) {
      pushToast(tr('导出失败：{message}', { message: (err as Error).message || String(err) }), 'warn');
    }
  };

  const handleExportSingleExcel = async () => {
    try {
      const { filename, bytes, rowCount } = exportSingleTableToXlsx(
        activeDataTable as BuiltinConfigTableKey | `custom:${string}`,
        mod
      );
      const res = await saveExportedBlob(
        `${mod.meta.id}_${filename}`,
        new Blob([bytes as unknown as BlobPart], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
      );
      if (!res.saved) return;
      pushToast(
        res.savedPath
          ? tr('已保存到 {path}', { path: res.savedPath })
          : tr('已导出 {title} Excel ({rowCount} 行)', { title: activeMeta.title, rowCount }),
        'success'
      );
    } catch (err) {
      pushToast(tr('导出失败：{message}', { message: (err as Error).message || String(err) }), 'warn');
    }
  };

  const handleBatchJsonToExcel = async () => {
    if (excelBusy) return;
    setExcelBusy('export');
    try {
      const files = exportModTablesToExcelFiles(mod);
      if (activeProject && hasExcelDir) {
        const res = await writeProjectExcelFiles(activeProject, files);
        if (!res.ok) {
          pushToast(tr('JSON 转 Excel 失败：{error}', { error: res.error || '' }), 'warn');
          return;
        }
        const msg = tr('已一键导出 {count} 张配置表到工程 excel/ 目录（支持表头为空的备注列）', {
          count: res.writtenCount,
        });
        pushToast(msg, 'success');
        editorLog(`${msg}${res.targetDir ? ` (${res.targetDir})` : ''}`, {
          level: 'info',
          source: 'Editor',
        });
      } else {
        const bytes = exportAllModTablesToSingleXlsx(mod);
        const res = await saveExportedBlob(
          `${mod.meta.id}_tables.xlsx`,
          new Blob([bytes as unknown as BlobPart], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          })
        );
        if (!res.saved) return;
        pushToast(
          tr('已导出全部 {count} 张配置表到多工作表 Excel 文件', { count: files.length }),
          'success'
        );
      }
    } catch (err) {
      pushToast(
        tr('JSON 转 Excel 失败：{error}', { error: (err as Error).message || String(err) }),
        'warn'
      );
    } finally {
      setExcelBusy(null);
    }
  };

  const applyExcelFilesToProject = async (
    excelFiles: Array<{ name: string; bytes: Uint8Array }>
  ) => {
    if (excelFiles.length === 0) {
      pushToast(tr('工程 excel/ 目录内未找到 .xlsx 文件，可先点击「JSON → Excel」生成'), 'warn');
      return;
    }
    const nextDraft = structuredClone(mod);
    const result = await importExcelFilesIntoModDraft(excelFiles, nextDraft, 'replace');
    if (result.appliedTables === 0) {
      pushToast(
        tr('Excel 转 JSON 失败：{error}', {
          error: result.errors[0] || tr('未识别到有效配置表'),
        }),
        'warn'
      );
      return;
    }
    useEditorStore.getState().applyModReplacement(nextDraft, true);
    if (activeProject && hasExcelDir) {
      const saved = await saveLocalModProject(activeProject, nextDraft);
      if (!saved.ok) {
        pushToast(
          tr('已覆盖内存配置表，但写入磁盘 JSON 失败：{error}', { error: saved.error || '' }),
          'warn'
        );
      } else {
        useEditorStore.getState().markSaved();
        useModStore.getState().invalidateModCache(nextDraft.meta.id);
      }
    }
    const commentNote =
      result.totalCommentColumnsIgnored > 0
        ? tr('，自动忽略 {count} 个备注列', { count: result.totalCommentColumnsIgnored })
        : '';
    const msg = tr('Excel → JSON 覆盖完成：{tables} 张表，共 {rows} 行{commentNote}', {
      tables: result.appliedTables,
      rows: result.totalRows,
      commentNote,
    });
    pushToast(msg, result.errors.length > 0 ? 'warn' : 'success');
    editorLog(msg, {
      level: result.errors.length > 0 ? 'warn' : 'info',
      source: 'Editor',
      details: [
        ...result.summaries.map(
          (s) =>
            `${s.sourceName} -> ${s.tableLabel} (${s.rowCount} 行${s.commentColumnCount > 0 ? `，忽略 ${s.commentColumnCount} 备注列` : ''})`
        ),
        ...result.errors.map((e) => `[ERROR] ${e}`),
      ].join('\n'),
    });
  };

  const handleBatchExcelToJson = async () => {
    if (excelBusy) return;
    if (!activeProject || !hasExcelDir) {
      excelPickerRef.current?.click();
      return;
    }
    setExcelBusy('import');
    try {
      const read = await readProjectExcelFiles(activeProject);
      if (!read.ok) {
        pushToast(tr('读取工程 Excel 文件失败：{error}', { error: read.error || '' }), 'warn');
        return;
      }
      await applyExcelFilesToProject(read.files);
    } catch (err) {
      pushToast(
        tr('Excel 转 JSON 失败：{error}', { error: (err as Error).message || String(err) }),
        'warn'
      );
    } finally {
      setExcelBusy(null);
    }
  };

  const handleExcelPickerChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;
    setExcelBusy('import');
    try {
      const loaded = await Promise.all(
        fileList.map(async (f) => ({
          name: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
        }))
      );
      await applyExcelFilesToProject(loaded);
    } finally {
      setExcelBusy(null);
    }
  };

  const handleApplySingleCsvImport = (
    preview: ParsedTableImportPreview,
    mode: ConfigImportMode
  ) => {
    let outcome: ReturnType<typeof applyTableCsvPreviewToMod> | null = null;
    mutateMod((draft) => {
      outcome = applyTableCsvPreviewToMod(draft, preview, mode);
    });
    if (!outcome) return;
    const res = outcome as ReturnType<typeof applyTableCsvPreviewToMod>;
    if (!res.ok) {
      pushToast(tr('导入失败：{error}', { error: res.error }), 'warn');
      return;
    }
    const modeLabel = mode === 'replace' ? tr('覆盖替换') : tr('按 ID 合并');
    const msg = tr('已导入「{title}」({modeLabel})：新增 {added} 行，更新 {updated} 行，共 {total} 行', { title: activeMeta.title, modeLabel, added: res.added, updated: res.updated, total: res.total });
    pushToast(msg, 'success');
    editorLog(msg, { level: 'info', source: 'Editor' });
    setCsvImportOpen(false);
  };

  const handleCopyCustomTableCode = () => {
    if (!activeCustomTable) return;
    const code = generateCustomTableUsageSnippet(activeCustomTable);
    void navigator.clipboard?.writeText(code).then(() => {
      setCopiedCode(true);
      pushToast(tr('已复制「{name}」TS SDK 访问代码', { name: activeCustomTable.name }), 'success');
      window.setTimeout(() => setCopiedCode(false), 1600);
    });
  };

  const handleDeleteCustomTable = (table: CustomTableDef) => {
    mutateMod((d) => {
      d.customTables = (d.customTables ?? []).filter((t) => t.id !== table.id);
      if (d.customTables.length === 0) d.customTables = undefined;
    });
    setActiveDataTable('characters');
    pushToast(tr('已删除自定义表「{name}」', { name: table.name }), 'info');
  };

  const builtinCounts: Record<BuiltinDataTableKey, number> = {
    characters: mod.characters.length,
    skills: mod.skills.length,
    items: mod.items.length,
    battles: mod.battles.length,
    shops: mod.shops.length,
  };

  const selectedCustomRow = activeCustomTable?.rows.find(
    (r) => r.id === activeMeta.selectedRowId
  );

  return (
    <div
      data-testid="data-config-hub"
      className="flex h-full w-full overflow-hidden bg-stone-950 text-xs text-stone-100"
    >
      {/* Left Unified Table Navigator */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-stone-800/90 bg-stone-900/55">
        <div className="border-b border-stone-800/80 px-3.5 py-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
              <Database className="h-3.5 w-3.5 text-amber-400" /> {tr('游戏逻辑配置中心')}
            </span>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
              {BUILTIN_NAV.length + customTables.length} {tr('表')}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-stone-500">
            {tr('统合内置数值表与玩家自定义数据结构，支持表格批量编辑')}
          </p>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-2.5">
          {/* Built-in Data Tables */}
          <div className="space-y-1">
            <div className="px-2 text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
              {tr('内置游戏逻辑表')}
            </div>
            {BUILTIN_NAV.map((item) => {
              const Icon = item.icon;
              const active = activeDataTable === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  data-testid={`data-nav-${item.key}`}
                  onClick={() => setActiveDataTable(item.key)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                    active
                      ? 'border border-amber-500/45 bg-amber-500/15 text-amber-100 shadow-xs'
                      : 'border border-transparent text-stone-300 hover:bg-stone-800/70 hover:text-stone-100'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-amber-300' : item.accent}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold">{tr(item.label)}</div>
                    <div className="truncate text-[10px] text-stone-500">{tr(item.subtitle)}</div>
                  </div>
                  <span className="shrink-0 rounded-md bg-stone-950/80 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
                    {builtinCounts[item.key]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom User-Defined Abstract Data Tables */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2">
              <span className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                {tr('自定义数据结构')}
              </span>
              <button
                type="button"
                data-testid="create-custom-table-btn"
                onClick={() => setSchemaModal({ open: true, mode: 'create' })}
                className="flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 transition hover:bg-amber-500/25"
              >
                <Plus className="h-3 w-3" /> {tr('新建表')}
              </button>
            </div>

            {customTables.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-800 bg-stone-950/45 p-3 text-center">
                <div className="text-[11px] font-medium text-stone-400">{tr('尚未定义自定义数据表')}</div>
                <p className="mt-1 text-[10px] leading-relaxed text-stone-500">
                  {tr('可定义秘宝、任务、配方等任意结构，并在脚本中通过')}{' '}
                  <code className="text-sky-300">sdk.data.table()</code> {tr('读取')}
                </p>
                <button
                  type="button"
                  onClick={() => setSchemaModal({ open: true, mode: 'create' })}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <Plus className="h-3 w-3" /> {tr('创建自定义数据结构')}
                </button>
              </div>
            ) : (
              customTables.map((ct) => {
                const tableKey: DataConfigTableKey = `custom:${ct.id}`;
                const active = activeDataTable === tableKey;
                const Icon = renderCustomTableIcon(ct.icon);
                return (
                  <div
                    key={ct.id}
                    className={`group flex items-center gap-1 rounded-xl border pr-1.5 transition ${
                      active
                        ? 'border-sky-500/50 bg-sky-500/15 text-sky-100'
                        : 'border-transparent text-stone-300 hover:bg-stone-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`data-nav-custom-${ct.id}`}
                      onClick={() => setActiveDataTable(tableKey)}
                      className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2.5 text-left"
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-sky-300' : 'text-sky-400/70'}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold">{ct.name}</div>
                        <div className="truncate font-mono text-[10px] text-stone-500">{ct.id}</div>
                      </div>
                      <span className="shrink-0 rounded-md bg-stone-950/80 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
                        {ct.rows.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSchemaModal({ open: true, mode: 'edit', table: ct });
                      }}
                      title={tr('编辑表结构 (Schema)')}
                      className="rounded p-1 text-stone-500 opacity-0 transition group-hover:opacity-100 hover:bg-stone-800 hover:text-amber-200"
                    >
                      <Settings2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </nav>

        {/* Bottom Project-wide Config Tables & Excel Sync CTAs */}
        <div className="space-y-2 border-t border-stone-800/80 p-2.5">
          <input
            ref={excelPickerRef}
            data-testid="data-excel-batch-input"
            type="file"
            multiple
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => void handleExcelPickerChange(e)}
          />
          <div className="rounded-xl border border-emerald-800/50 bg-emerald-950/20 p-2">
            <div className="mb-1.5 flex items-center justify-between px-0.5 text-[10px] font-semibold text-emerald-200">
              <span className="flex items-center gap-1">
                <FileSpreadsheet className="h-3 w-3 text-emerald-400" /> {tr('Excel ↔ JSON 同步')}
              </span>
              {canOpenExcelDir && (
                <button
                  type="button"
                  data-testid="data-open-excel-dir-btn"
                  onClick={() =>
                    void openLocalProjectDirectory(activeProject, 'excel').then((r) => {
                      if (!r.ok) pushToast(r.error || tr('打开 excel 目录失败'), 'warn');
                    })
                  }
                  title={tr('打开工程 excel/ 目录')}
                  className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] text-emerald-300/80 hover:bg-emerald-900/40 hover:text-emerald-100"
                >
                  <FolderOpen className="h-2.5 w-2.5" /> excel/
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="data-json-to-excel-btn"
                disabled={excelBusy !== null}
                onClick={() => void handleBatchJsonToExcel()}
                title={tr('将全部 JSON 配置表一键导出为 .xlsx（工程目录 excel/*.xlsx）')}
                className="flex items-center justify-center gap-1 rounded-lg border border-emerald-600/45 bg-emerald-500/15 px-1.5 py-1.5 text-[10px] font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                {excelBusy === 'export' ? tr('导出中…') : tr('JSON→Excel')}
              </button>
              <button
                type="button"
                data-testid="data-excel-to-json-btn"
                disabled={excelBusy !== null}
                onClick={() => void handleBatchExcelToJson()}
                title={tr('读取工程 excel/*.xlsx 一键覆盖转为对应 JSON（自动忽略表头为空的备注列）')}
                className="flex items-center justify-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-1.5 py-1.5 text-[10px] font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/25 disabled:opacity-50"
              >
                <Upload className="h-3 w-3" />
                {excelBusy === 'import' ? tr('转换中…') : tr('Excel→JSON')}
              </button>
            </div>
            <p className="mt-1 px-0.5 text-[9px] leading-snug text-stone-400">
              {tr('表头为空或 # 开头的备注列不导入 JSON')}
            </p>
          </div>

          <div className="rounded-xl border border-stone-800/90 bg-stone-950/60 p-2">
            <div className="mb-1.5 flex items-center justify-between px-0.5 text-[10px] font-semibold text-stone-400">
              <span className="flex items-center gap-1">
                <FolderArchive className="h-3 w-3 text-amber-400" /> {tr('整项目配置表')}
              </span>
              <span className="font-mono text-[9px] text-stone-500">ZIP / CSV / JSON</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="data-export-all-tables-btn"
                onClick={() =>
                  dispatchEditorCommand({ type: 'project.openTablesBundle', initialTab: 'export' })
                }
                className="flex items-center justify-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1.5 text-[10px] font-semibold text-amber-200 transition hover:border-amber-400/60 hover:bg-amber-500/20"
              >
                <Download className="h-3 w-3" /> {tr('导出全部')}
              </button>
              <button
                type="button"
                data-testid="data-import-all-tables-btn"
                onClick={() =>
                  dispatchEditorCommand({ type: 'project.openTablesBundle', initialTab: 'import' })
                }
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1.5 text-[10px] font-semibold text-stone-200 transition hover:border-amber-500/50 hover:bg-stone-800 hover:text-amber-200"
              >
                <Upload className="h-3 w-3" /> {tr('导入全部')}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSchemaModal({ open: true, mode: 'create' })}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-700/50 bg-sky-950/40 px-3 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:border-sky-500/60 hover:bg-sky-900/40"
          >
            <Plus className="h-3.5 w-3.5" /> {tr('新建自定义数据结构')}
          </button>
        </div>
      </aside>

      {/* Right Main Data Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Unified Action & View Bar */}
        <header className="shrink-0 space-y-2 border-b border-stone-800/90 bg-stone-900/70 px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Title + ID + Count */}
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-sm font-bold text-stone-100">{activeMeta.title}</h2>
              <code className="rounded bg-stone-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                {activeCustomTable ? `sdk.data.table('${activeCustomTable.id}')` : `sdk.data.${activeMeta.codeId}`}
              </code>
              <span className="rounded-md border border-stone-800 bg-stone-950 px-2 py-0.5 font-mono text-[10px] text-stone-400">
                {activeMeta.rows.length}/{activeMeta.totalCount} {tr('行')}
              </span>
            </div>

            {/* Right Controls: View Switcher + Actions */}
            <div className="flex flex-wrap items-center gap-1.5">
              {/* View Mode Switcher */}
              <div className="inline-flex rounded-lg border border-stone-800 bg-stone-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  data-testid="data-view-table"
                  onClick={() => setViewMode('table')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 transition ${
                    viewMode === 'table'
                      ? 'bg-amber-500 font-bold text-stone-950'
                      : 'text-stone-400 hover:text-stone-100'
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" /> {tr('表格编辑')}
                </button>
                {activeCustomTable ? (
                  <button
                    type="button"
                    data-testid="data-view-split"
                    onClick={() => setViewMode('split')}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 transition ${
                      viewMode === 'split'
                        ? 'bg-amber-500 font-bold text-stone-950'
                        : 'text-stone-400 hover:text-stone-100'
                    }`}
                  >
                    <PanelRight className="h-3.5 w-3.5" /> {tr('表+详情')}
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="data-view-form"
                    onClick={() => setViewMode('form')}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 transition ${
                      viewMode === 'form'
                        ? 'bg-amber-500 font-bold text-stone-950'
                        : 'text-stone-400 hover:text-stone-100'
                    }`}
                  >
                    <LayoutList className="h-3.5 w-3.5" /> {tr('详情精修')}
                  </button>
                )}
              </div>

              {activeCustomTable && (
                <>
                  <button
                    type="button"
                    data-testid="edit-custom-schema-btn"
                    onClick={() => setSchemaModal({ open: true, mode: 'edit', table: activeCustomTable })}
                    className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-[11px] text-stone-200 hover:border-amber-500/60 hover:text-amber-200"
                  >
                    <Settings2 className="h-3.5 w-3.5" /> {tr('表结构')}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyCustomTableCode}
                    className="flex items-center gap-1 rounded-lg border border-sky-700/60 bg-sky-950/50 px-2.5 py-1.5 text-[11px] text-sky-200 hover:bg-sky-900/50"
                  >
                    {copiedCode ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Code2 className="h-3.5 w-3.5" />
                    )}
                    {tr('复制 TS 代码')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomTable(activeCustomTable)}
                    title={tr('删除此自定义数据表')}
                    className="rounded-lg border border-stone-800 bg-stone-950 p-1.5 text-stone-500 hover:border-rose-700/60 hover:bg-rose-950/50 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              {(viewMode === 'table' || viewMode === 'split') && (
                <>
                  <button
                    type="button"
                    data-testid="data-floating-filter-btn"
                    onClick={() => setShowFloatingFilter((v) => !v)}
                    title={tr('显示 / 隐藏 AG Grid 列级条件筛选行（支持数值大于/小于/文本包含筛选）')}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] transition ${
                      showFloatingFilter
                        ? 'border-amber-500/60 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-stone-700 bg-stone-950 text-stone-300 hover:border-stone-600 hover:text-white'
                    }`}
                  >
                    <Filter className="h-3.5 w-3.5" /> {tr('列筛选')}
                  </button>

                  <button
                    type="button"
                    data-testid="data-single-click-btn"
                    onClick={() => setSingleClickEdit((v) => !v)}
                    title={tr('切换单击直接进入编辑模式（关闭时为 Excel 风格：双击或直接键入编辑）')}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] transition ${
                      singleClickEdit
                        ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-200 font-semibold'
                        : 'border-stone-700 bg-stone-950 text-stone-300 hover:border-stone-600 hover:text-white'
                    }`}
                  >
                    <MousePointerClick className="h-3.5 w-3.5" /> {tr('单击直编')}
                  </button>

                  {/* Column Visibility & Grid Display Dropdown */}
                  <div className="relative" onPointerDown={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setColMenuOpen((v) => !v)}
                      className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-[11px] text-stone-300 hover:border-stone-600 hover:text-white"
                    >
                      <Columns3 className="h-3.5 w-3.5" /> {tr('列与密度')}
                    </button>
                    {colMenuOpen && (
                      <div className="absolute top-full right-0 z-40 mt-1 max-h-80 w-52 overflow-y-auto rounded-xl border border-stone-700 bg-stone-900 p-2 shadow-2xl">
                        <div className="mb-1.5 flex items-center justify-between px-1">
                          <span className="text-[10px] font-semibold text-stone-400">{tr('行高密度')}</span>
                          <div className="inline-flex rounded border border-stone-800 bg-stone-950 p-0.5 text-[10px]">
                            {(
                              [
                                ['compact', tr('紧凑')],
                                ['standard', tr('标准')],
                                ['comfortable', tr('舒适')],
                              ] as const
                            ).map(([id, label]) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setRowDensity(id)}
                                className={`rounded px-1.5 py-0.5 ${
                                  rowDensity === id
                                    ? 'bg-amber-500 font-bold text-stone-950'
                                    : 'text-stone-400 hover:text-stone-200'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            gridActionsRef.current?.autoSizeColumns();
                            setColMenuOpen(false);
                          }}
                          className="mb-1.5 w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-center text-[10px] text-amber-200 hover:bg-stone-800"
                        >
                          {tr('自适应全部列宽')}
                        </button>
                        <div className="mb-1 border-t border-stone-800 pt-1.5 px-1 text-[10px] font-semibold text-stone-400">
                          {tr('勾选显示的表格列')}
                        </div>
                        {activeMeta.columns.map((col) => {
                          const visible = !hiddenCols.has(col.key);
                          return (
                            <label
                              key={col.key}
                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-[11px] text-stone-200 hover:bg-stone-800"
                            >
                              <input
                                type="checkbox"
                                checked={visible}
                                onChange={() => toggleColumnVisibility(col.key)}
                                className="accent-amber-500"
                              />
                              <span className="truncate">{col.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="data-import-csv-btn"
                    onClick={() => setCsvImportOpen(true)}
                    className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-[11px] text-stone-300 hover:border-amber-500/60 hover:text-amber-200"
                    title={tr('从 Excel (.xlsx) 或 CSV 导入并更新或替换当前配置表（表头为空的备注列自动忽略）')}
                  >
                    <Upload className="h-3.5 w-3.5" /> {tr('导入表格')}
                  </button>

                  <button
                    type="button"
                    data-testid="data-export-xlsx-btn"
                    onClick={() => void handleExportSingleExcel()}
                    className="flex items-center gap-1 rounded-lg border border-emerald-800/60 bg-emerald-950/35 px-2.5 py-1.5 text-[11px] text-emerald-200 hover:border-emerald-500/70"
                    title={tr('导出当前表为 Excel (.xlsx) 文件')}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" /> {tr('导出 Excel')}
                  </button>

                  <button
                    type="button"
                    data-testid="data-export-csv-btn"
                    onClick={handleExportCsv}
                    className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-[11px] text-stone-300 hover:border-stone-600 hover:text-white"
                    title={tr('导出当前表完整无损 UTF-8 CSV（可直接用 Excel / WPS 打开编辑）')}
                  >
                    <Download className="h-3.5 w-3.5" /> {tr('导出 CSV')}
                  </button>

                  <button
                    type="button"
                    data-testid="data-add-row-btn"
                    onClick={handleAddRow}
                    className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-stone-950 transition hover:bg-amber-400"
                  >
                    <Plus className="h-3.5 w-3.5" /> {tr('新增行')}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Second Row (Table/Split modes only): Search + Filter Chips + Batch Actions */}
          {(viewMode === 'table' || viewMode === 'split') && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={tr('搜索 {title}（ID / 名称 / 内容）...', { title: activeMeta.title })}
                    className="w-full rounded-lg border border-stone-800 bg-stone-950 py-1 pr-7 pl-8 text-[11px] text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute top-1/2 right-2 -translate-y-1/2 text-stone-500 hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {activeMeta.filterChips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {activeMeta.filterChips.map((chip) => (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => setFilterChip(chip.value)}
                        className={`rounded-md border px-2 py-0.5 text-[10px] transition ${
                          filterChip === chip.value
                            ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                            : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                {checkedRowIds.size > 0 ? (
                  <>
                    <span className="text-amber-300">{tr('已勾选')} {checkedRowIds.size} {tr('行')}</span>
                    <button
                      type="button"
                      onClick={() => gridActionsRef.current?.fillDownSelected()}
                      title={tr('将当前焦点单元格的值批量填充到所有已勾选行的同列（快捷键 Ctrl+Shift+D）')}
                      className="flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <ArrowDownToLine className="h-3 w-3" /> {tr('向下填充同列')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const first = Array.from(checkedRowIds)[0];
                        if (first) handleDuplicateRow(first);
                      }}
                      className="flex items-center gap-1 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[10px] text-stone-200 hover:bg-stone-800"
                    >
                      <Copy className="h-3 w-3" /> {tr('复制首项')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRowIds(Array.from(checkedRowIds))}
                      className="flex items-center gap-1 rounded border border-rose-700/70 bg-rose-950/60 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-900/60"
                    >
                      <Trash2 className="h-3 w-3" /> {tr('批量删除 (')}{checkedRowIds.size})
                    </button>
                  </>
                ) : (
                  <span className="hidden text-[10px] text-stone-500 xl:inline">
                    {activeMeta.subtitle}
                  </span>
                )}
              </div>
            </div>
          )}
        </header>

        {/* Body Content */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {viewMode === 'form' && !activeCustomTable ? (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {activeDataTable === 'characters' && <CharactersEditor />}
              {activeDataTable === 'skills' && <SkillsEditor />}
              {activeDataTable === 'items' && <ItemsEditor />}
              {(activeDataTable === 'battles' || activeDataTable === 'shops') && (
                <BattlesAndShopsEditor kind={activeDataTable} />
              )}
            </div>
          ) : (
            <>
              <SpreadsheetTableEditor
                tableId={activeDataTable}
                rows={activeMeta.rows}
                columns={activeMeta.columns}
                hiddenColumnKeys={hiddenCols}
                selectedRowId={activeSelectedRowId}
                checkedRowIds={checkedRowIds}
                quickFilterText={searchQuery}
                showFloatingFilter={showFloatingFilter}
                singleClickEdit={singleClickEdit}
                rowDensity={rowDensity}
                onSelectRow={handleSelectRow}
                onInspectRow={handleInspectRow}
                onCheckedRowsChange={setCheckedRowIds}
                onDuplicateRow={handleDuplicateRow}
                onDeleteRow={(id) => handleDeleteRowIds([id])}
                onBatchUpdateCells={handleBatchUpdateCells}
                onRegisterGridActions={(actions) => {
                  gridActionsRef.current = actions;
                }}
                canDeleteRow={() =>
                  activeCustomTable
                    ? true
                    : activeDataTable === 'characters'
                      ? mod.characters.length > 1
                      : activeDataTable === 'skills'
                        ? mod.skills.length > 1
                        : true
                }
              />

              {/* Split Detail Inspector for Custom Tables */}
              {viewMode === 'split' && activeCustomTable && (
                <div className="w-[380px] shrink-0 border-l border-stone-800/90">
                  <CustomTableDetailInspector
                    table={activeCustomTable}
                    row={selectedCustomRow}
                    refOptionsByTarget={refOptionsByTarget}
                    onUpdateRowId={(oldId, nextId) => {
                      const clean = nextId.trim();
                      if (!clean || clean === oldId) return;
                      mutateMod((d) => {
                        const t = (d.customTables ?? []).find(
                          (x) => x.id === activeCustomTable.id
                        );
                        if (!t || t.rows.some((x) => x.id === clean)) return;
                        const target = t.rows.find((x) => x.id === oldId);
                        if (target) target.id = clean;
                      }, true, `ct:${activeCustomTable.id}:id:${oldId}`);
                      setSelectedCustomRowId(clean);
                    }}
                    onUpdateField={(rowId, fieldKey, nextValue) =>
                      mutateMod((d) => {
                        const t = (d.customTables ?? []).find(
                          (x) => x.id === activeCustomTable.id
                        );
                        const target = t?.rows.find((x) => x.id === rowId);
                        if (target) target[fieldKey] = nextValue;
                      }, true, `ct:${activeCustomTable.id}:${rowId}:${fieldKey}`)
                    }
                    onDeleteRow={(rowId) => handleDeleteRowIds([rowId])}
                    onClose={() => setViewMode('table')}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Single-Table CSV Import Modal */}
      {csvImportOpen && (
        <SingleTableCsvImportModal
          tableKey={activeDataTable as BuiltinConfigTableKey | `custom:${string}`}
          tableLabel={activeMeta.title}
          customTable={activeCustomTable}
          mod={mod}
          onClose={() => setCsvImportOpen(false)}
          onApply={handleApplySingleCsvImport}
        />
      )}

      {/* Custom Schema Designer Modal */}
      {schemaModal.open && (
        <CustomSchemaDesignerModal
          mode={schemaModal.mode}
          initialTable={schemaModal.mode === 'edit' ? schemaModal.table : undefined}
          existingTables={customTables}
          onClose={() => setSchemaModal({ open: false })}
          onSave={(nextTable) => {
            const oldId = schemaModal.mode === 'edit' ? schemaModal.table.id : null;
            mutateMod((d) => {
              if (!d.customTables) d.customTables = [];
              if (oldId) {
                const idx = d.customTables.findIndex((t) => t.id === oldId);
                if (idx >= 0) d.customTables[idx] = nextTable;
                else d.customTables.push(nextTable);
              } else {
                d.customTables.push(nextTable);
              }
            });
            setActiveDataTable(`custom:${nextTable.id}`);
            setSchemaModal({ open: false });
            pushToast(
              schemaModal.mode === 'create'
                ? tr('已创建自定义数据表「{name}」({id})', { name: nextTable.name, id: nextTable.id })
                : tr('已更新表结构「{name}」', { name: nextTable.name }),
              'success'
            );
          }}
        />
      )}
    </div>
  );
};

const HubAvatarImg: React.FC<{
  raw?: string;
  name: string;
  headPrefix?: string;
  kind: 'portrait' | 'icon';
}> = ({ raw, name, headPrefix, kind }) => {
  const isLocal = Boolean(raw && isLocalModAssetPath(raw));
  const { url, pending } = useResolvedAsset(isLocal ? raw! : '');
  const fallback =
    kind === 'portrait' ? getFallbackPortraitUrl(raw, name) : getFallbackItemIconUrl(raw);
  const src = isLocal
    ? pending
      ? ''
      : url || fallback
    : kind === 'portrait'
      ? getPortraitUrl(raw, name, headPrefix)
      : getItemIconUrl(raw);
  if (!src) {
    return (
      <div className="mx-auto h-7 w-7 animate-pulse rounded-md border border-stone-700 bg-stone-950" />
    );
  }
  return (
    <img
      src={src}
      alt={name}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).src = fallback;
      }}
      className={`mx-auto h-7 w-7 rounded-md border border-stone-700 bg-stone-950 ${
        kind === 'portrait' ? 'object-cover' : 'object-contain p-0.5'
      }`}
    />
  );
};
