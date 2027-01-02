// Hull catalog: the serializable data the drydock designer edits and the game
// reads — palette, part/prim definitions, per-class hull recipes and engine
// anchors, in the cosmic-horror-meets-acid-cartoon direction: bone carapace
// masses, fang spikes, glowing polyps and a cyclopean eye orb per hull.
// Pure data, no geometry — baking lives in hull/bake.ts.
//
// Conventions: ship local space has the nose along +Y, +Z toward the viewer,
// authored roughly within ±1.1 along Y so instance `radius` ≈ half-length px.

export type V3 = [number, number, number];

/** Serializable primitive description — what the hull designer edits. */
export type PrimDef =
  | { kind: "slab"; tx: number; tz: number; bevel?: number }
  | { kind: "hex"; taper: number }
  | { kind: "orb" }
  // A tapered, curling tentacle grown from the part origin along +Y. Sizes are
  // ship-local, so leave the part's scale at 1. `from`/`to` bake only a stretch
  // of it (0 root .. 1 tip), which is how a claw gets its own colour.
  | {
      kind: "tube";
      length: number;
      width: number;
      curl: number; // total turn, radians clockwise
      lift: number; // total rise toward the viewer
      from: number;
      to: number;
      /** Hooked teeth along the inside of the curl; ragged on a flat wing. */
      barbs?: number;
      /** Rings to bend at, when it bends more than a horn does. */
      rings?: number;
    }
  // A bat wing rooted at the part origin. The leading edge runs along +Y and
  // the skin trails toward +X. Bake it twice: once for bones, once for skin.
  | {
      kind: "wing";
      span: number;
      fingers: number;
      spread: number; // radians the fingers fan through
      torn: number; // 0 whole skin .. 1 rags
      skin: boolean;
    }
  // One layer of feathers of a bird's wing, rooted at the part origin. The arm
  // runs along +Y and the feathers trail toward +X (hull/plumage.ts).
  | {
      kind: "plumage";
      span: number; // shoulder to the tip of the longest feather
      quills: number;
      long: number; // the longest feather, as a share of the span
      torn: number; // 0 whole .. 1 many are broken off
    }
  // Cloth that hangs from the part origin along +Y: a hood, a cape, a sleeve or a
  // robe. It is a sheet, seen from both sides, and it opens toward the viewer.
  | {
      kind: "drape";
      length: number;
      /** Half widths from the top to the hem, evenly spaced. */
      line: readonly number[];
      /** Share of the half turn that stands open, spaced as `line` is. */
      open: readonly number[];
      deep: number; // depth as a share of the width
      folds: number;
      fold: number; // how deep the folds are at the hem, 0 .. 0.4
      sag: number; // how far the -X side hangs below the other
      torn: number; // 0 whole hem .. 1 rags
      /** Bake only a stretch, 0 top .. 1 hem, so that a border gets its colour. */
      from: number;
      to: number;
    };

/** A whole count in range; anything that is not a number gives the least. */
const count = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, Math.round(n) || lo));

/** Two to eight numbers, none below zero. */
const stops = (line: readonly number[] | undefined): number[] => {
  const kept = (line ?? []).slice(0, 8).map((n) => Math.max(0, n) || 0);
  return kept.length > 1 ? kept : [kept[0] ?? 0, kept[0] ?? 0];
};

/** The counts size the mesh, and the designer's agent bridge can send any
 * number. The baker and the export both read a shape through this, so one bad
 * draft cannot stop the designer from opening. */
export const boundPrim = (p: PrimDef): PrimDef => {
  if (p.kind === "wing") return { ...p, fingers: count(p.fingers, 2, 6) };
  if (p.kind === "plumage") return { ...p, quills: count(p.quills, 1, 24) };
  if (p.kind === "tube" && p.barbs)
    return { ...p, barbs: count(p.barbs, 0, 24) };
  if (p.kind === "drape")
    return {
      ...p,
      folds: count(p.folds, 0, 24),
      line: stops(p.line),
      open: stops(p.open),
    };
  return p;
};

// --- palette ------------------------------------------------------------------
// Bone carapace over void-purple sinew, acid-green emissives (values > 1 mark
// emissive surfaces), one cold eye. Team tint multiplies on top in
// the shader (same k=0.55 near-white multiply as sprite hulls used).

