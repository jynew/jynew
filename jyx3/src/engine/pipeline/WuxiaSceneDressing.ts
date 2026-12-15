import * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import type { Jyx2SceneMeta } from '../core/types';

export interface DressingShaderRef {
  uTime?: { value: number };
}

function createSeededRandom(seedInput: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedInput.length; i++) {
    h ^= seedInput.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createLanternFrameGeometry(): THREE.BufferGeometry {
  // Slim carved lacquer post + horizontal cantilevered arm + hexagonal top/bottom eaves & tassel ring
  const parts: THREE.BufferGeometry[] = [];
  const pushBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    parts.push(g);
  };
  // Anchored wooden post from y=-0.4 to y=2.65
  pushBox(0.10, 3.05, 0.10, 0, 1.125, 0);
  // Decorative cross base collar
  pushBox(0.24, 0.16, 0.24, 0, 0.08, 0);
  // Top cantilevered arm extending outward to +Z=0.42
  pushBox(0.08, 0.08, 0.56, 0, 2.58, 0.24);
  // Diagonal brace
  const brace = new THREE.BoxGeometry(0.06, 0.06, 0.36);
  brace.rotateX(-Math.PI * 0.25);
  brace.translate(0, 2.40, 0.15);
  parts.push(brace);
  // Hexagonal roof cap & bottom rim around hanging center (0, 2.08, 0.46)
  const cap = new THREE.CylinderGeometry(0.12, 0.27, 0.14, 6);
  cap.translate(0, 2.34, 0.46);
  parts.push(cap);
  const foot = new THREE.CylinderGeometry(0.20, 0.11, 0.09, 6);
  foot.translate(0, 1.84, 0.46);
  parts.push(foot);

  return mergeSimpleGeos(parts);
}

function createLanternShadeGeometry(): THREE.BufferGeometry {
  // Glowing hexagonal silk core suspended inside the frame
  const geo = new THREE.CylinderGeometry(0.21, 0.18, 0.40, 6);
  geo.translate(0, 2.09, 0.46);
  return geo;
}

