import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  GROUND_FOLIAGE_MAT_RE,
  collectGroundFoliageMaterials,
  isGroundFoliageMeshMaterial,
} from '../../engine/pipeline/NativeMaterialSystem';
import { AtmosphereParticles } from '../../engine/pipeline/AtmosphereParticles';
import { sanitizeSceneWeather } from '../runtime/tsModRuntime';
import { deserializeProjectFilesToMod } from '../mod/modProjectFormat';
import { readProjectFromDisk } from '../../../scripts/localWorkspaceServer';
import { TsModRuntime } from '../runtime/tsModRuntime';
import type { MainHudExtraData, RolePanelExtraData } from '../extensions/coreHookTypes';
import type { ModPackage } from '../schema/modSchema';

describe('Rows 270, 272, 273, 274, 275 engine & desktop invariants', () => {
  it('Row 270: classifies ground grass/flowers without touching flags, trees, water plants, or bushes', () => {
    for (const name of [
      'Grass_01',
      'Grass_t_02',
      'B1_Grass_01',
      'Flowers_01',
      'Flowers_03',
      'flowers_t_02',
      'environment_grass_xiaocao_001_01',
    ]) {
      expect(GROUND_FOLIAGE_MAT_RE.test(name), name).toBe(true);
      expect(isGroundFoliageMeshMaterial(name)).toBe(true);
    }

    for (const keep of [
      'flag_1_2',
      'flag_2_emei',
      'Tree_09_2',
      'BackgroundTree_01_1',
      'Bamboo_01',
      'Bush_08_1',
      'Hehua',
      'environment_grass_seahaicao_01',
    ]) {
      expect(GROUND_FOLIAGE_MAT_RE.test(keep), keep).toBe(false);
      expect(isGroundFoliageMeshMaterial(keep)).toBe(false);
    }

    // Dynamic/Grass hierarchy node is also classified as ground foliage
    const root = new THREE.Group();
    const dyn = new THREE.Group();
    dyn.name = 'Dynamic';
    const grass = new THREE.Group();
    grass.name = 'Grass';
    const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    grass.add(child);
    dyn.add(grass);
    root.add(dyn);
    expect(isGroundFoliageMeshMaterial('CustomPlantMat', child)).toBe(true);

    // collectGroundFoliageMaterials deduplicates tagged materials only
    const gMat = new THREE.MeshBasicMaterial();
    gMat.userData.jyx3GroundFoliage = true;
    const cMat = new THREE.MeshBasicMaterial();
    const m1 = new THREE.Mesh(new THREE.BoxGeometry(), gMat);
    const m2 = new THREE.Mesh(new THREE.BoxGeometry(), gMat);
    const m3 = new THREE.Mesh(new THREE.BoxGeometry(), cMat);
    const scene = new THREE.Group();
    scene.add(m1, m2, m3);
    expect(collectGroundFoliageMaterials(scene)).toEqual([gMat]);

    expect(sanitizeSceneWeather({ groundCover: 0.95, hideGroundFoliage: true })).toMatchObject({
      groundCover: 0.95,
      hideGroundFoliage: true,
    });
  });

  it('Row 272: hail bounce shader maps 2D localXZ onto both X and Z axes (not collapsed to a 1D line)', () => {
    const particles = new AtmosphereParticles();
    const shader = (particles.material as THREE.ShaderMaterial).vertexShader;
    expect(shader).toContain('vec2 localXZ = fract((baseRnd - (uFocus.xz / span.xz)) + .5);');
    expect(shader).toContain('local = vec3(localXZ.x, .5, localXZ.y);');
    expect(shader).toContain('vec2 hitXZ = uFocus.xz + (localXZ - .5) * span.xz;');
    expect(shader).not.toContain('local = vec3(fract((baseRnd - (uFocus.xz / span.xz)) + .5), .5);');
    particles.dispose();
  });

  it('Row 273: desktop Tauri config sets dark background and hooks WindowEvent::Resized repaint + EngineCore native resize', () => {
    const tauriConf = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'src-tauri/tauri.conf.json'), 'utf8')
    );
    expect(tauriConf.app.windows[0].backgroundColor).toBe('#000000');

    const libRs = fs.readFileSync(path.resolve(process.cwd(), 'src-tauri/src/lib.rs'), 'utf8');
    expect(libRs).toContain('tauri::WindowEvent::Resized(_)');
    expect(libRs).toContain('display_mode::on_window_resized(app_handle)');

    const engineCore = fs.readFileSync(
      path.resolve(process.cwd(), 'src/engine/core/EngineCore.ts'),
      'utf8'
    );
    expect(engineCore).toContain("'jyx3-native-resize'");
    expect(engineCore).toContain('forceRedrawPending');
    expect(engineCore).toContain('public flushPendingResize(): boolean');
    expect(engineCore).not.toContain('resizeRafId');
  });

  it('Row 274 & Row 275: CSS enforces non-shrinking party cards and full-viewport image gallery support', () => {
    const worldCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/game/world.css'),
      'utf8'
    );
    expect(worldCss).toContain('flex: 0 0 auto;');

    const cpCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/game/customPanel.css'),
      'utf8'
    );
    expect(cpCss).toContain('.ink-cp--full');
    expect(cpCss).toContain('.cp-image-viewport--actual');
    expect(cpCss).toContain('.cp-image-lightbox-img--actual');
  });
});