export const PALETTE = {
  bone: [0.78, 0.74, 0.64],
  carapace: [0.45, 0.38, 0.55], // void purple
  sinew: [0.28, 0.2, 0.34],
  fang: [0.88, 0.85, 0.72],
  ivory: [0.97, 0.93, 0.76], // clean bone of Nyarlathotep: ship.wgsl lifts it out of the ink
  acid: [1.4, 2.4, 0.5], // emissive portal green
  // The cold light of the creatures' eyes, never the magenta of a shot.
  // base.wgsl finds a base's eye by its blue.
  eye: [0.6, 1.9, 2.4],
  maw: [0.1, 0.06, 0.12],
  hollow: [0.02, 0.01, 0.02], // a hole in a horror: ship.wgsl keeps it black
  // Horror tissue (hull/horrors.ts). Each body has its own, see `dye` there.
  flesh: [0.56, 0.2, 0.34],
  liver: [0.58, 0.25, 0.2],
  pallor: [0.74, 0.54, 0.5],
  slate: [0.37, 0.43, 0.5],
  hide: [0.56, 0.42, 0.27], // tanned, like old leather
  brine: [0.26, 0.6, 0.48], // the Dreamer: drowned green
  kelp: [0.16, 0.36, 0.34],
  pitch: [0.3, 0.23, 0.46], // Nyarlathotep: obsidian, and what it wears over it
  silk: [0.12, 0.1, 0.42], // the Pharaoh's robe: ship.wgsl gives it every colour
  saffron: [1, 0.74, 0.16], // the silk of the monk of Leng, plain; `brocade` has the figures
  brocade: [1, 0.71, 0.12], // its borders, where the red thread runs
  // ship.wgsl squares a skin colour, so a yellow starts paler than it looks.
  gold: [1, 0.8, 0.36],
  lapis: [0.14, 0.3, 0.92],
  blood: [0.98, 0.1, 0.12],
  ichor: [2.5, 0.95, 0.25], // emissive ember, never the player's acid green
  rune: [1.24, 0.92, 0.4], // emissive old gold, never the white of a shot: Nyarlathotep's wheel
  gleam: [0.6, 1.9, 2.4], // emissive cold light: eyes in the dark
  // The pilot's grown hulls (hull/pilot). The cyan team tint halves a red, so
  // both are redder than they look.
  ember: [4.2, 0.6, 0.05], // emissive furnace light
  membrane: [1, 0.4, 0.2], // thin skin between bones
} as const satisfies Record<string, V3>;
export type PaletteKey = keyof typeof PALETTE;
export const PALETTE_KEYS = Object.keys(PALETTE) as readonly PaletteKey[];

/** One hull part: prim + placement + palette colour. Plain serializable data. */
/**
 * How a part moves on its own, relative to the body. Baked into every vertex
 * and played back by ship.wgsl `vsRigged`; limbs.ts in render/overlay says how
 * far each limb bends.
 */
/** A limb with bones: two that keep their length, and a hand or a foot. The hand
 * goes to a place and the elbow follows (render/overlay/arms.ts). */
export interface JointDef {
  /** Ship-local xy of the elbow and of the wrist at rest. */
  elbow: readonly [number, number];
  wrist: readonly [number, number];
  /** What carries this part. Cloth hangs from both bones of the arm. */
  on: "upper" | "fore" | "hand" | "cloth";
  /** How far the wrist goes either way, across the body and along it. */
  path: readonly [number, number];
  /** It has hold of something: the wrist does not turn and no water moves it. */
  holds?: boolean;
  /** Radians its fingers are bent at rest, and how much more as they drum. */
  grasp?: readonly [number, number];
  /** One finger, which bends up from its knuckle. `heading` in radians. */
  finger?: {
    knuckle: readonly [number, number];
    heading: number;
    length: number;
    /** Its place in the drumming. */
    beat: number;
  };
}

