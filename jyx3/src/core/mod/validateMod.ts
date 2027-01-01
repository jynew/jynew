import { parseEventTriggerRef, validateModTsStatic } from '../runtime';
import { ENGINE_API_VERSION, satisfiesEngineApi } from '../runtime/engineOverrides';
import { ModPackageSchema, type ModPackage } from '../schema/modSchema';
import { normalizeModAssetPath } from '../store/modAssetPlan';
import { t } from '../i18n';

export interface ValidationIssue {
  level: 'error' | 'warning';
  path: string;
  message: string;
}

export interface ModValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export function validateMod(rawMod: unknown): ModValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const parsed = ModPackageSchema.safeParse(rawMod);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        level: 'error',
        path: issue.path.join('.') || 'root',
        message: issue.message,
      });
    }
    return { valid: false, errors, warnings };
  }

  const mod: ModPackage = parsed.data;
  const charIds = new Set(mod.characters.map((c) => c.id));
  const skillIds = new Set(mod.skills.map((s) => s.id));
  const itemIds = new Set(mod.items.map((i) => i.id));
  const sceneIds = new Set<string>();
  for (let i = 0; i < mod.scenes.length; i++) {
    const sid = mod.scenes[i].id;
    if (sceneIds.has(sid)) {
      errors.push({
        level: 'error',
        path: `scenes[${i}].id`,
        message: t('重复的场景 ID：{id}', { id: sid }),
      });
    } else {
      sceneIds.add(sid);
    }
  }
  const battleIds = new Set(mod.battles.map((b) => b.id));
  const shopIds = new Set(mod.shops.map((s) => s.id));
  const eventIds = new Set(mod.events.map((e) => e.id));
  const scripts = mod.scripts ?? {};
  const hasEventRef = (eventId: string) => {
    const parsed = parseEventTriggerRef(eventId, scripts, eventIds);
    if (parsed.kind === 'disabled' || parsed.kind === 'api') return true;
    if (parsed.kind === 'eventGraph') {
      return Boolean(parsed.eventGraphId && eventIds.has(parsed.eventGraphId));
    }
    if (parsed.kind === 'script' && parsed.scriptKey) {
      return Object.prototype.hasOwnProperty.call(scripts, parsed.scriptKey);
    }
    return false;
  };

  for (const [assetPath, dataUrl] of Object.entries(mod.bundledAssets ?? {})) {
    if (!normalizeModAssetPath(assetPath)) {
      errors.push({
        level: 'error',
        path: `bundledAssets.${assetPath}`,
        message: t('内嵌资源路径必须位于 assets/ 下，且不能包含 ..'),
      });
    } else if (!/^data:[^,]*;base64,/i.test(dataUrl)) {
      errors.push({
        level: 'error',
        path: `bundledAssets.${assetPath}`,
        message: t('内嵌资源内容必须是 base64 data: URL'),
      });
    }
  }

  if (mod.meta.permissions?.includes('engine')) {
    if (!mod.meta.engineApi?.trim()) {
      errors.push({
        level: 'error',
        path: 'meta.engineApi',
        message: t('申请引擎权限的 MOD 必须填写 engineApi（例如 "^1"）'),
      });
    } else if (!satisfiesEngineApi(mod.meta.engineApi)) {
      warnings.push({
        level: 'warning',
        path: 'meta.engineApi',
        message: t('engineApi "{range}" 与当前引擎接口版本 {version} 不匹配，MOD 可能无法正常运行', {
          range: mod.meta.engineApi,
          version: ENGINE_API_VERSION,
        }),
      });
    }
  } else if (mod.meta.engineApi) {
    warnings.push({
      level: 'warning',
      path: 'meta.engineApi',
      message: t('填写了 engineApi 但没有申请引擎权限，该字段不会生效'),
    });
  }

  if (!sceneIds.has(mod.startSceneId)) {
    errors.push({
      level: 'error',
      path: 'startSceneId',
      message: t('初始场景 "{startSceneId}" 不存在', { startSceneId: mod.startSceneId }),
    });
  }
  if (!charIds.has(mod.protagonistId)) {
    errors.push({
      level: 'error',
      path: 'protagonistId',
      message: t('主角角色 "{protagonistId}" 不存在', { protagonistId: mod.protagonistId }),
    });
  }
  for (const pid of mod.startingPartyIds) {
    if (!charIds.has(pid)) {
      errors.push({
        level: 'error',
        path: 'startingPartyIds',
        message: t('初始队友 "{pid}" 不存在', { pid }),
      });
    }
  }
  for (const entry of mod.startingItems) {
    if (!itemIds.has(entry.itemId)) {
      errors.push({
        level: 'error',
        path: 'startingItems',
        message: t('初始道具 "{itemId}" 不存在', { itemId: entry.itemId }),
      });
    }
  }

  for (const ch of mod.characters) {
    for (const s of ch.skills) {
      if (!skillIds.has(s.skillId)) {
        errors.push({
          level: 'error',
          path: `characters.${ch.id}.skills`,
          message: t('角色 "{name}" 引用了不存在的武功 "{skillId}"', { name: ch.name, skillId: s.skillId }),
        });
      }
    }
    if (ch.weaponId && !itemIds.has(ch.weaponId)) {
      errors.push({
        level: 'error',
        path: `characters.${ch.id}.weaponId`,
        message: t('角色 "{name}" 引用了不存在的武器 "{weaponId}"', { name: ch.name, weaponId: ch.weaponId }),
      });
    }
    if (ch.armorId && !itemIds.has(ch.armorId)) {
      errors.push({
        level: 'error',
        path: `characters.${ch.id}.armorId`,
        message: t('角色 "{name}" 引用了不存在的防具 "{armorId}"', { name: ch.name, armorId: ch.armorId }),
      });
    }
  }

  for (const item of mod.items) {
    if (item.teachesSkillId && !skillIds.has(item.teachesSkillId)) {
      errors.push({
        level: 'error',
        path: `items.${item.id}.teachesSkillId`,
        message: t('秘籍 "{name}" 关联了不存在的武功 "{teachesSkillId}"', { name: item.name, teachesSkillId: item.teachesSkillId }),
      });
    }
  }

  for (const scene of mod.scenes) {
    for (const npc of scene.npcs) {
      if (!charIds.has(npc.characterId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.npcs.${npc.id}`,
          message: t('NPC 引用了不存在的角色 "{characterId}"', { characterId: npc.characterId }),
        });
      }
      if (npc.eventId && !hasEventRef(npc.eventId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.npcs.${npc.id}`,
          message: t('NPC 绑定了不存在的事件 "{eventId}"', { eventId: npc.eventId }),
        });
      }
    }
    for (const chest of scene.chests) {
      for (const item of chest.items) {
        if (!itemIds.has(item.itemId)) {
          errors.push({
            level: 'error',
            path: `scenes.${scene.id}.chests.${chest.id}`,
            message: t('宝箱引用了不存在的物品 "{itemId}"', { itemId: item.itemId }),
          });
        }
      }
      if (chest.eventId && !hasEventRef(chest.eventId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.chests.${chest.id}`,
          message: t('宝箱绑定了不存在的事件 "{eventId}"', { eventId: chest.eventId }),
        });
      }
    }
    for (const portal of scene.portals) {
      if (!sceneIds.has(portal.targetSceneId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.portals.${portal.id}`,
          message: t('传送点 "{label}" 指向不存在的场景 "{targetSceneId}"', { label: portal.label, targetSceneId: portal.targetSceneId }),
        });
      }
    }
    for (const trig of scene.triggers) {
      if (!hasEventRef(trig.eventId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.triggers.${trig.id}`,
          message: t('触发器 "{name}" 绑定了不存在的事件 "{eventId}"', { name: trig.name, eventId: trig.eventId }),
        });
      }
    }
  }

  for (const battle of mod.battles) {
    if (!sceneIds.has(battle.sceneId)) {
      errors.push({
        level: 'error',
        path: `battles.${battle.id}.sceneId`,
        message: t('战斗 "{name}" 引用了不存在的场景 "{sceneId}"', { name: battle.name, sceneId: battle.sceneId }),
      });
    }
    for (const enemy of battle.enemies) {
      if (!charIds.has(enemy.characterId)) {
        errors.push({
          level: 'error',
          path: `battles.${battle.id}.enemies`,
          message: t('战斗 "{name}" 引用了不存在的敌人 "{characterId}"', { name: battle.name, characterId: enemy.characterId }),
        });
      }
    }
    for (const drop of battle.rewardItems) {
      if (!itemIds.has(drop.itemId)) {
        errors.push({
          level: 'error',
          path: `battles.${battle.id}.rewardItems`,
          message: t('战斗 "{name}" 掉落了不存在的物品 "{itemId}"', { name: battle.name, itemId: drop.itemId }),
        });
      }
    }
  }

  for (const shop of mod.shops) {
    for (const entry of shop.items) {
      if (!itemIds.has(entry.itemId)) {
        errors.push({
          level: 'error',
          path: `shops.${shop.id}.items`,
          message: t('商店 "{name}" 出售不存在的物品 "{itemId}"', { name: shop.name, itemId: entry.itemId }),
        });
      }
    }
  }

  for (const ev of mod.events) {
    const nodeIds = new Set(ev.nodes.map((n) => n.id));
    if (!ev.nodes.some((n) => n.type === 'start')) {
      warnings.push({
        level: 'warning',
        path: `events.${ev.id}`,
        message: t('事件 "{name}" 缺少 start 入口节点', { name: ev.name }),
      });
    }
    for (const node of ev.nodes) {
      if (node.next && !nodeIds.has(node.next)) {
        errors.push({
          level: 'error',
          path: `events.${ev.id}.${node.id}.next`,
          message: t('节点 "{id}" 的 next 指向不存在的节点 "{next}"', { id: node.id, next: node.next }),
        });
      }
      for (const [port, targetId] of Object.entries(node.outputs ?? {})) {
        if (targetId && !nodeIds.has(targetId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}.outputs.${port}`,
            message: t('节点 "{id}" 的端口 {port} 指向不存在的节点 "{targetId}"', { id: node.id, port, targetId }),
          });
        }
      }
      for (const choice of node.choices ?? []) {
        if (choice.nextNodeId && !nodeIds.has(choice.nextNodeId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}.choices`,
            message: t('选项 "{label}" 指向不存在的节点 "{nextNodeId}"', { label: choice.label, nextNodeId: choice.nextNodeId }),
          });
        }
      }
      if (node.type === 'startBattle') {
        const bId = String(node.data?.battleId ?? '');
        if (!battleIds.has(bId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: t('战斗节点引用了不存在的战斗 "{bId}"', { bId }),
          });
        }
      } else if (node.type === 'openShop') {
        const sId = String(node.data?.shopId ?? '');
        if (!shopIds.has(sId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: t('商店节点引用了不存在的商店 "{sId}"', { sId }),
          });
        }
      } else if (node.type === 'teleport') {
        const scId = String(node.data?.sceneId ?? '');
        if (!sceneIds.has(scId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: t('传送节点引用了不存在的场景 "{scId}"', { scId }),
          });
        }
      } else if (
        node.type === 'addItem' ||
        node.type === 'removeItem' ||
        node.type === 'checkItem'
      ) {
        const itId = String(node.data?.itemId ?? '');
        if (!itemIds.has(itId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: t('物品节点引用了不存在的物品 "{itId}"', { itId }),
          });
        }
      } else if (
        node.type === 'joinTeam' ||
        node.type === 'leaveTeam' ||
        node.type === 'checkTeam'
      ) {
        const cId = String(node.data?.characterId ?? '');
        if (!charIds.has(cId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: t('队伍节点引用了不存在的角色 "{cId}"', { cId }),
          });
        }
      }
    }
  }

  // MOD weapon catalog: per-character mounts must name existing characters.
  const characterIdSet = new Set(mod.characters.map((c) => c.id));
  for (const cid of Object.keys(mod.weaponCatalog?.byCharacterId ?? {})) {
    if (!characterIdSet.has(cid)) {
      warnings.push({
        level: 'warning',
        path: `weaponCatalog.byCharacterId.${cid}`,
        message: t('武器挂点引用了不存在的角色 "{id}"', { id: cid }),
      });
    }
  }

  // Custom abstract data tables validation (unique IDs, field types, cross-table foreign keys)
  const customTables = mod.customTables ?? [];
  const customTableIds = new Set<string>();
  const customTableRowIdMap = new Map<string, Set<string>>();
  for (const tbl of customTables) {
    if (customTableIds.has(tbl.id)) {
      errors.push({
        level: 'error',
        path: `customTables.${tbl.id}`,
        message: t('自定义数据表 ID "{id}" 重复', { id: tbl.id }),
      });
    }
    customTableIds.add(tbl.id);
    customTableRowIdMap.set(tbl.id, new Set(tbl.rows.map((r) => r.id)));
  }

  const refTargetIdSet = (target?: string): Set<string> | null => {
    if (!target) return null;
    if (target === 'characters') return charIds;
    if (target === 'skills') return skillIds;
    if (target === 'items') return itemIds;
    if (target === 'scenes') return sceneIds;
    if (target === 'battles') return battleIds;
    if (target === 'shops') return shopIds;
    return customTableRowIdMap.get(target) ?? null;
  };

  for (const tbl of customTables) {
    const fieldKeys = new Set<string>();
    for (const f of tbl.fields) {
      if (f.key === 'id') {
        errors.push({
          level: 'error',
          path: `customTables.${tbl.id}.fields.${f.key}`,
          message: t('自定义表 "{name}" 不能将保留主键 "id" 定义为普通字段', { name: tbl.name }),
        });
      }
      if (fieldKeys.has(f.key)) {
        errors.push({
          level: 'error',
          path: `customTables.${tbl.id}.fields.${f.key}`,
          message: t('自定义表 "{name}" 包含重复字段 key "{key}"', { name: tbl.name, key: f.key }),
        });
      }
      fieldKeys.add(f.key);
    }

    const rowIds = new Set<string>();
    for (const row of tbl.rows) {
      if (rowIds.has(row.id)) {
        errors.push({
          level: 'error',
          path: `customTables.${tbl.id}.rows.${row.id}`,
          message: t('自定义表 "{name}" 包含重复行 ID "{id}"', { name: tbl.name, id: row.id }),
        });
      }
      rowIds.add(row.id);

      for (const f of tbl.fields) {
        const val = row[f.key];
        const isEmpty = val === undefined || val === null || val === '';
        if (f.required && isEmpty) {
          errors.push({
            level: 'error',
            path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
            message: t('自定义表 "{name}" 行 "{id}" 缺少必填字段 "{label}" ({key})', { name: tbl.name, id: row.id, label: f.label, key: f.key }),
          });
          continue;
        }
        if (isEmpty) continue;

        if (f.type === 'number' && (typeof val !== 'number' || !Number.isFinite(val))) {
          warnings.push({
            level: 'warning',
            path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
            message: t('自定义表 "{name}" 行 "{id}" 字段 "{label}" 应为数值类型', { name: tbl.name, id: row.id, label: f.label }),
          });
        } else if (f.type === 'boolean' && typeof val !== 'boolean') {
          warnings.push({
            level: 'warning',
            path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
            message: t('自定义表 "{name}" 行 "{id}" 字段 "{label}" 应为布尔类型', { name: tbl.name, id: row.id, label: f.label }),
          });
        } else if (
          f.type === 'enum' &&
          f.options &&
          f.options.length > 0 &&
          !f.options.includes(String(val))
        ) {
          warnings.push({
            level: 'warning',
            path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
            message: t('自定义表 "{name}" 行 "{id}" 字段 "{label}" 的值 "{val}" 不在枚举选项中', { name: tbl.name, id: row.id, label: f.label, val: String(val) }),
          });
        } else if (f.type === 'ref' && f.refTarget) {
          const targetSet = refTargetIdSet(f.refTarget);
          const refVal = String(val);
          if (!targetSet) {
            warnings.push({
              level: 'warning',
              path: `customTables.${tbl.id}.fields.${f.key}`,
              message: t('自定义表 "{name}" 字段 "{label}" 引用了未知目标表 "{refTarget}"', { name: tbl.name, label: f.label, refTarget: f.refTarget }),
            });
          } else if (!targetSet.has(refVal)) {
            errors.push({
              level: 'error',
              path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
              message: t('自定义表 "{name}" 行 "{id}" 的 "{label}" 引用了不存在的 {refTarget} ID "{refVal}"', { name: tbl.name, id: row.id, label: f.label, refTarget: f.refTarget, refVal }),
            });
          }
        }
      }
    }
  }

  // Static + syntax validation for TypeScript MOD scripts (sucrase syntax, imports, hooks, sandbox)
  const tsDiags = validateModTsStatic(mod);
  for (const d of tsDiags) {
    const issue: ValidationIssue = {
      level: d.severity === 'error' ? 'error' : 'warning',
      path: `scripts.${d.scriptKey}:${d.line}`,
      message: `[${d.code}] ${d.message}`,
    };
    if (d.severity === 'error') {
      errors.push(issue);
    } else if (d.severity === 'warning') {
      warnings.push(issue);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
