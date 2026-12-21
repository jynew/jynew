# JYX3 MOD 联机模块与江湖棋局 v3

本样例把房间会话、玩法规则、战斗播放分开。引擎提供通用能力。对局规则和房间操作由 MOD 与配套服务定义。

## 先运行样例

在首页找到「江湖棋局·联机自走棋」，点击「进入游戏」→「联机大厅」。网页和 Steam 大厅独立，连接失败时不会切换平台。见[玩法与实机截图](AUTOCHESS_VISUAL_DESIGN.md)。

- `pnpm run dev`、`pnpm run build` 与 `pnpm run build:web` 会从[内置工程](../builtin-mods/jianghu-auto-chess)生成 `public/mods/autochess.json`。开发模式修改脚本后重启开发服务器。网页正式发布使用 `pnpm run build:all`，也可用 `--mods=autochess` 单独构建。
- `pnpm run build:local` 在 Windows 上默认打包 `sample`、`roguelike` 与 `autochess`。用 `pnpm exec tsx scripts/auto-chess/check-steam.ts` 核对默认出包目录，或在其后指定自定义输出目录。不可将测试用的 `steam_appid.txt` 上传到 Steam。
- 只想研究脚本时，在首页打开详情，选择「克隆到本地修改」。发布构建只读取受版本控制的内置工程。客户端和服务端都从同一份数据生成，修改战斗规则或队伍时需要同步构建并验证服务端。

## MOD 开发者可复用的部分

| 代码 | 职责 |
| --- | --- |
| `builtin-mods/jianghu-auto-chess/scripts/shared/connectionQuality.ts` | 从已有请求统计往返时间，区分延迟、服务器繁忙和断线，不发送额外的探测包 |
| `builtin-mods/jianghu-auto-chess/scripts/shared/multiplayerSession.ts` | 可复制的 TypeScript 会话层。管理身份、创建、发现、加入、准备、同步、锁房、暂离、重连、离开与旧响应失效 |
| `src/platform/steamNetworking.ts`、`src-tauri/src/steam_lobby.rs` | 桌面原生 Steamworks 大厅、成员资料、会话票据及受限的 HTTPS 兑换 |
| `src/sdk/story.ts`、`src/core/battle/battlePlayback.ts`、`src/store/gameStore.ts` | 通用战斗回放、输入隔离和时间轴。无房间、角色养成或排名规则 |
| `builtin-mods/jianghu-auto-chess/scripts/shared/market.ts` | 客户端和服务端共用的队伍、货品和收入类型，升星增量与利息公式 |
| `builtin-mods/jianghu-auto-chess/scripts/ui/marketPanel.ts` | 用选牌、分页与卡片展示首发、商店、装备、秘籍和队伍 |
| `scripts/auto-chess/market.ts` | 生成同场货架，核对购买目标、余额和库存，计算每轮收入 |
| `scripts/auto-chess/rooms.mjs`、`scripts/auto-chess/tactics.ts` | 组织比赛与配对，从 1 级模板重建双方阵容，调用战棋规则并保存战报与排名 |
| `scripts/auto-chess/ledger.mjs` | 按房间提交的 SQLite 账本。独立版本检查防止误读旧版数据 |
| `scripts/auto-chess/steam-auth.py`、`scripts/auto-chess/steam.mjs` | 官方 Steam GameServer 验票。通过进程管道收发，仅成功验证回调能放行 |

新 MOD 可复制会话层，用玩法自己的类型替换 `MyBattle`。授权源前缀需要在 MOD 清单的 `network.allow` 中声明。Steam 版需要显式声明 `network.steamLobby`，其值是协议版本。以 `my-mod` 为例，在 `network` 中填写 `"steamLobby": "v1"`，运行时会把大厅限定在 `my-mod/v1`。普通网页、移动端及未启用 Steam 大厅的桌面构建使用网页传输。服务地址、玩法名称和协议由调用方传入。只有实现相同协议的服务器才能直接复用此适配器。

