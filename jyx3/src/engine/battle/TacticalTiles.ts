import * as THREE from 'three';
import { gridKey, type GridCoord } from '../../core/battle/battleEngine';
import { cellKey } from '../../core/battle/tacticalPreview';
import type { BattleGridOverlayState } from '../core/types';

// All markings use the tile plane's UV space so height and camera changes remain in sync with picking.
export function tacticalMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { inkTime: { value: -1 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      attribute vec4 tileState;
      attribute vec4 limits;
      attribute vec4 links;
      varying vec4 flags, edges, route;
      varying vec2 local;
      void main(){
        local=uv-.5;
        flags=tileState;edges=limits;route=links;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float inkTime;
      varying vec4 flags, edges, route;
      varying vec2 local;
      const vec3 paper=vec3(.995,.965,.865);
      const vec3 ink=vec3(.077,.071,.066);
      const vec3 red=vec3(.73,.165,.115);
      float line(float d,float w,float aa){
        return 1.-smoothstep(w-aa*.44,w+aa*.44,d);
      }
      float pathLine(vec2 p,vec2 v){
        return length(p-v*clamp(dot(p,v),0.,.52));
      }
      void main(){
        vec2 a=abs(local);
        float d=.5-max(a.x,a.y);
        float aa=clamp(fwidth(d),.003,.10);
        float breath=inkTime<0.?0.:.5+.5*sin(inkTime*3.);
        float side=a.x>a.y?(local.x<0.?edges.x:edges.y):(local.y<0.?edges.z:edges.w);
        float across=a.x>a.y?local.y:local.x;
        bool outer=mod(side,2.)>.5;
        bool threatEdge=side>1.5;
        float narrow=line(d,.010+aa*.18,aa);
        float broad=line(d,.019+aa*.9,aa);
        vec4 outCol=vec4(0.);
        if(flags.x>.5) {
          vec3 tint=flags.x<1.5?ink:flags.x<2.5?paper:vec3(.25);
          vec3 contrast=flags.x<1.5?paper:ink;
          outCol=vec4(mix(tint,contrast,narrow*.86),.44+.29*narrow);
          if(outer) {
            outCol=mix(outCol,vec4(ink,.88),line(d,.026+aa*1.7,aa));
            outCol=mix(outCol,vec4(paper,.98),broad);
          }
        }
        if(flags.w>.5){
          float hatch=line(abs(fract((local.x-local.y)*3.)-.5),.068,aa*2.);
          if(flags.x<.5)outCol=vec4(red,.17+.13*narrow);
          else outCol=mix(outCol,vec4(vec3(1.,.58,.42),.84),hatch);
          if(threatEdge){
            float dash=step(.25,fract((across+.5)*2.+.12));
            outCol=mix(outCol,vec4(vec3(.98,.71,.58),.9),dash*line(d,.05+aa*1.4,aa));
            outCol=mix(outCol,vec4(vec3(.66,.125,.08),1.),dash*broad);
          }
        }
        if(abs(flags.y)>.5){
          float stripe=line(abs(fract((local.x+local.y)*4.0)-.5),.072,aa*3.);
          bool aid=flags.y<0.;
          vec3 solid=aid?vec3(.20,.30,.46):red;
          outCol=vec4(mix(solid,paper,max(stripe*.65,narrow*.9)),.71+.22*narrow+.065*breath);
        }
        if(flags.z>.5) {
          float frame=max(line(d,.016+aa*.70,aa),line(abs(d-.10),.012+aa*.25,aa));
          float corners=step(.22,min(a.x,a.y))*line(d,.14,aa);
          float aim=line(length(local),.05+.033*breath,aa);
          if(inkTime>=0.){
            float pulse=fract(inkTime*.65);
            float circle=line(abs(length(local)-.08-pulse*.34),.013,aa);
            outCol=mix(outCol,vec4(paper,1.),circle*(1.-pulse)*.88);
          }
          outCol=mix(outCol,vec4(ink,.93),line(d,.14,aa));
          outCol=mix(outCol,vec4(paper,1.),max(aim,max(frame,corners)));
        }
        if(dot(route,route)>.1) {
          float trail=min(pathLine(local,route.xy),pathLine(local,route.zw));
          if(length(route.zw)<.1){
            vec2 dir=-route.xy;
            float f=dot(local,dir),s=abs(local.x*dir.y-local.y*dir.x);
            float head=max(max(s*.92+f-.24,-.10-f),s-.21);
            trail=min(trail,head+.045);
          }else trail=min(trail,length(local)-.032);
          outCol=mix(outCol,vec4(ink,1.),line(trail,.09+aa*.12,aa));
          outCol=mix(outCol,vec4(paper,1.),line(trail,.038+aa*.25,aa));
        }
        if(outCol.a<.025)discard;
        gl_FragColor=outCol;
      }
    `,
  });
}

export function makeTileBatch(geometry: THREE.PlaneGeometry, mat: THREE.ShaderMaterial, size: number) {
  for (const name of ['tileState', 'limits', 'links']) {
    geometry.setAttribute(
      name,
      new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(THREE.DynamicDrawUsage)
    );
  }
  const batch = new THREE.InstancedMesh(geometry, mat, size);
  batch.name = 'TacticalRange';
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  batch.frustumCulled = false;
  batch.renderOrder = 4;
  return batch;
}

export function drawTacticalTiles(
  batch: THREE.InstancedMesh,
  tiles: Map<string, THREE.Mesh>,
  overlay: BattleGridOverlayState
) {
  const valid = new Set([...overlay.reachable, ...overlay.castable].map(cellKey));
  const blocked = new Set(overlay.inaccessible?.map(cellKey));
  const affected = new Set(overlay.affected.map(cellKey));
  const danger = new Set(overlay.danger?.map(cellKey));
  const path = overlay.route ?? [];
  const route = new Map(path.map((p, i) => [cellKey(p), i]));
  const aim = overlay.hoverCell && cellKey(overlay.hoverCell);
  const flags = batch.geometry.getAttribute('tileState');
  const limits = batch.geometry.getAttribute('limits');
  const links = batch.geometry.getAttribute('links');
  let count = 0;
  for (const [key, mesh] of tiles) {
    const base = blocked.has(key) ? 3 : valid.has(key) ? (overlay.castable.length ? 2 : 1) : 0;
    const effect = affected.has(key) ? (overlay.support ? -1 : 1) : 0;
    const threat = danger.has(key);
    const height = mesh.userData.baseY + (effect ? 0.006 : 0);
    if (mesh.position.y !== height) {
      mesh.position.y = height;
      mesh.updateMatrixWorld();
    }
    if (!base && !effect && !threat) continue;
    flags.setXYZW(count, base, effect, key === aim && valid.has(key) ? 1 : 0, threat ? 1 : 0);
    // Baked boards can mirror either dimension. Determine actual left, right, back, front from world centers.
    const mask = (base ? 1 : 0) + (threat ? 2 : 0);
    const border = [mask, mask, mask, mask];
    const { col, row } = mesh.userData.battleCell as GridCoord;
    for (const neighbour of [
      gridKey(col - 1, row),
      gridKey(col + 1, row),
      gridKey(col, row - 1),
      gridKey(col, row + 1),
    ]) {
      const pos = tiles.get(neighbour)?.position;
      if (!pos) continue;
      const x = pos.x - mesh.position.x,
        y = mesh.position.z - pos.z;
      const side = Math.abs(x) > Math.abs(y) ? (x < 0 ? 0 : 1) : y < 0 ? 2 : 3;
      if (valid.has(neighbour)) border[side] &= ~1;
      if (danger.has(neighbour)) border[side] &= ~2;
    }
    limits.setXYZW(count, border[0], border[1], border[2], border[3]);
    const step = route.get(key);
    const vector = (p: GridCoord | undefined) => {
      const pos = p && tiles.get(cellKey(p))?.position;
      if (!pos) return [0, 0];
      const x = pos.x - mesh.position.x,
        y = mesh.position.z - pos.z;
      const len = Math.hypot(x, y) || 1;
      return [x / len, y / len];
    };
    if (step !== undefined && path.length > 1) {
      const [x, y] = vector(path[step - 1]),
        [u, v] = vector(path[step + 1]);
      links.setXYZW(count, x, y, u, v);
    } else links.setXYZW(count, 0, 0, 0, 0);
    batch.setMatrixAt(count++, mesh.matrix);
  }
  batch.count = count;
  batch.visible = count > 0;
  if (count) {
    flags.needsUpdate = limits.needsUpdate = links.needsUpdate = true;
    batch.instanceMatrix.needsUpdate = true;
  }
}
