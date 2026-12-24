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
    };

// --- palette ------------------------------------------------------------------
// Bone carapace over void-purple sinew, acid-green emissives (values > 1 mark
// emissive surfaces), iridescent magenta eye. Team tint multiplies on top in
// the shader (same k=0.55 near-white multiply as sprite hulls used).

export const PALETTE = {
  bone: [0.78, 0.74, 0.64],
  carapace: [0.45, 0.38, 0.55], // void purple
  sinew: [0.28, 0.2, 0.34],
  fang: [0.88, 0.85, 0.72],
  acid: [1.4, 2.4, 0.5], // emissive portal green
  eye: [2.2, 0.5, 2.0], // emissive magenta iris
  maw: [0.1, 0.06, 0.12],
  // Horror tissue (hull/horrors.ts). ship.wgsl reads flesh by its red bias.
  flesh: [0.56, 0.2, 0.34],
  ichor: [2.5, 0.95, 0.25], // emissive ember, never the player's acid green
} as const satisfies Record<string, V3>;
export type PaletteKey = keyof typeof PALETTE;
export const PALETTE_KEYS = Object.keys(PALETTE) as readonly PaletteKey[];

/** One hull part: prim + placement + palette colour. Plain serializable data. */
/**
 * How a part moves on its own, relative to the body. Baked into every vertex
 * and played back by ship.wgsl `vsRigged`.
 */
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
  /** limb: radians the tip runs behind the root. eye: 0 round, 1 slit, 2 bar. */
  lag?: number;
  /** Extra phase for the mirrored copy; unset keeps a pair in step. */
  stagger?: number;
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
const HEX = (taper: number): PrimDef => ({ kind: "hex", taper });
const ORB: PrimDef = { kind: "orb" };

// Hull design language (see .agents/skills/hull-design): masses overlap
// deeply along the spine so silhouettes stay continuous — nothing floats.
// Wings root INSIDE the fuselage and sweep back; engines embed in the tail
// mass with only the acid lip protruding. Big → medium → small rhythm:
// one dominant mass, secondary pods/wings, then greebles.

