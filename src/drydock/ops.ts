// Hull-op DSL: the machine interface into the design loop. An agent (Claude,
// via the /api/design route) reads the current hull and emits a HullOp[]; the
// store applies them through applyOp and re-bakes live. Same mutation surface
// the sliders drive, so anything the designer can do by hand an op can do.
//
// HULL_OPS_TOOL is the single source of truth for the wire schema — the server
// hands it to the Anthropic tool-use API, the reducer below consumes the same
// shape. Keep the two in sync.

import type {
  ArticulationDef,
  EngineAnchor,
  PaletteKey,
  PartDef,
  PrimDef,
  V3,
} from "~/hull/catalog";
import type { HullDef } from "./store";

const PRIM_DEFAULTS = {
  slab: { kind: "slab", tx: 0.5, tz: 0.5 },
  hex: { kind: "hex", taper: 0.7 },
  orb: { kind: "orb" },
  tube: {
    kind: "tube",
    length: 0.6,
    width: 0.2,
    curl: 0.8,
    lift: 0,
    from: 0,
    to: 1,
  },
  wing: {
    kind: "wing",
    span: 1,
    fingers: 4,
    spread: 1.5,
    torn: 0.4,
    skin: true,
  },
  plumage: { kind: "plumage", span: 1, quills: 11, long: 0.5, torn: 0.2 },
  drape: {
    kind: "drape",
    length: 1,
    line: [0.2, 0.35, 0.5],
    open: [0, 0],
    deep: 0.7,
    folds: 12,
    fold: 0.15,
    sag: 0,
    torn: 0.1,
    from: 0,
    to: 1,
  },
} as const satisfies { [K in PrimDef["kind"]]: PrimDef };

export const PRIM_KINDS = Object.keys(PRIM_DEFAULTS) as PrimDef["kind"][];

/** What the designer calls a shape: "tube" says how it is built, not what it is. */
export const primLabel = (kind: PrimDef["kind"]): string =>
  kind === "tube" ? "horn" : kind;

export const defaultPrim = (kind: PrimDef["kind"]): PrimDef => ({
  ...PRIM_DEFAULTS[kind],
});

/** What "add" puts on the hull. A wing takes two parts: its skin and its bones. */
export const newParts = (kind: PrimDef["kind"]): PartDef[] => {
  const size = sizesItself(kind) ? 1 : 0.3;
  const part: PartDef = {
    prim: defaultPrim(kind),
    scale: [size, size, size],
    pos: [0, 0, 0],
    color: "bone",
  };
  return part.prim.kind === "wing"
    ? [
        { ...part, color: "sinew" },
        { ...structuredClone(part), prim: { ...part.prim, skin: false } },
      ]
    : [part];
};

/** Shapes that fade from `color` at the root to `tip` at the end. */
export const hasTip = (kind: PrimDef["kind"]): boolean =>
  kind === "tube" || kind === "wing" || kind === "plumage";

/** Shapes that carry their own size and keep a scale of 1. */
const sizesItself = (kind: PrimDef["kind"]): boolean =>
  hasTip(kind) || kind === "drape";

/** How big a part is; most shapes take it from the scale. */
const partSize = ({ prim, scale: [x, y, z] }: PartDef): V3 => {
  if (prim.kind === "tube")
    return [prim.width * x, prim.length * y, prim.width * z];
  if (prim.kind === "wing" || prim.kind === "plumage")
    return [prim.span * x, prim.span * y, prim.span * 0.1 * z];
  if (prim.kind === "drape") {
    const wide = 2 * Math.max(...prim.line);
    return [wide * x, prim.length * y, wide * prim.deep * z];
  }
  return [x, y, z];
};

/** Swap a part's shape and keep its size. */
export const reshapePart = (part: PartDef, kind: PrimDef["kind"]): void => {
  const [x, y, z] = partSize(part);
  const next = defaultPrim(kind);
  if (next.kind === "tube") {
    next.width = x;
    next.length = y;
    part.scale = [1, 1, z / x];
  } else if (next.kind === "wing" || next.kind === "plumage") {
    next.span = y;
    part.scale = [1, 1, 1];
  } else if (next.kind === "drape") {
    next.length = y;
    next.line = next.line.map((w) => w * x);
    next.deep = z / x;
    part.scale = [1, 1, 1];
  } else part.scale = [x, y, z];
  if (!hasTip(kind)) delete part.tip;
  part.prim = next;
};