```ts
const mp = createMultiplayerSession<MyBattle>({
  sdk, namespace: 'my-mod.v1', protocol: 'my-mod/v1',
  mode: '牌局', baseUrl: 'https://my-game.example/rooms-api',
  displayName: (id) => id ? '玩家·' + id.slice(-4) : '访客',
  maxPlayers: 6,
});
await mp.identify();
const previous = mp.saved();
const seat = previous ? await mp.resume() : await mp.createRoom('朋友局');
const unsubscribe = mp.subscribe((state) => drawRoom(state));
```

客方使用 `mp.listRooms()`、`mp.joinRoom(id)`、`mp.setReady(true)`。房主使用 `mp.startMatch()`。消费服务端快照后调用 `mp.lockLobby()` 关闭原生大厅入口。联机期间即使在播放战斗，也要定期 `mp.sync()`。用 `mp.serverTime()` 计算倒计时，使用 `sdk.game.isActive()` 和 `sdk.game.delay(ms)` 管理脚本生命周期。UI 关闭时视需要取消订阅。`mp.detach()` 保留重连凭据，`mp.leaveRoom()` 发送离席，`mp.discard()` 清理旧恢复记录。

### Ping 和连接提示

用 `mp.connection()` 读取 `{ pingMs, state }`。Ping 是最近一次普通 HTTP 请求的端到端耗时，包含服务器处理时间。没有样本、请求超过 1.5 秒仍未返回、断线或数据超过 12 秒未更新时显示「—」。不采集战报下载、Steam 原生大厅查询和验票。Steam 玩家入席后从首次同步开始显示数值。

- 扣除响应中可选的 `timing.processingMs` 后，连续两次达到 300 毫秒或单次达到 1 秒显示「高延迟」，连续两次低于 220 毫秒后解除。
- 对局进程连续两次每秒采样的事件循环利用率达到 85% 时，响应附带 `timing.busy = true`。收到繁忙信号或一次服务端处理耗时达到 300 毫秒时显示「服务器繁忙」。连续两次正常响应后解除。该信号只反映对局进程，不能代表整台机器的负载。
- 提示放在面板和战斗 HUD 顶部。仅延迟或负载升高时仍可操作。实际连接失败沿用原有的重连、退避和指令确认机制。新旧客户端和服务端可混用，旧服务没有计时字段时仅按往返时间提示延迟。

具有轮次和目标值、可幂等执行的命令可调用 `mp.confirmPost(action, fields, stillPending)`。请求超时或网络中断时，模块先取最新快照。只有原会话仍有效且调用方确认操作仍未生效时，才对同一目标重试一次。房间创建、加入、付款等没有幂等约束的请求应另行处理。本例给选将、购买、升店、锁阵和前往商店都设置了服务端去重条件。其他 MOD 复用时，应让服务端按同一笔业务的标识去重，避免断线重发时多次扣款。

Steam 账号和大厅编号是十进制字符串，不能转成 JavaScript number。桌面端按账号分开保存房间定位信息，恢复时重新验票。原始票据由 Rust 直接发往项目配置 `src-tauri/steam-auth-endpoints.json` 中的确切 HTTPS 地址，禁用重定向。新的兑换服务需由桌面构建方将协议范围和兑换地址一起加入受信配置并重新构建。Web 端在该 MOD 的本机存储中保留房间令牌。清除应用数据或切换浏览器配置可能导致 Web 席位无法恢复。

## 亚服与协议

生产地址为 `https://kysol.xiastart.com/api/jyx3-auto-chess/v3`。Nginx 将此路径及其子路径转给 `127.0.0.1:8798`，保留请求路径。systemd 单元为 `jyx3-auto-chess-v3.service`。服务代码按时间戳安装到 `/opt/kysol/jianghu-auto-chess/versions/`，账本为 `/var/lib/jyx3-auto-chess-v3/rooms.json.sqlite`。独立服务按时推进对局，房主离开后对局继续。

新版的 Steam 大厅作用域与协议均为 `jianghu-auto-chess/v3`，本地存储前缀为 `jh.v3`。旧版使用独立进程、端口和账本。两个版本的席位、战报、货架与凭据互不通用。升级前先结束旧对局。

