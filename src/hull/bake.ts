// Hull baking: turns catalog recipes (plain `PartDef` data) into mesh-pass
// geometry — a small kit of faceted convex prims, an assembler that bakes
// flat-shaded vertex-coloured triangles (values > 1 mark emissive surfaces
// the shader lets bloom), the engine plume strip, and ray picking for the
// drydock editor. Built once on CPU (like mesh.ts) and instanced per ship.

import { type Mesh, RIG_FLOATS, type Span } from "~/render/mesh";
import {
  boundPrim,
  CLASS_SLOT,
  type JointDef,
  PALETTE,
  type PartDef,
  type PrimDef,
  type RigDef,
  recipeForLevel,
  type ShipClass,
  type V3,
} from "./catalog";
import { GEAR_CHANNELS, pilotParts } from "./gear";
import { type FormPart, formParts, type HullId, isHorror } from "./ids";
import { type LimbRest, limbKey, limbsOf } from "./limbs";
import type { GearPart, Wearer } from "./pilot/kit";
import { plumage } from "./plumage";
import { STATION_IDS, STATIONS, type StationBody } from "./stations";

type Tri = [V3, V3, V3];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// --- convex primitives -------------------------------------------------------
// Each returns verts + faces; winding is irrelevant because the assembler
// re-orients every face normal outward from the part centre (all parts are
// convex, so "away from centre" is always the outside).

interface Prim {
  verts: V3[];
  faces: [number, number, number][];
  /** Smooth per-vertex normals; absent = flat faces. */
  normals?: V3[];
  /** 0 at the root .. 1 at the tip, for prims that bend along themselves. */
  reach?: number[];
  /** Where a part's colour fades to its tip, when that is not along `reach`. */
  fade?: number[];
}

/**
 * Tapered box (frustum) along Y: base quad at y=-0.5 with half-extents 0.5,
 * nose quad at y=+0.5 scaled by (tx, tz). tx=tz=1 is a box; near-zero tapers
 * to a spike. The workhorse: hull masses, plates, fins, fangs.
 */
const slab = (tx: number, tz: number): Prim => {
  const verts: V3[] = [];
  for (const sy of [-0.5, 0.5]) {
    const hx = 0.5 * (sy > 0 ? tx : 1);
    const hz = 0.5 * (sy > 0 ? tz : 1);
    verts.push([-hx, sy, -hz], [hx, sy, -hz], [hx, sy, hz], [-hx, sy, hz]);
  }
  const faces: [number, number, number][] = [];
  const quad = (a: number, b: number, c: number, d: number) =>
    faces.push([a, b, c], [a, c, d]);
  quad(0, 1, 2, 3);
  quad(4, 5, 6, 7);
  quad(0, 1, 5, 4);
  quad(1, 2, 6, 5);
  quad(2, 3, 7, 6);
  quad(3, 0, 4, 7);
  return { verts, faces };
};

/** Octagonal cross-section ring at height y: a box section with corners cut c. */
const octRing = (verts: V3[], y: number, hx: number, hz: number, c: number) => {
  const cx = Math.min(c, hx * 0.9);
  const cz = Math.min(c, hz * 0.9);
  verts.push(
    [hx - cx, y, -hz],
    [hx, y, -hz + cz],
    [hx, y, hz - cz],
    [hx - cx, y, hz],
    [-(hx - cx), y, hz],
    [-hx, y, hz - cz],
    [-hx, y, -hz + cz],
    [-(hx - cx), y, -hz],
  );
};

/**
 * Chamfered slab: the same frustum as `slab`, but the four long edges are cut
 * to an octagonal section and the base/nose rims are chamfered in. Still
 * convex, every facet flat — the chamfers exist to catch the key light so a
 * hull mass reads as machined carapace instead of a box. `bevel` is the cut
 * width in unit space (useful range ≈ 0.04–0.2).
 */
const bevelSlab = (tx: number, tz: number, bevel: number): Prim => {
  const c = Math.min(Math.max(bevel, 0.01), 0.24);
  const ext = (y: number): [number, number] => {
    const t = y + 0.5;
    return [0.5 * (1 + (tx - 1) * t), 0.5 * (1 + (tz - 1) * t)];
  };
  const verts: V3[] = [];
  const ys = [-0.5, -0.5 + c, 0.5 - c, 0.5];
  ys.forEach((y, i) => {
    const [hx, hz] = ext(y);
    const rim = i === 0 || i === 3 ? c : 0;
    octRing(verts, y, Math.max(hx - rim, 0.02), Math.max(hz - rim, 0.02), c);
  });
  const faces: [number, number, number][] = [];
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const a = r * 8 + i;
      const b = r * 8 + j;
      faces.push([a, b, b + 8], [a, b + 8, a + 8]);
    }
  }
  for (let i = 1; i < 7; i++) {
    faces.push([0, i, i + 1], [24, 24 + i, 24 + i + 1]);
  }
  return { verts, faces };
};

