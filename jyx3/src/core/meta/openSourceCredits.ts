import { t } from '../i18n';

export type OpenSourceCreditCategory = 'runtime' | 'editor' | 'toolchain';

export interface OpenSourceCreditEntry {
  /** Human-readable display name shown in About dialogs and README. */
  name: string;
  /** Exact npm / Cargo package names covered by this entry (checked by automated tests). */
  packages: readonly string[];
  /** SPDX license identifier. */
  license: string;
  /** Official project homepage or repository URL. */
  url: string;
  /** Category for grouped presentation in About dialogs and README. */
  category: OpenSourceCreditCategory;
  /** Concise Chinese explanation of how JYX3 uses this open-source component. */
  purpose: string;
}

/**
 * Single source of truth for all third-party open-source components referenced by JYX3.
 *
 * Project Rule (`AGENTS.md`): whenever a dependency is added to `jyx3/package.json` or
 * `jyx3/src-tauri/Cargo.toml`, update this registry AND both `README.md` & `jyx3/README.md`.
 * Enforced automatically by `src/core/__tests__/openSourceCredits.test.ts`.
 */
export const OPEN_SOURCE_CREDITS: readonly OpenSourceCreditEntry[] = [
  // ---- Runtime & Core Engine ----
  {
    name: 'Three.js',
    packages: ['three'],
    license: 'MIT',
    url: 'https://threejs.org/',
    category: 'runtime',
    purpose: '3D 场景渲染、着色器材质、骨骼动画、粒子特效、战棋舞台与场景 Gizmo 引擎',
  },
  {
    name: 'React',
    packages: ['react', 'react-dom', 'scheduler'],
    license: 'MIT',
    url: 'https://react.dev/',
    category: 'runtime',
    purpose: '游戏实机 UI、MOD 应用商城与停靠式创作工坊前端界面框架',
  },
  {
    name: 'Zustand',
    packages: ['zustand'],
    license: 'MIT',
    url: 'https://github.com/pmndrs/zustand',
    category: 'runtime',
    purpose: '游戏运行时、编辑器撤销重做、停靠布局与 MOD 商城状态管理',
  },
  {
    name: 'Zod',
    packages: ['zod'],
    license: 'MIT',
    url: 'https://zod.dev/',
    category: 'runtime',
    purpose: 'MOD 数据结构 Schema 定义、跨表校验与 JSON Schema 导出',
  },
  {
    name: 'Sucrase',
    packages: ['sucrase'],
    license: 'MIT',
    url: 'https://github.com/alangpierce/sucrase',
    category: 'runtime',
    purpose: '浏览器端轻量化 TypeScript MOD 脚本即时转译与执行运行时',
  },
  {
    name: 'Lucide Icons',
    packages: ['lucide-react'],
    license: 'ISC',
    url: 'https://lucide.dev/',
    category: 'runtime',
    purpose: '编辑器工具栏、菜单栏、数据配置与界面矢量图标库',
  },
  {
    name: 'Tauri v2 & Serde',
    packages: ['@tauri-apps/api', 'tauri', 'tauri-plugin-opener', 'serde', 'serde_json'],
    license: 'Apache-2.0 OR MIT',
    url: 'https://v2.tauri.app/',
    category: 'runtime',
    purpose: 'Windows / macOS / Linux / Android / iOS 原生轻端壳与本地工程 IPC',
  },
  {
    name: 'reqwest',
    packages: ['reqwest'],
    license: 'Apache-2.0 OR MIT',
    url: 'https://github.com/seanmonstar/reqwest',
    category: 'runtime',
    purpose: 'PC 本地端 Steam 创意工坊元数据查询与目录同步 HTTPS 客户端',
  },
  {
    name: 'zip (zip-rs)',
    packages: ['zip'],
    license: 'MIT',
    url: 'https://github.com/zip-rs/zip2',
    category: 'runtime',
    purpose: 'PC 本地端流式解压导入 .zip 格式 MOD 压缩包',
  },
  {
    name: 'sevenz-rust',
    packages: ['sevenz-rust'],
    license: 'Apache-2.0',
    url: 'https://github.com/dyz1990/sevenz-rust',
    category: 'runtime',
    purpose: 'PC 本地端流式解压导入 .7z 格式 MOD 压缩包',
  },

  // ---- Editor Specialized Engines ----
  {
    name: 'AG Grid Community',
    packages: ['ag-grid-community', 'ag-grid-react'],
    license: 'MIT',
    url: 'https://www.ag-grid.com/',
    category: 'editor',
    purpose: '游戏逻辑配置中心开源可编辑电子表格引擎（列筛选、排序、虚拟滚动、表格直编）',
  },
  {
    name: 'Monaco Editor',
    packages: ['monaco-editor'],
    license: 'MIT',
    url: 'https://github.com/microsoft/monaco-editor',
    category: 'editor',
    purpose: '内置 VS Code 同款 TypeScript 脚本 IDE、语法高亮与 SDK 智能补全',
  },

  // ---- Build, Testing & Offline Asset Toolchain ----
  {
    name: 'TypeScript',
    packages: ['typescript'],
    license: 'Apache-2.0',
    url: 'https://www.typescriptlang.org/',
    category: 'toolchain',
    purpose: '全工程静态类型检查、SDK 类型定义生成与 MOD 脚本严格编译校验',
  },
  {
    name: 'Vite',
    packages: ['vite', '@vitejs/plugin-react'],
    license: 'MIT',
    url: 'https://vite.dev/',
    category: 'toolchain',
    purpose: '本地开发服务器、HMR 热更新、本地工程中间件与生产分包构建',
  },
  {
    name: 'Tailwind CSS',
    packages: ['tailwindcss', '@tailwindcss/vite'],
    license: 'MIT',
    url: 'https://tailwindcss.com/',
    category: 'toolchain',
    purpose: '编辑器与界面原子化 CSS 样式系统',
  },
  {
    name: 'Vitest',
    packages: ['vitest'],
    license: 'MIT',
    url: 'https://vitest.dev/',
    category: 'toolchain',
    purpose: '无头核心领域逻辑与 3D 引擎自动化单元测试框架',
  },
  {
    name: 'tsx',
    packages: ['tsx'],
    license: 'MIT',
    url: 'https://tsx.hirok.io/',
    category: 'toolchain',
    purpose: '离线 CLI 工具、MOD 校验与资产提取管线 TypeScript 执行器',
  },
  {
    name: 'Wasmoon',
    packages: ['wasmoon'],
    license: 'MIT',
    url: 'https://github.com/ceifa/wasmoon',
    category: 'toolchain',
    purpose: 'Lua 5.4 WASM 虚拟机（旧版 JYX2 Lua 剧情离线迁移与兼容对照）',
  },
  {
    name: 'meshoptimizer',
    packages: ['meshoptimizer'],
    license: 'MIT',
    url: 'https://github.com/zeux/meshoptimizer',
    category: 'toolchain',
    purpose: '离线 Web 发布 Plan-A 3D GLB 模型网格压缩优化',
  },
  {
    name: 'sharp',
    packages: ['sharp'],
    license: 'Apache-2.0',
    url: 'https://sharp.pixelplumbing.com/',
    category: 'toolchain',
    purpose: '离线纹理、立绘与封面图片 WebP 压缩转换',
  },
  {
    name: 'ffmpeg-static',
    packages: ['ffmpeg-static'],
    license: 'GPL-3.0-or-later',
    url: 'https://github.com/eugeneware/ffmpeg-static',
    category: 'toolchain',
    purpose: '离线构建期 BGM/SFX 音频转码（仅开发构建脚本使用，不打入运行时产物）',
  },
] as const;

export const RUNTIME_AND_EDITOR_CREDITS = OPEN_SOURCE_CREDITS.filter(
  (c) => c.category === 'runtime' || c.category === 'editor'
);

export const TOOLCHAIN_CREDITS = OPEN_SOURCE_CREDITS.filter(
  (c) => c.category === 'toolchain'
);

export function getLocalizedCreditPurpose(entry: OpenSourceCreditEntry): string {
  return t(entry.purpose);
}