| 接口 | 输入与语义 |
| --- | --- |
| `GET /health` | 返回协议、房间数、比赛数、Steam 验证进程是否在线。在线标记只能说明服务已连接 |
| `GET /rooms` | 仅列出可加入的网页房间。Steam 通过原生大厅检索 |
| `POST /rooms`、`POST /rooms/:id/join` | Web 端必须提交 `protocol=jianghu-auto-chess/v3`。新玩家标识及会话令牌由服务器生成 |
| `POST /steam/auth` | 原生客户端提交票据。成功后按 SteamID 归并席位并轮换令牌。只接受当前应用和匹配的大厅协议 |
| `POST /rooms/:id/sync` | 当前席位快照。`observe=true` 用于大厅断开后的只读阶段探测，不续在线时间 |
| `POST /rooms/:id/ready`、`start`、`leave` | 准备、锁定参赛名单和退出。比赛中尚未淘汰者须明确传 `forfeit=true` 才能认输 |
| `POST /rooms/:id/battle/pick` | 第 1 轮传 `round, offerId`，免费四选一。改选要加上当前首发 ID 作为 `target`。旧选择无法覆盖不匹配的首发 |
| `POST /rooms/:id/battle/buy` | 第 2 轮起传 `round, offerId`。装备、研习或满编换人还需传队中角色 ID `target`。每个席位每轮每件货品仅扣款一次 |
| `POST /rooms/:id/battle/upgrade` | 传 `round, level` 指定下一级，重复请求同一等级不再扣钱。商店等级影响上阵容量，不会重抽个人货架 |
| `POST /rooms/:id/battle/submit` | 只锁定本轮服务器持有的阵容。客户端不能指定攻击、防御、胜者或对手 |
| `POST /rooms/:id/battle/replay` | 传轮次和本轮战报号。两端得到相同动作、移动、技能格、伤害与时间顺序，阵营和胜负按观看者转换 |
| `POST /rooms/:id/battle/ack` | 只传轮次，表示已准备前往下轮。收入在服务端战斗结算时已入账 |

每轮只发一份公共 `offers`，每名玩家的 `bought`、`team`、`shopLevel`、`interest` 及可用银两由各自席位持有。服务器不接受客户端自报价格、星级、伤害或胜者。锁阵后购买失效，跨轮请求会被拒绝。战报给出该场对手战斗时的阵容，备战快照只返回自己的队伍和购买记录。

席位请求把 `playerId` 和 `sessionToken` 放在 HTTPS JSON 请求体中。快照不返回他人的令牌。服务器限制请求体、访问频率和房间总数。请勿把 Steam 票据、会话令牌、完整用户编号或本机账号文件写入报告。

服务器基于 JYX3 当前战棋模块创建双方角色，执行原有 AI、移动、武学、治疗、休息和回合推进。每场交锋最多执行 96 次行动决策，毒伤或追加施法会产生额外记录。达到上限后按存活角色剩余气血比例总和比较，再以固定种子处理平局。对局不依赖某端的伤害上报。引擎按绝对时间播放动作，后台恢复时直接应用落后的状态增量，不在本地再次判胜或发奖。

双方以服务器的 `resolvedAt + 1800 ms` 作为回放起点，留出一轮同步和取战报的时间。提前收到的一端等到该时间，晚到的一端从相应进度开始。终局回放已开始超过 10 秒后重新进入的玩家，可以从头观看这场交锋。网络时延、渲染负载仍会影响画面出现的时间。录制脚本会记录 `hud-arrival`，表示在同一台测试机上观察到两端首次显示战斗面板的时间差。

## 超时和异常

