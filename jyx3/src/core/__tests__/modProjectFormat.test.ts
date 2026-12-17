import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildAiContextSnapshot,
  deserializeProjectFilesToMod,
  generateProjectAgentsMarkdown,
  inferAssetCategoryFromPath,
  inferAssetFormatFromPath,
  inferModelFormatFromPath,
  JYX3_GITHUB_REPO_URL,
  mergeDiscoveredModelAssets,
  sanitizeAssetFileName,
  sanitizeProjectFileStem,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import { setRuntimeAssetResolvers } from '../../assets/assetResolver';
import { getItemIconUrl, getPortraitUrl, resolveImageAssetUrl } from '../../assets/jyx2Assets';
import { validateMod } from '../mod/validateMod';
import { EventNodeTypeSchema, type ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

describe('AI-Friendly Multi-File MOD Project Format', () => {
  it('roundtrips a complete ModPackage with TypeScript scripts and clonedFrom marker losslessly', () => {
    const modWithTs: ModPackage = {
      ...structuredClone(TEST_MOD),
      scripts: {
        'events/101': "import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.talk(0, '测试对话', 'talkname0', 1); }",
        'custom:side_quest': "import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { ctx.addItem(1, 2); }",
      },
    };
    const clonedFrom = {
      sourceId: 'remote-src',
      sourceName: '社区远程源',
      sourceKind: 'remote' as const,
      originalModId: 'orig-mod',
      originalName: '原始武侠',
      originalVersion: '1.2.0',
      clonedAt: '2026-12-16T00:00:00.000Z',
    };

    const files = serializeModToProjectFiles(modWithTs, { clonedFrom });
    expect(files['mod.manifest.json']).toBeDefined();
    expect(files['.jyx3-project.json']).toBeDefined();
    expect(files['tsconfig.json']).toContain('.jyx3/jyx3.d.ts');
    expect(files['.jyx3/jyx3.d.ts']).toContain("declare module 'jyx3'");
    expect(files['AGENTS.md']).toContain(modWithTs.meta.name);
    expect(files['AGENTS.md']).toContain('qingyun_village');
    expect(files['AGENTS.md']).toContain('原始武侠');
    expect(files['ai/ai-context.json']).toBeDefined();
    expect(files['scenes/qingyun_village.scene.json']).toBeDefined();
    expect(files['data/characters.json']).toBeDefined();
    expect(files['data/skills.json']).toBeDefined();
    expect(files['data/items.json']).toBeDefined();
    expect(files['scripts/events/101.ts']).toContain('测试对话');

    const ctx = JSON.parse(files['ai/ai-context.json']) as {
      enums: { propKinds: string[]; eventNodeTypes: string[] };
      scenes: Array<{ id: string }>;
    };
    expect(ctx.enums.propKinds).toContain('pavilion');
    expect(ctx.enums.eventNodeTypes).toContain('startBattle');
    expect(ctx.scenes.map((s) => s.id)).toContain('qingyun_village');

    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.format).toBe('directory');
      expect(restored.marker?.clonedFrom?.originalModId).toBe('orig-mod');
      expect(restored.mod.meta).toEqual(modWithTs.meta);
      expect(restored.mod.scenes.length).toBe(modWithTs.scenes.length);
      expect(restored.mod.events.length).toBe(modWithTs.events.length);
      expect(restored.mod.scripts).toEqual(modWithTs.scripts);
      expect(validateMod(restored.mod).valid).toBe(true);
    }
  });

  it('auto-discovers AI-added scenes, events, and lua scripts without editing mod.manifest.json', () => {
    const files = serializeModToProjectFiles(structuredClone(TEST_MOD));

    files['scenes/ai_inn.scene.json'] = JSON.stringify({
      id: 'ai_inn',
      name: '龙门客栈',
      subtitle: 'AI 自动追加的场景',
      isWorldMap: false,
      theme: 'night_inn',
      groundSize: 48,
      bgmId: '0',
      ambientColor: '#a8c0d8',
      fogColor: '#1c2530',
      spawnPoint: { x: 0, y: 0, z: 6, rotY: 0 },
      props: [],
      npcs: [],
      chests: [],
      portals: [],
      triggers: [],
      battleGrid: {
        cols: 12,
        rows: 10,
        cellSize: 2.2,
        originX: -12,
        originZ: -10,
        cells: {},
      },
    });

    files['events/ev_ai_quest.event.json'] = JSON.stringify({
      id: 'ev_ai_quest',
      name: '客栈遇袭',
      description: 'AI 新增事件图',
      nodes: [
        {
          id: 'n_start',
          type: 'start',
          position: { x: 80, y: 120 },
          data: {},
          next: 'n_msg',
          outputs: {},
        },
        {
          id: 'n_msg',
          type: 'showMessage',
          position: { x: 300, y: 120 },
          data: { message: '风声鹤唳！' },
          outputs: {},
        },
      ],
    });

    files['scripts/events/9001.ts'] = "import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.talk(0, 'AI 脚本', 'talkname0', 1); }";

    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.mod.scenes.some((s) => s.id === 'ai_inn')).toBe(true);
      expect(restored.mod.events.some((e) => e.id === 'ev_ai_quest')).toBe(true);
      expect(restored.mod.scripts?.['events/9001']).toContain('AI 脚本');
    }
  });

  it('sanitizes unsafe filenames and Windows reserved names and resolves single-file fallback', () => {
    expect(sanitizeProjectFileStem('CON')).toBe('_CON');
    expect(sanitizeProjectFileStem('nul')).toBe('_nul');
    expect(sanitizeProjectFileStem('foo:bar/baz*qux?')).toBe('foo_bar_baz_qux');

    // Duplicate stem collision resolution when two scripts sanitize to same stem
    const modDup: ModPackage = {
      ...structuredClone(TEST_MOD),
      scripts: {
        'a/b': 'export const v = 1;',
        'a:b': 'export const v = 2;',
      },
    };
    const files = serializeModToProjectFiles(modDup);
    expect(files['scripts/a/b.ts']).toBe('export const v = 1;');
    expect(files['scripts/a_b.ts']).toBe('export const v = 2;');
    const back = deserializeProjectFilesToMod(files);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.mod.scripts).toEqual({ 'a/b': 'export const v = 1;', 'a:b': 'export const v = 2;' });
    }

    // Single-file fallback
    const single = deserializeProjectFilesToMod({
      'custom.jyx3mod.json': JSON.stringify(TEST_MOD),
    });
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(single.format).toBe('single-file');
      expect(single.mod.meta.id).toBe(TEST_MOD.meta.id);
    }
  });

  it('roundtrips registered external 3D model assets and discovers local asset files', () => {
    const modWithAssets: ModPackage = {
      ...structuredClone(TEST_MOD),
      assets: [
        {
          id: 'asset_lion',
          name: '镇宅石狮',
          path: 'assets/models/stone_lion.glb',
          category: 'prop',
          format: 'glb',
          sizeBytes: 20480,
          addedAt: '2026-12-16T00:00:00.000Z',
        },
      ],
    };

    const files = serializeModToProjectFiles(modWithAssets);
    expect(files['AGENTS.md']).toContain('assets/models/');
    expect(files['AGENTS.md']).toContain('assets/models/stone_lion.glb');
    const ctx = JSON.parse(files['ai/ai-context.json']) as {
      assets: Array<{ id: string; name: string; path: string; format: string }>;
    };
    expect(ctx.assets).toHaveLength(1);
    expect(ctx.assets[0].path).toBe('assets/models/stone_lion.glb');

    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.mod.assets).toHaveLength(1);
      expect(restored.mod.assets?.[0]).toMatchObject({
        id: 'asset_lion',
        name: '镇宅石狮',
        path: 'assets/models/stone_lion.glb',
        format: 'glb',
      });
    }

    expect(sanitizeAssetFileName('..\\evil\\CON.FBX')).toBe('_CON.fbx');
    expect(sanitizeAssetFileName('Dragon Statue 01.GLB')).toBe('Dragon_Statue_01.glb');
    expect(inferModelFormatFromPath('assets/models/a.GLTF?v=1')).toBe('gltf');
    expect(inferModelFormatFromPath('assets/models/b.fbx')).toBe('fbx');
    expect(inferModelFormatFromPath('assets/models/c.obj')).toBe('obj');
    expect(inferModelFormatFromPath('assets/models/tex.png')).toBeNull();

    const merged = mergeDiscoveredModelAssets(
      [
        {
          id: 'asset_lion',
          name: '镇宅石狮',
          path: './assets/models/stone_lion.glb',
          category: 'prop',
          format: 'glb',
        },
      ],
      [
        { path: 'assets/models/stone_lion.glb', sizeBytes: 12345 },
        { path: 'assets/models/new_hero.fbx', sizeBytes: 54321 },
        { path: 'assets/models/diffuse.png', sizeBytes: 999 },
      ]
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      id: 'asset_lion',
      name: '镇宅石狮',
      path: 'assets/models/stone_lion.glb',
      sizeBytes: 12345,
    });
    expect(merged[1]).toMatchObject({
      name: 'new_hero',
      path: 'assets/models/new_hero.fbx',
      category: 'prop',
      format: 'fbx',
      sizeBytes: 54321,
    });
  });

  it('supports portraits, icons, audio, VFX, UI assets and SkillDef vfxConfig round-trip', () => {
    expect(inferAssetFormatFromPath('assets/portraits/hero.png')).toBe('png');
    expect(inferAssetFormatFromPath('assets/icons/sword.webp')).toBe('webp');
    expect(inferAssetFormatFromPath('assets/audio/boss.mp3')).toBe('mp3');
    expect(inferAssetFormatFromPath('assets/audio/hit.wav')).toBe('wav');
    expect(inferAssetCategoryFromPath('assets/portraits/hero.png')).toBe('portrait');
    expect(inferAssetCategoryFromPath('assets/icons/sword.png')).toBe('icon');
    expect(inferAssetCategoryFromPath('assets/audio/boss.mp3')).toBe('audio');
    expect(inferAssetCategoryFromPath('assets/vfx/slash_ring.png')).toBe('vfx');
    expect(inferAssetCategoryFromPath('assets/ui/title_bg.jpg')).toBe('ui');

    const discovered = mergeDiscoveredModelAssets(undefined, [
      { path: 'assets/models/dragon.glb', sizeBytes: 4000 },
      { path: 'assets/models/sidecar_diffuse.png', sizeBytes: 500 },
      { path: 'assets/portraits/custom_hero.png', sizeBytes: 1200 },
      { path: 'assets/icons/jade_pill.webp', sizeBytes: 800 },
      { path: 'assets/audio/theme.ogg', sizeBytes: 9000 },
      { path: 'assets/vfx/nova.png', sizeBytes: 700 },
      { path: 'assets/ui/bg.jpg', sizeBytes: 5000 },
    ]);
    // sidecar texture under assets/models/ must be skipped; all 6 primary assets kept
    expect(discovered).toHaveLength(6);
    expect(discovered.map((a) => `${a.category}:${a.format}`)).toEqual([
      'prop:glb',
      'portrait:png',
      'icon:webp',
      'audio:ogg',
      'vfx:png',
      'ui:jpg',
    ]);

    // Skill vfxConfig roundtrips through project files cleanly
    const modWithCustomAssets: ModPackage = structuredClone(TEST_MOD);
    modWithCustomAssets.skills[0].vfxConfig = {
      primaryColor: '#ff0088',
      secondaryColor: '#00ffee',
      scale: 1.5,
      speed: 1.25,
      particleCount: 24,
      textureUrl: 'assets/vfx/nova.png',
      modelUrl: 'assets/models/dragon.glb',
    };
    modWithCustomAssets.characters[0].portraitId = 'assets/portraits/custom_hero.png';
    modWithCustomAssets.items[0].iconId = 'assets/icons/jade_pill.webp';
    modWithCustomAssets.assets = discovered;

    const files = serializeModToProjectFiles(modWithCustomAssets);
    const parsed = deserializeProjectFilesToMod(files);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.mod.skills[0].vfxConfig).toEqual(modWithCustomAssets.skills[0].vfxConfig);
    expect(parsed.mod.characters[0].portraitId).toBe('assets/portraits/custom_hero.png');
    expect(parsed.mod.items[0].iconId).toBe('assets/icons/jade_pill.webp');
    expect(parsed.mod.assets).toHaveLength(6);

    // Runtime custom asset URL resolution for portraits, icons, and UI images
    setRuntimeAssetResolvers(
      (raw) => `/__jyx3_fs__/asset/tok/${raw}`,
      async (raw) => `/__jyx3_fs__/asset/tok/${raw}`
    );
    expect(getPortraitUrl('assets/portraits/custom_hero.png')).toBe(
      '/__jyx3_fs__/asset/tok/assets/portraits/custom_hero.png'
    );
    expect(getItemIconUrl('assets/icons/jade_pill.webp')).toBe(
      '/__jyx3_fs__/asset/tok/assets/icons/jade_pill.webp'
    );
    expect(resolveImageAssetUrl('assets/ui/bg.jpg')).toBe(
      '/__jyx3_fs__/asset/tok/assets/ui/bg.jpg'
    );
    setRuntimeAssetResolvers(null, null);
  });

  it('generates a complete standalone AGENTS.md covering TypeScript SDK, EventGraph nodes, scene rules, assets, and GitHub link', () => {
    const md = generateProjectAgentsMarkdown(TEST_MOD);
    const ctx = buildAiContextSnapshot(TEST_MOD);

    // 1. Points to official GitHub repository and does not require engine CLI
    expect(md).toContain(JYX3_GITHUB_REPO_URL);
    expect(md).toContain('https://github.com/jynew/jynew/blob/main/jyx3/src/sdk/story.ts');
    expect(md).toContain('https://github.com/jynew/jynew/blob/main/jyx3/src/sdk/hooks.ts');
    expect(md).not.toContain('pnpm run validate:mod');
    expect(ctx.engineRepository).toBe(JYX3_GITHUB_REPO_URL);

    // 2. TypeScript SDK source files exist on disk
    const storySource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/sdk/story.ts'),
      'utf-8'
    );
    expect(storySource).toContain('export interface StoryContext');

    // 3. Key TypeScript MOD SDK helpers & runnable TS examples are included
    for (const token of [
      'scripts/index.ts',
      'scripts/rules/*.ts',
      'scripts/ui/*.ts',
      'scripts/events/*.ts',
      'defineMod',
      'defineCustomPanel',
      'sdk.hook',
      'sdk.api.register',
      'StoryContext',
      'ctx.sceneApi.callOnce',
      'tsconfig.json',
      '.jyx3/jyx3.d.ts',
      '```ts',
    ]) {
      expect(md).toContain(token);
    }

    // 4. Every EventNodeType (all 21) is documented
    for (const nodeType of EventNodeTypeSchema.options) {
      expect(md).toContain(`\`${nodeType}\``);
    }

    // 5. Complete scene organization rules & built-in asset / VFX conventions
    for (const token of [
      'sceneGltfUrl',
      'sceneMetaUrl',
      'sceneNodeOverrides',
      'walkableArea',
      'autoUpdateFromObstacles',
      '#node=',
      'battleGrid',
      'targetSpawn',
      'castVfx',
      'blockVfx',
      'sword_slash_3',
      'long2',
      'explode01',
    ]) {
      expect(md).toContain(token);
    }
  });
});
