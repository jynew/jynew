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
  "全量下载在游玩某个 MOD 时才下载它，内置和远程 MOD 都适用；本地目录和 Steam 创意工坊的 MOD 本来就在本地": "全量下載在遊玩某個 MOD 時才下載它，內建和遠端 MOD 都適用；本機目錄和 Steam 工作坊的 MOD 本來就在本機",
  "游戏公共资源": "遊戲公共資源",
  "MOD 资源清单格式无效": "MOD 資源清單格式無效",
  "下载 MOD 资源清单失败: HTTP {status}": "下載 MOD 資源清單失敗: HTTP {status}",
  "下载 {path} 失败: HTTP {status}": "下載 {path} 失敗: HTTP {status}",
  "已完整下载到本地：{size}，下载于 {date}": "已完整下載到本機：{size}，下載於 {date}",
  "这个浏览器无法保存离线副本，【{name}】本次改为流式加载": "這個瀏覽器無法保存離線副本，【{name}】本次改為串流載入",
};

export default messages;