| 现场情况 | 行为 |
| --- | --- |
| 进入房间 | 2–8 个独立席位。Steam 要求各自通过验票并核对原生大厅成员。没有自动填充的对手 |
| 房主掉线或不点开始 | 约 15 秒无心跳视为离线，等待房优先交接。至少两人在线准备后，25 秒可跳过未准备席位，45 秒自动开局。离线约 45 秒移除等待席，等待房最长 10 分钟 |
| 比赛中断网 | 保留原席位。重试按 1、2、4、8 秒退避。重新进入后以服务器当前阶段为准，较旧响应不能覆盖新状态 |
| 不锁阵 | 备战通常 55 秒，到时按已有阵容自动出战。首轮未选时只从当轮四人中随机选一人。其余人都锁定且仅剩上一轮缺席者尚未操作时，等待缩至阶段开始后 12 秒，至少再留约 3 秒且不延长原截止。有效购买或升店可恢复正常截止时间 |
| 不点「前往商店」 | 战后休整通常 65 秒，含回放时间。其他人均确认且只剩无操作的自动出战者时提前收尾。超时自动进入下一轮，银两不会丢失 |
| 恶意在线挂机 | 没有选将、有效购买、升店或手动锁定才算缺席。连续 3 轮缺席判离。心跳或只点战后确认不抵扣缺席。主动锁定可安全存钱。所有人缺席时流局，不产生虚构冠军 |
| 奇数席位或被淘汰 | 轮空优先照顾轮空次数少的玩家。淘汰者不阻塞出战或进入下一轮，可以看排名或直接离开 |
| 掉线、旧包与重启 | 拒绝旧轮次和旧令牌。服务重启时对已到期的正在比赛阶段补恢复时间。终局通常保留 12 小时，归档达到容量时优先回收最旧记录 |
| 结局 | 只余一名存活玩家或到第 10 轮终局。双方显示相同排名、胜负、声望和末轮战报号 |

## 在 jyx3 目录运行

亚服使用 Node 22.23.3 的 `node:sqlite`。以下测试默认不连接 Steam 或线上服务。