/** scout — "Lamprey": Naboo N-1 style — sleek crescent wings, twin needle nacelles, long central tail spire. */
const SCOUT: PartDef[] = [
  // Sleek teardrop forward fuselage
  {
    prim: SLAB(0.28, 0.45, 0.14),
    scale: [0.34, 0.92, 0.24],
    pos: [0, 0.42, 0],
    color: "bone",
  },
  // Rounded nose cap
  {
    prim: SLAB(0.18, 0.3, 0.12),
    scale: [0.24, 0.34, 0.18],
    pos: [0, 0.94, -0.01],
    color: "carapace",
  },
  // Long signature N-1 needle tail spire
  {
    prim: SLAB(0.06, 0.12, 0.06),
    scale: [0.16, 1.15, 0.14],
    rot: [deg(180), 0, 0],
    pos: [0, -0.58, 0],
    color: "carapace",
    seg: 4,
  },
  // Centred cockpit eye orb + sleek canopy fairing
  {
    prim: ORB,
    scale: [0.17, 0.22, 0.16],
    pos: [0, 0.42, 0.12],
    color: "eye",
  },
  {
    prim: SLAB(0.35, 0.4, 0.08),
    scale: [0.22, 0.26, 0.1],
    rot: [deg(-10), 0, 0],
    pos: [0, 0.2, 0.12],
    color: "sinew",
  },
  // Swept crescent inner wing roots
  {
    prim: SLAB(0.26, 0.42, 0.08),
    scale: [1.08, 0.3, 0.09],
    rot: [0, deg(8), deg(14)],
    pos: [0.34, 0.24, 0],
    color: "bone",
    mirror: true,
  },
  // Outer curved wingtips sweeping slightly back from the nacelles
  {
    prim: SLAB(0.12, 0.38, 0.06),
    scale: [0.56, 0.22, 0.08],
    rot: [0, deg(10), deg(-26)],
    pos: [0.76, 0.18, 0],
    color: "carapace",
    mirror: true,
  },
  // Twin N-1 forward-mounted wing nacelles
  {
    prim: HEX(0.68),
    scale: [0.2, 0.78, 0.2],
    pos: [0.54, 0.18, 0],
    color: "carapace",
    mirror: true,
  },
  // Long needle-tapered tail spikes trailing behind each nacelle
  {
    prim: SLAB(0.05, 0.05),
    scale: [0.1, 0.64, 0.1],
    rot: [deg(180), 0, 0],
    pos: [0.54, -0.46, 0],
    color: "fang",
    mirror: true,
  },
  // Twin glowing acid exhaust rings at the nacelle exits
  {
    prim: HEX(0.88),
    scale: [0.12, 0.14, 0.12],
    pos: [0.54, -0.22, 0],
    color: "acid",
    mirror: true,
  },
  // --- L3+ Veteran evolution: recon mandibles, dorsal fin, wingtip winglets ---
  {
    prim: SLAB(0.06, 0.12),
    scale: [0.08, 0.54, 0.08],
    rot: [0, 0, deg(-8)],
    pos: [0.14, 0.96, 0.02],
    color: "fang",
    mirror: true,
    minLevel: 3,
  },
  {
    prim: SLAB(0.18, 0.32, 0.06),
    scale: [0.08, 0.58, 0.22],
    rot: [deg(-10), 0, 0],
    pos: [0, -0.14, 0.14],
    color: "carapace",
    minLevel: 3,
  },
  {
    prim: SLAB(0.1, 0.25, 0.06),
    scale: [0.14, 0.52, 0.1],
    rot: [deg(180), deg(12), deg(18)],
    pos: [0.98, 0.02, 0.04],
    color: "bone",
    mirror: true,
    minLevel: 3,
  },
  // --- L5 Ace evolution: forked crescent blades, acid sensor pods, aux thruster ---
  {
    prim: SLAB(0.06, 0.18, 0.05),
    scale: [0.48, 0.18, 0.07],
    rot: [0, deg(-14), deg(-34)],
    pos: [1.14, -0.02, 0.04],
    color: "fang",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: HEX(0.65),
    scale: [0.09, 0.2, 0.09],
    pos: [0.34, 0.36, 0.07],
    color: "acid",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: HEX(0.76),
    scale: [0.14, 0.34, 0.14],
    pos: [0, -0.74, 0.11],
    color: "sinew",
    minLevel: 5,
  },
  {
    prim: HEX(0.9),
    scale: [0.09, 0.12, 0.09],
    pos: [0, -0.92, 0.11],
    color: "acid",
    minLevel: 5,
  },
];

