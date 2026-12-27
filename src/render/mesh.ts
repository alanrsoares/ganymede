// Procedural meshes, built once on the CPU and instanced on the GPU: the faceted
// asteroid, the smooth shield sphere, and the vertex-coloured base/pad orb. All
// are non-indexed triangle lists so faces can be flat-shaded independently.

export interface Mesh {
  /**
   * Interleaved per vertex: [px, py, pz, nx, ny, nz] — plus [r, g, b] when
   * `hasColor` is set (9 floats/vertex instead of 6).
   */
  readonly data: Float32Array;
  readonly vertexCount: number;
  /** True when each vertex carries a trailing rgb colour (see mesh-pass). */
  readonly hasColor?: boolean;
  /** True when each vertex also carries 12 rig floats (hull/bake.ts). */
  readonly rigged?: boolean;
  /** Vertex entry point, when the shape alone does not decide it. */
  readonly entry?: string;
  /** Fragment constants (`override`) the pipeline is compiled with. */
  readonly constants?: Record<string, number>;
}

/** A stretch of a mesh: its first vertex, and how many. */
export type Span = readonly [first: number, count: number];

/** Three vec4 at MESH_RIG_LOC (mesh-pass.ts). */
export const RIG_FLOATS = 12;

/** Floats per vertex. */
export const meshStride = (m: Mesh): number =>
  (m.hasColor ? 9 : 6) + (m.rigged ? RIG_FLOATS : 0);

/** How far back to look for a vertex: the triangles that share one lie close. */
const LOOK_BACK = 64;

/** Each vertex once, and `order`, the vertex of each corner. The GPU then works
 * a vertex out once, and not again for each triangle round it. */
export const shareVertices = (
  mesh: Mesh,
): { data: Uint32Array<ArrayBuffer>; order: Uint32Array<ArrayBuffer> } => {
  const stride = meshStride(mesh);
  const { buffer, byteOffset, length } = mesh.data;
  const all = new Uint32Array(buffer, byteOffset, length);
  const kept = new Uint32Array(length);
  let count = 0;
  const find = (v: number): number => {
    for (let k = count - 1; k >= Math.max(0, count - LOOK_BACK); k--) {
      let f = 0;
      while (f < stride && kept[k * stride + f] === all[v * stride + f]) f++;
      if (f === stride) return k;
    }
    kept.set(all.subarray(v * stride, (v + 1) * stride), count * stride);
    return count++;
  };
  const order = Uint32Array.from({ length: mesh.vertexCount }, (_, v) =>
    find(v),
  );
  return { data: kept.slice(0, count * stride), order };
};

type V3 = [number, number, number];

const norm = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

// Base icosahedron (12 verts, 20 faces).
const buildIcosahedron = (): {
  verts: V3[];
  faces: [number, number, number][];
} => {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts: V3[] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map(norm as (v: number[]) => V3);
  const faces: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  return { verts, faces };
};

// Split every triangle into four, projecting new midpoints back onto the sphere.
function subdivide(
  verts: V3[],
  faces: [number, number, number][],
): { verts: V3[]; faces: [number, number, number][] } {
  const mid = new Map<number, number>();
  const midpoint = (a: number, b: number): number => {
    const key = a < b ? a * 100000 + b : b * 100000 + a;
    const hit = mid.get(key);
    if (hit !== undefined) return hit;
    const va = verts[a];
    const vb = verts[b];
    const m = norm([
      (va[0] + vb[0]) / 2,
      (va[1] + vb[1]) / 2,
      (va[2] + vb[2]) / 2,
    ]);
    const idx = verts.length;
    verts.push(m);
    mid.set(key, idx);
    return idx;
  };
  const out: [number, number, number][] = [];
  for (const [a, b, c] of faces) {
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    out.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  return { verts, faces: out };
}

// Deterministic lumpiness from a unit direction — a few out-of-phase sinusoids.
const displace = ([x, y, z]: V3): number =>
  1 +
  0.2 * Math.sin(x * 3.1 + y * 2.3) +
  0.13 * Math.sin(y * 4.2 - z * 1.7) +
  0.1 * Math.cos(z * 5.1 + x * 2.9) +
  0.06 * Math.sin(x * 7.3 + z * 6.1);

/** Build the faceted asteroid mesh (subdiv 2 → 320 faces → 960 verts). */
export function makeAsteroidMesh(subdiv = 2): Mesh {
  let { verts, faces } = buildIcosahedron();
  for (let i = 0; i < subdiv; i++) ({ verts, faces } = subdivide(verts, faces));

  // Push each vertex out along its direction by the lump field.
  const pts: V3[] = verts.map((v) => {
    const d = displace(v);
    return [v[0] * d, v[1] * d, v[2] * d];
  });

  // Non-indexed flat shading: one face normal shared by its three verts.
  const data = new Float32Array(faces.length * 3 * 6);
  let o = 0;
  for (const [a, b, c] of faces) {
    const pa = pts[a];
    const pb = pts[b];
    const pc = pts[c];
    const ux = pb[0] - pa[0];
    const uy = pb[1] - pa[1];
    const uz = pb[2] - pa[2];
    const vx = pc[0] - pa[0];
    const vy = pc[1] - pa[1];
    const vz = pc[2] - pa[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const [fnx, fny, fnz] = norm([nx, ny, nz]);
    for (const p of [pa, pb, pc]) {
      data[o++] = p[0];
      data[o++] = p[1];
      data[o++] = p[2];
      data[o++] = fnx;
      data[o++] = fny;
      data[o++] = fnz;
    }
  }
  return { data, vertexCount: faces.length * 3 };
}

/**
 * Smooth unit sphere (no displacement), non-indexed with per-vertex smooth
 * normals (= the vertex direction). Used for the translucent ship shield bubble.
 */
export function makeSphereMesh(subdiv = 2): Mesh {
  let { verts, faces } = buildIcosahedron();
  for (let i = 0; i < subdiv; i++) ({ verts, faces } = subdivide(verts, faces));
  const data = new Float32Array(faces.length * 3 * 6);
  let o = 0;
  for (const [a, b, c] of faces) {
    for (const p of [verts[a], verts[b], verts[c]]) {
      // Unit sphere → position and normal are the same normalized vector.
      data[o++] = p[0];
      data[o++] = p[1];
      data[o++] = p[2];
      data[o++] = p[0];
      data[o++] = p[1];
      data[o++] = p[2];
    }
  }
  return { data, vertexCount: faces.length * 3 };
}
