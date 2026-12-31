import { describe, expect, it } from 'vitest';
import { createZipArchive, openLazyZipBlob } from '../editor/zipArchive';
import { deserializeProjectFilesToMod } from '../mod/modProjectFormat';
import { packProtectedModEnvelope } from '../mod/modProtection';
import { buildCatalogEntryFromWorkshopItem } from '../store/steamWorkshop';
import {
  listModMediaPackFiles,
  listModMediaPacks,
  resolveMediaPackUriAsync,
  storeMediaPackEntriesInWebDb,
  syncAutoMediaPacksForMod,
} from '../../platform/mediaPacks';
import { ModPackageSchema } from '../schema/modSchema';

function makeMod() {
  return ModPackageSchema.parse({
    meta: { id: 'test-344-348', name: '测试工坊MOD', version: '1.2.3', author: '测试' },
    startSceneId: '0',
    protagonistId: '0',
    characters: [{ id: '0', name: '主角' }],
    skills: [{ id: '1', name: '拳法', category: 'quanzhang', coverType: 'POINT', castRange: 1, coverSize: 1, mpCost: 0, basePower: 50 }],
    scenes: [{ id: '0', name: '村口' }],
  });
}

describe('Feedback Rows 344–348', () => {
  it('Row 344: openLazyZipBlob reads STORE entries and syncAutoMediaPacksForMod merges auto + imported override', async () => {
    const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    const zipBytes = createZipArchive([
      { name: 'media_pack0/001.png', data: imgBytes },
      { name: 'media_pack0/ignore.txt', data: 'skip me' },
    ]);
    const blob = new Blob([zipBytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
    const lazy = await openLazyZipBlob(blob);
    expect(lazy.listEntries()).toContain('media_pack0/001.png');
    const extracted = await lazy.readEntry('media_pack0/001.png');
    expect(extracted).toEqual(imgBytes);

    // Mock minimal FileSystemDirectoryHandle
    const file = new File([zipBytes as Uint8Array<ArrayBuffer>], 'media_pack0.zip', {
      type: 'application/zip',
    });
    const fakeFileHandle = { kind: 'file', name: 'media_pack0.zip', getFile: async () => file };
    const fakeDirHandle = {
      kind: 'directory',
      name: 'mods',
      getFileHandle: async (name: string) => {
        if (name === 'media_pack0.zip') return fakeFileHandle;
        throw new Error('not found');
      },
      values: async function* () {
        yield fakeFileHandle;
      },
    } as unknown as FileSystemDirectoryHandle;

    const synced = await syncAutoMediaPacksForMod('demo_auto_pack', {
      dirHandles: [fakeDirHandle],
      decls: [{ id: 'media_pack0', label: '测试图包' }],
    });
    const p0 = synced.find((p) => p.packId === 'media_pack0');
    expect(p0?.source).toBe('auto');
    expect(p0?.label).toBe('测试图包');
    expect(await listModMediaPackFiles('demo_auto_pack', 'media_pack0')).toEqual(['001.png']);
    const resolvedAuto = await resolveMediaPackUriAsync('pack://media_pack0/001.png', 'demo_auto_pack');
    expect(resolvedAuto).not.toBe('pack://media_pack0/001.png');

    // Manual imported pack overrides auto pack
    await storeMediaPackEntriesInWebDb(
      'demo_auto_pack',
      'media_pack0',
      [{ relPath: '002.png', bytes: imgBytes }],
      '手动包'
    );
    const merged = await listModMediaPacks('demo_auto_pack');
    const overridden = merged.find((p) => p.packId === 'media_pack0');
    expect(overridden?.source).toBe('imported');
    expect(overridden?.label).toBe('手动包');
    expect(await listModMediaPackFiles('demo_auto_pack', 'media_pack0')).toEqual(['002.png']);
  });

  it('Row 347: buildCatalogEntryFromWorkshopItem propagates jyx3ModProtected', () => {
    const entry = buildCatalogEntryFromWorkshopItem({
      publishedFileId: '123456',
      appId: 2098790,
      title: '加密作品',
      description: '测试',
      author: '作者',
      tags: [],
      subscribed: true,
      installed: true,
      downloading: false,
      downloadPending: false,
      needsUpdate: false,
      projectPath: 'C:/workshop/123456/mod.jyx3mod.json',
      projectFormat: 'single-file',
      jyx3ModId: 'enc-mod',
      jyx3ModProtected: true,
      compatibility: 'jyx3-single-file',
      sourceOrigin: 'subscribed',
    });
    expect(entry.protected).toBe(true);
  });

  it('Row 348: deserializeProjectFilesToMod rejects ProtectedModEnvelope for edit and unpacks when allowProtectedForPlay=true', () => {
    const env = packProtectedModEnvelope(makeMod());
    const files = { 'demo.jyx3mod.json': JSON.stringify(env) };

    const editRes = deserializeProjectFilesToMod(files);
    expect(editRes.ok).toBe(false);

    const playRes = deserializeProjectFilesToMod(files, { allowProtectedForPlay: true });
    expect(playRes.ok).toBe(true);
    if (playRes.ok) {
      expect(playRes.mod.meta.id).toBe('test-344-348');
      expect(playRes.mod.protected).toBe(true);
    }
  });
});
