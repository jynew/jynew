/**
 * Unity-inspired Dockable Layout Presets for the JYX3 3D Scene Editor.
 * Pure TypeScript (zero React/DOM dependencies).
 */
import { createSplitNode, createTabsNode, type DockNode } from './dockLayout';

export type ScenePanelId =
  | 'hierarchy'
  | 'viewport'
  | 'assets'
  | 'console'
  | 'inspector'
  | 'terrain';

export const SCENE_PANEL_IDS: ScenePanelId[] = [
  'hierarchy',
  'viewport',
  'assets',
  'console',
  'inspector',
  'terrain',
];

export type SceneLayoutPresetId =
  | 'unity_default'
  | 'unity_tabbed'
  | 'two_by_three'
  | 'level_design'
  | 'wide_viewport';

export interface SceneLayoutPreset {
  id: SceneLayoutPresetId;
  label: string;
  description: string;
  build: () => DockNode;
}

/**
 * Default JYX3 Unity Development Layout:
 * - Left: Hierarchy
 * - Center Top: 3D Scene Viewport
 * - Center Bottom: Assets (left) + Console (right) side-by-side
 * - Right: Inspector + Terrain (地编) tabs
 */
export function buildUnityDefaultLayout(): DockNode {
  return createSplitNode(
    'scene_unity_root',
    'horizontal',
    [
      createTabsNode('scene_hierarchy_pane', ['hierarchy'], 'hierarchy'),
      createSplitNode(
        'scene_center_col',
        'vertical',
        [
          createTabsNode('scene_viewport_pane', ['viewport'], 'viewport'),
          createSplitNode(
            'scene_bottom_split',
            'horizontal',
            [
              createTabsNode('scene_assets_pane', ['assets'], 'assets'),
              createTabsNode('scene_console_pane', ['console'], 'console'),
            ],
            [0.5, 0.5]
          ),
        ],
        [0.66, 0.34]
      ),
      createTabsNode('scene_right_pane', ['inspector', 'terrain'], 'inspector'),
    ],
    [0.18, 0.59, 0.23]
  );
}

/**
 * Classic Unity Tabbed Bottom Layout (for smaller screens):
 * - Left: Hierarchy
 * - Center Top: 3D Scene Viewport
 * - Center Bottom: Assets + Console merged as tabs
 * - Right: Inspector + Terrain tabs
 */
export function buildUnityTabbedLayout(): DockNode {
  return createSplitNode(
    'scene_tabbed_root',
    'horizontal',
    [
      createTabsNode('scene_tabbed_hierarchy', ['hierarchy'], 'hierarchy'),
      createSplitNode(
        'scene_tabbed_center',
        'vertical',
        [
          createTabsNode('scene_tabbed_viewport', ['viewport'], 'viewport'),
          createTabsNode('scene_tabbed_bottom', ['assets', 'console'], 'assets'),
        ],
        [0.67, 0.33]
      ),
      createTabsNode('scene_tabbed_right', ['inspector', 'terrain'], 'inspector'),
    ],
    [0.2, 0.56, 0.24]
  );
}

/**
 * Unity "2 by 3" expanded layout:
 * - Left: 3D Scene Viewport (top) + Console (bottom)
 * - Middle: Hierarchy (top) + Assets (bottom)
 * - Right: Inspector (top) + Terrain (bottom)
 * All 6 panels visible simultaneously!
 */
export function buildTwoByThreeLayout(): DockNode {
  return createSplitNode(
    'scene_2x3_root',
    'horizontal',
    [
      createSplitNode(
        'scene_2x3_left',
        'vertical',
        [
          createTabsNode('scene_2x3_viewport', ['viewport'], 'viewport'),
          createTabsNode('scene_2x3_console', ['console'], 'console'),
        ],
        [0.74, 0.26]
      ),
      createSplitNode(
        'scene_2x3_mid',
        'vertical',
        [
          createTabsNode('scene_2x3_hierarchy', ['hierarchy'], 'hierarchy'),
          createTabsNode('scene_2x3_assets', ['assets'], 'assets'),
        ],
        [0.5, 0.5]
      ),
      createSplitNode(
        'scene_2x3_right',
        'vertical',
        [
          createTabsNode('scene_2x3_inspector', ['inspector'], 'inspector'),
          createTabsNode('scene_2x3_terrain', ['terrain'], 'terrain'),
        ],
        [0.56, 0.44]
      ),
    ],
    [0.54, 0.23, 0.23]
  );
}