/** Tapered hex prism along Y — engine polyps, barrels, pods, eye stalks. */
const hexPrism = (taper: number): Prim => {
  const verts: V3[] = [];
  for (const sy of [-0.5, 0.5]) {
    const r = 0.5 * (sy > 0 ? taper : 1);
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      verts.push([Math.cos(a) * r, sy, Math.sin(a) * r]);
    }
  }
  const faces: [number, number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    faces.push([i, j, 6 + j], [i, 6 + j, 6 + i]);
  }
  for (let i = 1; i < 5; i++) {
    faces.push([0, i, i + 1], [6, 6 + i, 6 + i + 1]);
  }
  return { verts, faces };
};

/** Faceted eye orb: octahedron subdivided twice — 128 faces, reads round. */
const orb = (): Prim => {
  let verts: V3[] = [
    [0, 0.5, 0],
    [0, -0.5, 0],
    [0.5, 0, 0],
    [-0.5, 0, 0],
    [0, 0, 0.5],
    [0, 0, -0.5],
  ];
  let faces: [number, number, number][] = [
    [0, 2, 4],
    [0, 4, 3],
    [0, 3, 5],
    [0, 5, 2],
    [1, 4, 2],
    [1, 3, 4],
    [1, 5, 3],
    [1, 2, 5],
  ];
  // Two subdivisions, midpoints pushed to the r=0.5 sphere: boss eyes are
  // drawn large enough that one shows its corners.
  for (let pass = 0; pass < 2; pass++) {
    const mid = new Map<string, number>();
    const gm = (a: number, b: number): number => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      const hit = mid.get(k);
      if (hit !== undefined) return hit;
      const p = norm([
        verts[a][0] + verts[b][0],
        verts[a][1] + verts[b][1],
        verts[a][2] + verts[b][2],
      ]);
      mid.set(k, verts.length);
      verts.push([p[0] * 0.5, p[1] * 0.5, p[2] * 0.5]);
      return verts.length - 1;
    };
    const out: [number, number, number][] = [];
    for (const [a, b, c] of faces) {
      const ab = gm(a, b);
      const bc = gm(b, c);
      const ca = gm(c, a);
      out.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = out;
  }
  verts = verts.map((v) => {
    const n = norm(v);
    return [n[0] * 0.5, n[1] * 0.5, n[2] * 0.5];
  });
  return { verts, faces, normals: verts.map(norm) };
};

const TUBE_SIDES = 7;
const TUBE_RINGS = 14;

/** Radius along a tentacle: swollen root, long taper, blunt tip. */
const tubeRadius = (s: number): number =>
  0.5 *
  (0.05 + 0.95 * (1 - s) ** 1.15) *
  (1 + 0.3 * Math.exp(-s * 12)) *
  Math.sqrt(Math.min(1, 0.02 + s * 16)); // closes the root into a dome

/** Where to cut rings along a tube, and how far the tooth stands out there. */
const tubeRings = ({
  from,
  to,
  barbs = 0,
  rings = TUBE_RINGS,
}: Extract<PrimDef, { kind: "tube" }>): [number, number][] => {
  if (!barbs) {
    const n = Math.max(3, Math.ceil(rings * (to - from)));
    return Array.from({ length: n + 1 }, (_, r) => [
      from + ((to - from) * r) / n,
      0,
    ]);
  }
  // Rise slowly, drop at once: a hook. Uneven, or it reads as a saw blade.
  const at = (i: number, f: number) => from + ((to - from) * (i + f)) / barbs;
  const teeth = Array.from({ length: barbs }, (_, i): [number, number][] => [
    [at(i, 0), 0],
    [at(i, 0.62), 0.65 + ((i * 0.618) % 1) * 0.75],
    [at(i, 0.74), 0.05],
  ]).flat();
  return [...teeth, [to, 0]];
};

const tube = (d: Extract<PrimDef, { kind: "tube" }>): Prim => {
  // A feeler is a few pixels wide: four sides are enough.
  const sides = d.width < 0.08 ? 4 : TUBE_SIDES;
  const verts: V3[] = [];
  const normals: V3[] = [];
  const reach: number[] = [];
  const faces: [number, number, number][] = [];
  const rings = tubeRings(d);
  const inside = d.curl < 0 ? -1 : 1;
  // Curl gathers toward the tip, the way a real tentacle holds itself.
  const angle = (s: number) => d.curl * s ** 1.35;
  let x = 0;
  let y = 0;
  let at = 0;
  const walk = (to: number) => {
    const steps = 8;
    const ds = (to - at) / steps;
    for (let i = 0; i < steps; i++) {
      const a = angle(at + ds * (i + 0.5));
      x += Math.sin(a) * ds * d.length;
      y += Math.cos(a) * ds * d.length;
    }
    at = to;
  };
  rings.forEach(([s, tooth], r) => {
    walk(s);
    const a = angle(s);
    const base = tubeRadius(s) * d.width;
    for (let k = 0; k < sides; k++) {
      const t = (k / sides) * Math.PI * 2;
      const edge = Math.max(0, inside * Math.cos(t)) ** 3;
      const rad = base * (1 + tooth * edge);
      const n: V3 = [
        Math.cos(t) * Math.cos(a),
        -Math.cos(t) * Math.sin(a),
        Math.sin(t),
      ];
      verts.push([x + n[0] * rad, y + n[1] * rad, d.lift * s + n[2] * rad]);
      normals.push(n);
      reach.push(s);
      if (r === 0) continue;
      const k2 = (k + 1) % sides;
      const lo = (r - 1) * sides;
      const hi = r * sides;
      faces.push([lo + k, lo + k2, hi + k], [lo + k2, hi + k2, hi + k]);
    }
  });
  return { verts, faces, normals, reach };
};