/** fighter — "Ossuary": aggressive X-wing S-foil gunboat, quad wingtip cannons. */
const FIGHTER: PartDef[] = [
  // Slim tapered fuselage
  {
    prim: SLAB(0.28, 0.48, 0.12),
    scale: [0.38, 1.56, 0.28],
    pos: [0, 0.08, 0],
    color: "carapace",
  },
  // Long sharp nose cone
  {
    prim: SLAB(0.12, 0.26, 0.08),
    scale: [0.26, 0.72, 0.2],
    pos: [0, 0.88, 0],
    color: "bone",
  },
  // Rear engine block
  {
    prim: SLAB(0.66, 0.72, 0.12),
    scale: [0.5, 0.62, 0.3],
    pos: [0, -0.62, 0],
    color: "carapace",
  },
  // Upper X-wing S-foils (Ry(-20°) tilts the +X tip upward in +Z)
  {
    prim: SLAB(0.18, 0.45, 0.08),
    scale: [1.38, 0.34, 0.09],
    rot: [0, deg(-20), deg(-10)],
    pos: [0.48, -0.22, 0.08],
    color: "bone",
    mirror: true,
  },
  // Lower X-wing S-foils (Ry(+20°) tilts the +X tip downward in -Z)
  {
    prim: SLAB(0.18, 0.45, 0.08),
    scale: [1.38, 0.34, 0.09],
    rot: [0, deg(20), deg(-10)],
    pos: [0.48, -0.22, -0.08],
    color: "carapace",
    mirror: true,
  },
  // Armoured X-wing intake fairings at the roots
  {
    prim: HEX(0.78),
    scale: [0.16, 0.44, 0.16],
    pos: [0.28, -0.34, 0.1],
    color: "sinew",
    mirror: true,
  },
  {
    prim: HEX(0.78),
    scale: [0.16, 0.44, 0.16],
    pos: [0.28, -0.34, -0.1],
    color: "sinew",
    mirror: true,
  },
  // Quad wingtip laser-fang cannons seated directly on the 4 S-foil tips
  {
    prim: SLAB(0.05, 0.05),
    scale: [0.06, 0.74, 0.06],
    pos: [1.08, -0.06, 0.3],
    color: "fang",
    mirror: true,
  },
  {
    prim: SLAB(0.05, 0.05),
    scale: [0.06, 0.74, 0.06],
    pos: [1.08, -0.06, -0.3],
    color: "fang",
    mirror: true,
  },
  // Angled ossuary ribs crowning the dorsal spine
  {
    prim: SLAB(0.6, 0.45, 0.08),
    scale: [0.32, 0.14, 0.13],
    rot: [deg(10), 0, 0],
    pos: [0, 0.28, 0.16],
    color: "bone",
  },
  {
    prim: SLAB(0.66, 0.45, 0.08),
    scale: [0.4, 0.14, 0.13],
    rot: [deg(8), 0, 0],
    pos: [0, 0.0, 0.18],
    color: "bone",
  },
  {
    prim: SLAB(0.66, 0.45, 0.08),
    scale: [0.4, 0.13, 0.12],
    rot: [deg(6), 0, 0],
    pos: [0, -0.28, 0.18],
    color: "bone",
  },
  // Centred cyclopean eye under an angry brow crest
  {
    prim: ORB,
    scale: [0.17, 0.17, 0.17],
    pos: [0, 0.56, 0.14],
    color: "eye",
  },
  {
    prim: SLAB(0.4, 0.4, 0.08),
    scale: [0.26, 0.16, 0.11],
    rot: [deg(-16), 0, 0],
    pos: [0, 0.68, 0.14],
    color: "carapace",
  },
  // Rear thruster housings + acid nozzles
  {
    prim: HEX(0.75),
    scale: [0.16, 0.46, 0.16],
    pos: [0.2, -0.95, 0],
    color: "sinew",
    mirror: true,
  },
  {
    prim: HEX(0.9),
    scale: [0.1, 0.13, 0.1],
    pos: [0.2, -1.18, 0],
    color: "acid",
    mirror: true,
  },
  // --- L3+ Veteran evolution: arc conduits, chin fangs, armoured spine crest ---
  {
    prim: HEX(0.7),
    scale: [0.11, 0.28, 0.11],
    pos: [0.34, 0.06, 0.11],
    color: "acid",
    mirror: true,
    minLevel: 3,
  },
  {
    prim: SLAB(0.06, 0.06),
    scale: [0.07, 0.52, 0.07],
    pos: [0.16, 0.72, -0.05],
    color: "fang",
    mirror: true,
    minLevel: 3,
  },
  {
    prim: SLAB(0.28, 0.35, 0.06),
    scale: [0.14, 0.78, 0.14],
    rot: [deg(6), 0, 0],
    pos: [0, -0.02, 0.23],
    color: "carapace",
    minLevel: 3,
  },
  // --- L5 Ace evolution: 3rd central cannon, S-foil winglets, twin aux nozzles ---
  {
    prim: SLAB(0.05, 0.05),
    scale: [0.08, 0.56, 0.08],
    pos: [0, 1.04, 0.08],
    color: "fang",
    minLevel: 5,
  },
  {
    prim: SLAB(0.14, 0.32, 0.06),
    scale: [0.12, 0.54, 0.22],
    rot: [deg(-12), deg(-16), deg(-8)],
    pos: [1.14, -0.34, 0.3],
    color: "bone",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: HEX(0.75),
    scale: [0.13, 0.38, 0.13],
    pos: [0.42, -0.82, 0],
    color: "sinew",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: HEX(0.9),
    scale: [0.08, 0.11, 0.08],
    pos: [0.42, -1.02, 0],
    color: "acid",
    mirror: true,
    minLevel: 5,
  },
];

