import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import {
  DEFAULT_BUILD_MOD_KEYS,
  parseSelectedModKeys,
  type BuiltinModKey,
} from './src/core/store/builtinModsMeta';
import {
  buildModCatalog,
  detectAvailableBuiltinKeys,
  pruneDistForSelectedMods,
} from './scripts/modBundleUtils';
import { createLocalWorkspaceMiddleware } from './scripts/localWorkspaceServer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const DIST_DIR = path.resolve(__dirname, 'dist');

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

function jyx3ModCatalogPlugin(): Plugin {
  let activeCommand: 'serve' | 'build' = 'serve';
  let selectedMods: BuiltinModKey[] = [...DEFAULT_BUILD_MOD_KEYS];
  let sourceName = process.env.JYX3_SOURCE_NAME?.trim() || 'JYX3 官方内置数据源';

  return {
    name: 'jyx3-mod-catalog',
    config(_, env) {
      activeCommand = env.command;
      selectedMods = resolveSelectedModsForCommand(env.command);
      sourceName =
        process.env.JYX3_SOURCE_NAME?.trim() ||
        (env.command === 'build' ? 'JYX3 打包内置数据源' : 'JYX3 官方内置数据源');
      return {
        define: {
          __JYX3_BUILD_CONFIG__: JSON.stringify({
            bundledMods: selectedMods,
            defaultSourceUrl: '/mods/catalog.json',
            sourceName,
            mode: env.command,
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
    closeBundle() {
      if (activeCommand !== 'build') return;
      fs.mkdirSync(path.join(DIST_DIR, 'mods'), { recursive: true });
      const catalog = buildModCatalog({
        publicDir: PUBLIC_DIR,
        selectedKeys: selectedMods,
        sourceName,
      });
      fs.writeFileSync(
        path.join(DIST_DIR, 'mods', 'catalog.json'),
        JSON.stringify(catalog, null, 2),
        'utf-8'
      );
      const pruneStats = pruneDistForSelectedMods(DIST_DIR, selectedMods);
      console.log(
        `[JYX3 Bundle] 内置数据源写入 dist/mods/catalog.json (${catalog.mods.length} MODs: ${pruneStats.keptMods.join(', ')})；裁剪未选资源 ${pruneStats.removedFiles} 文件 / ${pruneStats.removedDirs} 目录。`
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), jyx3ModCatalogPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  optimizeDeps: {
    include: ['wasmoon'],
  },
  clearScreen: false,
  server: {
    host: true,
    port: 1420,
    strictPort: false,
  },
  preview: {
    host: true,
    port: 1420,
  },
});
