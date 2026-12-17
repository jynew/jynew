import fs from 'node:fs';
import path from 'node:path';
import {
  unityEulerToGltfQuat,
  type Jyx2WeaponCatalog,
  type Jyx2WeaponMeshDef,
  type Jyx2WeaponMountSpec,
} from '../src/core/battle/jyx2WeaponTypes';

const JYX3_ROOT = process.cwd();
const JYX2_ASSETS = path.resolve(JYX3_ROOT, '..', 'jyx2', 'Assets');
const OUT_ROOT = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d', 'weapons');
const OUT_MESHES = path.join(OUT_ROOT, 'meshes');
const OUT_TEXTURES = path.join(OUT_ROOT, 'textures');
const OUT_CATALOG = path.join(OUT_ROOT, 'weapon-catalog.json');
const MODELS_MANIFEST = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d', 'models', 'manifest.json');

function buildGuidMap(rootDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.name.endsWith('.meta')) {
        const assetPath = full.slice(0, -5);
        if (!fs.existsSync(assetPath)) continue;
        const txt = fs.readFileSync(full, 'utf-8');
        const m = /^guid:\s*([0-9a-f]{32})/im.exec(txt);
        if (m) map.set(m[1].toLowerCase(), assetPath);
      }
    }
  };
  walk(rootDir);
  return map;
}

