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
  | { kind: "orb" };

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
} as const satisfies Record<string, V3>;
export type PaletteKey = keyof typeof PALETTE;
export const PALETTE_KEYS = Object.keys(PALETTE) as readonly PaletteKey[];

/** One hull part: prim + placement + palette colour. Plain serializable data. */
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
  /** Bake as a chain of this many overlapping carapace plates along the
   * part's local Y (centipede segmentation, hull/bake.ts expandSeg). Long
   * prims only have vertices at their ends, so the spine wave (ship.wgsl)
   * would shear them; short plates tilt near-rigidly instead. 0/1 = solid. */
  seg?: number;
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

/** scout — "Lamprey": jawless eel-dart, ventral sucker maw, dorsal eye. */
const SCOUT: PartDef[] = [
  {
    prim: SLAB(0.18, 0.42, 0.1),
    scale: [0.36, 1.68, 0.26],
    rot: [deg(-2), 0, 0],
    pos: [0, 0.14, 0],
    color: "bone",
    seg: 6,
  },
  {
    prim: SLAB(0.55, 0.68, 0.12),
    scale: [0.46, 1.0, 0.3],
    pos: [0, -0.5, 0.02],
    color: "carapace",
    seg: 3,
  },
  {
    prim: SLAB(0.16, 0.32, 0.08),
    scale: [0.24, 1.12, 0.16],
    pos: [0, -0.1, 0.15],
    color: "bone",
    seg: 5,
  },
  {
    prim: SLAB(0.45, 0.4, 0.06),
    scale: [0.2, 0.42, 0.14],
    pos: [0, 0.72, -0.07],
    color: "maw",
  },
  {
    prim: SLAB(0.05, 0.05),
    scale: [0.05, 0.24, 0.05],
    rot: [deg(-72), 0, deg(-8)],
    pos: [0.08, 0.88, -0.08],
    color: "fang",
    mirror: true,
  },
  // Centred cyclopean eye orb, socketed into the dorsal brow
  {
    prim: ORB,
    scale: [0.16, 0.16, 0.16],
    pos: [0, 0.44, 0.11],
    color: "eye",
  },
  // Arrowhead delta-dart fins (wider sweep than interceptor's needle)
  {
    prim: SLAB(0.14, 0.45, 0.08),
    scale: [1.22, 0.3, 0.1],
    rot: [0, deg(10), deg(-38)],
    pos: [0.28, -0.22, 0.01],
    color: "carapace",
    mirror: true,
  },
  {
    prim: SLAB(0.1, 0.42, 0.06),
    scale: [0.92, 0.22, 0.08],
    rot: [0, deg(14), deg(-46)],
    pos: [0.3, -0.56, 0.05],
    color: "bone",
    mirror: true,
  },
  // Symmetric swept dorsal barbs
  {
    prim: SLAB(0.08, 0.08),
    scale: [0.05, 0.44, 0.06],
    rot: [deg(-28), 0, deg(-8)],
    pos: [0.08, -0.36, 0.21],
    color: "fang",
    mirror: true,
  },
  {
    prim: HEX(0.7),
    scale: [0.18, 0.48, 0.18],
    pos: [0, -0.94, 0],
    color: "sinew",
  },
  {
    prim: HEX(0.9),
    scale: [0.12, 0.14, 0.12],
    pos: [0, -1.16, 0],
    color: "acid",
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
];

/** heavy — "Leviathan": Battlestar-inspired dreadnought — armoured prow, ribbed neck, twin flight pods, 4-nacelle thruster cluster. */
const HEAVY: PartDef[] = [
  // Bulky chamfered alligator prow ("head")
  {
    prim: SLAB(0.62, 0.65, 0.18),
    scale: [0.68, 0.54, 0.36],
    pos: [0, 0.78, 0.02],
    color: "carapace",
  },
  // Armoured dorsal prow cap
  {
    prim: SLAB(0.58, 0.55, 0.12),
    scale: [0.5, 0.44, 0.14],
    pos: [0, 0.78, 0.2],
    color: "bone",
  },
  // Recessed dark prow intake / maw
  {
    prim: SLAB(0.6, 0.45, 0.06),
    scale: [0.42, 0.22, 0.18],
    pos: [0, 1.0, -0.02],
    color: "maw",
  },
  // Ribbed armoured neck / spine connecting prow to engine cluster
  {
    prim: SLAB(0.75, 0.7, 0.1),
    scale: [0.42, 0.92, 0.28],
    pos: [0, 0.16, 0],
    color: "sinew",
  },
  {
    prim: SLAB(0.78, 0.62, 0.1),
    scale: [0.5, 0.78, 0.16],
    pos: [0, 0.18, 0.16],
    color: "bone",
    seg: 4,
  },
  // Centred cyclopean bridge eye nestled at the prow-neck junction
  {
    prim: ORB,
    scale: [0.22, 0.2, 0.2],
    pos: [0, 0.58, 0.24],
    color: "eye",
  },
  // Twin structural pylons suspending the side flight pods
  {
    prim: SLAB(0.85, 0.7, 0.06),
    scale: [0.95, 0.14, 0.12],
    pos: [0, 0.28, -0.02],
    color: "sinew",
  },
  {
    prim: SLAB(0.85, 0.7, 0.06),
    scale: [0.95, 0.14, 0.12],
    pos: [0, -0.04, -0.02],
    color: "sinew",
  },
  // Massive side flight pods (beveled capital decks flanking the neck)
  {
    prim: SLAB(0.72, 0.68, 0.16),
    scale: [0.34, 1.04, 0.26],
    pos: [0.64, 0.14, -0.02],
    color: "bone",
    mirror: true,
  },
  // Recessed dark hangar bay mouths on the aft end of each flight pod
  {
    prim: SLAB(0.75, 0.65, 0.06),
    scale: [0.22, 0.24, 0.18],
    pos: [0.64, -0.34, -0.02],
    color: "maw",
    mirror: true,
  },
  // Central aft propulsion core block
  {
    prim: SLAB(0.72, 0.72, 0.14),
    scale: [0.64, 0.88, 0.4],
    pos: [0, -0.58, 0],
    color: "carapace",
  },
  // Clustered 4-nacelle aft thruster array (2 upper-inner + 2 outer-flank pods)
  {
    prim: HEX(0.76),
    scale: [0.28, 0.94, 0.26],
    pos: [0.22, -0.66, 0.14],
    color: "bone",
    mirror: true,
  },
  {
    prim: HEX(0.76),
    scale: [0.28, 0.88, 0.26],
    pos: [0.46, -0.68, -0.04],
    color: "carapace",
    mirror: true,
  },
  // Glowing acid exhaust bells inside all 4 clustered nacelles
  {
    prim: HEX(0.9),
    scale: [0.16, 0.16, 0.16],
    pos: [0.22, -1.12, 0.14],
    color: "acid",
    mirror: true,
  },
  {
    prim: HEX(0.9),
    scale: [0.16, 0.16, 0.16],
    pos: [0.46, -1.1, -0.04],
    color: "acid",
    mirror: true,
  },
  // Ventral keel / lower propulsion belly for strong 3D bank profile
  {
    prim: SLAB(0.68, 0.55, 0.12),
    scale: [0.46, 0.92, 0.22],
    pos: [0, -0.5, -0.2],
    color: "sinew",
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
}

// Nozzle exits per class, matching each recipe's acid nozzle parts (mirrored
// pairs listed explicitly so the plume pass needs no mirror logic).
export const ENGINES: Record<keyof typeof RECIPES, readonly EngineAnchor[]> = {
  scout: [{ pos: [0, -1.22, 0], w: 0.17 }],
  fighter: [
    { pos: [0.2, -1.24, 0], w: 0.14 },
    { pos: [-0.2, -1.24, 0], w: 0.14 },
  ],
  heavy: [
    { pos: [0.22, -1.18, 0.14], w: 0.17 },
    { pos: [-0.22, -1.18, 0.14], w: 0.17 },
    { pos: [0.46, -1.16, -0.04], w: 0.17 },
    { pos: [-0.46, -1.16, -0.04], w: 0.17 },
  ],
  interceptor: [
    { pos: [0.13, -1.25, -0.02], w: 0.12 },
    { pos: [-0.13, -1.25, -0.02], w: 0.12 },
  ],
};

export type ShipClass = keyof typeof RECIPES;
export const SHIP_CLASSES = Object.keys(RECIPES) as readonly ShipClass[];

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
