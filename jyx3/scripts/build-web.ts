import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  ALL_BUILTIN_MOD_KEYS,
  BUILTIN_MOD_DESCRIPTORS,
  DEFAULT_BUILD_MOD_KEYS,
  parseSelectedModKeys,
  type BuiltinModKey,
} from '../src/core/store/builtinModsMeta';
import { prepareBuiltinProjects } from './builtinModProjects';
import { deferShadowingSlotEvents } from './jyx2ImportFixups';
import { detectAvailableBuiltinKeys, writeModAssetManifests } from './modBundleUtils';
import { normalizeBasePath } from '../src/platform/basePath';
import { assertReleaseMods } from './releaseMods';
import { optimizeWebDist } from './optimize-web-dist';

function parseCliFlag(args: string[], prefix: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === prefix && i + 1 < args.length) return args[i + 1];
    if (arg.startsWith(`${prefix}=`)) return arg.slice(prefix.length + 1);
  }
  return undefined;
}

async function promptModsInteractively(
  available: BuiltinModKey[]
): Promise<BuiltinModKey[]> {
  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n=== JYX3 Web 打包 · 选择内置数据源包含的 MOD ===');
    ALL_BUILTIN_MOD_KEYS.forEach((key, idx) => {
      const desc = BUILTIN_MOD_DESCRIPTORS[key];
      const ready = available.includes(key) ? '✓ 就绪' : '✗ 缺少 public/mods/*.json';
      const defTag = DEFAULT_BUILD_MOD_KEYS.includes(key) ? ' [默认]' : '';
      console.log(`  [${idx + 1}] ${key.padEnd(10)} | ${desc.name}${defTag} (${ready})`);
    });
    const ans = await rl.question(
      `\n请输入编号或标识（逗号分隔，直接回车使用默认 ${DEFAULT_BUILD_MOD_KEYS.join(',')}）: `
    );
    const trimmed = ans.trim();
    if (!trimmed) return [...DEFAULT_BUILD_MOD_KEYS];

    const mappedTokens = trimmed
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => {
        const num = Number(t);
        if (Number.isInteger(num) && num >= 1 && num <= ALL_BUILTIN_MOD_KEYS.length) {
          return ALL_BUILTIN_MOD_KEYS[num - 1];
        }
        return t;
      });
    return parseSelectedModKeys(mappedTokens.join(','), DEFAULT_BUILD_MOD_KEYS);
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const publicDir = path.resolve(process.cwd(), 'public');
  const interactive = args.includes('--interactive') || args.includes('-i');
  const modsArg = parseCliFlag(args, '--mods');
  const requested = args.includes('--list') || interactive
    ? ALL_BUILTIN_MOD_KEYS
    : parseSelectedModKeys(modsArg ?? process.env.JYX3_MODS);
  prepareBuiltinProjects(publicDir, requested);
  const available = detectAvailableBuiltinKeys(publicDir);

  if (args.includes('--list')) {
    console.log('Available JYX3 built-in MOD keys:');
    for (const key of ALL_BUILTIN_MOD_KEYS) {
      const desc = BUILTIN_MOD_DESCRIPTORS[key];
      const status = available.includes(key) ? 'ready' : 'missing_json';
      console.log(`- ${key} (${desc.name}) [${status}] : ${desc.subtitle}`);
    }
    return;
  }

  const selected = interactive ? await promptModsInteractively(available) : requested;

  for (const key of selected) {
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    if (desc.jsonFile) {
      const target = path.join(publicDir, 'mods', desc.jsonFile);
      if (!fs.existsSync(target)) {
        throw new Error(
          `缺少打包所需 MOD 文件: ${target}。请先运行 "pnpm run import:jyx2" 导入。`
        );
      }
      if (key === 'sample') {
        try {
          const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
          const deferred = deferShadowingSlotEvents(
            parsed.scenes ?? [],
            parsed.luaScripts ?? {},
            parsed.scripts ?? {}
          );
          if (deferred > 0) {
            fs.writeFileSync(target, JSON.stringify(parsed));
            console.log(`[JYX3 Build] 已自动修正 ${desc.jsonFile} 重叠槽位事件 ${deferred} 处`);
          }
        } catch {
          // Schema validation / assertReleaseMods will catch malformed packages.
        }
      }
    }
  }

  const sourceName =
    parseCliFlag(args, '--source-name') ??
    process.env.JYX3_SOURCE_NAME ??
    `官方内置数据源 (${selected.map((k) => BUILTIN_MOD_DESCRIPTORS[k].name).join(' + ')})`;

  const keepAllAssets =
    args.includes('--keep-all-assets') ||
    process.env.JYX3_KEEP_ALL_ASSETS === '1' ||
    process.env.JYX3_KEEP_ALL_ASSETS === 'true';

  console.log(`[JYX3 Build] 选定内置 MOD: ${selected.join(', ')}`);
  console.log(`[JYX3 Build] 数据源名称: ${sourceName}`);
  if (keepAllAssets) {
    console.log('[JYX3 Build] 保留全量资产: 是 (--keep-all-assets)');
  }

  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const result = spawnSync(pnpmCmd, ['exec', 'vite', 'build'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      JYX3_MODS: selected.join(','),
      JYX3_SOURCE_NAME: sourceName,
      JYX3_KEEP_ALL_ASSETS: keepAllAssets ? '1' : '',
    },
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }

  const shouldOptimize =
    !args.includes('--no-optimize') &&
    process.env.JYX3_OPTIMIZE !== '0' &&
    process.env.JYX3_OPTIMIZE !== 'false';

  if (shouldOptimize) {
    await optimizeWebDist(path.resolve(process.cwd(), 'dist'));
  } else {
    console.log('[JYX3 Build] 已跳过 Web 包体压缩 (--no-optimize / JYX3_OPTIMIZE=0)。');
  }

  // Full-download manifests must describe the final files (compression renames and rewrites them).
  const dist = path.resolve(process.cwd(), 'dist');
  const manifestRes = writeModAssetManifests(dist, selected);
  assertReleaseMods(dist, selected, normalizeBasePath(process.env.JYX3_BASE_PATH));
  console.log(
    `[JYX3 Build] MOD 资源清单: ${manifestRes.manifests.join(', ')} (${manifestRes.files} 个文件, ${(manifestRes.totalBytes / 1048576).toFixed(1)} MB)`
  );
}

main().catch((err) => {
  console.error('[JYX3 Build] 失败:', err instanceof Error ? err.message : err);
  process.exit(1);
});