/**
 * Level Design focused layout:
 * - Left: Hierarchy (top) + Terrain/地编 (bottom)
 * - Center: Viewport (top) + Assets/Console (bottom)
 * - Right: Inspector
 */
export function buildLevelDesignLayout(): DockNode {
  return createSplitNode(
    'scene_level_root',
    'horizontal',
    [
      createSplitNode(
        'scene_level_left',
        'vertical',
        [
          createTabsNode('scene_level_hierarchy', ['hierarchy'], 'hierarchy'),
          createTabsNode('scene_level_terrain', ['terrain'], 'terrain'),
        ],
        [0.48, 0.52]
      ),
      createSplitNode(
        'scene_level_center',
        'vertical',
        [
          createTabsNode('scene_level_viewport', ['viewport'], 'viewport'),
          createSplitNode(
            'scene_level_bottom',
            'horizontal',
            [
              createTabsNode('scene_level_assets', ['assets'], 'assets'),
              createTabsNode('scene_level_console', ['console'], 'console'),
            ],
            [0.5, 0.5]
          ),
        ],
        [0.68, 0.32]
      ),
      createTabsNode('scene_level_inspector', ['inspector'], 'inspector'),
    ],
    [0.2, 0.57, 0.23]
  );
}

/**
 * Wide Viewport layout:
 * - Left+Center Top: Wide 3D Scene Viewport
 * - Left+Center Bottom: Hierarchy | Assets | Console side-by-side
 * - Right: Inspector + Terrain tabs
 */
export function buildWideViewportLayout(): DockNode {
  return createSplitNode(
    'scene_wide_root',
    'horizontal',
    [
      createSplitNode(
        'scene_wide_main',
        'vertical',
        [
          createTabsNode('scene_wide_viewport', ['viewport'], 'viewport'),
          createSplitNode(
            'scene_wide_bottom',
            'horizontal',
            [
              createTabsNode('scene_wide_hierarchy', ['hierarchy'], 'hierarchy'),
              createTabsNode('scene_wide_assets', ['assets'], 'assets'),
              createTabsNode('scene_wide_console', ['console'], 'console'),
            ],
            [0.26, 0.46, 0.28]
          ),
        ],
        [0.66, 0.34]
      ),
      createTabsNode('scene_wide_right', ['inspector', 'terrain'], 'inspector'),
    ],
    [0.76, 0.24]
  );
}

export const SCENE_LAYOUT_PRESETS: SceneLayoutPreset[] = [
  {
    id: 'unity_default',
    label: '开发默认',
    description: '左侧层级、中央视口 + 底部资产/日志并排、右侧属性/地编',
    build: buildUnityDefaultLayout,
  },
  {
    id: 'unity_tabbed',
    label: '紧凑标签',
    description: '底部资产与日志合并标签页，适合较小屏幕',
    build: buildUnityTabbedLayout,
  },
  {
    id: 'two_by_three',
    label: '全展开 (2×3)',
    description: '六个视口同时可见（视口/日志 + 层级/资产 + 属性/地编）',
    build: buildTwoByThreeLayout,
  },
  {
    id: 'level_design',
    label: '地编专注',
    description: '左侧层级 + 地编常驻、底部资产/日志并排、右侧属性',
    build: buildLevelDesignLayout,
  },
  {
    id: 'wide_viewport',
    label: '宽屏视口',
    description: '顶部超宽 3D 视口，底部并排层级/资产/日志',
    build: buildWideViewportLayout,
  },
];

export const SCENE_DEFAULT_DOCK_LAYOUT: DockNode = buildUnityDefaultLayout();
