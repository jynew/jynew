import type { TranslationCatalog } from '../../types';

/** MOD load mode and full download (streaming vs. full, local copies). */
const messages: TranslationCatalog = {
  "【{name}】已完整下载到本地": "\"{name}\" has been fully downloaded",
  "【{name}】已更新到最新版本": "\"{name}\" has been updated to the latest version",
  "无法连接 MOD 源，正在运行【{name}】的本地副本": "Can't reach the MOD source; running the local copy of \"{name}\"",
  "正在检查更新…": "Checking for updates…",
  "正在下载 {done}/{total} 个文件 · {size}": "Downloading {done}/{total} files · {size}",
  "下载 MOD：{name}": "Downloading MOD: {name}",
  "流式加载": "Streaming",
  "进入游戏更快，资源按需联网读取，需要保持网络连接": "Starts faster; files are fetched online as the game needs them, so you must stay connected",
  "全量下载": "Full download",
  "首次游玩先完整下载到本地，之后可离线运行，有新版本时自动更新": "Downloads everything before the first play, then runs offline and updates automatically when a new version is out",
  "已删除【{name}】的本地副本": "Deleted the local copy of \"{name}\"",
  "MOD 加载方式": "MOD loading",
  "客户端版本固定为全量下载：在线 MOD 会先完整下载到本地，再从本地运行": "The app always uses full download: online MODs are downloaded completely, then run from this device",
  "已下载 {count} 个 · {size}": "{count} downloaded · {size}",
  "（默认）": " (default)",
  "{count} 个文件": "{count} files",
  "{count} 个文件在源上缺失": "{count} files missing on the source",
  "删除【{name}】的本地副本": "Delete the local copy of \"{name}\"",
  "已下载到本地：v{version} · {size}，检查于 {date}": "Downloaded: v{version} · {size}, checked {date}",
  "删除本地副本": "Delete local copy",
  "【{name}】还没有下载到本地，请连接网络后再试": "\"{name}\" hasn't been downloaded yet. Connect to the internet and try again",
  "MOD 包不是有效的 JSON: {message}": "The MOD package is not valid JSON: {message}",
  "全量下载在游玩某个 MOD 时才下载它，内置和远程 MOD 都适用；本地目录和 Steam 创意工坊的 MOD 本来就在本地": "Full download fetches a MOD only when you play it, for built-in and remote MODs alike; local folder and Steam Workshop MODs are already on this device",
  "游戏公共资源": "Shared game assets",
  "MOD 资源清单格式无效": "The MOD file list is invalid",
  "下载 MOD 资源清单失败: HTTP {status}": "Couldn't download the MOD file list: HTTP {status}",
  "下载 {path} 失败: HTTP {status}": "Couldn't download {path}: HTTP {status}",
  "已完整下载到本地：{size}，下载于 {date}": "Fully downloaded to this device: {size}, downloaded {date}",
  "这个浏览器无法保存离线副本，【{name}】本次改为流式加载": "This browser can't keep offline copies, so \"{name}\" streams this time",
};

export default messages;