function parseVec3(block: string, key: string, fallback: [number, number, number]): [number, number, number] {
  const m = new RegExp(
    `${key}:\\s*\\{x:\\s*([-+\\de.]+),\\s*y:\\s*([-+\\de.]+),\\s*z:\\s*([-+\\de.]+)\\}`,
    'i'
  ).exec(block);
  if (!m) return fallback;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function parseMatColorAndTexture(
  matPath: string,
  guids: Map<string, string>
): { texPath?: string; colorHex?: string } {
  if (!fs.existsSync(matPath)) return {};
  const txt = fs.readFileSync(matPath, 'utf-8');
  const texM = /_MainTex:\s*\r?\n\s*m_Texture:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(txt);
  const texPath = texM ? guids.get(texM[1].toLowerCase()) : undefined;

  let colorHex: string | undefined;
  const colM = /_Color:\s*\{r:\s*([\d.]+),\s*g:\s*([\d.]+),\s*b:\s*([\d.]+)/i.exec(txt);
  if (colM) {
    const r = Math.min(255, Math.max(0, Math.round(Number(colM[1]) * 255)));
    const g = Math.min(255, Math.max(0, Math.round(Number(colM[2]) * 255)));
    const b = Math.min(255, Math.max(0, Math.round(Number(colM[3]) * 255)));
    colorHex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  }
  return { texPath, colorHex };
}

const FALLBACK_TEXTURE_BY_FBX: Record<string, string> = {
  'w_right_sinsword.fbx': 'SinSword.png',
  'w_right_sinknif.fbx': 'SinKnif.png',
  'w_right_gudgel.fbx': 'Cudgel.PNG',
  'w_right_bigsword.fbx': 'BigSword.png',
  'w_right_gun.fbx': 'zhaoshaoye.png',
  'w_right_spear.fbx': 'Spear.png',
  'w_dou_dagger.fbx': 'Dagger.png',
  'w_dou_doukinf.fbx': 'DouKinf.png',
  'w_dou_hidwea.fbx': 'HidWea.png',
  'w_left_bow.fbx': 'Bow.png',
  'w_left_lute.fbx': 'Lute.png',
  'w_right_scourge.fbx': 'Scourge.png',
  'w_right_shield.fbx': 'Shield.png',
  'chanzhan.fbx': 'Zenstaff_color.png',
  'weapon_jiandao.fbx': 'JianDao_color.png',
  'weapon_lugouzi.fbx': 'LuGouZi_color.png',
};

const BLADE_AXIS_BY_FBX: Record<string, 1 | -1> = {
  'w_right_sinsword.fbx': -1,
  'w_right_bigsword.fbx': -1,
  'w_right_gudgel.fbx': -1,
  'w_right_sinknif.fbx': 1,
  'w_right_gun.fbx': 1,
};

function resolveWeaponAsset(
  partViewPath: string,
  guids: Map<string, string>,
  weapons: Record<string, Jyx2WeaponMeshDef>
): string | null {
  const rawExt = path.extname(partViewPath);
  const ext = rawExt.toLowerCase();
  const baseName = path.basename(partViewPath, rawExt);
  const weaponId = baseName;

  if (weapons[weaponId]) return weaponId;

  let fbxSrc: string | undefined;
  let texSrc: string | undefined;
  let colorHex: string | undefined;

  if (ext === '.prefab') {
    const txt = fs.readFileSync(partViewPath, 'utf-8');
    const meshM = /m_Mesh:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(txt);
    if (meshM) fbxSrc = guids.get(meshM[1].toLowerCase());
    const matM = /m_Materials:\s*\r?\n\s*-\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(txt);
    if (matM) {
      const matPath = guids.get(matM[1].toLowerCase());
      if (matPath) {
        const parsed = parseMatColorAndTexture(matPath, guids);
        texSrc = parsed.texPath;
        colorHex = parsed.colorHex;
      }
    }
  } else if (ext === '.fbx') {
    fbxSrc = partViewPath;
  }

  if (!fbxSrc || !fs.existsSync(fbxSrc)) {
    console.warn(`[Export Weapons] Missing FBX mesh for ${partViewPath}`);
    return null;
  }

  const fbxFileName = path.basename(fbxSrc);
  const fbxLower = fbxFileName.toLowerCase();
  if (!texSrc) {
    const fallbackName = FALLBACK_TEXTURE_BY_FBX[fbxLower];
    if (fallbackName) {
      const candidate = path.join(JYX2_ASSETS, '3D', 'Model', 'WeaponModel', 'Texture', fallbackName);
      if (fs.existsSync(candidate)) texSrc = candidate;
    }
  }

  // Copy FBX mesh
  const fbxDstName = fbxFileName;
  const fbxDst = path.join(OUT_MESHES, fbxDstName);
  if (!fs.existsSync(fbxDst) || fs.statSync(fbxDst).size !== fs.statSync(fbxSrc).size) {
    fs.copyFileSync(fbxSrc, fbxDst);
  }

  // Copy diffuse texture if available
  let textureUrl: string | undefined;
  if (texSrc && fs.existsSync(texSrc)) {
    const texDstName = path.basename(texSrc);
    const texDst = path.join(OUT_TEXTURES, texDstName);
    if (!fs.existsSync(texDst) || fs.statSync(texDst).size !== fs.statSync(texSrc).size) {
      fs.copyFileSync(texSrc, texDst);
    }
    textureUrl = `/assets/jyx2-3d/weapons/textures/${texDstName}`;
  }

  weapons[weaponId] = {
    id: weaponId,
    fbxUrl: `/assets/jyx2-3d/weapons/meshes/${fbxDstName}`,
    textureUrl,
    colorHex,
    stripRootTransform: true,
    bladeAxisZ: BLADE_AXIS_BY_FBX[fbxLower] ?? -1,
  };
  return weaponId;
}

function main(): void {
  fs.mkdirSync(OUT_MESHES, { recursive: true });
  fs.mkdirSync(OUT_TEXTURES, { recursive: true });

  console.log('[Export Weapons] Indexing jyx2 Assets GUIDs (read-only)...');
  const guids = buildGuidMap(JYX2_ASSETS);
  const manifest: Record<string, string> = fs.existsSync(MODELS_MANIFEST)
    ? (JSON.parse(fs.readFileSync(MODELS_MANIFEST, 'utf-8')) as Record<string, string>)
    : {};

  const weapons: Record<string, Jyx2WeaponMeshDef> = {};
  const byModel: Record<string, Record<string, Jyx2WeaponMountSpec>> = {};
  const byRoleName: Record<string, Record<string, Jyx2WeaponMountSpec>> = {};

  // Ensure default 3 weapons (Sword=1, Knife=2, Gudgel=3) + BigSword + Spear are always exported
  const defaultPrefabs = [
    'W_Right_SinSword.prefab',
    'W_Right_SinKnif.prefab',
    'W_Right_Gudgel.prefab',
    'W_Right_BigSword.prefab',
    'W_Right_Spear.prefab',
  ];
  for (const pf of defaultPrefabs) {
    const full = path.join(JYX2_ASSETS, 'BuildSource', 'ModelWeapons', pf);
    if (fs.existsSync(full)) {
      resolveWeaponAsset(full, guids, weapons);
    }
  }

  // Scan JYX2, SAMPLE, xiastart_roguelike ModelAssets in priority order (JYX2 primary)
  const modelDirs: Array<{ tag: string; dir: string }> = [
    { tag: 'jyx2', dir: path.join(JYX2_ASSETS, 'Mods', 'JYX2', 'Models') },
    { tag: 'sample', dir: path.join(JYX2_ASSETS, 'Mods', 'SAMPLE', 'Models') },
    { tag: 'roguelike', dir: path.join(JYX2_ASSETS, 'Mods', 'xiastart_roguelike', 'Models') },
  ];

  let parsedAssets = 0;
  let totalMounts = 0;

  for (const { tag, dir } of modelDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const fileName of fs.readdirSync(dir).filter((f) => f.endsWith('.asset')).sort()) {
      const fullPath = path.join(dir, fileName);
      const txt = fs.readFileSync(fullPath, 'utf-8');
      if (!txt.includes('m_SwordWeapon')) continue;
      parsedAssets++;

      const roleName = path.basename(fileName, '.asset');
      const viewM = /m_View:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(txt);
      const viewPath = viewM ? guids.get(viewM[1].toLowerCase()) : undefined;
      const glbUrl =
        manifest[`${tag}:${roleName}`] ??
        manifest[roleName] ??
        (viewPath ? `/assets/jyx2-3d/models/${path.basename(viewPath, path.extname(viewPath))}.glb` : undefined);
      const modelKey = glbUrl ? path.basename(glbUrl).toLowerCase() : '';

      const refBlocks = txt.split(/\r?\n    \d{8}:\r?\n/).slice(1);
      for (const blk of refBlocks) {
        const idM = /m_Id:\s*(\d+)/.exec(blk);
        const boneM = /m_BindBone:\s*([^\r\n]+)/.exec(blk);
        const pvM = /m_PartView:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(blk);
        if (!idM || !boneM || !pvM) continue;

        const weaponCode = Number(idM[1]);
        const bindBone = boneM[1].trim();
        const pvPath = guids.get(pvM[1].toLowerCase());
        if (!weaponCode || !bindBone || !pvPath) continue;

        const weaponId = resolveWeaponAsset(pvPath, guids, weapons);
        if (!weaponId) continue;

        const uPos = parseVec3(blk, 'm_OffsetPosition', [0, 0, 0]);
        const uRot = parseVec3(blk, 'm_OffsetRotation', [0, 0, 0]);
        const uScl = parseVec3(blk, 'm_OffsetScale', [1, 1, 1]);

        const mount: Jyx2WeaponMountSpec = {
          weaponCode,
          bindBone,
          weaponId,
          // Exact Unity -> glTF/Three.js conversion matching Jyx3GltfSceneExporter.cs
          position: [
            Number((-uPos[0]).toFixed(5)),
            Number(uPos[1].toFixed(5)),
            Number(uPos[2].toFixed(5)),
          ],
          quaternion: unityEulerToGltfQuat(uRot[0], uRot[1], uRot[2]),
          scale: [
            Number(uScl[0].toFixed(5)),
            Number(uScl[1].toFixed(5)),
            Number(uScl[2].toFixed(5)),
          ],
        };

        const codeKey = String(weaponCode);
        if (!byRoleName[roleName]) byRoleName[roleName] = {};
        if (!byRoleName[roleName][codeKey]) {
          byRoleName[roleName][codeKey] = mount;
          totalMounts++;
        }

        if (modelKey) {
          if (!byModel[modelKey]) byModel[modelKey] = {};
          if (!byModel[modelKey][codeKey]) {
            byModel[modelKey][codeKey] = mount;
          }
        }
      }
    }
  }

  const catalog: Jyx2WeaponCatalog = {
    version: 1,
    defaults: {
      '1': 'W_Right_SinSword',
      '2': 'W_Right_SinKnif',
      '3': 'W_Right_Gudgel',
    },
    weapons,
    byModel,
    byRoleName,
  };

  fs.writeFileSync(OUT_CATALOG, JSON.stringify(catalog, null, 2), 'utf-8');
  console.log(
    `[Export Weapons] ✓ Exported ${Object.keys(weapons).length} weapons, ${Object.keys(byModel).length} model mappings, ${Object.keys(byRoleName).length} role mappings (${totalMounts} mounts from ${parsedAssets} ModelAssets) -> ${OUT_CATALOG}`
  );
}

main();