export interface RigDef {
  /** limb: bends from its root. jaw: closes toward its root. eye: looks, blinks. */
  kind: "limb" | "jaw" | "eye" | "throat";
  /** Ship-local xy of the root (or eye centre). */
  pivot: readonly [number, number];
  /** Distance from the root to the free end (eye: its radius). */
  length: number;
  /** Offset into the cycle, so neighbours never move in step. */
  phase: number;
  /** Radians the free end swings either way. */
  swing?: number;
  /** limb: radians the tip coils before a shot. jaw: share of length closed. */
  grip?: number;
  /** limb: radians the tip runs behind the root; 0 or less feels no water. eye: 0 round, 1 slit, 2 bar. */
  lag?: number;
  /** limb: radians it turns, all of it, to cover the face (`HorrorPose.veil`). */
  veil?: number;
  /** Extra phase for the mirrored copy; unset keeps a pair in step. */
  stagger?: number;
  /** limb: the rest curve of a boneless arm, so its centre line can bend. `heading` and `curl` in radians. Unset: the part turns as a blade.
   * `girth`, the width at the root, makes it a tentacle with suckers. */
  arm?: { heading: number; curl: number; length: number; girth?: number };
  /** limb: it has an elbow and a wrist. Unset: no joints. */
  joint?: JointDef;
}

export interface PartDef {
  prim: PrimDef;
  /** Per-axis scale applied before rotation. */
  scale: V3;
  /** Euler rotation in radians, applied Rz·Ry·Rx. */
  rot?: V3;
  pos: V3;
  color: PaletteKey;
  /** Also bake an x-mirrored copy. */
  mirror?: boolean;
  rig?: RigDef;
  /** Colour a tube fades to at its far end. */
  tip?: PaletteKey;
  /** Bake as a chain of this many overlapping carapace plates along the
   * part's local Y (centipede segmentation, hull/bake.ts expandSeg). Long
   * prims only have vertices at their ends, so the spine wave (ship.wgsl)
   * would shear them; short plates tilt near-rigidly instead. 0/1 = solid. */
  seg?: number;
  /** Minimum ship rank (1..5) at which this part appears. Omit = always (L1+). */
  minLevel?: number;
  /** Maximum ship rank (1..5) at which this part appears. Omit = no ceiling. */
  maxLevel?: number;
}

// --- recipes -------------------------------------------------------------------
// Aspect ratio carries the tiny-scale read (dart / cross / slab / needle);
// the gear sells the role up close. A couple of parts per hull are
// deliberately NOT mirrored — eldritch things are never quite symmetric.

const deg = (d: number): number => (d * Math.PI) / 180;
const SLAB = (tx: number, tz: number, bevel?: number): PrimDef =>
  bevel ? { kind: "slab", tx, tz, bevel } : { kind: "slab", tx, tz };
export const HEX = (taper: number): PrimDef => ({ kind: "hex", taper });
export const ORB: PrimDef = { kind: "orb" };

type Extra = Pick<PartDef, "mirror" | "minLevel" | "maxLevel" | "seg" | "tip">;
const PAIR: Extra = { mirror: true };

export const part = (
  prim: PrimDef,
  pos: V3,
  scale: V3,
  color: PaletteKey,
  { rot, ...extra }: Extra & { rot?: V3 } = {},
): PartDef => ({
  prim,
  scale,
  ...(rot ? { rot: [deg(rot[0]), deg(rot[1]), deg(rot[2])] } : {}),
  pos,
  color,
  ...extra,
});

/** A horn growing from `pos` along `heading`, degrees clockwise from the nose,
 * turning by `curl` on the way. `flat` squashes it into a wing blade. */
export const horn = (
  pos: V3,
  heading: number,
  [length, width, curl]: V3,
  color: PaletteKey,
  {
    flat = 1,
    lift = 0,
    ...extra
  }: Extra & { flat?: number; lift?: number } = {},
): PartDef =>
  part(
    { kind: "tube", length, width, curl: deg(curl), lift, from: 0, to: 1 },
    pos,
    [1, 1, flat],
    color,
    { rot: [0, 0, 0 - heading], ...extra },
  );

