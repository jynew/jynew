import type { TranslationCatalog } from '../../types';

/** RPG / save / bag / shop extension points (learn veto, save gate, virtual shops, party leave). */
const messages: TranslationCatalog = {
  "该武学已达最高等级": "この武学はすでに最高レベルです",
  "已学武学已达上限（{max}种）": "習得できる武学は上限（{max}種）に達しています",
  "只能在大地图存档": "セーブはワールドマップでのみ可能です",
  "当前无法存档": "現在セーブできません",
  "当前无法读档": "現在ロードできません",
  "未找到商店：{id}": "店が見つかりません：{id}",
  "此人不能离开队伍": "この仲間はパーティーを離れられません",
};

export default messages;
