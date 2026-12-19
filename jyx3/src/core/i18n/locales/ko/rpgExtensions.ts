import type { TranslationCatalog } from '../../types';

/** RPG / save / bag / shop extension points (learn veto, save gate, virtual shops, party leave). */
const messages: TranslationCatalog = {
  "该武学已达最高等级": "이 무학은 이미 최고 레벨입니다",
  "已学武学已达上限（{max}种）": "습득한 무학이 상한({max}종)에 도달했습니다",
  "只能在大地图存档": "월드맵에서만 저장할 수 있습니다",
  "当前无法存档": "지금은 저장할 수 없습니다",
  "当前无法读档": "지금은 불러올 수 없습니다",
  "未找到商店：{id}": "상점을 찾을 수 없습니다: {id}",
  "此人不能离开队伍": "이 동료는 파티를 떠날 수 없습니다",
};

export default messages;