/** Point at `s` (0 root .. 1 tip) of such a horn: hull/bake.ts `tube`. */
export const alongHorn = (
  [x, y, z]: V3,
  heading: number,
  [length, , curl]: V3,
  s: number,
): V3 => {
  const steps = 24;
  let [px, py] = [x, y];
  for (let i = 0; i < steps; i++) {
    const a = deg(heading + curl * ((s * (i + 0.5)) / steps) ** 1.35);
    px += (Math.sin(a) * length * s) / steps;
    py += (Math.cos(a) * length * s) / steps;
  }
  return [px, py, z];
};

const L3: Extra = { mirror: true, minLevel: 3 };
const L5: Extra = { mirror: true, minLevel: 5 };

/** The one eye, with a slit pupil so it stares instead of glowing like a lamp. */
const eye = ([x, y, z]: V3, [w, h, d]: V3): PartDef[] => [
  part(ORB, [x, y, z], [w, h, d], "eye"),
  part(ORB, [x, y, z + d * 0.42], [w * 0.26, h * 0.78, d * 0.4], "maw"),
];

// Hull design language (see .agents/skills/hull-design): one curved line per
// class carries the read at ten pixels, and every mass is rooted in the spine
// so nothing floats. Domes and blades, not boards: a flat slab vanishes in a
// bank and looks bolted on.

/** scout "Lamprey": an eel. Sucker mouth, crescent fins, a long bare tail. */
const SCOUT: PartDef[] = [
  part(ORB, [0, 0.46, 0], [0.46, 1.04, 0.38], "bone"),
  horn([0, 0.2, -0.02], 180, [1.42, 0.46, 0], "carapace", { tip: "fang" }),
  part(SLAB(0.3, 0.4, 0.1), [0, -0.12, 0.13], [0.17, 0.9, 0.12], "bone", {
    rot: [180, 0, 0],
    seg: 6,
  }),
  // The mouth: a dark ring that the teeth close over.
  part(ORB, [0, 0.93, 0.03], [0.27, 0.2, 0.26], "maw"),
  horn([0.13, 0.84, 0.03], 14, [0.34, 0.13, -62], "fang", PAIR),
  ...eye([0, 0.5, 0.14], [0.23, 0.29, 0.18]),
  horn([0.08, 0.42, 0], 88, [0.98, 0.52, 78], "bone", {
    ...PAIR,
    flat: 0.32,
    tip: "carapace",
  }),
  horn([0.08, 0.02, -0.03], 122, [0.62, 0.32, 44], "carapace", {
    ...PAIR,
    flat: 0.34,
  }),
  // Gill engines, half sunk in the fins.
  part(ORB, [0.31, 0.2, 0.05], [0.18, 0.66, 0.2], "sinew", PAIR),
  part(ORB, [0.31, -0.13, 0.05], [0.15, 0.25, 0.15], "acid", PAIR),
  // Veteran: barbels that taste ahead, and a leading spur.
  horn([0.15, 0.72, 0.02], 34, [0.52, 0.09, -40], "sinew", {
    ...L3,
    tip: "fang",
  }),
  horn([0.4, 0.4, 0.02], 58, [0.5, 0.2, 80], "fang", { ...L3, flat: 0.45 }),
  // Ace: tail flukes round a third engine.
  horn([0.03, -0.72, 0], 128, [0.5, 0.24, 50], "bone", { ...L5, flat: 0.36 }),
  part(ORB, [0, -0.72, 0.1], [0.17, 0.4, 0.17], "sinew", { minLevel: 5 }),
  part(ORB, [0, -0.94, 0.1], [0.13, 0.23, 0.13], "acid", { minLevel: 5 }),
];