const xxmDir = path.resolve(process.cwd(), 'local-mods/xiaoxiami-chuang-jianghu');

describe('Rows 269, 271, 274, 275 Xiaoxiami MOD verification (skipped when local-mods absent)', () => {
  it.skipIf(!fs.existsSync(xxmDir))(
    'verifies Row 269 role panel, Row 271 Xiaobai white skin, Row 274 party bar cap, and Row 275 gallery spec',
    async () => {
      // Row 271: Xiaobai (331..335) mapped to #333 white fur texture
      const chars = JSON.parse(
        fs.readFileSync(path.join(xxmDir, 'data/characters.json'), 'utf8')
      ) as Array<{ id: string; name: string; gltfUrl?: string }>;
      for (const id of ['331', '332', '333', '334', '335']) {
        const ch = chars.find((c) => String(c.id) === id);
        expect(ch?.name).toBe('小白');
        expect(ch?.gltfUrl).toBe('/assets/jyx2-3d/models/Wolf_prefab.glb#333');
      }
      const profiles = JSON.parse(
        fs.readFileSync(path.join(xxmDir, 'data/model-profiles.json'), 'utf8')
      );
      expect(profiles['/assets/jyx2-3d/models/Wolf_prefab.glb#333']?.materialTextures?.common_wolf_mat).toBe(
        'assets/textures/333_XiaoBai_color.png'
      );
      expect(fs.existsSync(path.join(xxmDir, 'assets/textures/333_XiaoBai_color.png'))).toBe(true);

      // Boot Xiaoxiami TS runtime
      const diskProj = readProjectFromDisk(xxmDir);
      const res = deserializeProjectFilesToMod(diskProj.files);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const mod = res.mod as ModPackage;

      const flags: Record<string, string> = { GameSettingmoRenshuzhi: '3' }; // 困难: maxBattle=10, caps=999
      let currentRules = {
        maxSkillLevel: 15,
        maxTeamSize: 15,
        maxBattlePartySize: 10,
        defaultMaxLevel: 9999,
        maxSkillCount: 7,
        attrCaps: {
          attack: 999,
          defence: 999,
          qinggong: 999,
          qimen: 999,
          maxHp: 9999,
          maxMp: 9999,
        },
        attrMins: {},
        battleSpeedSteps: null,
        sexes: [
          { id: 0, name: '男', kind: 'male' as const },
          { id: 1, name: '女', kind: 'female' as const },
          { id: 2, name: '太监', kind: 'eunuch' as const },
        ],
      };

      const makeRole = (id: string, overrides: Record<string, unknown> = {}) => ({
        characterId: id,
        name: id === '0' ? '小虾米' : `侠客${id}`,
        title: '',
        portraitId: '0',
        modelStyle: 'hero',
        sex: 0,
        level: 60,
        exp: 0,
        hp: 9999,
        maxHp: 9999,
        mp: 9999,
        maxMp: 9999,
        mpType: 'harmony',
        tili: 100,
        hurt: 0,
        poison: 0,
        attack: 999,
        defence: 933,
        qinggong: 816,
        iq: 41,
        heal: 123,
        usePoison: 111,
        dePoison: 112,
        antiPoison: 979,
        quanzhang: 122,
        yujian: 119,
        shuadao: 120,
        qimen: 999,
        anqi: 198,
        wuxuechangshi: 708,
        pinde: 50,
        shengwang: 100,
        attackPoison: 24,
        zuoyouhubo: true,
        hpInc: 15,
        skills: [
          { skillId: '1', level: 14, exp: 0 }, // 野球拳 (拳 点)
          { skillId: '92', level: 15, exp: 0 }, // 九阳神功 (内 面)
        ],
        expForItem: 0,
        expForMakeItem: 0,
        weaponId: '106', // 玄铁剑 (attack +50, qinggong -100)
        armorId: undefined,
        xiulianItemId: '95', // 九阳真经 (teaches 92, NOT 小虾米's FixSkill 1 野球拳)
        ...overrides,
      });

      const party = Array.from({ length: 13 }, (_, idx) => makeRole(String(idx)));

      const rt = await TsModRuntime.create(
        mod,
        {
          getMod: () => mod,
          getFlag: (k: string) => flags[k],
          getFlags: () => flags,
          setFlag: (k: string, v: string) => {
            flags[k] = String(v);
          },
          getRules: () => currentRules,
          setRules: (patch: Record<string, unknown>) => {
            currentRules = { ...currentRules, ...patch };
          },
          getParty: () => party,
          getInventory: () => [],
          getCurrentSceneId: () => '0',
          getActiveBattle: () => null,
        } as never,
        { grantedPermissions: mod.meta?.permissions ?? [], engineDryRun: true }
      );

      // Row 269: Role panel assertions
      const roleExtra = rt.invokeHookSync(
        'ui.getRolePanelExtra',
        { role: party[0] },
        () => ({}) as RolePanelExtraData
      ) as RolePanelExtraData;
      const attrs = roleExtra.attrs ?? [];
      const atk = attrs.find((a) => a.label === '攻击');
      const def = attrs.find((a) => a.label === '防御');
      const qg = attrs.find((a) => a.label === '轻功');
      const qimen = attrs.find((a) => a.label === '特殊');
      const sex = attrs.find((a) => a.label === '性别');

      // Total + equip +/- bracket & maxed color (999 maxed -> red; 933 not maxed -> NOT red)
      const xuantie = mod.items.find((i) => i.id === '106')!;
      expect(atk?.value).toBe(999 + (xuantie.attack ?? 0));
      expect(atk?.suffix).toBe(`(999+${xuantie.attack})`);
      expect(atk?.color).toBe('#c62828');
      expect(def?.color).not.toBe('#c62828');
      expect(qg?.value).toBe(816 + (xuantie.qinggong ?? 0));
      expect(qg?.suffix).toBe(`(816${xuantie.qinggong})`);
      expect(qimen?.color).toBe('#c62828');
      expect(sex?.value).toBe('男');

      // Learned skills category + attack range prefix
      expect(roleExtra.skillStyles?.['1']?.prefix).toContain('拳');
      expect(roleExtra.skillStyles?.['1']?.prefix).toContain('点');
      expect(roleExtra.skillStyles?.['92']?.prefix).toContain('内');
      expect(roleExtra.skillStyles?.['92']?.prefix).toContain('面');

      // Current training manual is not required fix skill -> red distinction
      expect(roleExtra.equipSlotStyles?.manual?.labelColor).toBe('#c62828');
      expect(roleExtra.equipSlotStyles?.manual?.valueColor).toBe('#c62828');

      // Row 274: Bottom party bar capped at MAX_BATTLE_TEAMMATE_COUNT (10 in hard, 6 in easy)
      const hudHard = rt.invokeHookSync(
        'ui.getMainHudExtra',
        {},
        () => ({}) as MainHudExtraData
      ) as MainHudExtraData;
      expect(hudHard.partyCards?.length).toBe(10);

      flags['GameSettingmoRenshuzhi'] = '1'; // 简单: maxBattle=6
      currentRules = { ...currentRules, maxBattlePartySize: 6 };
      const hudEasy = rt.invokeHookSync(
        'ui.getMainHudExtra',
        {},
        () => ({}) as MainHudExtraData
      ) as MainHudExtraData;
      expect(hudEasy.partyCards?.length).toBe(6);

      // Row 275: Gallery panel uses full size and auto height
      const gallerySrc = fs.readFileSync(path.join(xxmDir, 'scripts/ui/xxmGallery.ts'), 'utf8');
      expect(gallerySrc).toContain("size: 'full'");
      expect(gallerySrc).toContain("maxHeight: 'auto'");
    }
  );
});
