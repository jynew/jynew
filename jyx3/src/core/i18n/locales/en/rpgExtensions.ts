import type { TranslationCatalog } from '../../types';

/** RPG / save / bag / shop extension points (learn veto, save gate, virtual shops, party leave). */
const messages: TranslationCatalog = {
  "该武学已达最高等级": "This martial art is already at its highest level",
  "已学武学已达上限（{max}种）": "Maximum Martial Arts learned ({max})",
  "只能在大地图存档": "You can only save on the World Map",
  "当前无法存档": "Saving is not possible right now",
  "当前无法读档": "Loading is not possible right now",
  "未找到商店：{id}": "Shop not found: {id}",
  "此人不能离开队伍": "This member cannot leave the party",
};

export default messages;