type WingDef = Extract<PrimDef, { kind: "wing" }>;
type P2 = readonly [number, number];
interface Shell {
  verts: V3[];
  faces: [number, number, number][];
  normals: V3[];
}

const WEB_ACROSS = 8;
const WEB_ALONG = 7;
const BONE_SIDES = 5;

/** Wrist and finger curves of a bat wing, in its own plane. */
const wingFrame = (d: WingDef) => {
  const wrist: P2 = [-0.1 * d.span, 0.4 * d.span];
  // Each finger bows aft on its way out, the last ones most.
  const finger = (i: number, v: number): P2 => {
    const k = i / Math.max(1, d.fingers - 1);
    const a = 0.12 + d.spread * k ** 1.15 + (0.5 + 0.25 * k) * v;
    const l = d.span * (0.66 - 0.16 * k + 0.07 * Math.sin(i * 2.4)) * v;
    return [wrist[0] + Math.sin(a) * l, wrist[1] + Math.cos(a) * l];
  };
  return { wrist, finger };
};

/** The skin between finger `panel` and the next: it sags, scallops and tears. */
const webPoint = (d: WingDef, panel: number, u: number, v: number): V3 => {
  const { finger, wrist } = wingFrame(d);
  const bite = Math.sin(Math.PI * u) ** 0.6;
  const rag = Math.abs(Math.sin((panel + u) * WEB_ACROSS * 12.9)) * d.torn;
  const out = v * (1 - bite * (0.15 + 0.24 * rag));
  const a = finger(panel, out);
  // The last panel closes on the flank, so its inner edge walks down the arm.
  const last = panel === d.fingers - 1;
  const b: P2 = last
    ? [
        wrist[0] * (1 - out) ** 2 + 0.34 * d.span * out,
        wrist[1] * (1 - out) ** 2 - 0.06 * d.span * out,
      ]
    : finger(panel + 1, out);
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    -0.07 * d.span * Math.sin(Math.PI * u) * v,
  ];
};

const webNormal = (d: WingDef, panel: number, u: number, v: number): V3 => {
  const p = webPoint(d, panel, u, v);
  const n = cross(
    sub(webPoint(d, panel, u + 0.02, v), p),
    sub(webPoint(d, panel, u, v + 0.02), p),
  );
  if (Math.hypot(...n) < 1e-9) return [0, 0, 1];
  return norm(n[2] < 0 ? [-n[0], -n[1], -n[2]] : n);
};

const wingSkin = (d: WingDef): Shell => {
  const row = WEB_ALONG + 1;
  const cells = Array.from({ length: d.fingers * (WEB_ACROSS + 1) * row });
  const at = cells.map((_, c): [number, number, number] => {
    const i = Math.floor(c / row);
    const u = (i % (WEB_ACROSS + 1)) / WEB_ACROSS;
    return [
      Math.floor(i / (WEB_ACROSS + 1)),
      Math.min(0.98, Math.max(0.02, u)),
      0.02 + (0.98 * (c % row)) / WEB_ALONG,
    ];
  });
  const inner = (c: number) =>
    c % row > 0 && Math.floor(c / row) % (WEB_ACROSS + 1) > 0;
  return {
    verts: at.map((a) => webPoint(d, ...a)),
    normals: at.map((a) => webNormal(d, ...a)),
    faces: cells.flatMap((_, c): [number, number, number][] =>
      inner(c)
        ? [
            [c, c - 1, c - row],
            [c - 1, c - row - 1, c - row],
          ]
        : [],
    ),
  };
};

/** One tapered bone along the curve `at`, added to `mesh`. */
const pushBone = (
  mesh: Shell,
  at: (v: number) => P2,
  thick: number,
  tip: number,
  steps: number,
): void => {
  for (let i = 0; i < (steps + 1) * BONE_SIDES; i++) {
    const v = Math.floor(i / BONE_SIDES) / steps;
    const [x, y] = at(v);
    const [x2, y2] = at(v + 0.01);
    const l = Math.hypot(x2 - x, y2 - y) || 1;
    const rad = thick + (tip - thick) * v;
    const t = (i / BONE_SIDES) * Math.PI * 2;
    const n: V3 = [
      (Math.cos(t) * (y2 - y)) / l,
      (-Math.cos(t) * (x2 - x)) / l,
      Math.sin(t),
    ];
    const c = mesh.verts.length;
    mesh.verts.push([x + n[0] * rad, y + n[1] * rad, n[2] * rad]);
    mesh.normals.push(n);
    if (i < BONE_SIDES) continue;
    const next = i % BONE_SIDES === BONE_SIDES - 1 ? c - BONE_SIDES + 1 : c + 1;
    mesh.faces.push(
      [c, next, c - BONE_SIDES],
      [next, next - BONE_SIDES, c - BONE_SIDES],
    );
  }
};

