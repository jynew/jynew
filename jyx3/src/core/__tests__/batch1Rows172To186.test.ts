import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

describe('Batch 1 regressions (Rows 172, 173, 177, 179, 181, 182, 183, 185, 186)', () => {
  it('removes fullscreen backdrop-filter blur to stop low-end modal lag (Row 172)', () => {
    expect(read('src/ui/game/ink.css')).not.toContain('backdrop-filter: blur');
    expect(read('src/ui/game/customPanel.css')).not.toContain('backdrop-filter: blur');
    expect(read('src/ui/game/world.css')).not.toContain('backdrop-filter: blur');
    expect(read('src/ui/store/library.css')).not.toContain('backdrop-filter: blur');
    expect(read('src/ui/store/studioShowcase.css')).not.toContain('backdrop-filter: blur');
  });

  it('guards VFX alpha_blend shaders against RGB-only textures and unloaded placeholders (Row 177)', () => {
    const src = read('src/engine/battle/Jyx2VfxPlayer.ts');
    expect(src).toContain('if (uHasMainTex > 0.5 && uMainReady < 0.5) discard;');
    expect(src).toContain('uMainLumaAlpha');
    expect(src).toContain('uMainMonoMask');
    expect(src).toContain('inspectVfxTextureAlpha');
  });

  it('separates pointer focus from keyboard navigation and supports data-no-default-focus (Rows 183, 185)', () => {
    const nav = read('src/ui/game/controls/navigation.ts');
    expect(nav).toContain('clearPointerFocus');
    expect(nav).toContain('data-no-default-focus');
    const overlays = read('src/ui/game/overlays.css');
    expect(overlays).not.toContain('.talk-choices button:first-child:not(:has(~ button:focus))');
  });

  it('uses searchable portal combobox for editor 3D scene picker and mpType ink pills (Rows 179, 181, 182)', () => {
    const picker = read('src/ui/editor/scene/SceneHierarchyPanel.tsx');
    expect(picker).toContain('SceneSearchablePicker');
    expect(picker).toContain('createPortal');
    expect(picker).toContain('fuzzyMatchScore');

    const invCss = read('src/ui/game/inventory.css');
    expect(invCss).toContain('.team-mp.yang');
    expect(invCss).toContain('.team-mp.yin');
    expect(invCss).toContain('.team-mp.harmony');
    expect(invCss).toContain('.item-cell-meta');
  });
});
