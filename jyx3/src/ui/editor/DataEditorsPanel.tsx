import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  getFallbackItemIconUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getPortraitUrl,
} from '../../assets/jyx2Assets';
import { getAffectedCells } from '../../core/battle/battleEngine';
import type {
  BattleGridConfig,
  ItemType,
  ModelStyle,
  SkillCategory,
  SkillCoverType,
} from '../../core/schema/modSchema';
import { useEditorStore } from '../../store/editorStore';

const PORTRAIT_IDS = [
  'hero_azure',
  'swordswoman',
  'iron_hero',
  'elder_sage',
  'sect_master',
  'bandit_chief',
  'shadow_lord',
  'merchant',
];

const MODEL_STYLES: ModelStyle[] = [
  'hero',
  'swordswoman',
  'elder',
  'monk',
  'bandit',
  'villain',
  'scholar',
  'merchant',
];

export const CharactersEditor: React.FC = () => {
  const { mod, selectedCharacterId, setSelectedCharacterId, mutateMod } =
    useEditorStore();
  const ch =
    mod.characters.find((c) => c.id === selectedCharacterId) ?? mod.characters[0];
  if (!ch) return null;

  const addChar = () => {
    const id = `char_${Date.now().toString(36)}`;
    mutateMod((d) => {
      d.characters.push({
        id,
        name: '新侠客',
        title: '江湖新人',
        portraitId: 'hero_azure',
        modelStyle: 'hero',
        sex: 'male',
        level: 1,
        exp: 0,
        maxHp: 200,
        maxMp: 120,
        mpType: 'harmony',
        attack: 30,
        defence: 20,
        qinggong: 30,
        iq: 65,
        heal: 10,
        usePoison: 0,
        dePoison: 5,
        antiPoison: 15,
        quanzhang: 20,
        yujian: 20,
        shuadao: 15,
        qimen: 10,
        anqi: 10,
        wuxuechangshi: 20,
        pinde: 60,
        shengwang: 0,
        attackPoison: 0,
        zuoyouhubo: false,
        hpInc: 18,
        skills: [{ skillId: d.skills[0]?.id ?? 'basic_fist', level: 1 }],
        items: [],
        bio: '新创建的江湖角色。',
      });
    });
    setSelectedCharacterId(id);
  };

  return (
    <div className="flex h-full overflow-hidden">
      <ListSidebar
        title="角色列表"
        onAdd={addChar}
        items={mod.characters.map((c) => ({ id: c.id, label: c.name, sub: c.title }))}
        selectedId={ch.id}
        onSelect={setSelectedCharacterId}
      />
      <div className="flex-1 overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-3xl space-y-5">
          <div className="flex items-center gap-4 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <img
              src={getPortraitUrl(ch.portraitId, ch.name, mod.jyx2Meta?.assetHeadPrefix ?? 'head')}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                  ch.portraitId,
                  ch.name
                );
              }}
              alt={ch.name}
              className="h-20 w-20 rounded-xl border border-amber-500/40 object-cover"
            />
            <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-3">
              <LabeledInput
                label="姓名"
                value={ch.name}
                onChange={(v) =>
                  mutateMod((d) => {
                    const x = d.characters.find((c) => c.id === ch.id);
                    if (x) x.name = v;
                  })
                }
              />
              <LabeledInput
                label="称号"
                value={ch.title}
                onChange={(v) =>
                  mutateMod((d) => {
                    const x = d.characters.find((c) => c.id === ch.id);
                    if (x) x.title = v;
                  })
                }
              />
              <div>
                <label className="mb-1 block text-stone-400">立绘样式</label>
                <select
                  value={ch.portraitId}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x) x.portraitId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {PORTRAIT_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {pid}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-stone-400">3D 模型风格</label>
                <select
                  value={ch.modelStyle}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x) x.modelStyle = e.target.value as ModelStyle;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {MODEL_STYLES.map((ms) => (
                    <option key={ms} value={ms}>
                      {ms}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ['maxHp', '最大生命'],
                ['maxMp', '最大内力'],
                ['attack', '攻击力'],
                ['defence', '防御力'],
                ['qinggong', '轻功'],
                ['iq', '悟性'],
                ['quanzhang', '拳掌'],
                ['yujian', '御剑'],
                ['shuadao', '耍刀'],
                ['heal', '医疗'],
                ['pinde', '品德'],
                ['level', '初始等级'],
              ] as const
            ).map(([field, label]) => (
              <LabeledNumber
                key={field}
                label={label}
                value={ch[field]}
                onChange={(val) =>
                  mutateMod((d) => {
                    const x = d.characters.find((c) => c.id === ch.id);
                    if (x) x[field] = val;
                  })
                }
              />
            ))}
          </div>

          <div className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-bold text-amber-200">初始武学配置</span>
              <button
                onClick={() =>
                  mutateMod((d) => {
                    const x = d.characters.find((c) => c.id === ch.id);
                    const nextSkill = d.skills[0]?.id;
                    if (x && nextSkill) x.skills.push({ skillId: nextSkill, level: 1 });
                  })
                }
                className="rounded bg-amber-500/20 px-2 py-1 text-amber-300"
              >
                + 添加武学
              </button>
            </div>
            <div className="space-y-2">
              {ch.skills.map((sk, idx) => (
                <div key={`${sk.skillId}_${idx}`} className="flex items-center gap-2">
                  <select
                    value={sk.skillId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x && x.skills[idx]) x.skills[idx].skillId = e.target.value;
                      })
                    }
                    className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    {mod.skills.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.coverType})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={sk.level}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x && x.skills[idx])
                          x.skills[idx].level = Math.max(1, Number(e.target.value) || 1);
                      })
                    }
                    className="w-20 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-center"
                  />
                  <button
                    onClick={() =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x) x.skills.splice(idx, 1);
                      })
                    }
                    className="text-stone-500 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SkillsEditor: React.FC = () => {
  const { mod, selectedSkillId, setSelectedSkillId, mutateMod } = useEditorStore();
  const skill = mod.skills.find((s) => s.id === selectedSkillId) ?? mod.skills[0];
  if (!skill) return null;

  const previewGrid: BattleGridConfig = {
    cols: 9,
    rows: 9,
    cellSize: 1,
    originX: 0,
    originZ: 0,
    cells: {},
  };
  const affected = getAffectedCells(
    { col: 2, row: 4 },
    { col: 5, row: 4 },
    skill,
    previewGrid
  );
  const affectedSet = new Set(affected.map((c) => `${c.col},${c.row}`));

  const addSkill = () => {
    const id = `skill_${Date.now().toString(36)}`;
    mutateMod((d) => {
      d.skills.push({
        id,
        name: '新创绝学',
        category: 'yujian',
        coverType: 'CROSS',
        castRange: 3,
        coverSize: 2,
        mpCost: 20,
        tiliCost: 5,
        basePower: 150,
        levelBonus: 30,
        poisonPower: 0,
        healPower: 0,
        detoxPower: 0,
        vfxStyle: 'slash',
        description: '自创武学招式。',
      });
    });
    setSelectedSkillId(id);
  };

  return (
    <div className="flex h-full overflow-hidden">
      <ListSidebar
        title="武功列表"
        onAdd={addSkill}
        items={mod.skills.map((s) => ({
          id: s.id,
          label: s.name,
          sub: `${s.coverType} · 威力 ${s.basePower}`,
        }))}
        selectedId={skill.id}
        onSelect={setSelectedSkillId}
      />
      <div className="flex-1 overflow-y-auto p-6 text-xs">
        <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <LabeledInput
              label="武功名称"
              value={skill.name}
              onChange={(v) =>
                mutateMod((d) => {
                  const s = d.skills.find((x) => x.id === skill.id);
                  if (s) s.name = v;
                })
              }
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-stone-400">覆盖形状 (CoverType)</label>
                <select
                  value={skill.coverType}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.coverType = e.target.value as SkillCoverType;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {(['POINT', 'LINE', 'CROSS', 'RECT', 'RHOMBUS'] as SkillCoverType[]).map(
                    (ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-stone-400">武学系别</label>
                <select
                  value={skill.category}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.category = e.target.value as SkillCategory;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {(
                    [
                      'quanzhang',
                      'yujian',
                      'shuadao',
                      'qimen',
                      'anqi',
                      'neigong',
                      'heal',
                      'poison',
                    ] as SkillCategory[]
                  ).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <LabeledNumber
                label="施展距离 (castRange)"
                value={skill.castRange}
                onChange={(v) =>
                  mutateMod((d) => {
                    const s = d.skills.find((x) => x.id === skill.id);
                    if (s) s.castRange = Math.max(0, v);
                  })
                }
              />
              <LabeledNumber
                label="范围大小 (coverSize)"
                value={skill.coverSize}
                onChange={(v) =>
                  mutateMod((d) => {
                    const s = d.skills.find((x) => x.id === skill.id);
                    if (s) s.coverSize = Math.max(1, Math.min(6, v));
                  })
                }
              />
              <LabeledNumber
                label="基础威力"
                value={skill.basePower}
                onChange={(v) =>
                  mutateMod((d) => {
                    const s = d.skills.find((x) => x.id === skill.id);
                    if (s) s.basePower = v;
                  })
                }
              />
              <LabeledNumber
                label="耗内力"
                value={skill.mpCost}
                onChange={(v) =>
                  mutateMod((d) => {
                    const s = d.skills.find((x) => x.id === skill.id);
                    if (s) s.mpCost = v;
                  })
                }
              />
              <LabeledNumber
                label="带毒"
                value={skill.poisonPower}
                onChange={(v) =>
                  mutateMod((d) => {
                    const s = d.skills.find((x) => x.id === skill.id);
                    if (s) s.poisonPower = v;
                  })
                }
              />
              <LabeledNumber
                label="疗伤值"
                value={skill.healPower}
                onChange={(v) =>
                  mutateMod((d) => {
                    const s = d.skills.find((x) => x.id === skill.id);
                    if (s) s.healPower = v;
                  })
                }
              />
            </div>
          </div>

          {/* Live 9x9 AoE Preview */}
          <div className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="mb-2 font-bold text-amber-200">
              战棋范围实时预览（蓝=施法者 · 橙=命中覆盖）
            </div>
            <div className="mx-auto grid w-fit grid-cols-9 gap-1 rounded-xl bg-stone-950 p-3">
              {Array.from({ length: 81 }).map((_, idx) => {
                const r = Math.floor(idx / 9);
                const c = idx % 9;
                const isCaster = c === 2 && r === 4;
                const isTarget = c === 5 && r === 4;
                const isHit = affectedSet.has(`${c},${r}`);
                return (
                  <div
                    key={idx}
                    className={`flex h-7 w-7 items-center justify-center rounded text-[10px] font-bold ${
                      isCaster
                        ? 'bg-sky-500 text-stone-950'
                        : isHit
                          ? 'bg-amber-500 text-stone-950'
                          : isTarget
                            ? 'border border-amber-400 bg-stone-800'
                            : 'bg-stone-900'
                    }`}
                  >
                    {isCaster ? '侠' : isTarget ? '靶' : ''}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ItemsEditor: React.FC = () => {
  const { mod, selectedItemId, setSelectedItemId, mutateMod } = useEditorStore();
  const item = mod.items.find((i) => i.id === selectedItemId) ?? mod.items[0];
  if (!item) return null;

  const addItem = () => {
    const id = `item_${Date.now().toString(36)}`;
    mutateMod((d) => {
      d.items.push({
        id,
        name: '新宝物',
        iconId: 'pill',
        type: 'consumable',
        price: 100,
        description: '自定义道具。',
        attack: 0,
        defence: 0,
        qinggong: 0,
        maxHp: 0,
        maxMp: 0,
        hpRestore: 100,
        mpRestore: 50,
        tiliRestore: 20,
        hurtRestore: 0,
        poisonRestore: 0,
        poisonAttack: 0,
        expNeeded: 120,
        consumable: true,
      });
    });
    setSelectedItemId(id);
  };

  return (
    <div className="flex h-full overflow-hidden">
      <ListSidebar
        title="物品列表"
        onAdd={addItem}
        items={mod.items.map((i) => ({ id: i.id, label: i.name, sub: `${i.type} · ${i.price}两` }))}
        selectedId={item.id}
        onSelect={setSelectedItemId}
      />
      <div className="flex-1 overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-5">
          <div className="flex items-center gap-4">
            <img
              src={getItemIconUrl(item.iconId)}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = getFallbackItemIconUrl(item.iconId);
              }}
              alt={item.name}
              className="h-14 w-14 rounded-xl object-contain"
            />
            <div className="grid flex-1 grid-cols-2 gap-3">
              <LabeledInput
                label="物品名称"
                value={item.name}
                onChange={(v) =>
                  mutateMod((d) => {
                    const it = d.items.find((x) => x.id === item.id);
                    if (it) it.name = v;
                  })
                }
              />
              <div>
                <label className="mb-1 block text-stone-400">类别</label>
                <select
                  value={item.type}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it.type = e.target.value as ItemType;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {(['weapon', 'armor', 'consumable', 'manual', 'hidden_weapon', 'quest'] as ItemType[]).map(
                    (t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <LabeledNumber
              label="价格（两）"
              value={item.price}
              onChange={(v) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.price = v;
                })
              }
            />
            <LabeledNumber
              label="加攻击"
              value={item.attack}
              onChange={(v) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.attack = v;
                })
              }
            />
            <LabeledNumber
              label="加防御"
              value={item.defence}
              onChange={(v) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.defence = v;
                })
              }
            />
            <LabeledNumber
              label="回血"
              value={item.hpRestore}
              onChange={(v) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.hpRestore = v;
                })
              }
            />
            <LabeledNumber
              label="回内力"
              value={item.mpRestore}
              onChange={(v) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.mpRestore = v;
                })
              }
            />
            <LabeledNumber
              label="解毒"
              value={item.poisonRestore}
              onChange={(v) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.poisonRestore = v;
                })
              }
            />
          </div>

          {item.type === 'manual' && (
            <div>
              <label className="mb-1 block text-stone-400">修炼习得武学</label>
              <select
                value={item.teachesSkillId ?? ''}
                onChange={(e) =>
                  mutateMod((d) => {
                    const it = d.items.find((x) => x.id === item.id);
                    if (it) it.teachesSkillId = e.target.value || undefined;
                  })
                }
                className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
              >
                <option value="">（仅提升属性）</option>
                {mod.skills.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-stone-400">物品说明</label>
            <textarea
              rows={3}
              value={item.description}
              onChange={(e) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.description = e.target.value;
                })
              }
              className="w-full rounded border border-stone-700 bg-stone-950 p-2"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export const BattlesAndShopsEditor: React.FC<{ kind: 'battles' | 'shops' | 'meta' }> = ({
  kind,
}) => {
  const {
    mod,
    validation,
    selectedBattleId,
    selectedShopId,
    setSelectedBattleId,
    setSelectedShopId,
    mutateMod,
  } = useEditorStore();

  if (kind === 'meta') {
    return (
      <div className="flex-1 overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-5">
          <h2 className="text-base font-bold text-amber-200">MOD 工程元信息与 AI 校验报告</h2>
          <div className="grid grid-cols-2 gap-3">
            <LabeledInput
              label="MOD ID"
              value={mod.meta.id}
              onChange={(v) => mutateMod((d) => { d.meta.id = v; })}
            />
            <LabeledInput
              label="MOD 名称"
              value={mod.meta.name}
              onChange={(v) => mutateMod((d) => { d.meta.name = v; })}
            />
            <LabeledInput
              label="作者"
              value={mod.meta.author}
              onChange={(v) => mutateMod((d) => { d.meta.author = v; })}
            />
            <LabeledInput
              label="版本"
              value={mod.meta.version}
              onChange={(v) => mutateMod((d) => { d.meta.version = v; })}
            />
          </div>
          <div>
            <label className="mb-1 block text-stone-400">初始出生场景</label>
            <select
              value={mod.startSceneId}
              onChange={(e) => mutateMod((d) => { d.startSceneId = e.target.value; })}
              className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
            >
              {mod.scenes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.id})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-stone-400">MOD 简介</label>
            <textarea
              rows={3}
              value={mod.meta.description}
              onChange={(e) => mutateMod((d) => { d.meta.description = e.target.value; })}
              className="w-full rounded border border-stone-700 bg-stone-950 p-2"
            />
          </div>

          <div className="rounded-xl border border-stone-800 bg-stone-950 p-4">
            <div className="font-bold text-stone-200">
              Zod Schema + 跨表引用完整性校验：
              <span className={validation.valid ? 'ml-2 text-emerald-400' : 'ml-2 text-red-400'}>
                {validation.valid ? '全部通过' : `${validation.errors.length} 个错误`}
              </span>
            </div>
            {validation.errors.map((err, i) => (
              <div key={i} className="mt-1 text-red-300">
                • [{err.path}] {err.message}
              </div>
            ))}
            {validation.warnings.map((w, i) => (
              <div key={i} className="mt-1 text-amber-300">
                • [{w.path}] {w.message}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'battles') {
    const battle = mod.battles.find((b) => b.id === selectedBattleId) ?? mod.battles[0];
    if (!battle) return null;
    return (
      <div className="flex h-full overflow-hidden">
        <ListSidebar
          title="战斗配置"
          onAdd={() => {
            const id = `battle_${Date.now().toString(36)}`;
            mutateMod((d) => {
              d.battles.push({
                id,
                name: '新江湖切磋',
                sceneId: d.scenes[0]?.id ?? '',
                bgmId: 'battle',
                canRetreat: true,
                maxPartySize: 4,
                enemies: [{ characterId: d.characters[0]?.id ?? '' }],
                rewardExp: 120,
                rewardSilver: 100,
                rewardItems: [],
              });
            });
            setSelectedBattleId(id);
          }}
          items={mod.battles.map((b) => ({
            id: b.id,
            label: b.name,
            sub: `${b.enemies.length} 敌 · 经验 ${b.rewardExp}`,
          }))}
          selectedId={battle.id}
          onSelect={setSelectedBattleId}
        />
        <div className="flex-1 overflow-y-auto p-6 text-xs">
          <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-5">
            <LabeledInput
              label="战斗名称"
              value={battle.name}
              onChange={(v) =>
                mutateMod((d) => {
                  const b = d.battles.find((x) => x.id === battle.id);
                  if (b) b.name = v;
                })
              }
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-stone-400">所属场景棋盘</label>
                <select
                  value={battle.sceneId}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const b = d.battles.find((x) => x.id === battle.id);
                      if (b) b.sceneId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {mod.scenes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <LabeledNumber
                label="奖励经验"
                value={battle.rewardExp}
                onChange={(v) =>
                  mutateMod((d) => {
                    const b = d.battles.find((x) => x.id === battle.id);
                    if (b) b.rewardExp = v;
                  })
                }
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-amber-200">敌方阵容</span>
                <button
                  onClick={() =>
                    mutateMod((d) => {
                      const b = d.battles.find((x) => x.id === battle.id);
                      if (b && d.characters[0])
                        b.enemies.push({ characterId: d.characters[0].id });
                    })
                  }
                  className="rounded bg-amber-500/20 px-2 py-1 text-amber-300"
                >
                  + 添加敌人
                </button>
              </div>
              <div className="space-y-2">
                {battle.enemies.map((en, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={en.characterId}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const b = d.battles.find((x) => x.id === battle.id);
                          if (b && b.enemies[idx])
                            b.enemies[idx].characterId = e.target.value;
                        })
                      }
                      className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                    >
                      {mod.characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} (Lv.{c.level})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() =>
                        mutateMod((d) => {
                          const b = d.battles.find((x) => x.id === battle.id);
                          if (b && b.enemies.length > 1) b.enemies.splice(idx, 1);
                        })
                      }
                      className="text-stone-500 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Shops
  const shop = mod.shops.find((s) => s.id === selectedShopId) ?? mod.shops[0];
  if (!shop) return null;
  return (
    <div className="flex h-full overflow-hidden">
      <ListSidebar
        title="商店列表"
        onAdd={() => {
          const id = `shop_${Date.now().toString(36)}`;
          mutateMod((d) => {
            d.shops.push({
              id,
              name: '新商铺',
              keeperName: '掌柜',
              items: d.items[0]
                ? [{ itemId: d.items[0].id, price: d.items[0].price || 50, stock: -1 }]
                : [],
            });
          });
          setSelectedShopId(id);
        }}
        items={mod.shops.map((s) => ({
          id: s.id,
          label: s.name,
          sub: `${s.items.length} 商品`,
        }))}
        selectedId={shop.id}
        onSelect={setSelectedShopId}
      />
      <div className="flex-1 overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-5">
          <div className="grid grid-cols-2 gap-3">
            <LabeledInput
              label="商店名称"
              value={shop.name}
              onChange={(v) =>
                mutateMod((d) => {
                  const s = d.shops.find((x) => x.id === shop.id);
                  if (s) s.name = v;
                })
              }
            />
            <LabeledInput
              label="掌柜"
              value={shop.keeperName}
              onChange={(v) =>
                mutateMod((d) => {
                  const s = d.shops.find((x) => x.id === shop.id);
                  if (s) s.keeperName = v;
                })
              }
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="font-bold text-amber-200">上架商品</span>
            <button
              onClick={() =>
                mutateMod((d) => {
                  const s = d.shops.find((x) => x.id === shop.id);
                  if (s && d.items[0])
                    s.items.push({ itemId: d.items[0].id, price: 80, stock: -1 });
                })
              }
              className="rounded bg-amber-500/20 px-2 py-1 text-amber-300"
            >
              + 添加商品
            </button>
          </div>
          <div className="space-y-2">
            {shop.items.map((entry, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <select
                  value={entry.itemId}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.shops.find((x) => x.id === shop.id);
                      if (s && s.items[idx]) s.items[idx].itemId = e.target.value;
                    })
                  }
                  className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {mod.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={entry.price}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.shops.find((x) => x.id === shop.id);
                      if (s && s.items[idx]) s.items[idx].price = Number(e.target.value) || 0;
                    })
                  }
                  className="w-24 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-center"
                />
                <button
                  onClick={() =>
                    mutateMod((d) => {
                      const s = d.shops.find((x) => x.id === shop.id);
                      if (s) s.items.splice(idx, 1);
                    })
                  }
                  className="text-stone-500 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const ListSidebar: React.FC<{
  title: string;
  items: Array<{ id: string; label: string; sub?: string }>;
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
}> = ({ title, items, selectedId, onSelect, onAdd }) => (
  <div className="flex w-60 shrink-0 flex-col border-r border-stone-800 bg-stone-900/95">
    <div className="flex items-center justify-between border-b border-stone-800 p-3">
      <span className="text-xs font-semibold text-stone-400">{title}</span>
      <button
        onClick={onAdd}
        className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300"
      >
        <Plus className="h-3 w-3" /> 新增
      </button>
    </div>
    <div className="flex-1 space-y-1 overflow-y-auto p-2 text-xs">
      {items.map((it) => (
        <button
          key={it.id}
          onClick={() => onSelect(it.id)}
          className={`block w-full rounded-lg px-2.5 py-2 text-left transition ${
            it.id === selectedId
              ? 'bg-amber-500/20 text-amber-200'
              : 'text-stone-300 hover:bg-stone-800'
          }`}
        >
          <div className="truncate font-semibold">{it.label}</div>
          {it.sub && <div className="truncate text-[10px] text-stone-500">{it.sub}</div>}
        </button>
      ))}
    </div>
  </div>
);

const LabeledInput: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
}> = ({ label, value, onChange }) => (
  <div>
    <label className="mb-1 block text-stone-400">{label}</label>
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-100"
    />
  </div>
);

const LabeledNumber: React.FC<{
  label: string;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, value, onChange }) => (
  <div>
    <label className="mb-1 block text-stone-400">{label}</label>
    <input
      type="number"
      value={value}
      onChange={(e) => onChange(Number(e.target.value) || 0)}
      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-100"
    />
  </div>
);