/** Arm, fingers and thumb claw as tapered bones over the skin. */
const wingBones = (d: WingDef): Shell => {
  const { finger, wrist } = wingFrame(d);
  const mesh: Shell = { verts: [], normals: [], faces: [] };
  const w = d.span;
  pushBone(
    mesh,
    (v) => [wrist[0] * v * (2 - v), wrist[1] * v],
    0.055 * w,
    0.034 * w,
    5,
  );
  for (let i = 0; i < d.fingers; i++)
    pushBone(
      mesh,
      (v) => finger(i, v * 1.07),
      (0.026 - i * 0.002) * w,
      0.002 * w,
      9,
    );
  const thumb = (v: number): P2 => [
    wrist[0] + w * (0.12 * v * v - 0.07 * v),
    wrist[1] + w * 0.17 * v,
  ];
  pushBone(mesh, thumb, 0.03 * w, 0.002 * w, 5);
  return mesh;
};

const wing = (d: WingDef): Prim => {
  const mesh = d.skin ? wingSkin(d) : wingBones(d);
  // One shoulder drives the whole wing, so skin and bone bend by the same rule.
  const reach = mesh.verts.map((v) =>
    Math.min(1, Math.hypot(v[0], v[1]) / d.span),
  );
  return { ...mesh, reach };
};

type DrapeDef = Extract<PrimDef, { kind: "drape" }>;
const DRAPE_ROWS = 10;

/** The value at `s` on a smooth line through evenly spaced stops. */
const along = (line: readonly number[], s: number): number => {
  const last = line.length - 1;
  const at = Math.min(1, Math.max(0, s)) * last;
  const i = Math.min(last - 1, Math.floor(at));
  const t = at - i;
  const [b, c] = [line[i], line[i + 1]];
  const [a, d] = [line[Math.max(0, i - 1)], line[Math.min(last, i + 2)]];
  const bend = 2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d);
  return Math.max(0, b + 0.5 * t * (c - a + t * bend));
};

/** Cloth at `u` round the body, from one edge of the opening to the other, and
 * `s` of the way down. Both halves are alike, so a robe stays symmetric. */
const drapePoint = (d: DrapeDef, u: number, s: number): V3 => {
  const gap = along(d.open, s) * Math.PI;
  const a = gap + u * (Math.PI - gap) * 2;
  const b = Math.abs(a - Math.PI);
  // Round on the ridge and sharp in the crease, as heavy cloth falls.
  const wave = Math.sin((b * d.folds) / 2 + 0.4 * Math.sin(b * 3) + s * 0.5);
  const ridge = 2 * Math.abs(wave) ** 0.8 - 1;
  const lip =
    gap > 0 ? 0.07 * Math.exp(-(((Math.PI - gap - b) / 0.12) ** 2)) : 0;
  const w = along(d.line, s) * (1 + d.fold * s ** 0.6 * ridge + lip);
  const rag =
    0.55 * Math.sin(b * 6.1 + 0.7) ** 2 + 0.45 * Math.sin(b * 14.3) ** 2;
  const x = Math.sin(a) * w;
  return [
    x < 0 ? x * (1 + d.sag * s * s) : x,
    d.length * s * (1 - d.torn * rag * s ** 4),
    Math.cos(a) * w * d.deep,
  ];
};

/** Out of the cloth, away from what it covers. */
const drapeNormal = (d: DrapeDef, u: number, s: number): V3 => {
  const [u0, s0] = [Math.min(u, 0.995), Math.min(s, 0.98)];
  const p = drapePoint(d, u0, s0);
  const n = cross(
    sub(drapePoint(d, u0 + 0.005, s0), p),
    sub(drapePoint(d, u0, s0 + 0.02), p),
  );
  if (Math.hypot(...n) < 1e-9) return [0, 0, 1];
  return norm(n[0] * p[0] + n[2] * p[2] < 0 ? [-n[0], -n[1], -n[2]] : n);
};

const drape = (d: DrapeDef): Prim => {
  // The flesh of an arm is smooth and a few pixels wide.
  const thin = d.folds === 0 && Math.max(...d.line) < 0.25;
  const across = thin ? 10 : Math.max(32, d.folds * 4);
  const rows = thin ? 7 : Math.max(2, Math.ceil(DRAPE_ROWS * (d.to - d.from)));
  const at = Array.from(
    { length: (across + 1) * (rows + 1) },
    (_, i): [number, number] => [
      (i % (across + 1)) / across,
      d.from + ((d.to - d.from) * Math.floor(i / (across + 1))) / rows,
    ],
  );
  const up = across + 1;
  return {
    verts: at.map(([u, s]) => drapePoint(d, u, s)),
    normals: at.map(([u, s]) => drapeNormal(d, u, s)),
    faces: at.flatMap((_, i): [number, number, number][] =>
      i >= up && i % up > 0
        ? [
            [i, i - 1, i - up],
            [i - 1, i - up - 1, i - up],
          ]
        : [],
    ),
  };
};

