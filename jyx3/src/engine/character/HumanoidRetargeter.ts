import * as THREE from 'three';
import type { HumanoidAvatarConfig } from '../../core/schema/modSchema';
import type { AnimatedCharacterHandle, CharacterClipKey } from '../core/types';
import type { Jyx2MotionBank, SkillMotionOverride } from './Jyx2MotionBank';

/**
 * 22 core humanoid bones in strict topological order (parent before child).
 * Shared across bone auto-detection, T-Pose calibration, runtime retargeting,
 * and the Editor Humanoid Avatar mapping panel (#1561).
 */
export const HUMANOID_BONE_KEYS = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'leftToes',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'rightToes',
] as const;

export type HumanoidBoneKey = (typeof HUMANOID_BONE_KEYS)[number];

export interface HumanoidBoneGroup {
  label: string;
  keys: readonly HumanoidBoneKey[];
}

export const HUMANOID_BONE_GROUPS: readonly HumanoidBoneGroup[] = [
  {
    label: '躯干与头部',
    keys: ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'],
  },
  {
    label: '左臂',
    keys: ['leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand'],
  },
  {
    label: '右臂',
    keys: ['rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand'],
  },
  {
    label: '左腿',
    keys: ['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes'],
  },
  {
    label: '右腿',
    keys: ['rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'],
  },
];

export const HUMANOID_BONE_LABELS: Record<HumanoidBoneKey, string> = {
  hips: '骨盆 (Hips)',
  spine: '下脊柱 (Spine)',
  chest: '胸椎 (Chest)',
  upperChest: '上胸 (UpperChest)',
  neck: '颈部 (Neck)',
  head: '头部 (Head)',
  leftShoulder: '左肩 (L Shoulder)',
  leftUpperArm: '左上臂 (L UpperArm)',
  leftLowerArm: '左前臂 (L LowerArm)',
  leftHand: '左手 (L Hand)',
  rightShoulder: '右肩 (R Shoulder)',
  rightUpperArm: '右上臂 (R UpperArm)',
  rightLowerArm: '右前臂 (R LowerArm)',
  rightHand: '右手 (R Hand)',
  leftUpperLeg: '左大腿 (L UpperLeg)',
  leftLowerLeg: '左小腿 (L LowerLeg)',
  leftFoot: '左脚 (L Foot)',
  leftToes: '左脚趾 (L Toes)',
  rightUpperLeg: '右大腿 (R UpperLeg)',
  rightLowerLeg: '右小腿 (R LowerLeg)',
  rightFoot: '右脚 (R Foot)',
  rightToes: '右脚趾 (R Toes)',
};

export const DONOR_RIG_NAME = 'Zhujue';
export const DONOR_HIPS_HEIGHT = 1.0187;

/** Sanitized track node names in `public/assets/jyx2-3d/motion.bin` (`Zhujue`). */
export const DONOR_BONE_NAMES: Record<HumanoidBoneKey, string> = {
  hips: 'mixamorigHips',
  spine: 'mixamorigSpine',
  chest: 'mixamorigSpine1',
  upperChest: 'mixamorigSpine2',
  neck: 'mixamorigNeck',
  head: 'mixamorigHead',
  leftShoulder: 'mixamorigLeftShoulder',
  leftUpperArm: 'mixamorigLeftArm',
  leftLowerArm: 'mixamorigLeftForeArm',
  leftHand: 'mixamorigLeftHand',
  rightShoulder: 'mixamorigRightShoulder',
  rightUpperArm: 'mixamorigRightArm',
  rightLowerArm: 'mixamorigRightForeArm',
  rightHand: 'mixamorigRightHand',
  leftUpperLeg: 'mixamorigLeftUpLeg',
  leftLowerLeg: 'mixamorigLeftLeg',
  leftFoot: 'mixamorigLeftFoot',
  leftToes: 'mixamorigLeftToeBase',
  rightUpperLeg: 'mixamorigRightUpLeg',
  rightLowerLeg: 'mixamorigRightLeg',
  rightFoot: 'mixamorigRightFoot',
  rightToes: 'mixamorigRightToeBase',
};

const DONOR_PARENT: Partial<Record<HumanoidBoneKey, HumanoidBoneKey>> = {
  spine: 'hips',
  chest: 'spine',
  upperChest: 'chest',
  neck: 'upperChest',
  head: 'neck',
  leftShoulder: 'upperChest',
  leftUpperArm: 'leftShoulder',
  leftLowerArm: 'leftUpperArm',
  leftHand: 'leftLowerArm',
  rightShoulder: 'upperChest',
  rightUpperArm: 'rightShoulder',
  rightLowerArm: 'rightUpperArm',
  rightHand: 'rightLowerArm',
  leftUpperLeg: 'hips',
  leftLowerLeg: 'leftUpperLeg',
  leftFoot: 'leftLowerLeg',
  leftToes: 'leftFoot',
  rightUpperLeg: 'hips',
  rightLowerLeg: 'rightUpperLeg',
  rightFoot: 'rightLowerLeg',
  rightToes: 'rightFoot',
};

/**
 * Verified world-space T-Pose unit quaternions `[x, y, z, w]` extracted from
 * `public/assets/jyx2-3d/models/Zhujue.glb` (facing `+Z`, left = `+X`, right = `-X`, up = `+Y`).
 */
export const DONOR_WORLD_TPOSE: Record<HumanoidBoneKey, readonly [number, number, number, number]> = {
  hips: [0, 0, 0, 1],
  spine: [0, 0.00012, 0, -1],
  chest: [0, 0.00012, 0, -1],
  upperChest: [0, 0.000119, 0, -1],
  neck: [0, 0.00012, 0, -1],
  head: [0, 0.000121, 0, -1],
  leftShoulder: [-0.463156, -0.463156, 0.534309, -0.534309],
  leftUpperArm: [-0.592582, -0.592582, 0.385806, -0.385806],
  leftLowerArm: [-0.559639, -0.559639, 0.432208, -0.432208],
  leftHand: [-0.601863, -0.601863, 0.371162, -0.371162],
  rightShoulder: [0.463611, -0.463611, 0.533915, 0.533915],
  rightUpperArm: [-0.595402, 0.595402, -0.381441, -0.381441],
  rightLowerArm: [-0.562685, 0.562685, -0.428235, -0.428235],
  rightHand: [-0.583416, 0.583416, -0.399531, -0.399531],
  leftUpperLeg: [0.055273, 0, 0.998471, 0],
  leftLowerLeg: [0.065803, 0, 0.997833, 0],
  leftFoot: [-0.045888, 0.431297, 0.900774, -0.021972],
  leftToes: [0.042887, 0.705805, 0.705805, 0.042887],
  rightUpperLeg: [-0.055352, 0, 0.998467, 0],
  rightLowerLeg: [-0.065555, 0, 0.997849, 0],
  rightFoot: [0.045917, 0.426333, 0.903140, 0.021675],
  rightToes: [-0.039781, 0.705987, 0.705987, -0.039781],
};

/** Pre-built donor inverse world T-Pose quaternions. */
const DONOR_WORLD_TPOSE_Q: Record<HumanoidBoneKey, THREE.Quaternion> = {} as Record<
  HumanoidBoneKey,
  THREE.Quaternion
>;
const DONOR_WORLD_TPOSE_INV: Record<HumanoidBoneKey, THREE.Quaternion> = {} as Record<
  HumanoidBoneKey,
  THREE.Quaternion
>;
for (const key of HUMANOID_BONE_KEYS) {
  const q = new THREE.Quaternion(...DONOR_WORLD_TPOSE[key]).normalize();
  DONOR_WORLD_TPOSE_Q[key] = q;
  DONOR_WORLD_TPOSE_INV[key] = q.clone().invert();
}

const FINGER_EXCLUDE_RE = /(?:thumb|index|middle|ring|pinky|little|finger|metacarpal|carpal)/i;
const TWIST_EXCLUDE_RE = /(?:twist|roll|corrective|helper|adjust|scale|end$|_end$|leaf|pole|target|heel|cursor|traj)/i;

