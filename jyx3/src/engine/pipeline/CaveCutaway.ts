import * as THREE from 'three';
import { retainSceneTextures } from '../core/AssetCache';
import { getBrushTile } from './PaintedSurfaces';

/** The cave floor extends underneath the room tiles. From a high angle it
 * can peek out past the opposite edge of the roof. Project only the indexed
 * roof faces into a scene-local mask before static batching. */
export function finishCaveCutaway(root: THREE.Object3D): void {
  if (typeof document === 'undefined') return;
  const floor = root.getObjectByName('Ground');
  if (!(floor instanceof THREE.Mesh) || !(floor.material instanceof THREE.MeshLambertMaterial) ||
    !/^\d+_(?:shandong|gumu)$/.test(floor.material.name)) return;
  const roofs: THREE.Mesh[] = [];
  root.traverseVisible(obj => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial &&
        obj.material.name === 'xxx5') roofs.push(obj);
  });
  if (!roofs.length) return;
  root.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(floor);
  const w = bounds.max.x - bounds.min.x, h = bounds.max.z - bounds.min.z;
  if (!(w > 1 && h > 1)) return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.max(w, h) < 36 ? 256 : 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const uv = new THREE.Vector4(1 / w, 1 / h, -bounds.min.x / w, -bounds.min.z / h);
  const p = new THREE.Vector3();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  for (const roof of roofs) {
    const { index, attributes } = roof.geometry;
    const pos = attributes.position;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; ++i) {
      p.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(roof.matrixWorld);
      const x = (p.x * uv.x + uv.z) * canvas.width;
      const z = (p.z * uv.y + uv.w) * canvas.height;
      if (i % 3 === 0) ctx.moveTo(x, z);
      else ctx.lineTo(x, z);
      if (i % 3 === 2) ctx.closePath();
    }
  }
  ctx.fill();
  const coverage = new THREE.CanvasTexture(canvas);
  coverage.flipY = false;
  retainSceneTextures(root, [coverage]);
  const materials = new Set<THREE.Material>([floor.material, ...roofs.map(m => m.material as THREE.Material)]);
  for (const mat of materials) {
    const baseCompile = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    const ground = mat === floor.material;
    mat.customProgramCacheKey = () => key + (ground ? ':floor' : ':roof');
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.uniforms.uCoverage = { value: coverage };
      shader.uniforms.uBounds = { value: uv };
      if (!ground) shader.uniforms.uRock = { value: getBrushTile() };
      shader.vertexShader = 'varying vec2 vRock;\n' + shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>', /* glsl */ `
          #include <logdepthbuf_vertex>
          vRock = (mvPosition.xyz * mat3(viewMatrix) + cameraPosition).xz;
        `
      );
      shader.fragmentShader = 'varying vec2 vRock; uniform vec4 uBounds; uniform sampler2D uCoverage, uRock;\n'
        + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
          #include <map_fragment>
          vec2 caveUv = vRock * uBounds.xy + uBounds.zw;
          ${ground ? `
            float cover = textureLod(uCoverage, caveUv, 1.8).r;
            if (cover > 0.96) discard;
            diffuseColor.rgb *= 1. - 0.75 * smoothstep(0.04, 0.96, cover);
          ` : `
            float rim = 1. - textureLod(uCoverage, caveUv, 4.7).r;
            vec3 rock = texture2D(uRock, vRock * vec2(0.134, 0.23)).rgb;
            float strata = smoothstep(0.52, 0.55, rock.r + 0.3 * (rock.g - 0.5));
            diffuseColor.rgb += vec3(0.022, 0.042, 0.049) * rim * (0.39 + strata + rock.b);
          `}
        `);
      // Fade the very last strip of the rectangular floor into the dark rock.
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
        vec2 edge = min(caveUv, 1. - caveUv) / uBounds.xy;
        float rimFade = smoothstep(0.08, 1.28, min(edge.x, edge.y));
        outgoingLight = mix(vec3(0.00335, 0.00857, 0.01681), outgoingLight, rimFade);
        #include <opaque_fragment>
      `);
    };
  }
}