export const buildPrim = (raw: PrimDef): Prim => {
  const def = boundPrim(raw);
  switch (def.kind) {
    case "slab":
      return def.bevel && def.bevel > 0
        ? bevelSlab(def.tx, def.tz, def.bevel)
        : slab(def.tx, def.tz);
    case "hex":
      return hexPrism(def.taper);
    case "orb":
      return orb();
    case "tube":
      return tube(def);
    case "wing":
      return wing(def);
    case "drape":
      return drape(def);
    case "plumage":
      return plumage(def);
  }
};

// --- assembler ----------------------------------------------------------------

/** Part-local rotation matrix, shared by the baker and drydock gizmos. */
export const partRotMat = ([ax, ay, az]: V3): number[] => {
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const cz = Math.cos(az);
  const sz = Math.sin(az);
  // Rz * Ry * Rx, row-major.
  return [
    cz * cy,
    cz * sy * sx - sz * cx,
    cz * sy * cx + sz * sx,
    sz * cy,
    sz * sy * sx + cz * cx,
    sz * sy * cx - cz * sx,
    -sy,
    cy * sx,
    cy * cx,
  ];
};
const mulV = (m: number[], v: V3): V3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

// --- centipede segmentation ----------------------------------------------------
// A part with seg > 1 bakes as a chain of overlapping carapace plates along
// its local Y. Each plate keeps the part's silhouette (its cross-section
// follows the original taper), its nose tucks under the next plate's base so
// joints read as telescoped shell, and the short span lets the spine wave
// (ship.wgsl spineDeform) tilt each plate near-rigidly — a long prim only has
// vertices at its ends, so the wave would just shear it.

const PLATE_OVERLAP = 1.5; // plate height ÷ pitch — joints stay sealed mid-bend
const PLATE_TUCK = 0.85; // extra nose taper so each plate nests into the next

const expandSeg = <P extends PartDef>(def: P): P[] => {
  const n = Math.round(def.seg ?? 1);
  const { prim } = def;
  // Round and grown shapes have no plates to cut.
  if (n <= 1 || (prim.kind !== "slab" && prim.kind !== "hex")) return [def];
  const m = partRotMat(def.rot ?? [0, 0, 0]);
  // Cross-section factor at t (0 base → 1 nose) of the original prim.
  const [nx, nz] =
    prim.kind === "slab" ? [prim.tx, prim.tz] : [prim.taper, prim.taper];
  const ext = (f: number, t: number): number => 1 + (f - 1) * t;
  const out: P[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const tc = (t0 + t1) / 2;
    const off = mulV(m, [0, (tc - 0.5) * def.scale[1], 0]);
    const bx = ext(nx, t0);
    const bz = ext(nz, t0);
    const tx = (ext(nx, t1) / bx) * PLATE_TUCK;
    const tz = (ext(nz, t1) / bz) * PLATE_TUCK;
    out.push({
      ...def,
      seg: 1,
      prim:
        prim.kind === "slab" ? { ...prim, tx, tz } : { kind: "hex", taper: tx },
      scale: [
        def.scale[0] * bx,
        (def.scale[1] / n) * PLATE_OVERLAP,
        def.scale[2] * bz,
      ],
      pos: [def.pos[0] + off[0], def.pos[1] + off[1], def.pos[2] + off[2]],
    });
  }
  return out;
};

const RIG_KIND = { limb: 0, eye: 1, jaw: 2, throat: 3 } as const;
/** Added to a vertex's rig kind; ship.wgsl `vsRigged` divides it back out. */
const MOULT_AGE = { sprout: 8, shed: 16 } as const;

/** A part with no rig of its own turns about its centre when it comes, goes or
 * is torn off. */
const unrigged = (centre: V3): number[] => [
  centre[0],
  centre[1],
  0,
  0,
  0,
  0,
  0,
  0,
];

/** What one vertex carries for the entry point that will read it. */
type RowOf<P extends PartDef> = (
  def: P,
  mx: number,
  v: V3,
  reach: number | undefined,
  centre: V3,
) => number[];

/** Bits of GearIn `grow.z` in ship.wgsl. */
const WORN_BIT: Record<Wearer, number> = { stock: 1, a: 2, b: 4 };
const ANY_FORM: readonly Wearer[] = ["stock", "a", "b"];

/** The 8 floats ship.wgsl `vsPilot` reads: see GearIn there. A horn turns about
 * its root; anything else swells from its middle. */
const gearRow: RowOf<GearPart> = (def, mx, _v, reach = 0) => [
  (def.rides?.root ?? def.pos)[0] * mx,
  (def.rides?.root ?? def.pos)[1],
  reach + (1 - reach) * (def.rides?.from ?? 0),
  def.gear ? GEAR_CHANNELS.indexOf(def.gear.channel) + 1 : 0,
  def.gear?.from ?? 0,
  def.gear?.to ?? 1,
  (def.worn ?? ANY_FORM).reduce((bits, w) => bits + WORN_BIT[w], 0),
  def.gear?.until ?? 0,
];