function normalizeBoneNameForMatch(name: string): string {
  // Strip common rig prefixes (mixamorig:, QuickRigCharacter1_, Bip001 , CC_Base_, DEF-, valvebiped_, etc.)
  let s = name.trim();
  const colonIdx = s.lastIndexOf(':');
  if (colonIdx >= 0) s = s.slice(colonIdx + 1);
  s = s.replace(/^(?:mixamorig\d*|quickrigcharacter\d*|cc_base|bip\d*|j_bip_[clrx]|def|org|mch|valvebiped)[_\s-]*/i, '');
  s = s.replace(/^[_\s-]+/, '');
  // Auto-Rig Pro midline suffix (.x) and stretch limb suffix (_stretch) (#1565)
  s = s.replace(/[._-]x$/i, '');
  s = s.replace(/[._-]stretch(?=[._-]|$)/gi, '');
  return s.toLowerCase().replace(/[\s._-]+/g, '');
}

function stripRigPrefixForSide(raw: string): string {
  const colonIdx = raw.lastIndexOf(':');
  const s = colonIdx >= 0 ? raw.slice(colonIdx + 1) : raw;
  return s.replace(/^(?:mixamorig\d*|quickrigcharacter\d*|cc_base|bip\d*|def|org|mch|valvebiped)[_\s-]*/i, '');
}

function isSideLeft(raw: string): boolean {
  const lower = stripRigPrefixForSide(raw).toLowerCase();
  return (
    /(?:^|[\s._:\-])(?:left|l)(?:$|[\s._:\-]|arm|hand|leg|foot|toe|shoulder|clavicle|elbow|forearm|knee|thigh|shin|calf|hip|ankle|wrist)/i.test(
      lower
    ) ||
    /(?:arm|hand|leg|foot|toe|shoulder|clavicle|forearm|thigh|shin|calf|upplleg|upleg|lowleg|foot|toebase)[_\s.\-]?(?:l|left)(?:$|\d)/i.test(
      lower
    ) ||
    /左/.test(raw)
  );
}

function isSideRight(raw: string): boolean {
  const lower = stripRigPrefixForSide(raw).toLowerCase();
  return (
    /(?:^|[\s._:\-])(?:right|r)(?:$|[\s._:\-]|arm|hand|leg|foot|toe|shoulder|clavicle|elbow|forearm|knee|thigh|shin|calf|hip|ankle|wrist)/i.test(
      lower
    ) ||
    /(?:arm|hand|leg|foot|toe|shoulder|clavicle|forearm|thigh|shin|calf|upplleg|upleg|lowleg|foot|toebase)[_\s.\-]?(?:r|right)(?:$|\d)/i.test(
      lower
    ) ||
    /右/.test(raw)
  );
}

const MATCH_PATTERNS: Record<HumanoidBoneKey, RegExp[]> = {
  hips: [
    /^(?:hips|hip|pelvis|cog|rootbone|c_hips)$/,
    /^(?:骨盆|腰部|臀部)$/,
    /(?:hips|pelvis)$/,
    /^(?:c_)?root(?:_master)?[._-]x$/i,
  ],
  spine: [
    /^(?:spine|spine0|spine01|spine1|waist|lowerback|torso)$/,
    /^(?:脊柱|下脊柱)$/,
  ],
  chest: [
    /^(?:chest|spine2|spine02|midspine|ribcage)$/,
    /^(?:胸|胸部|胸椎)$/,
  ],
  upperChest: [
    /^(?:upperchest|spine3|spine03|chest2|upperspine)$/,
    /^(?:上胸)$/,
  ],
  neck: [
    /^(?:neck|neck1|neck01|c_neck)$/,
    /^(?:颈|颈部|脖子)$/,
    /neck$/,
  ],
  head: [
    /^(?:head|c_head|headtop)$/,
    /^(?:头|头部)$/,
    /head$/,
  ],
  leftShoulder: [
    /^(?:leftshoulder|lshoulder|shoulderl|leftclavicle|lclavicle|claviclel|leftcollar|lcollar|shoulder)$/,
    /左肩/,
  ],
  leftUpperArm: [
    /^(?:leftupperarm|leftarm|lupperarm|larm|upperarml|arml|luparm|leftuparm|upperarm|arm)$/,
    /左上臂/,
  ],
  leftLowerArm: [
    /^(?:leftlowerarm|leftforearm|llowerarm|lforearm|lowerarml|forearml|lelbow|leftelbow|lowerarm|forearm)$/,
    /左前臂|左小臂/,
  ],
  leftHand: [
    /^(?:lefthand|lhand|handl|leftwrist|lwrist|hand)$/,
    /左手/,
  ],
  rightShoulder: [
    /^(?:rightshoulder|rshoulder|shoulderr|rightclavicle|rclavicle|clavicler|rightcollar|rcollar|shoulder)$/,
    /右肩/,
  ],
  rightUpperArm: [
    /^(?:rightupperarm|rightarm|rupperarm|rarm|upperarmr|armr|ruparm|rightuparm|upperarm|arm)$/,
    /右上臂/,
  ],
  rightLowerArm: [
    /^(?:rightlowerarm|rightforearm|rlowerarm|rforearm|lowerarmr|forearmr|relbow|rightelbow|lowerarm|forearm)$/,
    /右前臂|右小臂/,
  ],
  rightHand: [
    /^(?:righthand|rhand|handr|rightwrist|rwrist|hand)$/,
    /右手/,
  ],
  leftUpperLeg: [
    /^(?:leftupperleg|leftupleg|leftthigh|lupperleg|lupleg|lthigh|upperlegl|uplegl|thighl|upperleg|upleg|thigh)$/,
    /左大腿/,
  ],
  leftLowerLeg: [
    /^(?:leftlowerleg|leftleg|leftcalf|leftshin|llowerleg|lleg|lcalf|lshin|lowerlegl|legl|calfl|shinl|lowerleg|leg|calf|shin)$/,
    /左小腿/,
  ],
  leftFoot: [
    /^(?:leftfoot|lfoot|footl|leftankle|lankle|foot|ankle)$/,
    /左脚/,
  ],
  leftToes: [
    /^(?:lefttoebase|lefttoe|lefttoes|lefttoes01|ltoebase|ltoe|ltoes|toel|toesl|toes01l|toe01l|balll|leftball|lball|toebase|toe|toes|toes01|toe01|ball)$/,
    /左脚趾/,
  ],
  rightUpperLeg: [
    /^(?:rightupperleg|rightupleg|rightthigh|rupperleg|rupleg|rthigh|upperlegr|uplegr|thighr|upperleg|upleg|thigh)$/,
    /右大腿/,
  ],
  rightLowerLeg: [
    /^(?:rightlowerleg|rightleg|rightcalf|rightshin|rlowerleg|rleg|rcalf|rshin|lowerlegr|legr|calfr|shinr|lowerleg|leg|calf|shin)$/,
    /右小腿/,
  ],
  rightFoot: [
    /^(?:rightfoot|rfoot|footr|rightankle|rankle|foot|ankle)$/,
    /右脚/,
  ],
  rightToes: [
    /^(?:righttoebase|righttoe|righttoes|righttoes01|rtoebase|rtoe|rtoes|toer|toesr|toes01r|toe01r|ballr|rightball|rball|toebase|toe|toes|toes01|toe01|ball)$/,
    /右脚趾/,
  ],
};

function needsSide(key: HumanoidBoneKey): 'left' | 'right' | null {
  if (key.startsWith('left')) return 'left';
  if (key.startsWith('right')) return 'right';
  return null;
}

/**
 * Automatically maps arbitrary humanoid skeleton bone names (Mixamo, QuickRig, Biped,
 * Character Creator, Blender Rigify, VRM/MMD, Unreal, and common EN/ZH naming) to the
 * 22 canonical humanoid keys without duplicate assignments.
 */