/** heavy — "Leviathan": armoured twin-tank fuel barge — giant flanking silos, central core, twin-pod tail boom. */
const HEAVY: PartDef[] = [
  // Compact armoured central command hull nestled between the two giant fuel tanks
  {
    prim: SLAB(0.82, 0.78, 0.14),
    scale: [0.48, 0.94, 0.3],
    pos: [0, 0.24, 0],
    color: "carapace",
  },
  // Dorsal armoured command deck plate
  {
    prim: SLAB(0.76, 0.65, 0.1),
    scale: [0.36, 0.78, 0.14],
    pos: [0, 0.28, 0.18],
    color: "bone",
    seg: 3,
  },
  // Recessed dark forward brow intake
  {
    prim: SLAB(0.7, 0.5, 0.06),
    scale: [0.28, 0.16, 0.14],
    pos: [0, 0.74, -0.02],
    color: "maw",
  },
  // Centred bridge eye orb on the command deck
  {
    prim: ORB,
    scale: [0.2, 0.2, 0.2],
    pos: [0, 0.44, 0.24],
    color: "eye",
  },
  // Heavy structural saddle clamping the two giant tanks to the core
  {
    prim: SLAB(0.85, 0.7, 0.08),
    scale: [1.18, 0.22, 0.18],
    pos: [0, 0.34, -0.02],
    color: "sinew",
  },
  // TWO MASSIVE FLANKING FUEL TANKS (front & rear tapered drum halves + central collar)
  {
    prim: HEX(0.72),
    scale: [0.56, 0.66, 0.52],
    pos: [0.62, 0.58, 0],
    color: "bone",
    mirror: true,
  },
  {
    prim: HEX(0.72),
    scale: [0.56, 0.66, 0.52],
    rot: [deg(180), 0, 0],
    pos: [0.62, -0.04, 0],
    color: "bone",
    mirror: true,
  },
  // Dark clamping collar ring wrapping each fuel tank's waist
  {
    prim: HEX(1),
    scale: [0.6, 0.11, 0.56],
    pos: [0.62, 0.27, 0],
    color: "sinew",
    mirror: true,
  },
  // Recessed dark rear bulkhead cap on each tank
  {
    prim: HEX(0.85),
    scale: [0.32, 0.08, 0.3],
    pos: [0.62, -0.37, 0],
    color: "maw",
    mirror: true,
  },
  // Long central aft tail boom (forming the Y-silhouette behind the twin tanks)
  {
    prim: SLAB(0.75, 0.72, 0.1),
    scale: [0.3, 0.96, 0.24],
    pos: [0, -0.56, -0.02],
    color: "sinew",
    seg: 3,
  },
  // Twin dorsal fuel/mine canisters mounted atop the tail boom
  {
    prim: HEX(0.62),
    scale: [0.16, 0.68, 0.16],
    pos: [0.14, -0.58, 0.14],
    color: "carapace",
    mirror: true,
  },
  // Twin glowing acid auxiliary nozzles at the canister tails
  {
    prim: HEX(0.9),
    scale: [0.1, 0.12, 0.1],
    pos: [0.14, -0.94, 0.14],
    color: "acid",
    mirror: true,
  },
  // Single massive central thruster bell at the tail boom tip
  {
    prim: HEX(0.78),
    scale: [0.24, 0.28, 0.24],
    pos: [0, -1.04, -0.02],
    color: "carapace",
  },
  {
    prim: HEX(0.92),
    scale: [0.18, 0.16, 0.18],
    pos: [0, -1.2, -0.02],
    color: "acid",
  },
  // --- L3+ Veteran evolution: ram brow, outer mine sacs, silo pauldrons ---
  {
    prim: SLAB(0.62, 0.48, 0.1),
    scale: [0.82, 0.26, 0.22],
    rot: [deg(8), 0, 0],
    pos: [0, 0.86, 0.02],
    color: "bone",
    minLevel: 3,
  },
  {
    prim: HEX(0.72),
    scale: [0.2, 0.36, 0.2],
    pos: [0.96, 0.24, 0.04],
    color: "acid",
    mirror: true,
    minLevel: 3,
  },
  {
    prim: SLAB(0.55, 0.5, 0.1),
    scale: [0.32, 0.76, 0.16],
    rot: [0, deg(18), 0],
    pos: [0.76, 0.28, 0.26],
    color: "carapace",
    mirror: true,
    minLevel: 3,
  },
  // --- L5 Ace evolution: siege tusks, citadel crown, twin outer silo boosters ---
  {
    prim: SLAB(0.08, 0.12, 0.06),
    scale: [0.18, 0.66, 0.18],
    rot: [0, 0, deg(10)],
    pos: [0.46, 0.96, 0.02],
    color: "fang",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: SLAB(0.42, 0.38, 0.08),
    scale: [0.22, 0.62, 0.22],
    rot: [deg(-8), 0, 0],
    pos: [0, -0.04, 0.28],
    color: "bone",
    minLevel: 5,
  },
  {
    prim: HEX(0.76),
    scale: [0.2, 0.34, 0.2],
    pos: [0.62, -0.52, 0],
    color: "sinew",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: HEX(0.9),
    scale: [0.14, 0.14, 0.14],
    pos: [0.62, -0.7, 0],
    color: "acid",
    mirror: true,
    minLevel: 5,
  },
];

