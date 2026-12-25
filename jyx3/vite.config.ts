import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import {
  ALL_BUILTIN_MOD_KEYS,
  DEFAULT_BUILD_MOD_KEYS,
  parseSelectedModKeys,
  type BuiltinModKey,
} from './src/core/store/builtinModsMeta';
import {
  buildModCatalog,
  detectAvailableBuiltinKeys,
  pruneDistForSelectedMods,
  writeModAssetManifests,
} from './scripts/modBundleUtils';
import { createLocalWorkspaceMiddleware } from './scripts/localWorkspaceServer';
import { prepareBuiltinProjects } from './scripts/builtinModProjects';
import { prepareWorldTerrains } from './scripts/worldTerrain';
import { transformHtmlForResilientBoot } from './scripts/resilientBootHtml';
import { normalizeBasePath } from './src/platform/basePath';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const DIST_DIR = path.resolve(__dirname, 'dist');

function prefixRootUrl(url: string | undefined, basePath: string): string | undefined {
  if (!url || basePath === '/') return url;
  if (url.startsWith(basePath)) return url;
  if (url.startsWith('/')) return `${basePath}${url.slice(1)}`;
  return url;
}

function resolveSelectedModsForCommand(command: 'serve' | 'build'): BuiltinModKey[] {
  const envRaw = process.env.JYX3_MODS;
  if (envRaw && envRaw.trim()) {
    return parseSelectedModKeys(envRaw, DEFAULT_BUILD_MOD_KEYS);
  }
  if (command === 'build') {
    return [...DEFAULT_BUILD_MOD_KEYS];
  }
  const available = detectAvailableBuiltinKeys(PUBLIC_DIR);
  return available.length > 0 ? available : [...DEFAULT_BUILD_MOD_KEYS];
}