export type HullOp =
  | { op: "addPart"; part: PartDef }
  | { op: "removePart"; index: number }
  | { op: "duplicatePart"; index: number }
  | { op: "setPrim"; index: number; prim: PrimDef }
  | { op: "setScale"; index: number; scale: V3 }
  | { op: "setPos"; index: number; pos: V3 }
  | { op: "setRot"; index: number; rot: V3 }
  | { op: "setColor"; index: number; color: PaletteKey }
  | { op: "setTip"; index: number; tip?: PaletteKey }
  | { op: "setMirror"; index: number; mirror: boolean }
  | { op: "setSeg"; index: number; seg: number }
  | { op: "setLevelRange"; index: number; minLevel?: number; maxLevel?: number }
  | { op: "addEngine"; engine: EngineAnchor }
  | { op: "removeEngine"; index: number }
  | {
      op: "setEngine";
      index: number;
      pos?: V3;
      w?: number;
      minLevel?: number;
      maxLevel?: number;
    }
  | { op: "setArticulation"; params: Partial<ArticulationDef> };

const asV3 = (v: unknown): V3 | null =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number")
    ? [v[0], v[1], v[2]]
    : null;

// One handler per op kind. Each mutates the hull in place and returns a log
// line, or null when the op is skipped (bad index, would empty a list, etc.).
// Splitting the switch into a table keeps each handler trivial and the whole
// reducer under the cognitive-complexity gate.
type Handler<K extends HullOp["op"]> = (
  hull: HullDef,
  op: Extract<HullOp, { op: K }>,
) => string | null;

type HandlerMap = { [K in HullOp["op"]]: Handler<K> };

const partAt = (hull: HullDef, i: number): PartDef | undefined => hull.parts[i];

// An op may leave shape fields out; a missing one would bake as NaN.
const fullPrim = (prim: PrimDef): PrimDef =>
  ({ ...PRIM_DEFAULTS[prim.kind], ...prim }) as PrimDef;

const applyLevelRange = (
  item: { minLevel?: number; maxLevel?: number },
  minLevel?: number,
  maxLevel?: number,
): void => {
  if (minLevel !== undefined) {
    const n = Math.max(1, Math.min(5, Math.round(minLevel)));
    if (n <= 1) delete item.minLevel;
    else item.minLevel = n;
  }
  if (maxLevel !== undefined) {
    const n = Math.max(1, Math.min(5, Math.round(maxLevel)));
    if (n >= 5) delete item.maxLevel;
    else item.maxLevel = n;
  }
};

const HANDLERS: HandlerMap = {
  addPart: (hull, op) => {
    hull.parts.push({ ...op.part, prim: fullPrim(op.part.prim) });
    return `+ part ${hull.parts.length - 1} (${op.part.prim.kind})`;
  },
  removePart: (hull, op) => {
    if (!partAt(hull, op.index) || hull.parts.length <= 1) return null;
    hull.parts.splice(op.index, 1);
    return `− part ${op.index}`;
  },
  duplicatePart: (hull, op) => {
    const p = partAt(hull, op.index);
    if (!p) return null;
    hull.parts.splice(op.index + 1, 0, structuredClone(p));
    return `copy part ${op.index}`;
  },
  setPrim: (hull, op) => {
    const p = partAt(hull, op.index);
    if (!p) return null;
    p.prim = fullPrim(op.prim);
    return `part ${op.index} → ${op.prim.kind}`;
  },
  setScale: (hull, op) => {
    const p = partAt(hull, op.index);
    const v = asV3(op.scale);
    if (!p || !v) return null;
    p.scale = v;
    return `part ${op.index} scale`;
  },
  setPos: (hull, op) => {
    const p = partAt(hull, op.index);
    const v = asV3(op.pos);
    if (!p || !v) return null;
    p.pos = v;
    return `part ${op.index} pos`;
  },
  setRot: (hull, op) => {
    const p = partAt(hull, op.index);
    const v = asV3(op.rot);
    if (!p || !v) return null;
    p.rot = v;
    return `part ${op.index} rot`;
  },
  setColor: (hull, op) => {
    const p = partAt(hull, op.index);
    if (!p) return null;
    p.color = op.color;
    return `part ${op.index} → ${op.color}`;
  },
  setTip: (hull, op) => {
    const p = partAt(hull, op.index);
    if (!p || !hasTip(p.prim.kind)) return null;
    if (op.tip) p.tip = op.tip;
    else delete p.tip;
    return `part ${op.index} tip ${op.tip ?? "none"}`;
  },
  setMirror: (hull, op) => {
    const p = partAt(hull, op.index);
    if (!p) return null;
    p.mirror = op.mirror;
    return `part ${op.index} mirror ${op.mirror ? "on" : "off"}`;
  },
  setSeg: (hull, op) => {
    const p = partAt(hull, op.index);
    if (!p) return null;
    p.seg = Math.max(1, Math.round(op.seg));
    return `part ${op.index} seg ${p.seg}`;
  },
  setLevelRange: (hull, op) => {
    const p = partAt(hull, op.index);
    if (!p) return null;
    applyLevelRange(p, op.minLevel, op.maxLevel);
    return `part ${op.index} L${p.minLevel ?? 1}–L${p.maxLevel ?? 5}`;
  },
  addEngine: (hull, op) => {
    hull.engines.push(op.engine);
    return `+ engine ${hull.engines.length - 1}`;
  },
  removeEngine: (hull, op) => {
    if (!hull.engines[op.index] || hull.engines.length <= 1) return null;
    hull.engines.splice(op.index, 1);
    return `− engine ${op.index}`;
  },
  setEngine: (hull, op) => {
    const eng = hull.engines[op.index];
    if (!eng) return null;
    const pos = op.pos && asV3(op.pos);
    if (pos) eng.pos = pos;
    if (typeof op.w === "number") eng.w = op.w;
    applyLevelRange(eng, op.minLevel, op.maxLevel);
    return `engine ${op.index}`;
  },
  setArticulation: (hull, op) => {
    const a = hull.articulation as unknown as Record<string, number>;
    for (const [k, val] of Object.entries(op.params)) {
      if (typeof val === "number") a[k] = val;
    }
    return "articulation";
  },
};