export function autoDetectHumanoidBoneMap(
  rootOrNames: THREE.Object3D | string[]
): Partial<Record<HumanoidBoneKey, string>> {
  const names: string[] = [];
  const seen = new Set<string>();
  const push = (n: string) => {
    const trimmed = n?.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    names.push(trimmed);
  };

  if (Array.isArray(rootOrNames)) {
    for (const n of rootOrNames) push(n);
  } else {
    rootOrNames.traverse((obj) => {
      if ((obj as THREE.Bone).isBone || obj.children.length > 0) {
        push(obj.name);
      }
    });
    // Fallback: include leaf nodes if nothing was collected
    if (names.length === 0) {
      rootOrNames.traverse((obj) => push(obj.name));
    }
  }

  const used = new Set<string>();
  const result: Partial<Record<HumanoidBoneKey, string>> = {};

  const candidates = names.filter(
    (n) => !FINGER_EXCLUDE_RE.test(n) && !TWIST_EXCLUDE_RE.test(n)
  );

  // Special pass for spine / chest / upperChest chain ordering when rigs use
  // `Spine`, `Spine1`, `Spine2` or `Spine_01`, `Spine_02`, `Spine_03` or `spine.001`.
  const spineGroup: string[] = [];
  for (const raw of candidates) {
    const norm = normalizeBoneNameForMatch(raw);
    if (/^(?:spine\d*|chest\d*|upperchest|midspine|torso|waist)$/.test(norm)) {
      spineGroup.push(raw);
    }
  }

  const scoreSpine = (raw: string): number => {
    const norm = normalizeBoneNameForMatch(raw);
    if (/upperchest|chest2|upperspine/.test(norm)) return 300;
    if (/chest|midspine/.test(norm)) return 200;
    if (/waist/.test(norm)) return 50;
    const m = /spine(\d+)/.exec(norm);
    if (m) return 100 + Number(m[1]);
    return 100;
  };

  const orderedSpine = [...spineGroup].sort((a, b) => scoreSpine(a) - scoreSpine(b));
  if (orderedSpine.length === 1) {
    result.spine = orderedSpine[0];
    used.add(orderedSpine[0]);
  } else if (orderedSpine.length === 2) {
    result.spine = orderedSpine[0];
    result.chest = orderedSpine[1];
    used.add(orderedSpine[0]);
    used.add(orderedSpine[1]);
  } else if (orderedSpine.length >= 3) {
    result.spine = orderedSpine[0];
    result.chest = orderedSpine[1];
    result.upperChest = orderedSpine[orderedSpine.length - 1];
    used.add(orderedSpine[0]);
    used.add(orderedSpine[1]);
    used.add(orderedSpine[orderedSpine.length - 1]);
  }

  // General pass for all remaining bones
  for (const key of HUMANOID_BONE_KEYS) {
    if (result[key]) continue;
    const side = needsSide(key);
    const patterns = MATCH_PATTERNS[key];

    let best: { name: string; score: number } | null = null;
    for (const raw of candidates) {
      if (used.has(raw)) continue;
      const left = isSideLeft(raw);
      const right = isSideRight(raw);
      if (side === 'left' && (!left || right)) continue;
      if (side === 'right' && (!right || left)) continue;
      if (side === null && (left || right)) continue;

      const norm = normalizeBoneNameForMatch(raw);
      const rawLower = raw.toLowerCase();
      for (let pi = 0; pi < patterns.length; pi++) {
        const re = patterns[pi];
        if (re.test(norm) || re.test(raw) || re.test(rawLower)) {
          // Prefer earlier pattern, shorter stripped name, and real Mixamo/QuickRig/VRM names
          let score = (patterns.length - pi) * 100 - norm.length;
          if (/^j_bip_/i.test(raw)) score += 10;
          if (/^mixamorig/i.test(raw)) score += 10;
          if (/upper|lower|forearm|uparm|upleg|calf|shin/i.test(norm) && /upper|lower/.test(key.toLowerCase())) {
            score += 5;
          }
          // Avoid matching `hips` onto `root` when a real `hips`/`pelvis` exists
          if (key === 'hips' && /hips|pelvis/i.test(norm)) score += 20;
          if (!best || score > best.score) {
            best = { name: raw, score };
          }
          break;
        }
      }
    }

    if (best) {
      result[key] = best.name;
      used.add(best.name);
    }
  }

  return result;
}

export interface CustomBoneMappingPreset {
  id: string;
  name: string;
  boneMap: Partial<Record<HumanoidBoneKey, string>>;
  updatedAt: string;
}

const CUSTOM_BONE_PRESETS_KEY = 'jyx3_custom_humanoid_bone_presets_v1';

const SLOT_ALIAS_MAP = new Map<string, HumanoidBoneKey>();
for (const key of HUMANOID_BONE_KEYS) {
  SLOT_ALIAS_MAP.set(key.toLowerCase(), key);
  SLOT_ALIAS_MAP.set(key.toLowerCase().replace(/[^a-z0-9]/g, ''), key);
  const label = HUMANOID_BONE_LABELS[key];
  if (label) {
    SLOT_ALIAS_MAP.set(label.toLowerCase().trim(), key);
    const zhPart = label.split('(')[0]?.trim();
    if (zhPart) SLOT_ALIAS_MAP.set(zhPart.toLowerCase(), key);
    const paren = /\(([^)]+)\)/.exec(label)?.[1]?.trim();
    if (paren) {
      SLOT_ALIAS_MAP.set(paren.toLowerCase(), key);
      SLOT_ALIAS_MAP.set(paren.toLowerCase().replace(/[^a-z0-9]/g, ''), key);
    }
  }
}