/** interceptor — "Stinger": H-wing twin-boom hunter, razor nose, missile pods. */
const INTERCEPTOR: PartDef[] = [
  // Compact central core fuselage
  {
    prim: SLAB(0.32, 0.52, 0.12),
    scale: [0.3, 0.96, 0.26],
    pos: [0, -0.06, 0],
    color: "carapace",
  },
  // Razor proboscis stinger nose
  {
    prim: SLAB(0.04, 0.04),
    scale: [0.12, 0.58, 0.1],
    pos: [0, 0.68, 0],
    color: "fang",
  },
  // Horizontal H-wing cross-spar linking the fuselage to the twin outer booms
  {
    prim: SLAB(0.75, 0.55, 0.08),
    scale: [1.38, 0.22, 0.11],
    pos: [0, -0.14, 0],
    color: "bone",
  },
  {
    prim: SLAB(0.6, 0.5, 0.06),
    scale: [1.1, 0.14, 0.16],
    pos: [0, -0.14, 0],
    color: "sinew",
  },
  // Twin H-wing outer booms (forward half — tapered to sharp predator blades)
  {
    prim: SLAB(0.12, 0.28, 0.08),
    scale: [0.2, 1.12, 0.34],
    rot: [0, deg(8), 0],
    pos: [0.7, 0.34, 0],
    color: "bone",
    mirror: true,
  },
  // Twin H-wing outer booms (aft half — swept back into vertical stabilizer fins)
  {
    prim: SLAB(0.18, 0.32, 0.08),
    scale: [0.2, 0.92, 0.34],
    rot: [deg(180), deg(8), 0],
    pos: [0.7, -0.58, 0],
    color: "carapace",
    mirror: true,
  },
  // Forward fang tips extending the H-wing booms
  {
    prim: SLAB(0.04, 0.04),
    scale: [0.07, 0.44, 0.07],
    pos: [0.7, 0.96, 0],
    color: "fang",
    mirror: true,
  },
  // Dorsal ridge on the central core
  {
    prim: SLAB(0.16, 0.35, 0.06),
    scale: [0.08, 0.62, 0.24],
    pos: [0, -0.42, 0.16],
    color: "carapace",
  },
  // Symmetric glowing acid missile pods slung on the H-spar
  {
    prim: HEX(0.68),
    scale: [0.11, 0.24, 0.11],
    pos: [0.38, -0.14, 0.1],
    color: "acid",
    mirror: true,
  },
  // Centred cyclopean eye under a sharp visor crest
  {
    prim: ORB,
    scale: [0.18, 0.18, 0.18],
    pos: [0, 0.24, 0.14],
    color: "eye",
  },
  {
    prim: SLAB(0.38, 0.38, 0.06),
    scale: [0.22, 0.16, 0.1],
    rot: [deg(-14), 0, 0],
    pos: [0, 0.36, 0.14],
    color: "carapace",
  },
  // Rear twin engine stalks + acid nozzles
  {
    prim: HEX(0.72),
    scale: [0.12, 0.48, 0.12],
    pos: [0.13, -0.94, -0.02],
    color: "sinew",
    mirror: true,
  },
  {
    prim: HEX(0.9),
    scale: [0.08, 0.11, 0.08],
    pos: [0.13, -1.2, -0.02],
    color: "acid",
    mirror: true,
  },
  // --- L3+ Veteran evolution: quad missile pods, boom fins, cheek fangs ---
  {
    prim: HEX(0.68),
    scale: [0.12, 0.3, 0.12],
    pos: [0.46, -0.02, -0.1],
    color: "acid",
    mirror: true,
    minLevel: 3,
  },
  {
    prim: SLAB(0.14, 0.28, 0.06),
    scale: [0.09, 0.64, 0.26],
    rot: [deg(-14), deg(12), 0],
    pos: [0.76, -0.34, 0.2],
    color: "carapace",
    mirror: true,
    minLevel: 3,
  },
  {
    prim: SLAB(0.05, 0.05),
    scale: [0.07, 0.44, 0.07],
    rot: [0, 0, deg(-6)],
    pos: [0.14, 0.58, 0.02],
    color: "fang",
    mirror: true,
    minLevel: 3,
  },
  // --- L5 Ace evolution: outer scythe blades, boom injectors, central booster ---
  {
    prim: SLAB(0.1, 0.22, 0.06),
    scale: [0.34, 0.86, 0.1],
    rot: [0, deg(-16), deg(-14)],
    pos: [0.92, 0.14, 0.02],
    color: "bone",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: HEX(0.7),
    scale: [0.09, 0.18, 0.09],
    pos: [0.7, 0.72, 0.12],
    color: "acid",
    mirror: true,
    minLevel: 5,
  },
  {
    prim: HEX(0.74),
    scale: [0.14, 0.36, 0.14],
    pos: [0, -0.82, 0.14],
    color: "sinew",
    minLevel: 5,
  },
  {
    prim: HEX(0.9),
    scale: [0.1, 0.12, 0.1],
    pos: [0, -1.02, 0.14],
    color: "acid",
    minLevel: 5,
  },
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
    { pos: [0.54, -0.28, 0], w: 0.13 },
    { pos: [-0.54, -0.28, 0], w: 0.13 },
    { pos: [0, -0.98, 0.11], w: 0.11, minLevel: 5 },
  ],
  fighter: [
    { pos: [0.2, -1.24, 0], w: 0.14 },
    { pos: [-0.2, -1.24, 0], w: 0.14 },
    { pos: [0.42, -1.08, 0], w: 0.11, minLevel: 5 },
    { pos: [-0.42, -1.08, 0], w: 0.11, minLevel: 5 },
  ],
  heavy: [
    { pos: [0, -1.26, -0.02], w: 0.24 },
    { pos: [0.14, -1.0, 0.14], w: 0.12 },
    { pos: [-0.14, -1.0, 0.14], w: 0.12 },
    { pos: [0.62, -0.76, 0], w: 0.15, minLevel: 5 },
    { pos: [-0.62, -0.76, 0], w: 0.15, minLevel: 5 },
  ],
  interceptor: [
    { pos: [0.13, -1.25, -0.02], w: 0.12 },
    { pos: [-0.13, -1.25, -0.02], w: 0.12 },
    { pos: [0, -1.08, 0.14], w: 0.13, minLevel: 5 },
  ],
};

export type ShipClass = keyof typeof RECIPES;
export const SHIP_CLASSES = Object.keys(RECIPES) as readonly ShipClass[];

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