function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    positions.set(pos.array as Float32Array, vOffset * 3);
    if (norm) normals.set(norm.array as Float32Array, vOffset * 3);
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) {
        indices[iOffset + i] = idx[i] + vOffset;
      }
      iOffset += idx.length;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function createDriftingMistMaterial(opts: {
  color: string;
  warmEdge: string;
  opacity: number;
  speed: number;
  isWorldMapClouds?: boolean;
}): { mat: THREE.ShaderMaterial; uTime: { value: number } } {
  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uColor: { value: new THREE.Color(opts.color) },
      uWarmEdge: { value: new THREE.Color(opts.warmEdge) },
      uOpacity: { value: opts.opacity },
      uSpeed: { value: opts.speed },
      uIsCloud: { value: opts.isWorldMapClouds ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vPhase = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vPhase = 0.0;
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uWarmEdge;
      uniform float uOpacity;
      uniform float uSpeed;
      uniform float uIsCloud;
      varying vec2 vUv;
      varying float vPhase;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = p * 2.07 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float r2 = dot(centered, centered);
        if (r2 > 1.0) discard;
        float radial = pow(max(0.0, 1.0 - r2), uIsCloud > 0.5 ? 1.55 : 1.75);
        vec2 flow = vUv * (uIsCloud > 0.5 ? 3.2 : 2.6) + vec2(uTime * uSpeed + vPhase, -uTime * uSpeed * 0.42);
        float wisp = fbm(flow);
        float alpha = radial * smoothstep(0.24, 0.82, wisp) * uOpacity;
        if (alpha < 0.008) discard;
        vec3 col = mix(uColor, uWarmEdge, smoothstep(0.35, 0.88, vUv.y * 0.55 + wisp * 0.45));
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return { mat, uTime };
}

/**
 * Adds bespoke, draw-call-batched Guofeng Wuxia scene dressing for Next-Gen AA visuals:
 * - Warm glowing hexagonal silk courtyard lanterns (village/manor/bamboo/night_inn)
 * - Low curling volumetric FBM mist wisps (crypts, shrines, misty valleys)
 * - Slow drifting Shanshui mountain cloud veils (world map)
 */
export function buildWuxiaSceneDressing(
  sceneDef: SceneDef,
  glbRoot: THREE.Object3D | null,
  meta: Jyx2SceneMeta | null,
  isMobile: boolean,
  onShaderCreated?: (mat: THREE.Material, refs: DressingShaderRef) => void
): THREE.Group | null {
  if (!glbRoot || meta?.isBattle || /^battle/i.test(sceneDef.id)) return null;

  const rand = createSeededRandom(`${sceneDef.id}:${sceneDef.theme || 'default'}`);
  const root = new THREE.Group();
  root.name = 'WuxiaSceneDressing';
  let addedAny = false;

  // Determine walkable/terrain height helper via bounding & raycast
  glbRoot.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(glbRoot);
  if (bounds.isEmpty()) return null;

  const groundTargets: THREE.Object3D[] = [];
  glbRoot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    if (m.userData?.isJyx2Lightbeam || m.userData?.isJyx2Outline) return;
    const matName = Array.isArray(m.material)
      ? (m.material[0]?.name || '').toLowerCase()
      : ((m.material as THREE.Material)?.name || '').toLowerCase();
    if (matName.includes('water') || matName.includes('tree')) return;
    groundTargets.push(m);
  });

  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const sampleGroundY = (x: number, z: number): number | null => {
    if (groundTargets.length === 0) return null;
    ray.set(new THREE.Vector3(x, bounds.max.y + 4, z), down);
    const hits = ray.intersectObjects(groundTargets, false);
    return hits.length > 0 ? hits[0].point.y : null;
  };

  // 1) World-Map Shanshui Mountain Cloud Veils
  if (sceneDef.isWorldMap) {
    const cloudMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const minX = bounds.min.x + (bounds.max.x - bounds.min.x) * 0.08;
    const maxX = bounds.max.x - (bounds.max.x - bounds.min.x) * 0.08;
    const minZ = bounds.min.z + (bounds.max.z - bounds.min.z) * 0.08;
    const maxZ = bounds.max.z - (bounds.max.z - bounds.min.z) * 0.08;

    const targetClouds = isMobile ? 16 : 26;
    let attempts = 0;
    while (cloudMatrices.length < targetClouds && attempts < 140) {
      attempts++;
      const x = minX + rand() * (maxX - minX);
      const z = minZ + rand() * (maxZ - minZ);
      const y = sampleGroundY(x, z);
      // Place only along mountain ridges/slopes well above sea level (water sits around y~5)
      if (y === null || y < 12.5 || y > 44) continue;
      dummy.position.set(x, y + 3.2 + rand() * 4.5, z);
      dummy.rotation.set(-Math.PI * 0.48 + (rand() - 0.5) * 0.12, rand() * Math.PI * 2, 0);
      const w = 16 + rand() * 20;
      const d = 10 + rand() * 14;
      dummy.scale.set(w, d, 1);
      dummy.updateMatrix();
      cloudMatrices.push(dummy.matrix.clone());
    }

    if (cloudMatrices.length > 0) {
      const geo = new THREE.PlaneGeometry(1, 1);
      const { mat, uTime } = createDriftingMistMaterial({
        color: '#b8cbe0',
        warmEdge: '#fff2da',
        opacity: 0.34,
        speed: 0.025,
        isWorldMapClouds: true,
      });
      onShaderCreated?.(mat, { uTime });
      const cloudInst = new THREE.InstancedMesh(geo, mat, cloudMatrices.length);
      cloudInst.name = 'NativeShanshuiClouds';
      cloudInst.renderOrder = 4;
      for (let i = 0; i < cloudMatrices.length; i++) {
        cloudInst.setMatrixAt(i, cloudMatrices[i]);
      }
      cloudInst.instanceMatrix.needsUpdate = true;
      root.add(cloudInst);
      addedAny = true;
    }

    return addedAny ? root : null;
  }

  // 2) Hexagonal Wuxia Courtyard Silk Lanterns (flanking portals / exterior eaves, excluded from indoor torchlit crypts/dungeons)
  const theme = sceneDef.theme || 'village';
  const sceneIdentity = `${sceneDef.id} ${sceneDef.unitySceneName || ''} ${sceneDef.name || ''}`;
  const isCryptOrTorchInterior =
    theme === 'altar' ||
    (meta?.lights?.filter((l) => l.type === 'point').length ?? 0) >= 3 ||
    /shengtang|crypt|dungeon|tomb|palace|hall/i.test(sceneIdentity);
  const allowLanterns =
    !isCryptOrTorchInterior &&
    (theme === 'village' ||
      theme === 'manor' ||
      theme === 'bamboo' ||
      theme === 'night_inn');

  if (allowLanterns) {
    const lanternMatrices: THREE.Matrix4[] = [];
    const lightPositions: THREE.Vector3[] = [];
    const dummy = new THREE.Object3D();

    const blockedPoints: THREE.Vector3[] = [
      new THREE.Vector3(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z),
    ];
    for (const n of sceneDef.npcs) {
      blockedPoints.push(new THREE.Vector3(n.position.x, n.position.y, n.position.z));
    }
    for (const c of sceneDef.chests) {
      blockedPoints.push(new THREE.Vector3(c.position.x, c.position.y, c.position.z));
    }

    const isClearSpot = (x: number, z: number): boolean => {
      for (const bp of blockedPoints) {
        if ((x - bp.x) ** 2 + (z - bp.z) ** 2 < 2.2 * 2.2) return false;
      }
      for (const lm of lanternMatrices) {
        const lx = lm.elements[12];
        const lz = lm.elements[14];
        if ((x - lx) ** 2 + (z - lz) ** 2 < 3.6 * 3.6) return false;
      }
      return true;
    };

    // Anchor lanterns symmetrically outside portals
    for (const portal of sceneDef.portals) {
      if (lanternMatrices.length >= (isMobile ? 6 : 10)) break;
      const sideAngles = [Math.PI * 0.42, -Math.PI * 0.42];
      for (const sAngle of sideAngles) {
        const px = portal.position.x + Math.cos(sAngle) * 2.1;
        const pz = portal.position.z + Math.sin(sAngle) * 2.1;
        if (!isClearSpot(px, pz)) continue;
        const gy = sampleGroundY(px, pz);
        if (gy === null || Math.abs(gy - portal.position.y) > 2.4) continue;
        const faceYaw = Math.atan2(portal.position.x - px, portal.position.z - pz);
        dummy.position.set(px, gy, pz);
        dummy.rotation.set(0, faceYaw, 0);
        dummy.scale.setScalar(0.95);
        dummy.updateMatrix();
        lanternMatrices.push(dummy.matrix.clone());
        lightPositions.push(new THREE.Vector3(px, gy + 2.1, pz));
      }
    }

    // Add 2-4 perimeter lanterns near outer bounds if portals gave few
    const minSpan = Math.min(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
    if (lanternMatrices.length < 4 && minSpan > 12) {
      const cx = (bounds.min.x + bounds.max.x) * 0.5;
      const cz = (bounds.min.z + bounds.max.z) * 0.5;
      for (let i = 0; i < 18 && lanternMatrices.length < 6; i++) {
        const ang = (i / 18) * Math.PI * 2 + rand() * 0.25;
        const dist = 5.5 + rand() * Math.min(12, minSpan * 0.26);
        const px = cx + Math.cos(ang) * dist;
        const pz = cz + Math.sin(ang) * dist;
        if (!isClearSpot(px, pz)) continue;
        const gy = sampleGroundY(px, pz);
        if (gy === null) continue;
        dummy.position.set(px, gy, pz);
        dummy.rotation.set(0, Math.atan2(cx - px, cz - pz), 0);
        dummy.scale.setScalar(0.92 + rand() * 0.14);
        dummy.updateMatrix();
        lanternMatrices.push(dummy.matrix.clone());
        if (lightPositions.length < 2) {
          lightPositions.push(new THREE.Vector3(px, gy + 2.1, pz));
        }
      }
    }

    if (lanternMatrices.length > 0) {
      const frameGeo = createLanternFrameGeometry();
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#2b1810',
        roughness: 0.42,
        metalness: 0.28,
      });
      const frameInst = new THREE.InstancedMesh(frameGeo, frameMat, lanternMatrices.length);
      frameInst.name = 'NativeWuxiaLanternFrames';
      frameInst.castShadow = false;
      frameInst.receiveShadow = true;

      const shadeGeo = createLanternShadeGeometry();
      const shadeMat = new THREE.MeshStandardMaterial({
        color: '#ff9d42',
        emissive: new THREE.Color('#ff5e18'),
        emissiveIntensity: theme === 'night_inn' ? 2.45 : 1.75,
        roughness: 0.35,
        metalness: 0.05,
      });
      const shadeInst = new THREE.InstancedMesh(shadeGeo, shadeMat, lanternMatrices.length);
      shadeInst.name = 'NativeWuxiaLanternGlows';
      shadeInst.castShadow = false;
      shadeInst.receiveShadow = false;

      for (let i = 0; i < lanternMatrices.length; i++) {
        frameInst.setMatrixAt(i, lanternMatrices[i]);
        shadeInst.setMatrixAt(i, lanternMatrices[i]);
      }
      frameInst.instanceMatrix.needsUpdate = true;
      shadeInst.instanceMatrix.needsUpdate = true;
      root.add(frameInst, shadeInst);

      // Up to 2 cheap local fill lights (zero shadows) so nearby tiles catch amber warmth
      const maxPt = isMobile ? 1 : 2;
      for (let i = 0; i < Math.min(maxPt, lightPositions.length); i++) {
        const pt = new THREE.PointLight('#ff923a', theme === 'night_inn' ? 3.2 : 1.65, 8.5, 1.65);
        pt.position.copy(lightPositions[i]);
        pt.castShadow = false;
        root.add(pt);
      }
      addedAny = true;
    }
  }

  // 3) Low Volumetric Crypt / Bamboo / Shrine Floor Mist Wisps
  const mistScenes =
    isCryptOrTorchInterior ||
    theme === 'bamboo' ||
    theme === 'snow' ||
    (meta?.lights?.length ?? 0) >= 3;
  if (mistScenes) {
    const mistMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const spanX = bounds.max.x - bounds.min.x;
    const spanZ = bounds.max.z - bounds.min.z;
    const insetX = isCryptOrTorchInterior ? spanX * 0.22 : 2.5;
    const insetZ = isCryptOrTorchInterior ? spanZ * 0.22 : 2.5;
    const minX = bounds.min.x + insetX;
    const maxX = bounds.max.x - insetX;
    const minZ = bounds.min.z + insetZ;
    const maxZ = bounds.max.z - insetZ;
    const targetMist = isMobile ? 10 : 18;

    let tries = 0;
    while (mistMatrices.length < targetMist && tries < 90 && maxX > minX && maxZ > minZ) {
      tries++;
      const x = minX + rand() * (maxX - minX);
      const z = minZ + rand() * (maxZ - minZ);
      const gy = sampleGroundY(x, z);
      if (gy === null) continue;
      if (isCryptOrTorchInterior && Math.abs(gy - sceneDef.spawnPoint.y) > 2.0) continue;
      dummy.position.set(x, gy + 0.45 + rand() * 0.75, z);
      // Slightly tilted billboards so ground haze reads from overhead & follow angles
      dummy.rotation.set(-Math.PI * 0.36 + (rand() - 0.5) * 0.18, rand() * Math.PI * 2, 0);
      const scale = 3.8 + rand() * 4.0;
      dummy.scale.set(scale, scale * 0.65, 1);
      dummy.updateMatrix();
      mistMatrices.push(dummy.matrix.clone());
    }

    if (mistMatrices.length > 0) {
      const geo = new THREE.PlaneGeometry(1, 1);
      const isCrypt = isCryptOrTorchInterior;
      const { mat, uTime } = createDriftingMistMaterial({
        color: isCrypt ? '#46647a' : theme === 'snow' ? '#c6dced' : '#d8dec6',
        warmEdge: isCrypt ? '#8aaac0' : '#ffe6bc',
        opacity: isCrypt ? 0.22 : 0.11,
        speed: isCrypt ? 0.036 : 0.022,
      });
      onShaderCreated?.(mat, { uTime });
      const mistInst = new THREE.InstancedMesh(geo, mat, mistMatrices.length);
      mistInst.name = 'NativeFloorMistWisps';
      mistInst.renderOrder = 5;
      for (let i = 0; i < mistMatrices.length; i++) {
        mistInst.setMatrixAt(i, mistMatrices[i]);
      }
      mistInst.instanceMatrix.needsUpdate = true;
      root.add(mistInst);
      addedAny = true;
    }
  }

  return addedAny ? root : null;
}