function resolveBoneSlotKey(rawKey: string): HumanoidBoneKey | null {
  const trimmed = rawKey.trim().replace(/^["'`]+|["'`]+$/g, '');
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (SLOT_ALIAS_MAP.has(lower)) return SLOT_ALIAS_MAP.get(lower)!;
  const compact = lower.replace(/[\s._-]+/g, '');
  if (SLOT_ALIAS_MAP.has(compact)) return SLOT_ALIAS_MAP.get(compact)!;
  return null;
}

/**
 * Parses custom humanoid bone mapping text in JSON (`{ LeftUpperArm: "arm_stretch.l" }` or
 * `{ boneMap: {...} }`), `slot=bone`, `slot: bone`, CSV/TSV, or Markdown table rows (#1565).
 */
export function parseCustomBoneMappingText(raw: string): {
  map: Partial<Record<HumanoidBoneKey, string>>;
  matchedCount: number;
  unknownLines: string[];
} {
  const map: Partial<Record<HumanoidBoneKey, string>> = {};
  const unknownLines: string[] = [];
  const trimmed = raw.trim();
  if (!trimmed) return { map, matchedCount: 0, unknownLines };

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const sourceObj =
        parsed.boneMap && typeof parsed.boneMap === 'object' && !Array.isArray(parsed.boneMap)
          ? (parsed.boneMap as Record<string, unknown>)
          : parsed;
      for (const [k, v] of Object.entries(sourceObj)) {
        if (typeof v !== 'string' || !v.trim()) continue;
        const slot = resolveBoneSlotKey(k);
        if (slot) {
          map[slot] = v.trim();
        } else {
          unknownLines.push(`${k}: ${v}`);
        }
      }
      return { map, matchedCount: Object.keys(map).length, unknownLines };
    } catch {
      // Fall through to line-based parsing
    }
  }

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    if (line.startsWith('|')) {
      const cells = line
        .split('|')
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
      if (cells.length >= 2 && cells.every((c) => /^:?-+:?$/.test(c))) continue;
      if (cells.length >= 2) {
        let pairMatched = false;
        for (let i = 0; i + 1 < cells.length; i += 2) {
          const slot = resolveBoneSlotKey(cells[i]);
          const bone = cells[i + 1].replace(/^["'`]+|["'`]+$/g, '').trim();
          if (slot && bone) {
            map[slot] = bone;
            pairMatched = true;
          }
        }
        if (!pairMatched && !/槽位|slot/i.test(line)) unknownLines.push(line);
      }
      continue;
    }
    const m = /^([^=:,;\t]+)[=:,;\t]\s*(.+)$/.exec(line);
    if (!m) {
      unknownLines.push(line);
      continue;
    }
    const slot = resolveBoneSlotKey(m[1]);
    const bone = m[2].replace(/^["'`]+|["'`]+$/g, '').trim();
    if (slot && bone) {
      map[slot] = bone;
    } else {
      unknownLines.push(line);
    }
  }

  return { map, matchedCount: Object.keys(map).length, unknownLines };
}

/**
 * Applies a custom bone mapping onto a real skeleton's bone list (exact -> case-insensitive match),
 * optionally filling any remaining unmapped slots with `autoDetectHumanoidBoneMap`.
 */
export function applyCustomBoneMappingToSkeleton(
  customMap: Partial<Record<HumanoidBoneKey, string>>,
  boneNames: string[],
  opts?: { fallbackAutoDetect?: boolean }
): Partial<Record<HumanoidBoneKey, string>> {
  const byExact = new Set(boneNames);
  const byLower = new Map<string, string>();
  for (const b of boneNames) {
    const k = b.toLowerCase();
    if (!byLower.has(k)) byLower.set(k, b);
  }
  const result: Partial<Record<HumanoidBoneKey, string>> = {};
  for (const key of HUMANOID_BONE_KEYS) {
    const target = customMap[key]?.trim();
    if (!target) continue;
    if (byExact.has(target)) {
      result[key] = target;
    } else {
      const ci = byLower.get(target.toLowerCase());
      if (ci) result[key] = ci;
    }
  }
  if (opts?.fallbackAutoDetect) {
    const used = new Set(Object.values(result));
    const auto = autoDetectHumanoidBoneMap(boneNames);
    for (const key of HUMANOID_BONE_KEYS) {
      if (!result[key] && auto[key] && !used.has(auto[key]!)) {
        result[key] = auto[key];
        used.add(auto[key]!);
      }
    }
  }
  return result;
}

export function loadCustomBoneMappingPresets(): CustomBoneMappingPreset[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_BONE_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomBoneMappingPreset[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomBoneMappingPreset(
  name: string,
  boneMap: Partial<Record<HumanoidBoneKey, string>>
): CustomBoneMappingPreset[] {
  const trimmed = name.trim();
  if (!trimmed || typeof window === 'undefined' || !window.localStorage) {
    return loadCustomBoneMappingPresets();
  }
  const existing = loadCustomBoneMappingPresets();
  const id = `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const next: CustomBoneMappingPreset[] = [
    ...existing.filter((p) => p.name !== trimmed),
    {
      id,
      name: trimmed,
      boneMap: { ...boneMap },
      updatedAt: new Date().toISOString(),
    },
  ];
  try {
    window.localStorage.setItem(CUSTOM_BONE_PRESETS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function deleteCustomBoneMappingPreset(id: string): CustomBoneMappingPreset[] {
  const next = loadCustomBoneMappingPresets().filter((p) => p.id !== id);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CUSTOM_BONE_PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export interface SavedRestTransform {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
}

export type CapturedRestPose = Map<THREE.Object3D, SavedRestTransform>;

/** Captures every descendant node's local transform so calibration/preview can cleanly restore rest pose. */
export function captureRestPose(root: THREE.Object3D): CapturedRestPose {
  const pose: CapturedRestPose = new Map();
  root.traverse((obj) => {
    pose.set(obj, {
      pos: obj.position.clone(),
      quat: obj.quaternion.clone(),
      scale: obj.scale.clone(),
    });
  });
  return pose;
}

/** Restores a previously captured rest pose and updates world matrices. */
export function restoreRestPose(root: THREE.Object3D, pose: CapturedRestPose): void {
  for (const [obj, saved] of pose) {
    obj.position.copy(saved.pos);
    obj.quaternion.copy(saved.quat);
    obj.scale.copy(saved.scale);
  }
  root.updateMatrixWorld(true);
}

/** Resolves a bone name inside `root` (exact -> case-insensitive -> sanitized case-insensitive). */
export function resolveBoneObject(
  root: THREE.Object3D,
  name: string | undefined
): THREE.Object3D | null {
  if (!name?.trim()) return null;
  const target = name.trim();
  const targetLower = target.toLowerCase();
  const targetSan = THREE.PropertyBinding.sanitizeNodeName(target).toLowerCase();

  let lowerHit: THREE.Object3D | null = null;
  let sanHit: THREE.Object3D | null = null;
  let exactHit: THREE.Object3D | null = null;

  root.traverse((obj) => {
    if (exactHit || !obj.name) return;
    if (obj.name === target) {
      exactHit = obj;
      return;
    }
    const low = obj.name.toLowerCase();
    if (!lowerHit && low === targetLower) lowerHit = obj;
    if (!sanHit && THREE.PropertyBinding.sanitizeNodeName(obj.name).toLowerCase() === targetSan) {
      sanHit = obj;
    }
  });

  return exactHit ?? lowerHit ?? sanHit;
}

export interface CalibratedTPose {
  resolvedBones: Partial<Record<HumanoidBoneKey, THREE.Object3D>>;
  targetWorldTPose: Partial<Record<HumanoidBoneKey, THREE.Quaternion>>;
  calibratedLocalQuats: Partial<Record<HumanoidBoneKey, THREE.Quaternion>>;
  restLocalQuats: Map<THREE.Object3D, THREE.Quaternion>;
  facingYawRad: number;
  facingQuat: THREE.Quaternion;
  facingQuatInv: THREE.Quaternion;
  rootWorldQuat: THREE.Quaternion;
  hipsRestLocalPos: THREE.Vector3;
  hipsParentWorldQuatInv: THREE.Quaternion;
  hipsParentWorldScale: THREE.Vector3;
  targetHipsHeight: number;
  heightScale: number;
}

function getWorldPos(obj: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  return obj.getWorldPosition(out);
}

function getWorldQuat(obj: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  return obj.getWorldQuaternion(out).normalize();
}

/**
 * Computes the calibrated T-Pose frame for a target humanoid skeleton without mutating
 * the skeleton's rest pose permanently (always restores via `try/finally`).
 */
export function computeCalibratedTPose(
  root: THREE.Object3D,
  avatar: HumanoidAvatarConfig
): CalibratedTPose {
  const restPose = captureRestPose(root);
  const restLocalQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const [obj, saved] of restPose) {
    restLocalQuats.set(obj, saved.quat.clone());
  }

  try {
    root.updateMatrixWorld(true);
    const rootWorldQuat = getWorldQuat(root, new THREE.Quaternion());
    const rootWorldQuatInv = rootWorldQuat.clone().invert();

    const resolvedBones: Partial<Record<HumanoidBoneKey, THREE.Object3D>> = {};
    for (const key of HUMANOID_BONE_KEYS) {
      const mapped = avatar.boneMap?.[key];
      const obj = resolveBoneObject(root, mapped);
      if (obj) resolvedBones[key] = obj;
    }

    // Measure facing yaw in root-local horizontal space (+Z forward, +X left = donor convention)
    let facingYawRad = 0;
    if (typeof avatar.facingYawDeg === 'number' && Number.isFinite(avatar.facingYawDeg)) {
      facingYawRad = THREE.MathUtils.degToRad(avatar.facingYawDeg);
    } else {
      const leftRef =
        resolvedBones.leftUpperArm ?? resolvedBones.leftShoulder ?? resolvedBones.leftUpperLeg;
      const rightRef =
        resolvedBones.rightUpperArm ?? resolvedBones.rightShoulder ?? resolvedBones.rightUpperLeg;
      if (leftRef && rightRef) {
        const lPos = getWorldPos(leftRef, new THREE.Vector3());
        const rPos = getWorldPos(rightRef, new THREE.Vector3());
        const leftDir = lPos.sub(rPos).applyQuaternion(rootWorldQuatInv);
        leftDir.y = 0;
        if (leftDir.lengthSq() > 1e-6) {
          facingYawRad = Math.atan2(-leftDir.z, leftDir.x);
        }
      }
    }

    const localFacingQuat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      facingYawRad
    );
    const facingQuat = rootWorldQuat.clone().multiply(localFacingQuat).normalize();
    const facingQuatInv = facingQuat.clone().invert();

    // Auto-align limb bones to canonical T-Pose directions
    if (avatar.autoAlignTPose !== false) {
      // Preserve natural flat-foot/toe world orientations so leg straightening never injects tiptoe pitch (#1567).
      const footPreserveKeys: readonly HumanoidBoneKey[] = [
        'leftFoot',
        'rightFoot',
        'leftToes',
        'rightToes',
      ];
      const savedFootWorldQuats: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
      for (const fk of footPreserveKeys) {
        const fObj = resolvedBones[fk];
        if (fObj) savedFootWorldQuats[fk] = getWorldQuat(fObj, new THREE.Quaternion());
      }

      const alignDirPairs: Array<{
        bone: HumanoidBoneKey;
        children: HumanoidBoneKey[];
        donorDir: [number, number, number];
      }> = [
        { bone: 'leftUpperArm', children: ['leftLowerArm', 'leftHand'], donorDir: [1, 0, 0] },
        { bone: 'leftLowerArm', children: ['leftHand'], donorDir: [1, 0, 0] },
        { bone: 'rightUpperArm', children: ['rightLowerArm', 'rightHand'], donorDir: [-1, 0, 0] },
        { bone: 'rightLowerArm', children: ['rightHand'], donorDir: [-1, 0, 0] },
        { bone: 'leftUpperLeg', children: ['leftLowerLeg', 'leftFoot'], donorDir: [0, -1, 0] },
        { bone: 'leftLowerLeg', children: ['leftFoot'], donorDir: [0, -1, 0] },
        { bone: 'rightUpperLeg', children: ['rightLowerLeg', 'rightFoot'], donorDir: [0, -1, 0] },
        { bone: 'rightLowerLeg', children: ['rightFoot'], donorDir: [0, -1, 0] },
      ];

      const pBone = new THREE.Vector3();
      const pChild = new THREE.Vector3();
      const curDir = new THREE.Vector3();
      const targetDir = new THREE.Vector3();
      const qAlign = new THREE.Quaternion();
      const qWorld = new THREE.Quaternion();
      const qParentWorld = new THREE.Quaternion();

      for (const pair of alignDirPairs) {
        const boneObj = resolvedBones[pair.bone];
        if (!boneObj) continue;
        const childObj = pair.children.map((c) => resolvedBones[c]).find(Boolean);
        if (!childObj) continue;

        root.updateMatrixWorld(true);
        getWorldPos(boneObj, pBone);
        getWorldPos(childObj, pChild);
        curDir.subVectors(pChild, pBone);
        if (curDir.lengthSq() < 1e-8) continue;
        curDir.normalize();

        targetDir.set(...pair.donorDir).applyQuaternion(facingQuat).normalize();
        const dot = THREE.MathUtils.clamp(curDir.dot(targetDir), -1, 1);
        if (dot > 0.999999) continue;

        if (dot < -0.999999) {
          const ortho = Math.abs(curDir.y) < 0.9
            ? new THREE.Vector3(0, 1, 0)
            : new THREE.Vector3(0, 0, 1);
          ortho.cross(curDir).normalize();
          qAlign.setFromAxisAngle(ortho, Math.PI);
        } else {
          qAlign.setFromUnitVectors(curDir, targetDir);
        }

        getWorldQuat(boneObj, qWorld);
        const newWorld = qAlign.multiply(qWorld).normalize();
        if (boneObj.parent) {
          getWorldQuat(boneObj.parent, qParentWorld);
          boneObj.quaternion.copy(qParentWorld.invert().multiply(newWorld)).normalize();
        } else {
          boneObj.quaternion.copy(newWorld).normalize();
        }
      }
      root.updateMatrixWorld(true);

      // Restore feet first, then toes, keeping rest flat-foot orientation in world space (#1567).
      for (const group of [['leftFoot', 'rightFoot'], ['leftToes', 'rightToes']] as const) {
        let restored = false;
        for (const fk of group) {
          const fObj = resolvedBones[fk];
          const targetQ = savedFootWorldQuats[fk];
          if (!fObj || !targetQ) continue;
          if (fObj.parent) {
            getWorldQuat(fObj.parent, qParentWorld);
            fObj.quaternion.copy(qParentWorld.invert().multiply(targetQ)).normalize();
          } else {
            fObj.quaternion.copy(targetQ).normalize();
          }
          restored = true;
        }
        if (restored) root.updateMatrixWorld(true);
      }
    }

    // Apply manual per-bone Euler XYZ offsets (degrees)
    if (avatar.tPoseOffsets) {
      const euler = new THREE.Euler(0, 0, 0, 'XYZ');
      const qOff = new THREE.Quaternion();
      for (const key of HUMANOID_BONE_KEYS) {
        const off = avatar.tPoseOffsets[key];
        const boneObj = resolvedBones[key];
        if (!off || !boneObj) continue;
        if (off[0] === 0 && off[1] === 0 && off[2] === 0) continue;
        euler.set(
          THREE.MathUtils.degToRad(off[0]),
          THREE.MathUtils.degToRad(off[1]),
          THREE.MathUtils.degToRad(off[2]),
          'XYZ'
        );
        qOff.setFromEuler(euler);
        boneObj.quaternion.multiply(qOff).normalize();
      }
      root.updateMatrixWorld(true);
    }

    const targetWorldTPose: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
    const calibratedLocalQuats: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
    for (const key of HUMANOID_BONE_KEYS) {
      const boneObj = resolvedBones[key];
      if (!boneObj) continue;
      targetWorldTPose[key] = getWorldQuat(boneObj, new THREE.Quaternion());
      calibratedLocalQuats[key] = boneObj.quaternion.clone().normalize();
    }

    // Measure hips height in world space
    const hipsObj = resolvedBones.hips;
    const hipsRestLocalPos = hipsObj
      ? (restPose.get(hipsObj)?.pos.clone() ?? hipsObj.position.clone())
      : new THREE.Vector3();
    const hipsParentWorldQuatInv = new THREE.Quaternion();
    const hipsParentWorldScale = new THREE.Vector3(1, 1, 1);

    let targetHipsHeight = DONOR_HIPS_HEIGHT;
    if (hipsObj) {
      if (hipsObj.parent) {
        hipsObj.parent.getWorldQuaternion(hipsParentWorldQuatInv).normalize().invert();
        hipsObj.parent.getWorldScale(hipsParentWorldScale);
      }
      const hipsWorldPos = getWorldPos(hipsObj, new THREE.Vector3());
      // Find lowest ground reference from mesh Box3 or lowest foot/toe bone
      let minY = Infinity;
      const box = new THREE.Box3().setFromObject(root);
      if (!box.isEmpty() && Number.isFinite(box.min.y)) {
        minY = box.min.y;
      } else {
        const tmp = new THREE.Vector3();
        for (const k of ['leftToes', 'rightToes', 'leftFoot', 'rightFoot', 'leftLowerLeg', 'rightLowerLeg'] as const) {
          const b = resolvedBones[k];
          if (b) {
            getWorldPos(b, tmp);
            if (tmp.y < minY) minY = tmp.y;
          }
        }
        if (!Number.isFinite(minY)) minY = root.getWorldPosition(tmp).y;
      }
      const measured = hipsWorldPos.y - minY;
      if (Number.isFinite(measured) && measured > 0.05) {
        targetHipsHeight = measured;
      }
    }

    const heightScale = targetHipsHeight / DONOR_HIPS_HEIGHT;

    return {
      resolvedBones,
      targetWorldTPose,
      calibratedLocalQuats,
      restLocalQuats,
      facingYawRad,
      facingQuat,
      facingQuatInv,
      rootWorldQuat,
      hipsRestLocalPos,
      hipsParentWorldQuatInv,
      hipsParentWorldScale,
      targetHipsHeight,
      heightScale,
    };
  } finally {
    restoreRestPose(root, restPose);
  }
}

/** Applies the calibrated T-Pose local quaternions directly to the live model (for Editor T-Pose preview). */
export function applyCalibratedTPoseToObject(
  root: THREE.Object3D,
  calibrated: CalibratedTPose
): void {
  for (const key of HUMANOID_BONE_KEYS) {
    const boneObj = calibrated.resolvedBones[key];
    const q = calibrated.calibratedLocalQuats[key];
    if (boneObj && q) boneObj.quaternion.copy(q);
  }
  root.updateMatrixWorld(true);
}

function sampleQuatTrack(
  track: THREE.QuaternionKeyframeTrack,
  time: number,
  out: THREE.Quaternion
): THREE.Quaternion {
  const times = track.times;
  const vals = track.values;
  const n = times.length;
  if (n === 0) return out.identity();
  if (n === 1 || time <= times[0]) {
    return out.set(vals[0], vals[1], vals[2], vals[3]).normalize();
  }
  if (time >= times[n - 1]) {
    const i = (n - 1) * 4;
    return out.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]).normalize();
  }
  // Binary search segment
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid;
  }
  const t0 = times[lo];
  const t1 = times[hi];
  const alpha = t1 > t0 ? (time - t0) / (t1 - t0) : 0;
  const i0 = lo * 4;
  const i1 = hi * 4;
  const q0 = out.set(vals[i0], vals[i0 + 1], vals[i0 + 2], vals[i0 + 3]).normalize();
  _tmpQSample.set(vals[i1], vals[i1 + 1], vals[i1 + 2], vals[i1 + 3]).normalize();
  return q0.slerp(_tmpQSample, alpha).normalize();
}

function sampleVecTrack(
  track: THREE.VectorKeyframeTrack,
  time: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const times = track.times;
  const vals = track.values;
  const n = times.length;
  if (n === 0) return out.set(0, 0, 0);
  if (n === 1 || time <= times[0]) {
    return out.set(vals[0], vals[1], vals[2]);
  }
  if (time >= times[n - 1]) {
    const i = (n - 1) * 3;
    return out.set(vals[i], vals[i + 1], vals[i + 2]);
  }
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid;
  }
  const t0 = times[lo];
  const t1 = times[hi];
  const alpha = t1 > t0 ? (time - t0) / (t1 - t0) : 0;
  const i0 = lo * 3;
  const i1 = hi * 3;
  return out.set(
    vals[i0] + (vals[i1] - vals[i0]) * alpha,
    vals[i0 + 1] + (vals[i1 + 1] - vals[i0 + 1]) * alpha,
    vals[i0 + 2] + (vals[i1 + 2] - vals[i0 + 2]) * alpha
  );
}

const _tmpQSample = new THREE.Quaternion();

/**
 * Retargets a built-in `Zhujue` AnimationClip from `motion.bin` onto an arbitrary
 * humanoid skeleton described by `HumanoidAvatarConfig`.
 *
 * Handles:
 * - A-Pose / arms-down / arbitrary facing yaw differences via T-Pose calibration
 * - Arbitrary unmapped intermediate bones (e.g. twist bones, missing spine levels)
 * - Partial bone maps (only mapped bones receive tracks)
 * - Height-scaled hips position delta in parent local space
 * - Hemisphere continuity to prevent 360-degree quaternion flip glitches
 */
export function retargetJyx2ClipToAvatar(
  donorClip: THREE.AnimationClip,
  root: THREE.Object3D,
  avatar: HumanoidAvatarConfig,
  cachedTPose?: CalibratedTPose
): THREE.AnimationClip {
  const calibrated = cachedTPose ?? computeCalibratedTPose(root, avatar);

  // Index donor tracks by sanitized node name + property
  const donorQuatTracks = new Map<string, THREE.QuaternionKeyframeTrack>();
  let donorHipsPosTrack: THREE.VectorKeyframeTrack | null = null;
  let sampleTimes: Float32Array = new Float32Array([0]);

  for (const track of donorClip.tracks) {
    if (track.times.length > sampleTimes.length) {
      sampleTimes = new Float32Array(track.times);
    }
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx < 0) continue;
    const nodeName = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);
    if (prop === 'quaternion' && track instanceof THREE.QuaternionKeyframeTrack) {
      donorQuatTracks.set(nodeName, track);
    } else if (
      prop === 'position' &&
      nodeName === DONOR_BONE_NAMES.hips &&
      track instanceof THREE.VectorKeyframeTrack
    ) {
      donorHipsPosTrack = track;
    }
  }

  const frameCount = Math.max(1, sampleTimes.length);
  const mappedKeys = HUMANOID_BONE_KEYS.filter(
    (k) => Boolean(calibrated.resolvedBones[k] && calibrated.targetWorldTPose[k])
  );

  // Build reverse lookup: target Object3D -> canonical HumanoidBoneKey
  const objToKey = new Map<THREE.Object3D, HumanoidBoneKey>();
  for (const key of mappedKeys) {
    const obj = calibrated.resolvedBones[key];
    if (obj) objToKey.set(obj, key);
  }

  // Allocate output value buffers
  const quatBuffers: Partial<Record<HumanoidBoneKey, Float32Array>> = {};
  const prevLocalQuat: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
  for (const key of mappedKeys) {
    quatBuffers[key] = new Float32Array(frameCount * 4);
  }
  const hipsPosBuffer =
    calibrated.resolvedBones.hips && donorHipsPosTrack
      ? new Float32Array(frameCount * 3)
      : null;

  // Scratch maps & math temporaries (zero per-frame GC churn)
  const donorWorldQuat: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
  const targetDesiredWorldQuat: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
  for (const key of HUMANOID_BONE_KEYS) {
    donorWorldQuat[key] = new THREE.Quaternion();
    targetDesiredWorldQuat[key] = new THREE.Quaternion();
  }

  const qLocalSample = new THREE.Quaternion();
  const qDonorDelta = new THREE.Quaternion();
  const qTargetDelta = new THREE.Quaternion();
  const qParentWorld = new THREE.Quaternion();
  const qOutLocal = new THREE.Quaternion();
  const vHips = new THREE.Vector3();
  const chainStack: THREE.Quaternion[] = [];

  for (let f = 0; f < frameCount; f++) {
    const t = sampleTimes[f];

    // 1. Donor forward kinematics in topological order
    for (const key of HUMANOID_BONE_KEYS) {
      const track = donorQuatTracks.get(DONOR_BONE_NAMES[key]);
      if (track) {
        sampleQuatTrack(track, t, qLocalSample);
      } else {
        qLocalSample.identity();
      }
      const parentKey = DONOR_PARENT[key];
      const out = donorWorldQuat[key]!;
      if (parentKey && donorWorldQuat[parentKey]) {
        out.copy(donorWorldQuat[parentKey]!).multiply(qLocalSample).normalize();
      } else {
        out.copy(qLocalSample).normalize();
      }
    }

    // 2. Retarget each mapped bone in topological order
    for (const key of mappedKeys) {
      const boneObj = calibrated.resolvedBones[key]!;
      const targetTPose = calibrated.targetWorldTPose[key]!;
      const dWorld = donorWorldQuat[key]!;

      // dR_donor = R_donor * inv(R_donor_T)
      qDonorDelta.copy(dWorld).multiply(DONOR_WORLD_TPOSE_INV[key]).normalize();
      // Rotate delta into target facing frame: R_facing * dR_donor * inv(R_facing)
      qTargetDelta
        .copy(calibrated.facingQuat)
        .multiply(qDonorDelta)
        .multiply(calibrated.facingQuatInv)
        .normalize();

      const desiredWorld = targetDesiredWorldQuat[key]!;
      desiredWorld.copy(qTargetDelta).multiply(targetTPose).normalize();

      // Reconstruct target parent world quaternion walking through any unmapped intermediate nodes
      qParentWorld.copy(calibrated.rootWorldQuat);
      if (boneObj.parent) {
        chainStack.length = 0;
        let cur: THREE.Object3D | null = boneObj.parent;
        let baseWorld: THREE.Quaternion | null = null;
        while (cur && cur !== root) {
          const ancestorKey = objToKey.get(cur);
          if (ancestorKey && targetDesiredWorldQuat[ancestorKey]) {
            baseWorld = targetDesiredWorldQuat[ancestorKey]!;
            break;
          }
          const restQ = calibrated.restLocalQuats.get(cur) ?? cur.quaternion;
          chainStack.push(restQ);
          cur = cur.parent;
        }
        if (baseWorld) qParentWorld.copy(baseWorld);
        for (let i = chainStack.length - 1; i >= 0; i--) {
          qParentWorld.multiply(chainStack[i]).normalize();
        }
      }

      // q_local = inv(R_parent_cur) * R_target_desired
      qOutLocal.copy(qParentWorld).invert().multiply(desiredWorld).normalize();

      // Hemisphere continuity
      const prev = prevLocalQuat[key];
      if (prev && prev.dot(qOutLocal) < 0) {
        qOutLocal.x = -qOutLocal.x;
        qOutLocal.y = -qOutLocal.y;
        qOutLocal.z = -qOutLocal.z;
        qOutLocal.w = -qOutLocal.w;
      }
      if (!prev) prevLocalQuat[key] = qOutLocal.clone();
      else prev.copy(qOutLocal);

      const buf = quatBuffers[key]!;
      const off = f * 4;
      buf[off] = qOutLocal.x;
      buf[off + 1] = qOutLocal.y;
      buf[off + 2] = qOutLocal.z;
      buf[off + 3] = qOutLocal.w;
    }

    // 3. Scaled hips position delta
    if (hipsPosBuffer && donorHipsPosTrack) {
      sampleVecTrack(donorHipsPosTrack, t, vHips);
      vHips.y -= DONOR_HIPS_HEIGHT;
      vHips.applyQuaternion(calibrated.facingQuat);
      vHips.multiplyScalar(calibrated.heightScale);
      vHips.applyQuaternion(calibrated.hipsParentWorldQuatInv);
      const sx = Math.abs(calibrated.hipsParentWorldScale.x) > 1e-5 ? calibrated.hipsParentWorldScale.x : 1;
      const sy = Math.abs(calibrated.hipsParentWorldScale.y) > 1e-5 ? calibrated.hipsParentWorldScale.y : 1;
      const sz = Math.abs(calibrated.hipsParentWorldScale.z) > 1e-5 ? calibrated.hipsParentWorldScale.z : 1;
      const off = f * 3;
      hipsPosBuffer[off] = calibrated.hipsRestLocalPos.x + vHips.x / sx;
      hipsPosBuffer[off + 1] = calibrated.hipsRestLocalPos.y + vHips.y / sy;
      hipsPosBuffer[off + 2] = calibrated.hipsRestLocalPos.z + vHips.z / sz;
    }
  }

  const outTracks: THREE.KeyframeTrack[] = [];
  for (const key of mappedKeys) {
    const boneObj = calibrated.resolvedBones[key]!;
    const nodeName = THREE.PropertyBinding.sanitizeNodeName(boneObj.name);
    outTracks.push(new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, sampleTimes, quatBuffers[key]!));
  }
  if (hipsPosBuffer && calibrated.resolvedBones.hips) {
    const nodeName = THREE.PropertyBinding.sanitizeNodeName(calibrated.resolvedBones.hips.name);
    outTracks.push(new THREE.VectorKeyframeTrack(`${nodeName}.position`, sampleTimes, hipsPosBuffer));
  }

  return new THREE.AnimationClip(
    `retarget:${donorClip.name}`,
    Math.max(0.001, donorClip.duration),
    outTracks
  );
}

/**
 * Connects a custom-rig character with a configured `HumanoidAvatarConfig` to the shared
 * built-in `motion.bin` animation bank, matching the exact handle contract of `connectJyx2Motions`.
 */
export function connectAvatarMotions(
  root: THREE.Object3D,
  avatar: HumanoidAvatarConfig,
  bank: Jyx2MotionBank,
  mixer: THREE.AnimationMixer,
  actions: AnimatedCharacterHandle['actions']
) {
  const defaults = bank.index.defaults;
  const builtIn = { ...actions };
  const calibrated = computeCalibratedTPose(root, avatar);
  const clipCache = new Map<number, THREE.AnimationClip>();

  function getRetargetedClip(id: number): THREE.AnimationClip | undefined {
    const cached = clipCache.get(id);
    if (cached) return cached;
    const donor = bank.clip(DONOR_RIG_NAME, id);
    if (!donor) return undefined;
    const retargeted = retargetJyx2ClipToAvatar(donor, root, avatar, calibrated);
    clipCache.set(id, retargeted);
    return retargeted;
  }

  function bind(name: CharacterClipKey, id: number): boolean {
    const clip = getRetargetedClip(id);
    actions[name] = clip ? mixer.clipAction(clip) : builtIn[name];
    return Boolean(clip);
  }

  const locomotion = bind('walk', defaults.walk);
  if (locomotion) actions.run = actions.walk;
  bind('idle', defaults.idle);
  bind('bigmap_idle1', defaults.worldIdle[0]);
  bind('bigmap_idle2', defaults.worldIdle[1]);
  bind('use_item', defaults.use_item);
  bind('anqi', defaults.anqi);

  function equip(mod: string, id?: string, name?: string, override?: SkillMotionOverride): boolean {
    const found = bank.display(mod, id, name);
    const pick = (key: keyof SkillMotionOverride): number =>
      override?.[key] !== undefined && override[key]! >= 0 ? override[key]! : (found?.[key] ?? -1);
    const display =
      override || found
        ? {
            idle: pick('idle'),
            move: pick('move'),
            hurt: pick('hurt'),
            stun: pick('stun'),
            attack: pick('attack'),
          }
        : undefined;
    bind('battle_idle', display && display.idle >= 0 ? display.idle : defaults.battle_idle);
    bind('run', display && display.move >= 0 ? display.move : defaults.move);
    bind('hit', display && display.hurt >= 0 ? display.hurt : defaults.hurt);
    bind('stun', display && display.stun >= 0 ? display.stun : defaults.stun);
    return bind('attack', display?.attack ?? -1);
  }

  function controller(path: string) {
    const key = path.split(/[\\/]/).pop()?.replace(/\.controller$/i, '').toLowerCase();
    if (!key || !Object.hasOwn(bank.index.controllers, key)) return;
    const id = bank.index.controllers[key];
    if (!bind('story', id)) return;
    return bank.index.local[DONOR_RIG_NAME]?.[id] ?? bank.index.clips[id];
  }

  function die() {
    const list = defaults.die;
    bind('die', list[Math.floor(Math.random() * list.length)]);
  }

  return { locomotion, equip, controller, die, calibrated };
}

/**
 * Checks whether at least 3 quaternion tracks in `clip` target nodes that exist on `targetRoot`
 * (exact, case-insensitive, or sanitized name match), indicating direct playback compatibility (#1566).
 */
export function canBindClipDirectlyToSkeleton(
  clip: THREE.AnimationClip,
  targetRoot: THREE.Object3D
): boolean {
  let matched = 0;
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.quaternion')) continue;
    const nodeName = track.name.slice(0, track.name.lastIndexOf('.'));
    if (!nodeName) continue;
    if (resolveBoneObject(targetRoot, nodeName)) {
      matched++;
      if (matched >= 3) return true;
    }
  }
  return false;
}

/**
 * Retargets an AnimationClip exported from an arbitrary donor GLB rig onto a target humanoid
 * skeleton described by `targetAvatar` (#1566). Handles differing bone names, A/T-pose rest
 * orientations, facing yaw, unmapped intermediate bones, and height differences.
 */
export function retargetClipFromGlbToAvatar(
  donorClip: THREE.AnimationClip,
  donorRoot: THREE.Object3D,
  targetRoot: THREE.Object3D,
  targetAvatar: HumanoidAvatarConfig,
  opts?: { donorAvatar?: HumanoidAvatarConfig; cachedTargetTPose?: CalibratedTPose }
): THREE.AnimationClip {
  const donorMap =
    opts?.donorAvatar && Object.keys(opts.donorAvatar.boneMap ?? {}).length >= 3
      ? opts.donorAvatar.boneMap
      : (autoDetectHumanoidBoneMap(donorRoot) as Record<string, string>);
  const donorAvatar: HumanoidAvatarConfig = {
    enabled: true,
    autoAlignTPose: opts?.donorAvatar?.autoAlignTPose ?? true,
    facingYawDeg: opts?.donorAvatar?.facingYawDeg,
    tPoseOffsets: opts?.donorAvatar?.tPoseOffsets,
    boneMap: donorMap,
  };

  const donorCal = computeCalibratedTPose(donorRoot, donorAvatar);
  const targetCal = opts?.cachedTargetTPose ?? computeCalibratedTPose(targetRoot, targetAvatar);

  // Index donor tracks by exact, lowercase, and sanitized node names
  const donorQuatTracks = new Map<string, THREE.QuaternionKeyframeTrack>();
  const donorPosTracks = new Map<string, THREE.VectorKeyframeTrack>();
  let sampleTimes: Float32Array = new Float32Array([0]);

  const indexTrack = <T extends THREE.KeyframeTrack>(map: Map<string, T>, nodeName: string, track: T) => {
    map.set(nodeName, track);
    map.set(nodeName.toLowerCase(), track);
    map.set(THREE.PropertyBinding.sanitizeNodeName(nodeName).toLowerCase(), track);
  };

  for (const track of donorClip.tracks) {
    if (track.times.length > sampleTimes.length) {
      sampleTimes = new Float32Array(track.times);
    }
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx < 0) continue;
    const nodeName = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);
    if (prop === 'quaternion' && track instanceof THREE.QuaternionKeyframeTrack) {
      indexTrack(donorQuatTracks, nodeName, track);
    } else if (prop === 'position' && track instanceof THREE.VectorKeyframeTrack) {
      indexTrack(donorPosTracks, nodeName, track);
    }
  }

  const lookupQuatTrack = (obj: THREE.Object3D): THREE.QuaternionKeyframeTrack | undefined =>
    donorQuatTracks.get(obj.name) ??
    donorQuatTracks.get(obj.name.toLowerCase()) ??
    donorQuatTracks.get(THREE.PropertyBinding.sanitizeNodeName(obj.name).toLowerCase());

  const donorHipsObj = donorCal.resolvedBones.hips;
  const donorHipsPosTrack = donorHipsObj
    ? (donorPosTracks.get(donorHipsObj.name) ??
      donorPosTracks.get(donorHipsObj.name.toLowerCase()) ??
      donorPosTracks.get(THREE.PropertyBinding.sanitizeNodeName(donorHipsObj.name).toLowerCase()))
    : undefined;

  const frameCount = Math.max(1, sampleTimes.length);
  const donorMappedKeys = HUMANOID_BONE_KEYS.filter(
    (k) => Boolean(donorCal.resolvedBones[k] && donorCal.targetWorldTPose[k])
  );
  const targetMappedKeys = HUMANOID_BONE_KEYS.filter(
    (k) =>
      Boolean(
        targetCal.resolvedBones[k] &&
          targetCal.targetWorldTPose[k] &&
          donorCal.resolvedBones[k] &&
          donorCal.targetWorldTPose[k]
      )
  );

  const donorObjToKey = new Map<THREE.Object3D, HumanoidBoneKey>();
  for (const k of donorMappedKeys) donorObjToKey.set(donorCal.resolvedBones[k]!, k);
  const targetObjToKey = new Map<THREE.Object3D, HumanoidBoneKey>();
  for (const k of targetMappedKeys) targetObjToKey.set(targetCal.resolvedBones[k]!, k);

  const donorTPoseInv: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
  for (const k of donorMappedKeys) {
    donorTPoseInv[k] = donorCal.targetWorldTPose[k]!.clone().invert();
  }

  const quatBuffers: Partial<Record<HumanoidBoneKey, Float32Array>> = {};
  const prevLocalQuat: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
  for (const k of targetMappedKeys) quatBuffers[k] = new Float32Array(frameCount * 4);

  const hipsPosBuffer =
    targetCal.resolvedBones.hips && donorHipsObj && donorHipsPosTrack
      ? new Float32Array(frameCount * 3)
      : null;

  const donorWorldQuat: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
  const targetDesiredWorldQuat: Partial<Record<HumanoidBoneKey, THREE.Quaternion>> = {};
  for (const k of HUMANOID_BONE_KEYS) {
    donorWorldQuat[k] = new THREE.Quaternion();
    targetDesiredWorldQuat[k] = new THREE.Quaternion();
  }

  const qLocalSample = new THREE.Quaternion();
  const qDonorDelta = new THREE.Quaternion();
  const qFacingNormalizedDelta = new THREE.Quaternion();
  const qTargetDelta = new THREE.Quaternion();
  const qParentWorld = new THREE.Quaternion();
  const qOutLocal = new THREE.Quaternion();
  const vHips = new THREE.Vector3();
  const vDonorRestHips = new THREE.Vector3();
  if (donorHipsObj) vDonorRestHips.copy(donorCal.hipsRestLocalPos);
  const heightRatio =
    targetCal.targetHipsHeight / Math.max(0.05, donorCal.targetHipsHeight);
  const chainStack: THREE.Quaternion[] = [];

  for (let f = 0; f < frameCount; f++) {
    const t = sampleTimes[f];

    // 1. Donor FK along actual donor bone hierarchy (including unmapped intermediate bones)
    for (const key of donorMappedKeys) {
      const obj = donorCal.resolvedBones[key]!;
      const track = lookupQuatTrack(obj);
      if (track) {
        sampleQuatTrack(track, t, qLocalSample);
      } else {
        qLocalSample.copy(donorCal.restLocalQuats.get(obj) ?? obj.quaternion);
      }
      qParentWorld.copy(donorCal.rootWorldQuat);
      if (obj.parent) {
        chainStack.length = 0;
        let cur: THREE.Object3D | null = obj.parent;
        let baseWorld: THREE.Quaternion | null = null;
        while (cur && cur !== donorRoot) {
          const ancKey = donorObjToKey.get(cur);
          if (ancKey && donorWorldQuat[ancKey]) {
            baseWorld = donorWorldQuat[ancKey]!;
            break;
          }
          chainStack.push(donorCal.restLocalQuats.get(cur) ?? cur.quaternion);
          cur = cur.parent;
        }
        if (baseWorld) qParentWorld.copy(baseWorld);
        for (let i = chainStack.length - 1; i >= 0; i--) {
          qParentWorld.multiply(chainStack[i]).normalize();
        }
      }
      donorWorldQuat[key]!.copy(qParentWorld).multiply(qLocalSample).normalize();
    }

    // 2. Retarget each shared mapped bone in topological order
    for (const key of targetMappedKeys) {
      const boneObj = targetCal.resolvedBones[key]!;
      const targetTPose = targetCal.targetWorldTPose[key]!;
      const dWorld = donorWorldQuat[key]!;

      // Normalize donor world delta into donor-facing frame, then rotate into target-facing frame
      qDonorDelta.copy(dWorld).multiply(donorTPoseInv[key]!).normalize();
      qFacingNormalizedDelta
        .copy(donorCal.facingQuatInv)
        .multiply(qDonorDelta)
        .multiply(donorCal.facingQuat)
        .normalize();
      qTargetDelta
        .copy(targetCal.facingQuat)
        .multiply(qFacingNormalizedDelta)
        .multiply(targetCal.facingQuatInv)
        .normalize();

      const desiredWorld = targetDesiredWorldQuat[key]!;
      desiredWorld.copy(qTargetDelta).multiply(targetTPose).normalize();

      qParentWorld.copy(targetCal.rootWorldQuat);
      if (boneObj.parent) {
        chainStack.length = 0;
        let cur: THREE.Object3D | null = boneObj.parent;
        let baseWorld: THREE.Quaternion | null = null;
        while (cur && cur !== targetRoot) {
          const ancKey = targetObjToKey.get(cur);
          if (ancKey && targetDesiredWorldQuat[ancKey]) {
            baseWorld = targetDesiredWorldQuat[ancKey]!;
            break;
          }
          chainStack.push(targetCal.restLocalQuats.get(cur) ?? cur.quaternion);
          cur = cur.parent;
        }
        if (baseWorld) qParentWorld.copy(baseWorld);
        for (let i = chainStack.length - 1; i >= 0; i--) {
          qParentWorld.multiply(chainStack[i]).normalize();
        }
      }

      qOutLocal.copy(qParentWorld).invert().multiply(desiredWorld).normalize();
      const prev = prevLocalQuat[key];
      if (prev && prev.dot(qOutLocal) < 0) {
        qOutLocal.x = -qOutLocal.x;
        qOutLocal.y = -qOutLocal.y;
        qOutLocal.z = -qOutLocal.z;
        qOutLocal.w = -qOutLocal.w;
      }
      if (!prev) prevLocalQuat[key] = qOutLocal.clone();
      else prev.copy(qOutLocal);

      const buf = quatBuffers[key]!;
      const off = f * 4;
      buf[off] = qOutLocal.x;
      buf[off + 1] = qOutLocal.y;
      buf[off + 2] = qOutLocal.z;
      buf[off + 3] = qOutLocal.w;
    }

    // 3. Scaled hips position delta
    if (hipsPosBuffer && donorHipsPosTrack) {
      sampleVecTrack(donorHipsPosTrack, t, vHips);
      vHips.sub(vDonorRestHips);
      vHips.applyQuaternion(donorCal.facingQuatInv);
      vHips.applyQuaternion(targetCal.facingQuat);
      vHips.multiplyScalar(heightRatio);
      vHips.applyQuaternion(targetCal.hipsParentWorldQuatInv);
      const sx =
        Math.abs(targetCal.hipsParentWorldScale.x) > 1e-5 ? targetCal.hipsParentWorldScale.x : 1;
      const sy =
        Math.abs(targetCal.hipsParentWorldScale.y) > 1e-5 ? targetCal.hipsParentWorldScale.y : 1;
      const sz =
        Math.abs(targetCal.hipsParentWorldScale.z) > 1e-5 ? targetCal.hipsParentWorldScale.z : 1;
      const off = f * 3;
      hipsPosBuffer[off] = targetCal.hipsRestLocalPos.x + vHips.x / sx;
      hipsPosBuffer[off + 1] = targetCal.hipsRestLocalPos.y + vHips.y / sy;
      hipsPosBuffer[off + 2] = targetCal.hipsRestLocalPos.z + vHips.z / sz;
    }
  }

  const outTracks: THREE.KeyframeTrack[] = [];
  for (const key of targetMappedKeys) {
    const boneObj = targetCal.resolvedBones[key]!;
    const nodeName = THREE.PropertyBinding.sanitizeNodeName(boneObj.name);
    outTracks.push(
      new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, sampleTimes, quatBuffers[key]!)
    );
  }
  if (hipsPosBuffer && targetCal.resolvedBones.hips) {
    const nodeName = THREE.PropertyBinding.sanitizeNodeName(targetCal.resolvedBones.hips.name);
    outTracks.push(
      new THREE.VectorKeyframeTrack(`${nodeName}.position`, sampleTimes, hipsPosBuffer)
    );
  }

  return new THREE.AnimationClip(
    `retarget_lib:${donorClip.name}`,
    Math.max(0.001, donorClip.duration),
    outTracks
  );
}