function resolveBuildGitCommit(cwd: string): string | undefined {
  try {
    const out = execSync('git rev-parse --short HEAD', {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out || undefined;
  } catch {
    return undefined;
  }
}

function jyx3ModCatalogPlugin(appBasePath: string): Plugin {
  let activeCommand: 'serve' | 'build' = 'serve';
  let selectedMods: BuiltinModKey[] = [...DEFAULT_BUILD_MOD_KEYS];
  let sourceName = process.env.JYX3_SOURCE_NAME?.trim() || '官方内置数据源';

  return {
    name: 'jyx3-mod-catalog',
    config(_, env) {
      activeCommand = env.command;
      prepareBuiltinProjects(PUBLIC_DIR, env.command === 'serve' && !process.env.JYX3_MODS?.trim()
        ? ALL_BUILTIN_MOD_KEYS
        : resolveSelectedModsForCommand(env.command));
      selectedMods = resolveSelectedModsForCommand(env.command);
      sourceName =
        process.env.JYX3_SOURCE_NAME?.trim() ||
        (env.command === 'build' ? '打包内置数据源' : '官方内置数据源');
      const gitCommit = resolveBuildGitCommit(__dirname);
      const builtAt = new Date().toISOString().slice(0, 10);
      const keepAllAssets =
        process.env.JYX3_KEEP_ALL_ASSETS === '1' ||
        process.env.JYX3_KEEP_ALL_ASSETS === 'true';
      return {
        define: {
          __JYX3_BUILD_CONFIG__: JSON.stringify({
            bundledMods: selectedMods,
            worldTerrains: prepareWorldTerrains(
              PUBLIC_DIR,
              keepAllAssets ? ALL_BUILTIN_MOD_KEYS : selectedMods
            ),
            defaultSourceUrl: `${appBasePath}mods/catalog.json`,
            sourceName,
            mode: env.command,
            gitCommit,
            builtAt,
          }),
        },
      };
    },
    configureServer(server) {
      const workspaceMiddleware = createLocalWorkspaceMiddleware(__dirname);
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        if (cleanUrl.startsWith('/__jyx3_fs__')) {
          void workspaceMiddleware(req, res, next);
          return;
        }
        if (cleanUrl === '/mods/catalog.json') {
          const catalog = buildModCatalog({
            publicDir: PUBLIC_DIR,
            selectedKeys: resolveSelectedModsForCommand('serve'),
            sourceName,
          });
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(catalog, null, 2));
          return;
        }
        if (process.env.JYX3_MODS && cleanUrl.startsWith('/mods/') && cleanUrl.endsWith('.json')) {
          const fileName = path.basename(cleanUrl);
          const allowed = new Set(
            resolveSelectedModsForCommand('serve').map((k) => `${k}.json`)
          );
          if (!allowed.has(fileName)) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: `MOD ${fileName} not enabled in JYX3_MODS` }));
            return;
          }
        }
        next();
      });
    },
    generateBundle(_, bundle) {
      if (activeCommand !== 'build' || appBasePath === '/') return;
      for (const item of Object.values(bundle)) {
        if (item.type === 'asset' && item.fileName.endsWith('.css') && typeof item.source === 'string') {
          item.source = item.source
            .replace(/url\('\/assets\//g, `url('${appBasePath}assets/`)
            .replace(/url\("\/assets\//g, `url("${appBasePath}assets/`)
            .replace(/url\(\/assets\//g, `url(${appBasePath}assets/`);
        }
      }
    },
    closeBundle() {
      if (activeCommand !== 'build') return;
      fs.mkdirSync(path.join(DIST_DIR, 'mods'), { recursive: true });
      const catalog = buildModCatalog({
        publicDir: PUBLIC_DIR,
        selectedKeys: selectedMods,
        sourceName,
      });
      if (appBasePath !== '/') {
        catalog.mods = catalog.mods.map((m) => ({
          ...m,
          packageUrl: prefixRootUrl(m.packageUrl, appBasePath),
          coverUrl: prefixRootUrl(m.coverUrl, appBasePath),
          logoUrl: prefixRootUrl(m.logoUrl, appBasePath),
        }));
      }
      fs.writeFileSync(
        path.join(DIST_DIR, 'mods', 'catalog.json'),
        JSON.stringify(catalog, null, 2),
        'utf-8'
      );
      fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '', 'utf-8');
      const distIndex = path.join(DIST_DIR, 'index.html');
      if (fs.existsSync(distIndex)) {
        fs.copyFileSync(distIndex, path.join(DIST_DIR, '404.html'));
      }
      const keepAllAssets =
        process.env.JYX3_KEEP_ALL_ASSETS === '1' ||
        process.env.JYX3_KEEP_ALL_ASSETS === 'true';
      const pruneStats = pruneDistForSelectedMods(DIST_DIR, selectedMods, { keepAllAssets });
      // Rewritten by build-web.ts after compression; this covers a plain `vite build`.
      writeModAssetManifests(DIST_DIR, pruneStats.keptMods);
      console.log(
        `[JYX3 Bundle] 内置数据源写入 dist/mods/catalog.json (${catalog.mods.length} MODs: ${pruneStats.keptMods.join(', ')})；base="${appBasePath}"；裁剪未选资源 ${pruneStats.removedFiles} 文件 / ${pruneStats.removedDirs} 目录。`
      );
    },
  };
}

// Git Bash (MSYS) rewrites env values that look like POSIX paths: `JYX3_BASE_PATH=/jynew/` reaches Node as
// `C:/Program Files/Git/jynew/`, and every asset URL 404s (black screen). A URL base never has a drive or `\`.
if (/^[A-Za-z]:|\\/.test(process.env.JYX3_BASE_PATH ?? '')) {
  throw new Error(
    `JYX3_BASE_PATH looks like a Windows path (${process.env.JYX3_BASE_PATH}). ` +
      'Git Bash converted it; set MSYS_NO_PATHCONV=1 or build from PowerShell / pnpm scripts.'
  );
}
const appBasePath = normalizeBasePath(process.env.JYX3_BASE_PATH);

function jyx3ResilientHtmlBootPlugin(): Plugin {
  return {
    name: 'jyx3-resilient-html-boot',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return transformHtmlForResilientBoot(html).html;
      },
    },
  };
}

export default defineConfig({
  base: appBasePath,
  plugins: [react(), tailwindcss(), jyx3ModCatalogPlugin(appBasePath), jyx3ResilientHtmlBootPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|scheduler|zustand)[\\/]/.test(id)) return 'vendor-react';
          if (/[\\/]three[\\/]/.test(id)) return 'vendor-three';
          if (/[\\/](sucrase|wasmoon)[\\/]/.test(id)) return 'vendor-scripting';
          if (/[\\/](lucide-react|zod)[\\/]/.test(id)) return 'vendor-ui';
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  optimizeDeps: {
    entries: ['index.html'],
    include: ['sucrase'],
  },
  clearScreen: false,
  server: {
    host: process.env.JYX3_DEV_HOST || '127.0.0.1',
    port: 1420,
    strictPort: false,
    watch: {
      ignored: [
        '**/release/**',
        '**/dist/**',
        '**/dist-ssr/**',
        '**/src-tauri/target/**',
        '**/src-tauri/gen/**',
        '**/src-tauri/local-shell-dist/**',
        '**/public/assets/**',
        '**/public/mods/**',
        '**/local-mods/**',
        // Tooling caches (e.g. the native QA WebView profile) hold locked files that crash the watcher (EBUSY).
        '**/.cache/**',
      ],
      usePolling: false,
      interval: 1500,
      binaryInterval: 5000,
      awaitWriteFinish: {
        stabilityThreshold: 500,
        pollInterval: 250,
      },
    },
  },
  preview: {
    host: process.env.JYX3_DEV_HOST || '127.0.0.1',
    port: 1420,
  },
});