/** fighter "Ossuary": a winged ribcage behind a beaked skull. */
const FIGHTER: PartDef[] = [
  part(ORB, [0, -0.1, 0], [0.4, 1.5, 0.36], "carapace"),
  part(ORB, [0, 0.62, 0.04], [0.42, 0.66, 0.4], "bone"),
  horn([0, 0.72, 0.03], 0, [0.6, 0.36, 0], "bone", { tip: "fang" }),
  horn([0.15, 0.66, -0.02], 24, [0.56, 0.16, -52], "fang", PAIR),
  ...eye([0, 0.64, 0.17], [0.22, 0.27, 0.17]),
  // Finger bones of the wing, longest first, each tucked under the last.
  horn([0.08, 0.3, 0.04], 60, [1.42, 0.4, 74], "bone", {
    ...PAIR,
    flat: 0.34,
    tip: "fang",
  }),
  horn([0.08, 0.1, 0], 80, [1.16, 0.42, 66], "carapace", {
    ...PAIR,
    flat: 0.32,
  }),
  horn([0.08, -0.12, -0.04], 104, [0.86, 0.36, 52], "bone", {
    ...PAIR,
    flat: 0.34,
  }),
  // Ribs over the spine.
  ...[0.26, 0.06, -0.14, -0.34].map((y, i) =>
    horn([0.02, y, 0.18], 74, [0.34 - i * 0.03, 0.1, 80], "fang", {
      ...PAIR,
      lift: -0.12,
    }),
  ),
  part(ORB, [0.17, -0.74, 0], [0.22, 0.66, 0.24], "sinew", PAIR),
  part(ORB, [0.17, -1.06, 0], [0.17, 0.27, 0.17], "acid", PAIR),
  // Veteran: horns on the skull and spurs at the wing roots.
  horn([0.14, 0.52, 0.12], 142, [0.5, 0.15, -34], "fang", { ...L3, lift: 0.1 }),
  horn([0.66, 0.5, 0.03], 20, [0.4, 0.14, 40], "fang", L3),
  // Ace: a second engine pair under a tail fan.
  horn([0.1, -0.5, 0.02], 142, [0.72, 0.28, 30], "bone", { ...L5, flat: 0.36 }),
  part(ORB, [0.4, -0.5, 0.02], [0.18, 0.5, 0.2], "sinew", L5),
  part(ORB, [0.4, -0.76, 0.02], [0.14, 0.25, 0.14], "acid", L5),
];

/** heavy "Leviathan": overlapping domes, tusks, and a gun slung on each flank. */
const HEAVY: PartDef[] = [
  part(ORB, [0, -0.7, -0.04], [0.62, 0.8, 0.42], "carapace"),
  part(ORB, [0, -0.34, 0], [0.94, 0.8, 0.5], "bone"),
  part(ORB, [0, 0.06, 0.04], [1.16, 0.84, 0.54], "carapace"),
  part(ORB, [0, 0.46, 0.06], [1.06, 0.8, 0.54], "bone"),
  // The jaw hangs open under the brow.
  part(ORB, [0, 0.8, -0.02], [0.68, 0.38, 0.34], "maw"),
  horn([0.38, 0.56, 0], 14, [0.86, 0.32, -74], "fang", PAIR),
  horn([0.16, 0.76, 0.1], 10, [0.28, 0.13, -40], "fang", PAIR),
  ...eye([0, 0.5, 0.26], [0.3, 0.35, 0.2]),
  // Flank guns on stub wings, their barrels level with the brow.
  horn([0.2, 0.16, -0.02], 92, [0.95, 0.62, 30], "sinew", {
    ...PAIR,
    flat: 0.4,
  }),
  part(ORB, [0.72, 0.02, 0], [0.38, 1.1, 0.42], "carapace", PAIR),
  part(ORB, [0.72, -0.04, 0.12], [0.26, 0.76, 0.26], "bone", PAIR),
  part(HEX(0.8), [0.72, 0.6, 0], [0.19, 0.42, 0.19], "sinew", PAIR),
  horn([0.3, -0.44, -0.02], 128, [0.72, 0.4, 44], "bone", {
    ...PAIR,
    flat: 0.42,
  }),
  part(ORB, [0, -1.1, -0.02], [0.31, 0.38, 0.28], "acid"),
  part(ORB, [0.24, -0.96, 0], [0.18, 0.38, 0.18], "acid", PAIR),
  // Veteran: a row of back spines.
  ...[0.3, 0, -0.3].map((y) =>
    horn([0.2, y, 0.2], 150, [0.36, 0.16, -20], "fang", { ...L3, lift: 0.16 }),
  ),
  // Ace: shoulder horns, and the guns gain engines of their own.
  horn([0.78, 0.26, 0.04], 38, [0.6, 0.24, -50], "fang", L5),
  part(ORB, [0.72, -0.56, 0], [0.21, 0.34, 0.21], "acid", L5),
];