/** A hull's rows. `limbs` is the order its limbs are posed in. */
const formRow = (limbs: readonly LimbRest[] = []): RowOf<FormPart> => {
  const at = new Map(limbs.map((l, i) => [l.key, i]));
  return (def, mx, v, reach, centre) => {
    const row = def.rig ? rigRow(def.rig, mx, v, reach) : unrigged(centre);
    if (def.rig?.kind === "limb") row[11] = at.get(limbKey(def.rig, mx)) ?? 0;
    if (def.moult) row[3] += MOULT_AGE[def.moult];
    // Where it sits picks its moment. Only here: base.wgsl reads a phase of 1 or
    // more as a plate that breaks off.
    if (def.moult && !def.rig) row[4] = Math.abs(centre[1]) * 5 + 1;
    return row;
  };
};

/** The rest curve of a boneless arm; zeros for a part that turns as a blade. */
const armRow = ({ arm }: RigDef, mx: number): number[] =>
  arm ? [arm.heading * mx, arm.curl * mx, arm.length] : [0, 0, 0];

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Which bone a vertex turns with: 0 the upper arm, 1 the forearm, 2 the hand.
 * Cloth goes over from one to the next round the elbow. */
const boneAt = ({ pivot, joint }: Jointed, [x, y]: V3): number => {
  const { elbow, wrist, on } = joint;
  if (on !== "cloth") return { upper: 0, fore: 1, hand: 2 }[on];
  const [ax, ay] = [elbow[0] - pivot[0], elbow[1] - pivot[1]];
  const [bx, by] = [wrist[0] - elbow[0], wrist[1] - elbow[1]];
  const [a, b] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
  const past =
    (x - elbow[0]) * (ax / a + bx / b) + (y - elbow[1]) * (ay / a + by / b);
  return clamp01(0.5 + past / Math.min(a, b));
};

type Jointed = RigDef & { joint: JointDef };

/** The 8 floats of a limb with bones, in `play` and `arm`: see `onBone` in
 * ship.wgsl. `v` is a vertex of the right-hand copy. */
const jointRow = (rig: Jointed, mx: number, v: V3): number[] => {
  const { finger } = rig.joint;
  const bone = -1 - boneAt(rig, v);
  if (!finger) return [rig.phase, 0, 0, 0, 0, 0, bone];
  const { knuckle, heading, length, beat } = finger;
  const past =
    (v[0] - knuckle[0]) * Math.sin(heading) +
    (v[1] - knuckle[1]) * Math.cos(heading);
  const along = Math.max(0, past / length);
  return [rig.phase, length, beat, 0, heading * mx, along, bone];
};

/** The last float of `play`. A tentacle puts its length in root radii there, at
 * least 4, so that ship.wgsl can set its suckers. */
const finishOf = ({ lag = 0, arm }: RigDef): number =>
  arm?.girth ? Math.max(4, (2 * arm.length) / arm.girth) : lag;

/** The floats ship.wgsl `vsRigged` reads: see RigIn there. */
const rigRow = (
  rig: RigDef,
  mx: number,
  v: V3,
  reach: number | undefined,
): number[] => {
  const px = rig.pivot[0] * mx;
  const far = Math.hypot(v[0] - px, v[1] - rig.pivot[1]) / rig.length;
  return [
    px,
    rig.pivot[1],
    rig.kind === "eye" || rig.kind === "throat"
      ? rig.length
      : rig.joint
        ? Math.max(0.01, Math.min(1, far))
        : (reach ?? Math.min(1, far)),
    RIG_KIND[rig.kind],
    ...(rig.joint
      ? jointRow(rig as Jointed, mx, [v[0] * mx, v[1], v[2]])
      : playRow(rig, mx)),
  ];
};

const playRow = (rig: RigDef, mx: number): number[] => [
  rig.phase + (mx < 0 ? (rig.stagger ?? 0) : 0),
  (rig.swing ?? 0) * mx,
  (rig.grip ?? 0) * (rig.kind === "limb" ? mx : 1),
  finishOf(rig),
  ...armRow(rig, mx),
];

/** Part colour, faded toward `tip` over the far half; only the end burns. */
const partColor = (def: PartDef, reach: number): V3 => {
  const from = PALETTE[def.color];
  if (!def.tip) return [from[0], from[1], from[2]];
  const to = PALETTE[def.tip];
  const start = Math.max(...to) > 1 ? 0.7 : 0.45;
  const t = Math.min(1, Math.max(0, (reach - start) / (0.95 - start)));
  const k = t * t * (3 - 2 * t);
  return [0, 1, 2].map((i) => from[i] + (to[i] - from[i]) * k) as V3;
};

/** One baked triangle and everything its vertices carry. */
interface Baked {
  tri: Tri;
  colors: [V3, V3, V3];
  centre: V3;
  normals?: [V3, V3, V3];
  rig: [number[], number[], number[]];
}

/** How far along its limb each vertex is. What a limb carries does not start at
 * the root of that limb, so its own reach would count from the wrong place. */
