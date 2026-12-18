import type { TranslationCatalog } from '../../types';

/** MOD load mode and full download (streaming vs. full, local copies). */
const messages: TranslationCatalog = {
  "【{name}】已完整下载到本地": "「{name}」을(를) 모두 다운로드했습니다",
  "【{name}】已更新到最新版本": "「{name}」을(를) 최신 버전으로 업데이트했습니다",
  "无法连接 MOD 源，正在运行【{name}】的本地副本": "MOD 소스에 연결할 수 없어 「{name}」의 로컬 사본을 실행합니다",
  "正在检查更新…": "업데이트 확인 중…",
  "正在下载 {done}/{total} 个文件 · {size}": "파일 {done}/{total}개 다운로드 중 · {size}",
  "下载 MOD：{name}": "MOD 다운로드: {name}",
  "流式加载": "스트리밍",
  "进入游戏更快，资源按需联网读取，需要保持网络连接": "더 빨리 시작합니다. 리소스를 필요할 때 온라인에서 불러오므로 연결을 유지해야 합니다",
  "全量下载": "전체 다운로드",
  "首次游玩先完整下载到本地，之后可离线运行，有新版本时自动更新": "처음 플레이 전에 모두 다운로드하고, 이후 오프라인으로 실행하며 새 버전이 나오면 자동 업데이트합니다",
  "已删除【{name}】的本地副本": "「{name}」의 로컬 사본을 삭제했습니다",
  "MOD 加载方式": "MOD 불러오기 방식",
  "客户端版本固定为全量下载：在线 MOD 会先完整下载到本地，再从本地运行": "앱 버전은 항상 전체 다운로드입니다. 온라인 MOD를 모두 다운로드한 뒤 기기에서 실행합니다",
  "已下载 {count} 个 · {size}": "다운로드됨 {count}개 · {size}",
  "（默认）": " (기본값)",
  "{count} 个文件": "파일 {count}개",
  "{count} 个文件在源上缺失": "소스에 없는 파일 {count}개",
  "删除【{name}】的本地副本": "「{name}」의 로컬 사본 삭제",
  "已下载到本地：v{version} · {size}，检查于 {date}": "다운로드됨: v{version} · {size}, {date}에 확인",
  "删除本地副本": "로컬 사본 삭제",
  "【{name}】还没有下载到本地，请连接网络后再试": "「{name}」을(를) 아직 다운로드하지 않았습니다. 인터넷에 연결한 뒤 다시 시도하세요",
  "MOD 包不是有效的 JSON: {message}": "MOD 패키지가 올바른 JSON이 아닙니다: {message}",
  "全量下载在游玩某个 MOD 时才下载它，内置和远程 MOD 都适用；本地目录和 Steam 创意工坊的 MOD 本来就在本地": "전체 다운로드는 MOD를 플레이할 때만 내려받으며, 내장 MOD와 원격 MOD 모두에 적용됩니다. 로컬 폴더와 Steam 창작마당 MOD는 이미 기기에 있습니다",
  "游戏公共资源": "게임 공용 리소스",
  "MOD 资源清单格式无效": "MOD 파일 목록 형식이 올바르지 않습니다",
  "下载 MOD 资源清单失败: HTTP {status}": "MOD 파일 목록을 내려받지 못했습니다: HTTP {status}",
  "下载 {path} 失败: HTTP {status}": "{path}을(를) 내려받지 못했습니다: HTTP {status}",
  "已完整下载到本地：{size}，下载于 {date}": "기기에 전체 다운로드됨: {size}, {date}에 다운로드",
};

export default messages;