/** interceptor "Stinger": a mantis. Lance first, scythes reaching past it. */
const INTERCEPTOR: PartDef[] = [
  part(ORB, [0, 0.22, 0], [0.36, 0.72, 0.34], "carapace"),
  horn([0, 0.3, 0.02], 0, [1.02, 0.34, 0], "bone", { tip: "fang" }),
  ...eye([0, 0.36, 0.14], [0.2, 0.28, 0.17]),
  // Wasp waist, then a banded abdomen.
  part(ORB, [0, -0.18, 0], [0.18, 0.4, 0.2], "sinew"),
  part(ORB, [0, -0.86, -0.02], [0.24, 0.62, 0.24], "carapace"),
  part(ORB, [0, -0.64, 0], [0.33, 0.5, 0.3], "bone"),
  part(ORB, [0, -0.42, 0.02], [0.4, 0.42, 0.35], "carapace"),
  // The scythes: out from the shoulder, then hooked forward.
  horn([0.1, 0.12, 0], 118, [1.62, 0.36, -150], "bone", {
    ...PAIR,
    flat: 0.42,
    tip: "fang",
  }),
  horn([0.08, 0.28, 0.02], 96, [0.6, 0.24, -70], "carapace", {
    ...PAIR,
    flat: 0.5,
  }),
  horn([0.1, -0.46, 0], 136, [0.6, 0.24, 36], "bone", {
    ...PAIR,
    flat: 0.42,
  }),
  part(ORB, [0.15, -0.74, 0], [0.15, 0.44, 0.17], "sinew", PAIR),
  part(ORB, [0.15, -0.98, 0], [0.14, 0.25, 0.14], "acid", PAIR),
  // Veteran: barbs along the scythes.
  horn([0.42, -0.02, 0], 152, [0.42, 0.2, 40], "fang", L3),
  horn([0.76, -0.02, 0], 122, [0.38, 0.17, 40], "fang", L3),
  // Ace: a sting over the third engine, and a second pair of blades.
  horn([0.12, 0.0, -0.04], 132, [1.0, 0.26, -84], "carapace", {
    ...L5,
    flat: 0.42,
    tip: "fang",
  }),
  part(ORB, [0, -0.86, 0.13], [0.15, 0.5, 0.18], "sinew", { minLevel: 5 }),
  part(ORB, [0, -1.13, 0.13], [0.15, 0.27, 0.15], "acid", { minLevel: 5 }),
];

export const RECIPES = {
  scout: SCOUT,
  fighter: FIGHTER,
  heavy: HEAVY,
  interceptor: INTERCEPTOR,
} as const;

/** One engine anchor: nozzle exit in ship-local units + plume width. */
export interface EngineAnchor {
  pos: V3;
  w: number;
  /** Minimum ship rank (1..5) at which this thruster fires. Omit = always (L1+). */
  minLevel?: number;
  /** Maximum ship rank (1..5) at which this thruster fires. Omit = no ceiling. */
  maxLevel?: number;
}

// Nozzle exits per class, matching each recipe's acid nozzle parts (mirrored
// pairs listed explicitly so the plume pass needs no mirror logic).
export const ENGINES: Record<keyof typeof RECIPES, readonly EngineAnchor[]> = {
  scout: [
    { pos: [0.31, -0.18, 0.05], w: 0.13 },
    { pos: [-0.31, -0.18, 0.05], w: 0.13 },
    { pos: [0, -0.98, 0.1], w: 0.11, minLevel: 5 },
  ],
  fighter: [
    { pos: [0.17, -1.11, 0], w: 0.14 },
    { pos: [-0.17, -1.11, 0], w: 0.14 },
    { pos: [0.4, -0.8, 0.02], w: 0.11, minLevel: 5 },
    { pos: [-0.4, -0.8, 0.02], w: 0.11, minLevel: 5 },
  ],
  heavy: [
    { pos: [0, -1.19, -0.02], w: 0.24 },
    { pos: [0.24, -1.05, 0], w: 0.14 },
    { pos: [-0.24, -1.05, 0], w: 0.14 },
    { pos: [0.72, -0.64, 0], w: 0.15, minLevel: 5 },
    { pos: [-0.72, -0.64, 0], w: 0.15, minLevel: 5 },
  ],
  interceptor: [
    { pos: [0.15, -1.03, 0], w: 0.11 },
    { pos: [-0.15, -1.03, 0], w: 0.11 },
    { pos: [0, -1.19, 0.13], w: 0.12, minLevel: 5 },
  ],
};