const limbReach = ({ pos, rig }: PartDef, { reach }: Prim) =>
  !rig?.pivot || (rig.pivot[0] === pos[0] && rig.pivot[1] === pos[1])
    ? reach
    : undefined;

/** Bake one part (and its optional mirror) into triangles. */
const bakePart = <P extends PartDef>(
  def: P,
  prim: Prim,
  row: RowOf<P>,
  out: Baked[],
): void => {
  const m = partRotMat(def.rot ?? [0, 0, 0]);
  const [sx, sy, sz] = def.scale;
  for (const mx of def.mirror ? [1, -1] : [1]) {
    const place = (v: V3): V3 => {
      const r = mulV(m, v);
      return [r[0] * mx, r[1], r[2]];
    };
    const centre: V3 = [def.pos[0] * mx, def.pos[1], def.pos[2]];
    const verts = prim.verts.map((v): V3 => {
      const s = place([v[0] * sx, v[1] * sy, v[2] * sz]);
      return [s[0] + centre[0], s[1] + centre[1], s[2] + centre[2]];
    });
    const normals = prim.normals?.map((n) =>
      norm(place([n[0] / sx, n[1] / sy, n[2] / sz])),
    );
    const reach = limbReach(def, prim);
    const rig = verts.map((v, i) => row(def, mx, v, reach?.[i], centre));
    const cols = verts.map((_, i) =>
      partColor(def, (prim.fade ?? prim.reach)?.[i] ?? 0),
    );
    for (const [a, b, c] of prim.faces) {
      out.push({
        tri: [verts[a], verts[b], verts[c]],
        colors: [cols[a], cols[b], cols[c]],
        centre,
        ...(normals ? { normals: [normals[a], normals[b], normals[c]] } : {}),
        rig: [rig[a], rig[b], rig[c]],
      });
    }
  }
};

/**
 * Flat outward normal for a convex part's face: face normal flipped, when
 * needed, to point away from the part centre.
 */
const outwardNormal = (tri: Tri, centre: V3): V3 | null => {
  const [pa, pb, pc] = tri;
  const raw = cross(sub(pb, pa), sub(pc, pa));
  if (Math.hypot(raw[0], raw[1], raw[2]) < 1e-9) return null;
  const n = norm(raw);
  const cen: V3 = [
    (pa[0] + pb[0] + pc[0]) / 3,
    (pa[1] + pb[1] + pc[1]) / 3,
    (pa[2] + pb[2] + pc[2]) / 3,
  ];
  return dot(n, sub(cen, centre)) < 0 ? [-n[0], -n[1], -n[2]] : n;
};

/** Every triangle of one part. A segmented part bakes plate by plate: each is
 * convex about its own centre, so the outward-normal fix stays exact. */
const bakeTris = <P extends PartDef>(def: P, row: RowOf<P>): Baked[] => {
  const baked: Baked[] = [];
  for (const plate of expandSeg(def))
    bakePart(plate, buildPrim(plate.prim), row, baked);
  return baked;
};

/** Write one triangle's three vertices at `o`; the rig floats are optional. */
const writeTri = (
  data: Float32Array,
  o: number,
  { tri, colors, normals, rig }: Baked,
  flat: V3,
  rigged: boolean,
): number => {
  let at = o;
  for (let i = 0; i < 3; i++) {
    const row = [...tri[i], ...(normals?.[i] ?? flat), ...colors[i]];
    if (rigged) for (let k = 0; k < RIG_FLOATS; k++) row.push(rig[i][k] ?? 0);
    data.set(row, at);
    at += row.length;
  }
  return at;
};

/**
 * Assemble part defs into a mesh-pass `Mesh`: non-indexed tris, 9 floats/vertex
 * (pos, outward normal, part rgb), plus the 8 rig floats when any part has a
 * rig. A hull with none keeps the short vertex and the plain `vs` entry point.
 */
export const assembleShipMesh = (parts: readonly PartDef[]): Mesh => {
  const row = formRow(limbsOf(parts));
  return assemble(
    parts.flatMap((p) => bakeTris(p, row)),
    parts.some((p) => p.rig),
  );
};

const assemble = (baked: Baked[], rigged: boolean): Mesh => {
  const stride = rigged ? 9 + RIG_FLOATS : 9;
  const data = new Float32Array(baked.length * 3 * stride);
  let o = 0;
  for (const b of baked) {
    const flat = outwardNormal(b.tri, b.centre);
    if (flat) o = writeTri(data, o, b, flat, rigged);
  }
  return {
    data: data.subarray(0, o) as Float32Array,
    vertexCount: o / stride,
    hasColor: true,
    ...(rigged ? { rigged } : {}),
  };
};

const PLUME_SEGMENTS = 14; // enough for the wake to curve

/**
 * The strip an engine jet is drawn on (plume.wgsl): x from -1 to 1 across, y
 * from 0 to 1 along. The shader places it; the normals only fill the layout.
 */
