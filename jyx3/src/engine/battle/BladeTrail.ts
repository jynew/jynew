import * as THREE from 'three';

/** The pivot is the weapon grip. Measure the actual farthest vertex instead
 * of assuming all FBX exports use the same axis, scale or blade length. */
export function findBladeTip(mount: THREE.Object3D) {
  mount.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(mount.matrixWorld).invert();
  const toGrip = new THREE.Matrix4(), p = new THREE.Vector3(), tip = new THREE.Vector3();
  let farthest = 0;
  mount.traverseVisible(obj => {
    if (!(obj instanceof THREE.Mesh) || obj.userData.isJyx2Outline) return;
    const pos = obj.geometry.getAttribute('position');
    if (!pos) return;
    toGrip.multiplyMatrices(inv, obj.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(toGrip);
      const d = p.lengthSq();
      if (d > farthest) {
        farthest = d;
        tip.copy(p);
      }
    }
  });
  return tip;
}

/** Three lines run down the ribbon: transparent inner wash, coloured blade,
 * narrow pale edge. History is timed in seconds, independent of refresh rate. */
export function bladeTrail(actor: THREE.Object3D, code: number, impact: number, fast: boolean, tint: THREE.Color) {
  const lifetime = fast ? 0.078 : 0.135;
  const duration = impact + lifetime * 2.48;
  const steps = 14;
  const positions = new THREE.BufferAttribute(new Float32Array(steps * 9), 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(steps * 12), 4).setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.BufferGeometry();
  const indices: number[] = [];
  for (let i = 3; i < steps * 3; i += 3) {
    for (let j = i; j < i + 2; j++) indices.push(j - 3, j - 2, j, j, j - 2, j + 1);
  }
  geo.setIndex(indices);
  geo.setAttribute('position', positions);
  geo.setAttribute('color', colors);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, forceSinglePass: true,
    depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
  }));
  mesh.name = 'BladeTrail';
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;
  mesh.raycast = () => {};

  let mount: THREE.Object3D | undefined, tip: THREE.Vector3;
  const history = Array.from({ length: steps }, () => ({ t: -Infinity, end: new THREE.Vector3(), grip: new THREE.Vector3() }));
  const point = new THREE.Vector3(), edge = tint.clone().lerp(new THREE.Color(0xffffdc), 0.8);
  let head = -1;

  function update(fraction: number) {
    const now = fraction * duration;
    if (now < Math.max(0, impact - lifetime * 2.05)) return;
    if (!mount) {
      actor.traverseVisible(obj => {
        if (obj.userData.jyx3WeaponMount && obj.userData.weaponCode === code) mount = obj;
      });
      if (!mount) return;
      tip = findBladeTip(mount);
    }

    if (mount.visible && now <= duration - lifetime && (head < 0 || now - history[head].t >= lifetime / (steps - 1))) {
      mount.updateWorldMatrix(true, false);
      head = (head + 1) % steps;
      const sample = history[head];
      sample.t = now;
      sample.grip.setFromMatrixPosition(mount.matrixWorld);
      sample.end.copy(tip).applyMatrix4(mount.matrixWorld);
    }
    let count = 0;
    for (let i = 0; i < steps; i++) {
      const sample = history[(head - i + steps) % steps];
      const fade = 1 - (now - sample.t) / lifetime;
      if (fade <= 0) break;
      const alpha = fade * fade;
      for (let j = 0; j < 3; j++) {
        const k = i * 3 + j;
        const width = j === 0 ? 0.56 : j === 1 ? 0.095 : 0;
        point.lerpVectors(sample.end, sample.grip, width * fade);
        positions.setXYZ(k, point.x, point.y, point.z);
        const color = j === 2 ? edge : tint;
        colors.setXYZW(k, color.r, color.g, color.b, alpha * (j === 0 ? 0 : j === 1 ? 0.46 : 0.88));
      }
      count++;
    }
    mesh.visible = count >= 2;
    geo.setDrawRange(0, Math.max(0, count - 1) * 12);
    positions.needsUpdate = colors.needsUpdate = true;
  }
  return { mesh, duration, update };
}