export type ShipClass = keyof typeof RECIPES;
export const SHIP_CLASSES = Object.keys(RECIPES) as readonly ShipClass[];

/**
 * The number each class goes by in the shaders, which give it a drive and a
 * hide of its own. plume.wgsl: rings that pulse from the gills, a burner, a
 * furnace, a needle of charge. ship.wgsl (HIDE): wet eel skin, dry bone, a
 * barnacled shell, beetle glass.
 */
export const CLASS_SLOT: Record<ShipClass, number> = {
  scout: 0,
  fighter: 1,
  heavy: 2,
  interceptor: 3,
};

/** Visual evolution tiers: 0 = L1–L2 (Stock), 1 = L3–L4 (Veteran), 2 = L5 (Ace). */
export const HULL_TIERS = [0, 1, 2] as const;
export type HullTier = (typeof HULL_TIERS)[number];

/** Representative ship rank for each visual tier (1, 3, 5). */
export const TIER_LEVELS: Record<HullTier, number> = {
  0: 1,
  1: 3,
  2: 5,
};

/** Map a ship rank (1..5) to its visual hull tier index (0..2). */
export const hullTierForLevel = (level: number): HullTier =>
  level >= 5 ? 2 : level >= 3 ? 1 : 0;

/** Whether a part or engine anchor is active at the given ship level. */
export const activeAtLevel = (
  item: { minLevel?: number; maxLevel?: number },
  level: number,
): boolean =>
  (item.minLevel ?? 1) <= level && level <= (item.maxLevel ?? Infinity);

export const partsForLevel = (
  parts: readonly PartDef[],
  level: number,
): PartDef[] => parts.filter((p) => activeAtLevel(p, level));

export const enginesForLevel = (
  engines: readonly EngineAnchor[],
  level: number,
): EngineAnchor[] => engines.filter((e) => activeAtLevel(e, level));

export const recipeForLevel = (cls: ShipClass, level: number): PartDef[] =>
  partsForLevel(RECIPES[cls], level);

export const classEnginesForLevel = (
  cls: ShipClass,
  level: number,
): EngineAnchor[] => enginesForLevel(ENGINES[cls], level);

/** Spine articulation — cosmetic vertex-shader deformation, render-only.
 * The hull swims: a travelling lateral wave runs nose→tail (enveloped to
 * zero at the stiff head) and the spine leans into turns. Evaluated in
 * ship.wgsl per vertex and mirrored in hull/articulation.ts for the
 * CPU-side plume anchors. */
export interface ArticulationDef {
  /** Lateral wave amplitude in ship-local units (0 = rigid hull). */
  amp: number;
  /** Spatial frequency of the wave along the spine. */
  freq: number;
  /** Temporal wave rate multiplier. */
  speed: number;
  /** Spine y above which the hull is rigid (nose is +Y). */
  headStiff: number;
  /** 0 = smooth flex; > 0 = rigid hinged segments of this length. */
  segLen: number;
  /** Constant turn about the viewing axis, radians per second. */
  spin?: number;
  /** Share of its heading and bank that the body is drawn with. Unset, all. */
  turn?: number;
}

// Stock articulation per class. Serpent-shaped hulls (scout "Lamprey",
// interceptor "Stinger") swim visibly; fighter ripples; heavy barely flexes.
// Tune live in /drydock, then export back here (clipboard round-trip).
export const ARTICULATION: Record<ShipClass, ArticulationDef> = {
  scout: { amp: 0.05, freq: 2.6, speed: 1, headStiff: 0.4, segLen: 0 },
  fighter: { amp: 0.03, freq: 3, speed: 0.8, headStiff: 0.3, segLen: 0 },
  heavy: { amp: 0.015, freq: 2, speed: 0.4, headStiff: 0.2, segLen: 0 },
  interceptor: { amp: 0.035, freq: 2.9, speed: 1.3, headStiff: 0, segLen: 0 },
};
