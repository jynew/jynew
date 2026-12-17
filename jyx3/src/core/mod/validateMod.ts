import { parseEventTriggerRef, validateModTsStatic } from '../runtime';
import { ModPackageSchema, type ModPackage } from '../schema/modSchema';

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
  const sceneIds = new Set(mod.scenes.map((s) => s.id));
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

  if (!sceneIds.has(mod.startSceneId)) {
    errors.push({
      level: 'error',
      path: 'startSceneId',
      message: `初始场景 "${mod.startSceneId}" 不存在`,
    });
  }
  if (!charIds.has(mod.protagonistId)) {
    errors.push({
      level: 'error',
      path: 'protagonistId',
      message: `主角角色 "${mod.protagonistId}" 不存在`,
    });
  }
  for (const pid of mod.startingPartyIds) {
    if (!charIds.has(pid)) {
      errors.push({
        level: 'error',
        path: 'startingPartyIds',
        message: `初始队友 "${pid}" 不存在`,
      });
    }
  }
  for (const entry of mod.startingItems) {
    if (!itemIds.has(entry.itemId)) {
      errors.push({
        level: 'error',
        path: 'startingItems',
        message: `初始道具 "${entry.itemId}" 不存在`,
      });
    }
  }

  for (const ch of mod.characters) {
    for (const s of ch.skills) {
      if (!skillIds.has(s.skillId)) {
        errors.push({
          level: 'error',
          path: `characters.${ch.id}.skills`,
          message: `角色 "${ch.name}" 引用了不存在的武功 "${s.skillId}"`,
        });
      }
    }
    if (ch.weaponId && !itemIds.has(ch.weaponId)) {
      errors.push({
        level: 'error',
        path: `characters.${ch.id}.weaponId`,
        message: `角色 "${ch.name}" 引用了不存在的武器 "${ch.weaponId}"`,
      });
    }
    if (ch.armorId && !itemIds.has(ch.armorId)) {
      errors.push({
        level: 'error',
        path: `characters.${ch.id}.armorId`,
        message: `角色 "${ch.name}" 引用了不存在的防具 "${ch.armorId}"`,
      });
    }
  }

  for (const item of mod.items) {
    if (item.teachesSkillId && !skillIds.has(item.teachesSkillId)) {
      errors.push({
        level: 'error',
        path: `items.${item.id}.teachesSkillId`,
        message: `秘籍 "${item.name}" 关联了不存在的武功 "${item.teachesSkillId}"`,
      });
    }
  }

  for (const scene of mod.scenes) {
    for (const npc of scene.npcs) {
      if (!charIds.has(npc.characterId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.npcs.${npc.id}`,
          message: `NPC 引用了不存在的角色 "${npc.characterId}"`,
        });
      }
      if (npc.eventId && !hasEventRef(npc.eventId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.npcs.${npc.id}`,
          message: `NPC 绑定了不存在的事件 "${npc.eventId}"`,
        });
      }
    }
    for (const chest of scene.chests) {
      for (const item of chest.items) {
        if (!itemIds.has(item.itemId)) {
          errors.push({
            level: 'error',
            path: `scenes.${scene.id}.chests.${chest.id}`,
            message: `宝箱引用了不存在的物品 "${item.itemId}"`,
          });
        }
      }
      if (chest.eventId && !hasEventRef(chest.eventId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.chests.${chest.id}`,
          message: `宝箱绑定了不存在的事件 "${chest.eventId}"`,
        });
      }
    }
    for (const portal of scene.portals) {
      if (!sceneIds.has(portal.targetSceneId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.portals.${portal.id}`,
          message: `传送点 "${portal.label}" 指向不存在的场景 "${portal.targetSceneId}"`,
        });
      }
    }
    for (const trig of scene.triggers) {
      if (!hasEventRef(trig.eventId)) {
        errors.push({
          level: 'error',
          path: `scenes.${scene.id}.triggers.${trig.id}`,
          message: `触发器 "${trig.name}" 绑定了不存在的事件 "${trig.eventId}"`,
        });
      }
    }
  }

  for (const battle of mod.battles) {
    if (!sceneIds.has(battle.sceneId)) {
      errors.push({
        level: 'error',
        path: `battles.${battle.id}.sceneId`,
        message: `战斗 "${battle.name}" 引用了不存在的场景 "${battle.sceneId}"`,
      });
    }
    for (const enemy of battle.enemies) {
      if (!charIds.has(enemy.characterId)) {
        errors.push({
          level: 'error',
          path: `battles.${battle.id}.enemies`,
          message: `战斗 "${battle.name}" 引用了不存在的敌人 "${enemy.characterId}"`,
        });
      }
    }
    for (const drop of battle.rewardItems) {
      if (!itemIds.has(drop.itemId)) {
        errors.push({
          level: 'error',
          path: `battles.${battle.id}.rewardItems`,
          message: `战斗 "${battle.name}" 掉落了不存在的物品 "${drop.itemId}"`,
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
          message: `商店 "${shop.name}" 出售不存在的物品 "${entry.itemId}"`,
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
        message: `事件 "${ev.name}" 缺少 start 入口节点`,
      });
    }
    for (const node of ev.nodes) {
      if (node.next && !nodeIds.has(node.next)) {
        errors.push({
          level: 'error',
          path: `events.${ev.id}.${node.id}.next`,
          message: `节点 "${node.id}" 的 next 指向不存在的节点 "${node.next}"`,
        });
      }
      for (const [port, targetId] of Object.entries(node.outputs ?? {})) {
        if (targetId && !nodeIds.has(targetId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}.outputs.${port}`,
            message: `节点 "${node.id}" 的端口 ${port} 指向不存在的节点 "${targetId}"`,
          });
        }
      }
      for (const choice of node.choices ?? []) {
        if (choice.nextNodeId && !nodeIds.has(choice.nextNodeId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}.choices`,
            message: `选项 "${choice.label}" 指向不存在的节点 "${choice.nextNodeId}"`,
          });
        }
      }
      if (node.type === 'startBattle') {
        const bId = String(node.data?.battleId ?? '');
        if (!battleIds.has(bId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: `战斗节点引用了不存在的战斗 "${bId}"`,
          });
        }
      } else if (node.type === 'openShop') {
        const sId = String(node.data?.shopId ?? '');
        if (!shopIds.has(sId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: `商店节点引用了不存在的商店 "${sId}"`,
          });
        }
      } else if (node.type === 'teleport') {
        const scId = String(node.data?.sceneId ?? '');
        if (!sceneIds.has(scId)) {
          errors.push({
            level: 'error',
            path: `events.${ev.id}.${node.id}`,
            message: `传送节点引用了不存在的场景 "${scId}"`,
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
            message: `物品节点引用了不存在的物品 "${itId}"`,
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
            message: `队伍节点引用了不存在的角色 "${cId}"`,
          });
        }
      }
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
        message: `自定义数据表 ID "${tbl.id}" 重复`,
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
          message: `自定义表 "${tbl.name}" 不能将保留主键 "id" 定义为普通字段`,
        });
      }
      if (fieldKeys.has(f.key)) {
        errors.push({
          level: 'error',
          path: `customTables.${tbl.id}.fields.${f.key}`,
          message: `自定义表 "${tbl.name}" 包含重复字段 key "${f.key}"`,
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
          message: `自定义表 "${tbl.name}" 包含重复行 ID "${row.id}"`,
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
            message: `自定义表 "${tbl.name}" 行 "${row.id}" 缺少必填字段 "${f.label}" (${f.key})`,
          });
          continue;
        }
        if (isEmpty) continue;

        if (f.type === 'number' && (typeof val !== 'number' || !Number.isFinite(val))) {
          warnings.push({
            level: 'warning',
            path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
            message: `自定义表 "${tbl.name}" 行 "${row.id}" 字段 "${f.label}" 应为数值类型`,
          });
        } else if (f.type === 'boolean' && typeof val !== 'boolean') {
          warnings.push({
            level: 'warning',
            path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
            message: `自定义表 "${tbl.name}" 行 "${row.id}" 字段 "${f.label}" 应为布尔类型`,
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
            message: `自定义表 "${tbl.name}" 行 "${row.id}" 字段 "${f.label}" 的值 "${String(val)}" 不在枚举选项中`,
          });
        } else if (f.type === 'ref' && f.refTarget) {
          const targetSet = refTargetIdSet(f.refTarget);
          const refVal = String(val);
          if (!targetSet) {
            warnings.push({
              level: 'warning',
              path: `customTables.${tbl.id}.fields.${f.key}`,
              message: `自定义表 "${tbl.name}" 字段 "${f.label}" 引用了未知目标表 "${f.refTarget}"`,
            });
          } else if (!targetSet.has(refVal)) {
            errors.push({
              level: 'error',
              path: `customTables.${tbl.id}.rows.${row.id}.${f.key}`,
              message: `自定义表 "${tbl.name}" 行 "${row.id}" 的 "${f.label}" 引用了不存在的 ${f.refTarget} ID "${refVal}"`,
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
