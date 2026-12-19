import type { TranslationCatalog } from '../../types';

/** Battle extension points: action gating, party-select rules. */
const messages: TranslationCatalog = {
  "该行动当前不可用": "This action is unavailable right now",
  "不可出战": "Cannot deploy",
  "武器挂点引用了不存在的角色 \"{id}\"": "Weapon mount references unknown character \"{id}\"",
};

export default messages;
