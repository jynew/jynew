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
