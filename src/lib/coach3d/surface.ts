import type { Vec3 } from "../skeleton";

/** Signed distance to a shape in metres, negative inside. */
export type Sdf = (x: number, y: number, z: number) => number;

export interface SurfaceMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** Union with a soft seam of width `k`. */
export const smoothMin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Capsule from `a` to `b` whose radius goes from `ra` to `rb`; `flat` squeezes it in z. */
export function limb(a: Vec3, b: Vec3, ra: number, rb: number, flat = 1): Sdf {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], (b[2] - a[2]) / flat];
  const len = dx * dx + dy * dy + dz * dz || 1e-9;
  return (x, y, z) => {
    const px = x - a[0];
    const py = y - a[1];
    const pz = (z - a[2]) / flat;
    const t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / len));
    const d = Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
    return d * Math.min(1, flat);
  };
}

export function ellipsoid(c: Vec3, r: Vec3): Sdf {
  const min = Math.min(...r);
  return (x, y, z) =>
    (Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]) - 1) * min;
}

export const blend =
  (k: number, ...parts: Sdf[]): Sdf =>
  (x, y, z) => {
    let d = Infinity;
    for (const p of parts) d = d === Infinity ? p(x, y, z) : smoothMin(d, p(x, y, z), k);
    return d;
  };

/** `a` without `b`. */
export const cut =
  (a: Sdf, b: Sdf): Sdf =>
  (x, y, z) =>
    Math.max(a(x, y, z), -b(x, y, z));

/**
 * Mesh of the zero surface inside the box (naive surface nets): one vertex per grid cell the
 * surface passes through, at the mean of its edge crossings. Normals come from the gradient.
 */
export function surfaceNets(sdf: Sdf, min: Vec3, max: Vec3, cell: number): SurfaceMesh {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i]! - min[i]!) / cell) + 1) as Vec3;
  const [nx, ny, nz] = n;
  const grid = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // Distances grow by at most one metre per metre, so a block whose middle is further from the
  // surface than its corners needs no finer look: one value fills it.
  const B = 6;
  const reach = ((B / 2) * Math.sqrt(3) + 1) * cell;
  for (let k0 = 0; k0 < nz; k0 += B)
    for (let j0 = 0; j0 < ny; j0 += B)
      for (let i0 = 0; i0 < nx; i0 += B) {
        const mid = sdf(
          min[0] + (i0 + B / 2) * cell,
          min[1] + (j0 + B / 2) * cell,
          min[2] + (k0 + B / 2) * cell,
        );
        const far = Math.abs(mid) > reach;
        for (let k = k0; k < Math.min(nz, k0 + B); k++)
          for (let j = j0; j < Math.min(ny, j0 + B); j++)
            for (let i = i0; i < Math.min(nx, i0 + B); i++)
              grid[at(i, j, k)] = far
                ? mid
                : sdf(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
      }

  const ids = new Int32Array(grid.length).fill(-1);
  const pos: number[] = [];
  const nor: number[] = [];
  const corner = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1] as Vec3);
  const edges: [number, number][] = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          const [a, b, d] = corner[c]!;
          v[c] = grid[at(i + a, j + b, k + d)]!;
          if (v[c]! < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let [x, y, z, hits] = [0, 0, 0, 0];
        for (const [a, b] of edges) {
          const va = v[a]!;
          const vb = v[b]!;
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          const [p, q] = [corner[a]!, corner[b]!];
          x += p[0] + (q[0] - p[0]) * t;
          y += p[1] + (q[1] - p[1]) * t;
          z += p[2] + (q[2] - p[2]) * t;
          hits++;
        }
        const px = min[0] + (i + x / hits) * cell;
        const py = min[1] + (j + y / hits) * cell;
        const pz = min[2] + (k + z / hits) * cell;
        const e = cell * 0.5;
        const gx = sdf(px + e, py, pz) - sdf(px - e, py, pz);
        const gy = sdf(px, py + e, pz) - sdf(px, py - e, pz);
        const gz = sdf(px, py, pz + e) - sdf(px, py, pz - e);
        const g = Math.hypot(gx, gy, gz) || 1;
        ids[at(i, j, k)] = pos.length / 3;
        pos.push(px, py, pz);
        nor.push(gx / g, gy / g, gz / g);
      }

  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const s = grid[at(i, j, k)]! < 0;
        const id = (a: number, b: number, c: number) => ids[at(i - a, j - b, k - c)]!;
        if (s !== grid[at(i + 1, j, k)]! < 0)
          quad(id(0, 1, 1), id(0, 0, 1), id(0, 0, 0), id(0, 1, 0), !s);
        if (s !== grid[at(i, j + 1, k)]! < 0)
          quad(id(1, 0, 1), id(1, 0, 0), id(0, 0, 0), id(0, 0, 1), !s);
        if (s !== grid[at(i, j, k + 1)]! < 0)
          quad(id(1, 1, 0), id(0, 1, 0), id(0, 0, 0), id(1, 0, 0), !s);
      }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint32Array(idx),
  };
}