export const makePlumeMesh = (): Mesh => {
  const rows = Array.from({ length: PLUME_SEGMENTS }, (_, i) => {
    const [a, b] = [i / PLUME_SEGMENTS, (i + 1) / PLUME_SEGMENTS];
    return [-1, a, 1, a, 1, b, -1, a, 1, b, -1, b];
  }).flat();
  const data = new Float32Array(
    Array.from({ length: rows.length / 2 }, (_, i) => [
      rows[i * 2],
      rows[i * 2 + 1],
      0,
      0,
      0,
      1,
    ]).flat(),
  );
  return { data, vertexCount: data.length / 6 };
};

// --- picking --------------------------------------------------------------------

/** Möller–Trumbore ray/triangle: returns t along `dir` or null on miss. */
const rayTri = (o: V3, d: V3, t0: V3, t1: V3, t2: V3): number | null => {
  const e1 = sub(t1, t0);
  const e2 = sub(t2, t0);
  const p = cross(d, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-9) return null;
  const inv = 1 / det;
  const s = sub(o, t0);
  const u = dot(s, p) * inv;
  if (u < 0 || u > 1) return null;
  const q = cross(s, e1);
  const v = dot(d, q) * inv;
  return v < 0 || u + v > 1 ? null : dot(e2, q) * inv;
};

/** Bake one part's triangles (mirror + seg plates included) in ship-local
 * space — picking any plate of a chain selects the owning PartDef. */
const bakePartTris = (def: PartDef): Tri[] =>
  bakeTris(def, formRow()).map((b) => b.tri);

export interface PartBounds {
  min: V3;
  max: V3;
}

/**
 * Ship-local bounds for a designer part, including mirrored copies and plates.
 * `null` when the part bakes to no geometry (degenerate scale).
 */
export const partBounds = (def: PartDef): PartBounds | null => {
  const tris = bakePartTris(def);
  if (tris.length === 0) return null;
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const tri of tris) {
    for (const p of tri) {
      min[0] = Math.min(min[0], p[0]);
      min[1] = Math.min(min[1], p[1]);
      min[2] = Math.min(min[2], p[2]);
      max[0] = Math.max(max[0], p[0]);
      max[1] = Math.max(max[1], p[1]);
      max[2] = Math.max(max[2], p[2]);
    }
  }
  return { min, max };
};

/**
 * Pick the part hit by a ship-local ray (`dir` toward the viewer): the
 * intersection closest to the viewer wins. Editor click-to-select — clicking
 * a mirrored copy selects the same PartDef. Returns the part index or null.
 */
export const pickPart = (
  parts: readonly PartDef[],
  origin: V3,
  dir: V3,
): number | null => {
  let bestT = Number.NEGATIVE_INFINITY;
  let hit: number | null = null;
  parts.forEach((def, i) => {
    for (const [a, b, c] of bakePartTris(def)) {
      const t = rayTri(origin, dir, a, b, c);
      if (t !== null && t > bestT) {
        bestT = t;
        hit = i;
      }
    }
  });
  return hit;
};

/** A mesh in the skin of its class (ship.wgsl HIDE). */
export const inHide = (cls: ShipClass, mesh: Mesh): Mesh => ({
  ...mesh,
  constants: { HIDE: CLASS_SLOT[cls] },
});

/** Build the baked hull mesh for a ship class at a given rank (defaults to L1 stock). */
export const makeShipMesh = (cls: ShipClass, level = 1): Mesh =>
  inHide(cls, assembleShipMesh(recipeForLevel(cls, level)));

/** Bake any hull, player class or horror, at a rank. */
export const makeHullMesh = (id: HullId, level = 1): Mesh => {
  const mesh = assembleShipMesh(formParts(id, level));
  return isHorror(id) ? mesh : inHide(id, mesh);
};

/** The pilot's hull: the class plus everything it can grow, and the span of
 * each part, in the order of `pilotParts`. */
export const makePilotMesh = (
  cls: ShipClass,
): Mesh & { readonly spans: readonly Span[] } => {
  const spans: Span[] = [];
  const baked = pilotParts(cls).flatMap((part) => {
    // `assemble` leaves out a triangle that has no normal.
    const tris = bakeTris(part, gearRow).filter((b) =>
      outwardNormal(b.tri, b.centre),
    );
    const [first, count] = spans.at(-1) ?? [0, 0];
    spans.push([first + count, tris.length * 3]);
    return tris;
  });
  return { ...inHide(cls, assemble(baked, true)), entry: "vsPilot", spans };
};

/** Every station in one mesh, and the span of each. */
export const makeStationMesh = (): Mesh & {
  readonly spans: Readonly<Record<StationBody, Span>>;
} => {
  const bodies = STATION_IDS.map((id) => assembleShipMesh(STATIONS[id]));
  const data = new Float32Array(
    bodies.reduce((sum, { data }) => sum + data.length, 0),
  );
  const spans = {} as Record<StationBody, Span>;
  let at = 0;
  let first = 0;
  bodies.forEach((mesh, i) => {
    data.set(mesh.data, at);
    spans[STATION_IDS[i]] = [first, mesh.vertexCount];
    at += mesh.data.length;
    first += mesh.vertexCount;
  });
  return { ...bodies[0], data, vertexCount: first, spans };
};
