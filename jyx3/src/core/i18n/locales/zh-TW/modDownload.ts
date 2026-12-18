import type { TranslationCatalog } from '../../types';

/** MOD load mode and full download (streaming vs. full, local copies). */
const messages: TranslationCatalog = {
  "【{name}】已完整下载到本地": "【{name}】已完整下載到本機",
  "【{name}】已更新到最新版本": "【{name}】已更新到最新版本",
  "无法连接 MOD 源，正在运行【{name}】的本地副本": "無法連線 MOD 來源，正在執行【{name}】的本機副本",
  "正在检查更新…": "正在檢查更新…",
  "正在下载 {done}/{total} 个文件 · {size}": "正在下載 {done}/{total} 個檔案 · {size}",
  "下载 MOD：{name}": "下載 MOD：{name}",
  "流式加载": "串流載入",
  "进入游戏更快，资源按需联网读取，需要保持网络连接": "進入遊戲更快，資源依需要連網讀取，需要保持網路連線",
  "全量下载": "完整下載",
  "首次游玩先完整下载到本地，之后可离线运行，有新版本时自动更新": "首次遊玩前先完整下載到本機，之後可離線執行，有新版本時自動更新",
  "已删除【{name}】的本地副本": "已刪除【{name}】的本機副本",
  "MOD 加载方式": "MOD 載入方式",
  "只影响远程 URL 和 JSON 清单数据源；内置、本地和 Steam 创意工坊的 MOD 本来就在本地": "只影響遠端 URL 和 JSON 清單資料來源；內建、本機和 Steam 工作坊的 MOD 本來就在本機",
  "客户端版本固定为全量下载：在线 MOD 会先完整下载到本地，再从本地运行": "用戶端版本固定為完整下載：線上 MOD 會先完整下載到本機，再從本機執行",
  "已下载 {count} 个 · {size}": "已下載 {count} 個 · {size}",
  "（默认）": "（預設）",
  "{count} 个文件": "{count} 個檔案",
  "{count} 个文件在源上缺失": "{count} 個檔案在來源上缺失",
  "删除【{name}】的本地副本": "刪除【{name}】的本機副本",
  "已下载到本地：v{version} · {size}，检查于 {date}": "已下載到本機：v{version} · {size}，檢查於 {date}",
  "删除本地副本": "刪除本機副本",
  "【{name}】还没有下载到本地，请连接网络后再试": "【{name}】還沒有下載到本機，請連接網路後再試",
  "MOD 包不是有效的 JSON: {message}": "MOD 套件不是有效的 JSON: {message}",
};

export default messages;
