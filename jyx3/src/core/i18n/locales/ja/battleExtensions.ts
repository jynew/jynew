import type { TranslationCatalog } from '../../types';

/** Battle extension points: action gating, party-select rules. */
const messages: TranslationCatalog = {
  "该行动当前不可用": "この行動は現在使用できません",
  "不可出战": "出陣不可",
  "武器挂点引用了不存在的角色 \"{id}\"": "武器の装着先に存在しないキャラクター「{id}」が指定されています",
};

export default messages;
