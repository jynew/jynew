import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BUILTIN_MOD_DESCRIPTORS, type BuiltinModKey } from '../src/core/store/builtinModsMeta';
import { selectSteamMods, steamWebFiles } from './releaseMods';
import { JYX3_STEAM_APP_ID } from '../src/core/store/steamWorkshop';

function parseFlag(args: string[], prefix: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === prefix && i + 1 < args.length) return args[i + 1];
    if (arg.startsWith(`${prefix}=`)) return arg.slice(prefix.length + 1);
  }
  return undefined;
}

function runOrThrow(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; shell?: boolean } = {}
): void {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd ?? process.cwd(),
    env: opts.env ?? process.env,
    stdio: 'inherit',
    shell: opts.shell ?? false,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`命令执行失败 (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function resolveCargoBin(): string {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const homeCargo = path.join(os.homedir(), '.cargo', 'bin', `cargo${ext}`);
  if (fs.existsSync(homeCargo)) return homeCargo;
  return `cargo${ext}`;
}

function resolveSteamRedistributable(repoRoot: string): { src: string; destName: string } | null {
  const base = path.join(
    repoRoot,
    'jyx2',
    'Assets',
    'Plugins',
    'Facepunch.Steamworks.2.3.2',
    'redistributable_bin'
  );
  if (process.platform === 'win32') {
    const src = path.join(base, 'win64', 'steam_api64.dll');
    return fs.existsSync(src) ? { src, destName: 'steam_api64.dll' } : null;
  }
  if (process.platform === 'darwin') {
    const src = path.join(base, 'osx', 'libsteam_api.bundle');
    return fs.existsSync(src) ? { src, destName: 'libsteam_api.bundle' } : null;
  }
  const src = path.join(base, 'linux64', 'libsteam_api.so');
  return fs.existsSync(src) ? { src, destName: 'libsteam_api.so' } : null;
}

/** Executable name of the 1.x (Unity) Steam build (`jyx2/Assets/Editor/JynewBuildTools.cs`). */
const STEAM_EXE_BASENAME = 'wuxia_launch';
const WEBVIEW2_BOOTSTRAPPER = 'MicrosoftEdgeWebview2Setup.exe';
/** Windows content depot of AppID 2098790 in Steamworks. */
const DEFAULT_STEAM_DEPOT_ID = 2098791;
/** Beta branch every upload is set live on (`--set-live=<branch>`, `--set-live=` for none). */
const DEFAULT_STEAM_LIVE_BRANCH = 'v2.0';

/** Steam runs this once after install: installs the WebView2 runtime when it is missing. */
function buildInstallScriptVdf(appId: number): string {
  return `"InstallScript"
{
	"Run Process"
	{
		"WebView2"
		{
			"HasRunKey"		"HKEY_LOCAL_MACHINE\\\\Software\\\\Valve\\\\Steam\\\\Apps\\\\${appId}\\\\WebView2"
			"process 1"		"%INSTALLDIR%\\\\_CommonRedist\\\\WebView2\\\\${WEBVIEW2_BOOTSTRAPPER}"
			"command 1"		"/silent /install"
			"NoCleanUp"		"1"
		}
	}
}
`;
}

/** App build script for `steamcmd +run_app_build`; `setLive` is a beta branch, never `default`. */
function buildAppBuildVdf(
  appId: number,
  depotId: number,
  contentRoot: string,
  version: string,
  setLive: string
): string {
  return `"AppBuild"
{
	"AppID"		"${appId}"
	"Desc"		"v${version}"
	"ContentRoot"		"${contentRoot.replace(/\\/g, '\\\\')}"
	"BuildOutput"		"output"
	"SetLive"		"${setLive}"
	"Depots"
	{
		"${depotId}"		"depot_build_${depotId}.vdf"
	}
}
`;
}

function buildDepotBuildVdf(depotId: number, hasAppIdFile: boolean, hasInstallScript: boolean): string {
  const lines = [
    '"DepotBuild"',
    '{',
    `\t"DepotID"\t\t"${depotId}"`,
    '\t"FileMapping"',
    '\t{',
    '\t\t"LocalPath"\t\t"*"',
    '\t\t"DepotPath"\t\t"."',
    '\t\t"Recursive"\t\t"1"',
    '\t}',
    '\t"FileExclusion"\t\t"*.pdb"',
  ];
  if (hasAppIdFile) lines.push('\t"FileExclusion"\t\t"steam_appid.txt"');
  if (hasInstallScript) lines.push('\t"InstallScript"\t\t"installscript.vdf"');
  lines.push('}', '');
  return lines.join('\n');
}

function measureDir(rootDir: string): { files: number; totalBytes: number } {
  let files = 0;
  let totalBytes = 0;
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        files++;
        totalBytes += fs.statSync(full).size;
      }
    }
  };
  walk(rootDir);
  return { files, totalBytes };
}

function distNeedsRebuildForRootBase(distDir: string, keys: readonly BuiltinModKey[], keepAllAssets: boolean): boolean {
  const indexFile = path.join(distDir, 'index.html');
  const catalogFile = path.join(distDir, 'mods', 'catalog.json');
  if (!fs.existsSync(indexFile) || !fs.existsSync(catalogFile)) return true;
  const html = fs.readFileSync(indexFile, 'utf8');
  if (html.includes('/jynew/assets/')) return true;
  try {
    steamWebFiles(distDir, keys, { allowPrunedSources: keepAllAssets, allowPagesFiles: true, verifyHashes: true });
    return false;
  } catch (error) {
    console.warn('[JYX3 Steam] 已有 dist 与本次所选 MOD 不符', (error as Error).message);
    return true;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const jyx3Root = process.cwd();
  const repoRoot = path.resolve(jyx3Root, '..');
  const distDir = path.join(jyx3Root, 'dist');
  const skipWeb = args.includes('--skip-web');
  const noOptimize = args.includes('--no-optimize');
  const keepAllAssets =
    args.includes('--keep-all-assets') ||
    process.env.JYX3_KEEP_ALL_ASSETS === '1' ||
    process.env.JYX3_KEEP_ALL_ASSETS === 'true';
  const makeZip = args.includes('--zip');
  // steam_appid.txt lets a copy outside the Steam library connect to Steam. It is for
  // local testing only: Valve asks that it is not shipped in a depot.
  const withAppIdFile = args.includes('--with-appid-file');

  // The Steam package never ships the JYX2 remake: it is not part of the Steam release.
  const selectedMods = selectSteamMods(parseFlag(args, '--mods') ?? process.env.JYX3_MODS);
  const steamLib = resolveSteamRedistributable(repoRoot);
  if (!steamLib && selectedMods.includes('autochess')) {
    throw new Error('江湖棋局需要 Steamworks 运行库，请检查原生依赖。');
  }
  const appIdRaw = parseFlag(args, '--app-id') ?? String(JYX3_STEAM_APP_ID);
  const appId = Number.parseInt(appIdRaw, 10);
  if (!Number.isInteger(appId) || appId <= 0) {
    throw new Error(`无效的 Steam AppID: ${appIdRaw}`);
  }

  const pkgVersion = (
    JSON.parse(fs.readFileSync(path.join(jyx3Root, 'package.json'), 'utf8')) as { version: string }
  ).version;

  const outRel = parseFlag(args, '--out') ?? path.join('release', 'JYX3-Local-Steam');
  const outDir = path.resolve(jyx3Root, outRel);

  const sourceName = `本地内置数据源 (${selectedMods
    .map((k) => BUILTIN_MOD_DESCRIPTORS[k].name)
    .join(' + ')})`;

  console.log('============================================================');
  console.log(`[JYX3 Local Steam Bundle] 内置 MOD: ${selectedMods.join(', ')}`);
  console.log(`[JYX3 Local Steam Bundle] Steam AppID: ${appId}`);
  if (keepAllAssets) {
    console.log('[JYX3 Local Steam Bundle] dist 保留全量资产，Steam 包仅含所选 MOD 的资源');
  }
  console.log(`[JYX3 Local Steam Bundle] 输出目录: ${outDir}`);
  console.log('============================================================');

  // 1. Build completely self-contained offline frontend at root basePath `/`
  const shouldBuildWeb = !skipWeb || distNeedsRebuildForRootBase(distDir, selectedMods, keepAllAssets);
  if (shouldBuildWeb) {
    const webArgs = ['run', 'build:web', '--', `--mods=${selectedMods.join(',')}`];
    if (noOptimize) {
      webArgs.push('--no-optimize');
    }
    if (keepAllAssets) {
      webArgs.push('--keep-all-assets');
    }
    console.log('\n[1/4] 正在构建完全离线前端与内置 MOD 资源包 (JYX3_BASE_PATH=/)...');
    if (process.platform === 'win32') {
      runOrThrow('cmd.exe', ['/d', '/s', '/c', 'pnpm', ...webArgs], {
        cwd: jyx3Root,
        env: {
          ...process.env,
          JYX3_BASE_PATH: '/',
          JYX3_MODS: selectedMods.join(','),
          JYX3_SOURCE_NAME: sourceName,
          JYX3_KEEP_ALL_ASSETS: keepAllAssets ? '1' : '',
        },
      });
    } else {
      runOrThrow('pnpm', webArgs, {
        cwd: jyx3Root,
        env: {
          ...process.env,
          JYX3_BASE_PATH: '/',
          JYX3_MODS: selectedMods.join(','),
          JYX3_SOURCE_NAME: sourceName,
          JYX3_KEEP_ALL_ASSETS: keepAllAssets ? '1' : '',
        },
      });
    }
  } else {
    console.log('\n[1/4] 复用已有根目录 dist/ 资源包 (--skip-web)...');
  }

  const selection = steamWebFiles(distDir, selectedMods, { allowPrunedSources: keepAllAssets, allowPagesFiles: true, verifyHashes: true });
  if (!selection.files.includes('index.html') || fs.readFileSync(path.join(distDir, 'index.html'), 'utf8').includes('/jynew/assets/')) {
    throw new Error('dist/ 校验失败，请检查首页路径、内置 MOD 及资源清单');
  }

  // 2. Compile Tauri v2 release binary with `local-bundle` feature (reads sibling www/ natively)
  console.log('\n[2/4] 正在编译 Tauri v2 本地原生可执行程序 (release + local-bundle)...');
  const cargoBin = resolveCargoBin();
  const cargoDir = path.dirname(cargoBin);
  const envWithCargo: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: cargoDir && cargoDir !== '.' ? `${cargoDir}${path.delimiter}${process.env.PATH ?? ''}` : process.env.PATH,
    TAURI_CONFIG: JSON.stringify({
      build: {
        frontendDist: './local-shell-dist',
      },
    }),
  };
  runOrThrow(
    cargoBin,
    [
      'build',
      '--release',
      '--manifest-path',
      path.join(jyx3Root, 'src-tauri', 'Cargo.toml'),
      '--features',
      'local-bundle',
    ],
    { cwd: jyx3Root, env: envWithCargo }
  );

  const exeName = process.platform === 'win32' ? 'jyx3.exe' : 'jyx3';
  const builtExe = path.join(jyx3Root, 'src-tauri', 'target', 'release', exeName);
  if (!fs.existsSync(builtExe)) {
    throw new Error(`未找到编译产物: ${builtExe}`);
  }

  // 3. Assemble standalone portable package directory
  console.log('\n[3/4] 正在组装完全本地包与 Steamworks 运行环境...');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // Same file name as the 1.x (Unity) build: the Steam release replaces it in place, so the
  // launch option configured in Steamworks keeps working.
  const finalExeName = process.platform === 'win32' ? `${STEAM_EXE_BASENAME}.exe` : STEAM_EXE_BASENAME;
  fs.copyFileSync(builtExe, path.join(outDir, finalExeName));

  // Copy Steamworks redistributable DLL/SO (read-only extraction from ../jyx2)
  if (steamLib) {
    fs.copyFileSync(steamLib.src, path.join(outDir, steamLib.destName));
    console.log(`  ✓ 已打包 Steamworks 运行库: ${steamLib.destName}`);
  } else {
    console.warn('  ! 未找到 steam_api64.dll，将以离线目录 + 在线浏览模式运行');
  }

  // The game sets its AppID itself, so steam_appid.txt is only written on request.
  if (withAppIdFile) {
    fs.writeFileSync(path.join(outDir, 'steam_appid.txt'), `${appId}\n`, 'utf8');
    console.log(`  ✓ 已写入 steam_appid.txt (${appId})，仅供本地测试，请勿上传到 Steam`);
  }

  // WebView2 runtime bootstrapper, run once by Steam after install (see installscript.vdf).
  const webview2Src = path.join(jyx3Root, 'steam', 'redist', WEBVIEW2_BOOTSTRAPPER);
  if (process.platform === 'win32') {
    if (fs.existsSync(webview2Src)) {
      const redistDir = path.join(outDir, '_CommonRedist', 'WebView2');
      fs.mkdirSync(redistDir, { recursive: true });
      fs.copyFileSync(webview2Src, path.join(redistDir, WEBVIEW2_BOOTSTRAPPER));
      fs.writeFileSync(path.join(outDir, 'installscript.vdf'), buildInstallScriptVdf(appId), 'utf8');
      console.log('  ✓ 已附带 WebView2 运行库安装器与 installscript.vdf');
    } else {
      console.warn(
        `  ! 未找到 ${webview2Src}，本包不含 WebView2 安装器（没有 WebView2 的 Windows 10 将无法启动）`
      );
    }
  }

  // Copy complete offline frontend & all built-in MODs into www/
  const targetWwwDir = path.join(outDir, 'www');
  for (const rel of selection.files) {
    const dest = path.join(targetWwwDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(distDir, rel), dest);
  }
  steamWebFiles(targetWwwDir, selectedMods, { verifyHashes: true });
  console.log(`  ✓ 已复制完整离线前端与内置 MOD 资源 -> www/`);

  // Write Chinese usage README right inside the local bundle
  const localReadme = `《群侠传，启动！ 2.0》· 完全本地 PC 版（Steam 创意工坊集成版）
================================================================

1. 直接启动（单机 MOD 支持离线游玩）
   - 双击本目录中的 ${finalExeName} 即可启动。
   - 请保持 ${finalExeName}、${steamLib?.destName ?? 'steam_api64.dll'} 与 www/ 文件夹在同一目录下。
   - 本包已随包完整内置：
     ${selectedMods.map((k) => `· ${BUILTIN_MOD_DESCRIPTORS[k].name} (${BUILTIN_MOD_DESCRIPTORS[k].subtitle})`).join('\n     ')}

${selectedMods.includes('autochess') ? `   - 江湖棋局需要联网并登录 Steam。每名玩家需使用不同的账号。
     选择「江湖棋局·联机自走棋」→「进入游戏」→「联机大厅」，创建或加入房间。
     至少 2 人准备后开局。网页和 Steam 大厅相互独立。掉线后可在大厅选择「重回棋局」。

` : ''}2. 连接 Steam 创意工坊（AppID ${appId}）
   - 在本地启动并登录 Steam 客户端后，打开 ${finalExeName} 即可自动直连 Steam 创意工坊：
     · 首页默认将「内置作品 / 本地工程 / Steam 创意工坊」整合在同一网格视图中展示，也可点击顶部「创意工坊」或工具栏「创意工坊」页签单独浏览、排序与搜索。
     · 支持一键订阅并下载、查看实时下载进度、取消订阅，已安装的 2.0 工坊 MOD 可直接在首页点击「进入游戏」游玩或「克隆到本地修改」。
     · 即使未启动 Steam 客户端，仍可离线自动识别本地 Steam 库中的已下载工坊目录（steamapps/workshop/content/${appId}），也可在「制作工具 → 数据源管理」中自定义工坊目录。

3. 本地工程直接发布到 Steam 创意工坊（PC 本地版专属）
   - 在「侠启Studio → 文件 → 发布 / 更新到 Steam 创意工坊」或「工程设置 → 发布到 Steam 创意工坊」中，可将你的本地 MOD 工程一键打包上传到 Steam 创意工坊（支持新建作品与更新已有作品，自动记住 PublishedFileID）。
   - 也可以在首页打开任意本地工程的「详情」点击「发布到 Steam 工坊」。
   - 第一次做 MOD？在游戏首页底部点「MOD 开发者手册」即可阅读，或在侠启Studio 菜单「帮助 → MOD 开发者手册」中打开；本目录下的「MOD开发者手册.md」是同一份文档。

4. 存档与本地工程目录
   - 存档保存在 %USERPROFILE%\\AppData\\LocalLow\\jynew\\v2.0\\saves\\（与初代存档同在 jynew 目录下，由 Steam 云存档同步）；本地工程保存在 %APPDATA%\\org.jynew.jyx3\\。升级或移动本地包不会丢失存档。
`;
  fs.writeFileSync(path.join(outDir, 'README-LOCAL.txt'), localReadme, 'utf8');

  // Ship the MOD developer handbook next to the game (also readable in-app: Help → MOD 开发者手册)
  fs.copyFileSync(
    path.join(jyx3Root, 'handbook', 'mod-developer-handbook.zh-CN.md'),
    path.join(outDir, 'MOD开发者手册.md')
  );
  console.log('  ✓ 已附带 MOD开发者手册.md');

  // steamcmd build scripts, written next to the package (never inside it).
  // Each upload goes live on the v2.0 beta branch at once. The default branch (the 1.x
  // build players get) is never set from here: Steam requires doing that in Steamworks.
  const setLiveBranch = (parseFlag(args, '--set-live') ?? DEFAULT_STEAM_LIVE_BRANCH).trim();
  if (setLiveBranch.toLowerCase() === 'default' || !/^[A-Za-z0-9._-]*$/.test(setLiveBranch)) {
    throw new Error(`无效的 SetLive 分支: ${setLiveBranch}（不能是 default）`);
  }
  const depotIdRaw = parseFlag(args, '--depot-id') ?? String(DEFAULT_STEAM_DEPOT_ID);
  const depotId = Number.parseInt(depotIdRaw, 10);
  if (!Number.isInteger(depotId) || depotId <= 0) {
    throw new Error(`无效的 Steam DepotID: ${depotIdRaw}`);
  }
  const steamBuildDir = `${outDir}-steamcmd`;
  fs.rmSync(steamBuildDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(steamBuildDir, 'output'), { recursive: true });
  const hasInstallScript = fs.existsSync(path.join(outDir, 'installscript.vdf'));
  fs.writeFileSync(
    path.join(steamBuildDir, `app_build_${appId}.vdf`),
    buildAppBuildVdf(appId, depotId, outDir, pkgVersion, setLiveBranch),
    'utf8'
  );
  fs.writeFileSync(
    path.join(steamBuildDir, `depot_build_${depotId}.vdf`),
    buildDepotBuildVdf(depotId, withAppIdFile, hasInstallScript),
    'utf8'
  );
  console.log(`  ✓ 已生成 steamcmd 上传脚本 -> ${steamBuildDir}（DepotID ${depotId}，上传后自动设为 ${setLiveBranch || '（不设分支）'} 分支）`);

  const stats = measureDir(outDir);
  console.log(
    `\n[4/4] 完全本地包构建完成！共 ${stats.files} 个文件，总大小 ${(stats.totalBytes / (1024 * 1024)).toFixed(2)} MB`
  );
  console.log(`      启动文件: ${path.join(outDir, finalExeName)}`);

  if (makeZip) {
    const zipPath = `${outDir}.zip`;
    fs.rmSync(zipPath, { force: true });
    console.log(`\n[Zip] 正在压缩归档 -> ${zipPath} ...`);
    if (process.platform === 'win32') {
      // Windows PowerShell may inherit a PowerShell 7 module path that breaks
      // Compress-Archive. Use the built-in .NET writer and keep paths out of the script.
      const command = [
        "$ErrorActionPreference = 'Stop'",
        'Add-Type -AssemblyName System.IO.Compression.FileSystem',
        "[System.AppContext]::SetSwitch('Switch.System.IO.Compression.ZipFile.UseBackslash', $false)",
        '[System.IO.Compression.ZipFile]::CreateFromDirectory($env:JYX3_ARCHIVE_SOURCE, ' +
          '$env:JYX3_ARCHIVE_DESTINATION, [System.IO.Compression.CompressionLevel]::Optimal, ' +
          '$false, [System.Text.Encoding]::UTF8)',
      ].join('; ');
      runOrThrow('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
        env: { ...process.env, JYX3_ARCHIVE_SOURCE: outDir, JYX3_ARCHIVE_DESTINATION: zipPath },
      });
    } else {
      runOrThrow('zip', ['-r', zipPath, '.'], { cwd: outDir });
    }
    const zipSizeMb = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
    console.log(`      ZIP 归档完成: ${zipPath} (${zipSizeMb} MB)`);
  }
}

main().catch((err) => {
  console.error('[JYX3 Local Steam Bundle] 失败:', err instanceof Error ? err.message : err);
  process.exit(1);
});