```powershell
pnpm run validate:mod builtin-mods/jianghu-auto-chess
pnpm run test:autochess
pnpm exec tsc --noEmit -p builtin-mods/jianghu-auto-chess/tsconfig.json
node scripts/auto-chess/balance.mjs 330
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

`balance.mjs` 直接使用上一步生成的服务端规则，在本地按固定种子交换双方阵营。对比首发单挑、双人队、升星与单件神兵或秘籍，还会让升星侠客对阵两名一星侠客。每名侠客有 11 名不同对手。取 330 组种子时，110 种有序双人组合各轮换 3 次，每组都会交换先后手。输出表格按左侧方案计胜，适合在修改 `STAR_GAINS` 后复查。结果用于比较规则，无法代表真人对局胜率。

`pnpm run test:autochess:live` 启动独立的本机服务与临时账本，并行跑完双人和八人网页对局。约需三分钟，涵盖断线恢复、持续心跳的挂机、房主移交、自动开局、认输、轮空、战报逐帧核对与终局排名。单场战斗计算失败会在下一次时钟推进时整体重试，其他房间照常推进。账本写入失败后也会按房间重试。

使用 `node scripts/auto-chess/live-web.mjs --kysol` 可在亚服创建两个临时网页席位，实测掉线、保持心跳的挂机和自动结算。服务端验票和 Web 自检相互独立。

### 更新亚服

1. 在可信的构建机运行 `pnpm exec tsx scripts/auto-chess/build-server.ts`，保留输出的清单 SHA-256。再用 `node scripts/auto-chess/stage-steam.mjs` 离线提取 Linux 运行库。清单覆盖 7 个程序和规则文件，Steam 运行库由部署脚本单独核验。
2. 将 `release/auto-chess-server/` 中的服务文件、`SHA256SUMS.txt`、`libsteam_api.so` 和本次提交的 `scripts/deploy-jyx3-auto-chess-server.sh` 以原始字节上传到 `/opt/kysol/jianghu-auto-chess/staging-v3/`。Shell 脚本使用 LF，执行前在可信会话核对部署脚本和上传包的 SHA-256。
3. 确认没有等待房和进行中的对局。在暂存目录执行 `JYX3_SERVER_MANIFEST_SHA256="$digest" bash deploy-jyx3-auto-chess-server.sh`，其中 `digest` 来自第 1 步构建机的输出。脚本先核验文件、试算交锋，切换前检查账本，验票未就绪时恢复上一版服务配置并复查健康状态。
4. 首次安装或更新 v3 的代理配置时，在亚服执行同版本的 `scripts/configure-kysol-auto-chess-nginx.sh`。仅接收已知的旧版配置，保留其他路由，更新失败时恢复原文件。只有配置了覆盖 `X-Real-IP` 的本机反向代理才启用 `JYX3_TRUST_LOCAL_PROXY=1`。单独启动 Node 默认按直连地址计数。
5. 核对健康接口的协议和 `steamReady`，再复测正常建房、重连和结算。限制仅对本服务生效，保留 v2 独立进程和账本。

双端录像工具使用已安装的 Chrome 与 Playwright 的录屏功能。Obscura 缺少该录屏接口。所有自动化页面静音，两个进程均经正常 UI 入局。测试工具目录独立于游戏依赖。

```powershell
npm install --prefix .cache/jhqa playwright-core@1.66.1 --no-audit --no-fund --ignore-scripts
pnpm run build:web -- --mods=autochess
pnpm exec vite preview --host 127.0.0.1 --port 1420 --strictPort
```

在另一个终端执行 `node scripts/auto-chess/record-web.mjs --kysol`。两端直接从内置入口打开棋局，结果写入 `.cache/jhqa/`。可增加 `--disconnect` 录制断线与暂离场景，或 `--relaunch` 让客方在第 3 轮升店购物后重载，核对阵容、已购清单、存银、利息和商店等级。请注意，这项测试会在真实亚服创建网页房间。

`--loss` 丢弃一次锁阵请求和选将、战后确认、购买的首次成功回包。测试程序核对自动恢复、剩余银两、星级和缺席次数。单独使用 `--idle-host` 时，房主创建房间后仅保持心跳，客方正常操作。程序核对自动开局、首轮代选、两次自动出战和第三轮的缺席判离。

用 `node scripts/auto-chess/mux-web.mjs <录制目录> <输出.mp4>` 将两个视角和事件章节合成 H.264 视频。默认输出 2016 × 700，可选 `--full` 输出 2880 × 1000。该命令使用 Windows 的微软雅黑和支持 drawtext 的 FFmpeg。用 `node scripts/auto-chess/compare-web.mjs <网页账本摘要.json> <evidence.jsonl>` 在本地核对正常打到终局的双方战报、提交轮次、胜负和排名。

`node scripts/auto-chess/live-eight-web.mjs --kysol` 使用单独的测试模式，在亚服开一个 8 席网页房。它会等待房主离线交接和自动开局，主动认输一个席位，保持另一个席位在线但不锁阵，再核对所有配对、轮空和最终排名。请避开对局高峰运行，不要并发启动多批。

## Steam 双机验收

使用 [Steam 双机录制与验收工具](../scripts/auto-chess/steam-qa/README.md) 可以在两个 Windows 客户端独立录制。先运行 `probe` 检查桌面 Steam 登录，`room-probe --kysol` 可单独检查真实建房、验票和离房。若刚用同一账号运行 SteamCMD 上传，等上传结束后正常关闭并重开 Steam，再重新预检。账号相同或客户端离线时只保存诊断材料。

正式验收用 `host --kysol` 创建房间，`guest --kysol` 在另一台机器上加入该房间。两边都需要各自的 `window.mp4` 与 `events.jsonl`。维护者用 `finish.mjs` 读取指定房间的脱敏账本，核对随机商品、购买扣款、同名侠客升星、战斗帧和最终名次。此次测试只在游戏的临时副本上运行，Steam 发包目录和正式游戏逻辑均保持不变。

两台独立登录测试机都需打开原生客户端。录制前核对是 Steam 大厅，双方从建房和加入开始，在终局至少停留 8 秒。验收时在亚服对指定房间运行 `node verify-match.mjs <Steam大厅编号>`。脚本读取账本，要求两个不同的 Steam 席位、各轮双方实际锁阵、相互对应的统一战报和正常对战结束。仅加 `--web` 才接受网页房号，报告会明确写出 Steam 账号数为 0。脚本不会输出个人账号、密钥或会话信息。

同一个账号启动两个原生进程时，亚服应只保留一个有效席位并拒绝开局。此测试只能覆盖验票、重连、凭据轮换和拒绝重复占位。验收双账号对局时，仍须取得双方各自的 Steam 身份和同一局的完整战报。
