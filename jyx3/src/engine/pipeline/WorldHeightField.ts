/**
 * Regular-grid triangulation by longest-edge bisection. A split belongs to
 * the midpoint of an edge, so both triangles sharing it always agree, even
 * across render tiles. Work from fine to coarse to keep narrow cliff ledges.
 */
export function packWorldTerrain(
  heights: Uint16Array, cells: number, width: number,
  portals: readonly { x: number; z: number }[] = [],
): Uint16Array {
  const stride = cells + 1;
  if (!Number.isInteger(cells) || cells < 2 || cells > 4096 || (cells & (cells - 1)) ||
      heights.length !== stride * stride || !Number.isInteger(width) || width <= 0 || width > 65535 ||
      heights.includes(65535)) throw new RangeError('Invalid world height grid');
  const split = new Uint8Array(heights.length);
  // The original authors carved house foundations less than a metre across.
  // Spend the fine detail budget around destinations, not on remote slopes.
  const detail = new Uint8Array(heights.length);
  const radius = Math.ceil(cells * (width === 480 ? 5 : 9) / width);
  for (const portal of portals) {
    const x = Math.round(-portal.x * cells / width), z = Math.round(portal.z * cells / width);
    if (!Number.isFinite(x + z) || x < 0 || z < 0 || x > cells || z > cells) continue;
    for (let y = Math.max(0, z - radius); y <= Math.min(cells, z + radius); y++) {
      detail.fill(1, y * stride + Math.max(0, x - radius), y * stride + Math.min(cells, x + radius) + 1);
    }
  }
  const error = (i: number, delta: number) =>
    Math.abs(2 * heights[i] - heights[i - delta] - heights[i + delta]) > 2 * (detail[i] ? 20 : 150);
  for (let d = 1; d < cells; d *= 2) {
    const row = d * stride;
    for (let z = 0; z <= cells; z += d) {
      for (let x = z & d ? 0 : d; x <= cells; x += 2 * d) {
        const i = z * stride + x;
        // A horizontal or vertical edge is required by either adjacent diamond.
        if (error(i, x & d ? d : row) || (d > 1 && (
          (x > 0 && z > 0 && split[i - (row + d) / 2]) ||
          (x < cells && z > 0 && split[i - (row - d) / 2]) ||
          (x > 0 && z < cells && split[i + (row - d) / 2]) ||
          (x < cells && z < cells && split[i + (row + d) / 2])
        ))) split[i] = 1;
      }
    }
    for (let z = d; z < cells; z += 2 * d) {
      for (let x = d; x < cells; x += 2 * d) {
        const i = z * stride + x;
        const diagonal = (x ^ z) & (2 * d) ? row - d : row + d;
        if (d * width / cells >= 4 || error(i, diagonal) ||
            split[i - d] || split[i + d] || split[i - row] || split[i + row]) split[i] = 1;
      }
    }
  }

  // Two pre-order triangle trees. Heights are millimetres. 65535 marks
  // a leaf. Reconstruct X/Z and UVs from the subdivision, without an index file.
  const last = heights.length - 1;
  const data = [cells, width, heights[0], heights[cells], heights[last - cells], heights[last]];
  function write(a: number, b: number, c: number) {
    const m = (a + b) / 2;
    if (Math.abs(a - c) === 1 || Math.abs(a - c) === stride || !split[m]) {
      data.push(65535);
      return;
    }
    data.push(heights[m]);
    write(c, a, m);
    write(b, c, m);
  }
  write(last, 0, cells);
  write(0, last, last - cells);
  return new Uint16Array(data);
}

/** Decode the two longest-edge triangle trees written by scripts/worldTerrain.ts. */
export function unpackWorldTerrain(data: Uint16Array, width: number) {
  const cells = data[0], side = cells + 1;
  if (data[1] !== width || width <= 0 || cells < 2 || cells > 4096 || (cells & (cells - 1)) ||
      data.subarray(2, 6).includes(65535) ||
      data.length < 8 || data.length > 6_000_000 || data.length % 2) return null;
  const triangles = data.length / 2 - 2;
  const indices = new Uint32Array(3 * triangles);
  const positions = new Float32Array((triangles + 2) * 3);
  const uvs = new Float32Array((triangles + 2) * 2);
  const vertices = new Map<number, number>();
  let next = 6, count = 0;

  function vertex(p: number, height: number) {
    const found = vertices.get(p);
    if (found !== undefined) return found;
    const i = vertices.size;
    vertices.set(p, i);
    const u = (p % side) / cells, v = Math.floor(p / side) / cells;
    positions[i * 3] = -u * width;
    positions[i * 3 + 1] = height * 0.001;
    positions[i * 3 + 2] = v * width;
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = 1 - v;
    return i;
  }
  function read(a: number, b: number, c: number, ia: number, ib: number, ic: number): boolean {
    if (next >= data.length) return false;
    const h = data[next++];
    if (h === 65535) {
      indices[count++] = ia;
      indices[count++] = ib;
      indices[count++] = ic;
      return true;
    }
    if (Math.abs(a - c) === 1 || Math.abs(a - c) === side) return false;
    const m = (a + b) / 2, im = vertex(m, h);
    return read(c, a, m, ic, ia, im) && read(b, c, m, ib, ic, im);
  }
  const last = side * side - 1;
  const tl = vertex(0, data[2]), tr = vertex(cells, data[3]);
  const bl = vertex(last - cells, data[4]), br = vertex(last, data[5]);
  if (!read(last, 0, cells, br, tl, tr) || !read(0, last, last - cells, tl, br, bl) ||
      next !== data.length || count !== indices.length) return null;

  return { width, positions: positions.slice(0, vertices.size * 3), uvs: uvs.slice(0, vertices.size * 2), indices };
}

export type WorldTerrainBuffers = NonNullable<ReturnType<typeof unpackWorldTerrain>>;
