# 江湖棋局 · Steam 双机实录

这套工具使用临时副本启动 Windows 版游戏。两个客户端各自通过原生 Steam 大厅和 Kysol 亚服验票。录屏只取游戏窗口，静音，不录桌面。录像里能看到游戏内的少侠别名和房号。请在测试机上使用，不要把本目录上传到 Steam depot。

## 两台测试机各做一次预检

1. 分别登录能运行 AppID 2098790 的两个不同 Steam 账号。两个进程共用一个 Steam 登录时，服务器只会给一个席位。
2. 退出正在使用测试账号的 SteamCMD。若出现 `steam-offline` 或“无连接”，正常关闭并重开桌面 Steam，等重新联网后再试。无需在工具里输入账号信息。
3. 将同一份测试包解压到本地短路径，运行 `01-Check.cmd`。窗口显示 `identity` 和 `probe-only`，退出码为 0，表示已取得本机原生身份。可选的 `04-RoomCheck.cmd` 会在正式亚服建一个公开房间，检查单人不能开始，然后离房。
4. 两台机器都要留出录制空间，保持窗口可见，避免休眠、最小化、改尺寸或手动点击游戏控件。左下角计时器用于保持静态画面的录制。

## 录制一局

- 房主运行 `02-Host.cmd`。进入公开房间后，把画面上的 **18 位房间号** 交给客方。
- 客方运行 `03-Join.cmd`，输入该房号并回车。程序只加入指定房间。请在房主入席后 4 分钟内加入。客方会等待房间出现在列表里，最长 90 秒。
- 两端自动点准备、开局、四选一、购买和锁阵。房主第二轮升星，客方留银收息后第三轮升店、升星。招募和装备都按照各自实际收到的商店报价进行。每轮完整播放战斗，服务器结算面板保留至少 9 秒。
- 双方各保存一个 `captures` 子目录，分别带有 `window.mp4` 和 `events.jsonl`。仅将这两个文件交给负责复核的维护者。运行时配置在独立的 `.cache` 目录。不要共享 Steam 文件、个人配置或登录信息。失败和预检的文件名为 `diagnostic-only.mp4`，不能通过正式验收。

## 从工程运行

在 `jyx3` 下使用 Node.js、FFmpeg（含 Windows gfxcapture 和 libx264），以及已构建的 Windows Steam 包。下列命令各自独立运行，最后一行的房号由房主建房后生成。

```powershell
node scripts/auto-chess/steam-qa/record.mjs release/JYX3-Local-Steam probe
node scripts/auto-chess/steam-qa/record.mjs release/JYX3-Local-Steam room-probe --kysol
node scripts/auto-chess/steam-qa/record.mjs release/JYX3-Local-Steam host --kysol
node scripts/auto-chess/steam-qa/record.mjs release/JYX3-Local-Steam guest --kysol
```

## 核对与合成

维护者在有亚服只读账本访问权限的 Windows 环境运行，需配置 SSH 目标 `kysol` 和本地 FFmpeg、FFprobe。可设置 `JYX3_QA_FFMPEG` 和 `JYX3_QA_FFPROBE` 指向可执行文件。请在比赛结束后 12 小时内核对。只向服务器发送指定房号和只读查询脚本，原始录像和客户端日志留在本地。

```powershell
node scripts/auto-chess/steam-qa/finish.mjs captures/host-时间戳 captures/guest-时间戳 .cache/steam-match --kysol
```

原生客户端在内存中核对自己的 Steam 身份和大厅成员。记录文件仅写席位序号与服务器确认时间，不写入 SteamID 或账号摘要。校验器会向亚服核对两名不同的玩家、双方成员列表和每轮出战操作，再按各轮时间采样对齐两端，复算商店扣款、升星、战报与排名。通过后生成带章节的双视角视频，较晚开始或较早结束的画面会标出等待状态。