/** Apply one op to a working hull in place. Out-of-range or malformed ops are
 * skipped and reported (never throw — a bad op in a batch must not lose the
 * good ones). Returns a human line for the activity log, or null if skipped. */
export const applyOp = (hull: HullDef, op: HullOp): string | null => {
  const handler = HANDLERS[op.op] as Handler<HullOp["op"]>;
  return handler ? handler(hull, op) : null;
};

// --- Anthropic tool schema ---------------------------------------------------
// A lenient single-object shape per op (op enum + optional fields); the reducer
// above is the strict half. This keeps the schema compact and forgiving for the
// model while applyOp guards every field.

const V3_SCHEMA = {
  type: "array",
  items: { type: "number" },
  minItems: 3,
  maxItems: 3,
} as const;

const PRIM_SCHEMA = {
  type: "object",
  description:
    'A convex primitive. slab = tapered box along +Y (tx/tz taper the nose quad, bevel rounds edges); hex = tapered hex prism; orb = sphere; tube = horn or blade that grows from pos along +Y, tapers and curls. A tube has its own length and width, so keep its scale at [1,1,z]; z below 0.5 flattens it into a wing blade; wing = bat wing along +Y with its skin trailing to +X, one part for the skin and one for the bones; plumage = one layer of the feathers of a wing along +Y, trailing to +X, so put two or three in one place, the shorter ones on top; drape = hanging cloth along +Y from pos, line gives its half widths from top to hem and open how far it stands open at the front; keep its scale at 1. e.g. {"kind":"slab","tx":0.4,"tz":0.5,"bevel":0.06}',
  properties: {
    kind: { type: "string", enum: PRIM_KINDS },
    tx: { type: "number", description: "slab nose x-taper 0.02–1" },
    tz: { type: "number", description: "slab nose z-taper 0.02–1" },
    bevel: { type: "number", description: "slab edge bevel 0–0.24" },
    taper: { type: "number", description: "hex nose taper 0.02–1" },
    length: { type: "number", description: "tube or drape length 0.05–2" },
    width: { type: "number", description: "tube root width 0.02–1" },
    curl: { type: "number", description: "tube total turn, radians clockwise" },
    lift: { type: "number", description: "tube rise toward the viewer" },
    barbs: { type: "integer", description: "tube teeth along the curl, 0–14" },
    span: { type: "number", description: "wing or plumage span, 0.2–2" },
    quills: { type: "integer", description: "plumage feathers, 1–24" },
    long: { type: "number", description: "plumage longest feather / span" },
    fingers: { type: "integer", description: "wing finger bones, 2–6" },
    spread: { type: "number", description: "wing fan angle, radians" },
    torn: { type: "number", description: "wing, plumage or drape damage 0–1" },
    skin: { type: "boolean", description: "wing: true skin, false bones" },
    line: {
      type: "array",
      items: { type: "number" },
      minItems: 2,
      maxItems: 8,
      description: "drape half widths, top to hem",
    },
    open: {
      type: "array",
      items: { type: "number" },
      minItems: 2,
      maxItems: 8,
      description: "drape opening, top to hem, 0 closed – 1 all round",
    },
    deep: { type: "number", description: "drape depth / width, 0.1–2" },
    folds: { type: "integer", description: "drape folds, 0–24" },
    fold: { type: "number", description: "drape fold depth 0–0.4" },
    sag: { type: "number", description: "drape sag toward -X, 0–2" },
    from: { type: "number", description: "tube or drape: start, 0–1" },
    to: { type: "number", description: "tube or drape: end, 0–1" },
  },
  required: ["kind"],
} as const;

const COLOR_SCHEMA = {
  type: "string",
  enum: ["bone", "carapace", "sinew", "fang", "acid", "eye", "maw"],
} as const;

const PART_SCHEMA = {
  type: "object",
  properties: {
    prim: PRIM_SCHEMA,
    scale: { ...V3_SCHEMA, description: "per-axis scale before rotation" },
    rot: { ...V3_SCHEMA, description: "Euler radians, applied Rz·Ry·Rx" },
    pos: { ...V3_SCHEMA, description: "position; nose is +Y, body ≈ ±1.1" },
    color: COLOR_SCHEMA,
    tip: { ...COLOR_SCHEMA, description: "colour a tube fades to at its end" },
    mirror: { type: "boolean", description: "also bake an x-mirrored copy" },
    seg: {
      type: "integer",
      description:
        "centipede segmentation: split into N carapace plates (1 = solid)",
    },
    minLevel: {
      type: "integer",
      description: "minimum ship rank (1–5) at which this part appears",
    },
    maxLevel: {
      type: "integer",
      description: "maximum ship rank (1–5) at which this part appears",
    },
  },
  required: ["prim", "scale", "pos", "color"],
} as const;

export const HULL_OPS_TOOL = {
  name: "apply_hull_ops",
  description:
    "Apply an ordered list of edits to the current ship hull. Part indices refer to the hull's current part list (0-based); addPart appends to the end, so later ops in the same batch can target the new index. Emit only the ops needed for the request — do not restate unchanged parts.",
  input_schema: {
    type: "object",
    properties: {
      note: {
        type: "string",
        description:
          "One short line summarising the change, shown to the user.",
      },
      ops: {
        type: "array",
        items: {
          type: "object",
          properties: {
            op: {
              type: "string",
              enum: [
                "addPart",
                "removePart",
                "duplicatePart",
                "setPrim",
                "setScale",
                "setPos",
                "setRot",
                "setColor",
                "setTip",
                "setMirror",
                "setSeg",
                "setLevelRange",
                "addEngine",
                "removeEngine",
                "setEngine",
                "setArticulation",
              ],
            },
            index: { type: "integer", description: "target part/engine index" },
            part: PART_SCHEMA,
            prim: PRIM_SCHEMA,
            scale: V3_SCHEMA,
            pos: V3_SCHEMA,
            rot: V3_SCHEMA,
            color: COLOR_SCHEMA,
            tip: {
              ...COLOR_SCHEMA,
              description: "setTip: omit to clear the tip colour",
            },
            mirror: { type: "boolean" },
            seg: { type: "integer" },
            minLevel: { type: "integer" },
            maxLevel: { type: "integer" },
            engine: {
              type: "object",
              properties: {
                pos: V3_SCHEMA,
                w: { type: "number" },
                minLevel: { type: "integer" },
                maxLevel: { type: "integer" },
              },
              required: ["pos", "w"],
            },
            w: { type: "number" },
            params: {
              type: "object",
              description: "articulation params to set (any subset)",
              properties: {
                amp: { type: "number", description: "wave amplitude 0–0.3" },
                freq: { type: "number", description: "wave frequency 1–8" },
                speed: { type: "number", description: "swim speed 0–3" },
                headStiff: {
                  type: "number",
                  description: "rigid-head cutoff y −0.5–0.9",
                },
                segLen: {
                  type: "number",
                  description: "hinge segment length 0–0.6 (0 = smooth)",
                },
              },
            },
          },
          required: ["op"],
        },
      },
    },
    required: ["ops", "note"],
  },
} as const;
