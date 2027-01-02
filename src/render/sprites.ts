// Single source of truth for the SpaceRage sprite atlas: which image lands on
// which texture-array layer, plus the data-driven animation model. Both the GPU
// texture loader (gpu.ts) and the pure view (overlay.ts) import from here so the
// loader and the renderer can never disagree about layer indices or timings.

// Relative (no leading slash) so texture URLs resolve against the document base
// — works at the dev-server root and under a GitHub Pages project subpath alike.
const ROOT = "assets/SpaceRage";
const pad2 = (n: number): string => n.toString().padStart(2, "0");
const frames = (count: number, url: (n: number) => string): string[] =>
  Array.from({ length: count }, (_, i) => url(i + 1));

// Ships reuse a small set of ARTICULATED SpaceRage hulls, each with 5 banking
// frames [bankL2, bankL1, middle, bankR1, bankR2]. Tier reads from silhouette +
// size, team from tint — so one hull serves all five teams (recolored in the
// overlay) and the atlas stays tiny. No flat (single-frame) hulls: every ship
// banks. `flip` marks nose-down enemy art (its heading gets a PI offset).
// SpaceRage banking set (l2, l1, m, r1, r2) for a hull prefix.
const banks = (base: string): string[] =>
  ["l2", "l1", "m", "r1", "r2"].map((b) => `${base}_${b}.png`);

// Four distinct silhouettes. Color-variants (b/g/r) are the same shape, so we
// load one color each — the team tint recolors it. One hull = 5 atlas layers.
const HULLS = {
  scout: { base: `${ROOT}/Player/player_b`, flip: false },
  fighter: { base: `${ROOT}/Enemies/enemy_1_b`, flip: true },
  heavy: { base: `${ROOT}/Enemies/enemy_2_b`, flip: true },
  interceptor: { base: `${ROOT}/Player/player_r`, flip: false },
} as const;
type HullKey = keyof typeof HULLS;
const HULL_ORDER: readonly HullKey[] = [
  "scout",
  "fighter",
  "heavy",
  "interceptor",
];
// Hull key ↔ ship class archetype are 1:1 (scout/fighter/heavy/interceptor), so a
// ship's silhouette is its class; size + tint + rank pips read the team & level.
const SHIP_FRAME_COUNT = 5;

// Atlas ship section: each unique hull's banking frames once, in HULL_ORDER.
const SHIP_FRAMES: readonly string[] = HULL_ORDER.flatMap((k) =>
  banks(HULLS[k].base),
);
const hullLayer0 = ((): Record<HullKey, number> => {
  const out = {} as Record<HullKey, number>;
  HULL_ORDER.forEach((k, i) => {
    out[k] = i * SHIP_FRAME_COUNT;
  });
  return out;
})();
const SHIP_LAYER_TOTAL = SHIP_FRAMES.length;

export const EXHAUST_FRAMES = 5;
export const PROTON_FRAMES = 3; // proton bolt-projectile flicker loop
export const VULCAN_FRAMES = 3; // vulcan bolt-projectile flicker loop
export const PLASMA_FRAMES = 2; // plasma bolt-body flicker loop
const EXHAUST_URLS = frames(
  EXHAUST_FRAMES,
  (n) => `${ROOT}/FX/exhaust_${pad2(n)}.png`,
);
// proton_01..03 — the blue bolt projectile fired by heavies.
const PROTON_URLS = frames(
  PROTON_FRAMES,
  (n) => `${ROOT}/FX/proton_${pad2(n)}.png`,
);
// vulcan_1..3 (no zero-pad) — the pilot's plain bolt.
const VULCAN_URLS = frames(VULCAN_FRAMES, (n) => `${ROOT}/FX/vulcan_${n}.png`);
// plasma_1..2 (no zero-pad) — the glowing bolt body, flickered as a 2-frame loop.
const PLASMA_URLS = frames(PLASMA_FRAMES, (n) => `${ROOT}/FX/plasma_${n}.png`);

// Ordered atlas tail (everything after the ship hulls). This list is the ONE
// source of truth for both texture-upload order and layer offsets — derive both
// from it so the two can never drift out of sync. Asteroids, pickups, mines, portals
// and bases are drawn procedurally (mesh / shader shapes), so they carry no
// texture here.
const ATLAS_TAIL = [
  { key: "exhaust", urls: EXHAUST_URLS },
  { key: "proton", urls: PROTON_URLS },
  { key: "vulcan", urls: VULCAN_URLS },
  { key: "plasma", urls: PLASMA_URLS },
] as const;
type AtlasKey = (typeof ATLAS_TAIL)[number]["key"];

// Layer offset of each tail group's first frame (running sum after the ships).
const tailLayer0 = ((): Record<AtlasKey, number> => {
  const out = {} as Record<AtlasKey, number>;
  let acc = SHIP_LAYER_TOTAL;
  for (const g of ATLAS_TAIL) {
    out[g.key] = acc;
    acc += g.urls.length;
  }
  return out;
})();
/** Texture layer where atlas-tail group `key` begins. */
const L = (key: AtlasKey): number => tailLayer0[key];

export const SPRITE_URLS: readonly string[] = [
  ...SHIP_FRAMES,
  ...ATLAS_TAIL.flatMap((g) => g.urls),
];
export const SPRITE_LAYER_COUNT = SPRITE_URLS.length;
export const SILHOUETTE_LAYER0 = SPRITE_LAYER_COUNT;
export const TEXTURE_LAYER_COUNT = SPRITE_LAYER_COUNT + HULL_ORDER.length;

/** Texture-array layer for the catalog silhouette of a ship class. */
export const silhouetteLayer = (archetype: string): number => {
  const key: HullKey = archetype in HULLS ? (archetype as HullKey) : "scout";
  return SILHOUETTE_LAYER0 + HULL_ORDER.indexOf(key);
};

// --- Ship sprite refs -------------------------------------------------------

export interface SpriteRef {
  readonly layer0: number; // texture layer of the middle (neutral) frame's set
  readonly frameCount: number; // banking frames (1 = no banking)
  readonly angleOffset: number; // radians added to heading to orient the art
}

// In Arcade, ships read as hero-vs-foe rather than by class: the piloted ship
// always wears the player hull, and every enemy wears an enemy hull (light
// classes → enemy_1, heavy → enemy_2). Muster escorts are "drone" — the scout
// hull again, so a wingman in formation doesn't read as an enemy silhouette.
// Autobattle passes no role, keeping the class = silhouette mapping.
export type ShipRole = "hero" | "foe" | "drone";

// Hull for a ship's class archetype (team = tint, level = size, applied in the
// overlay). Archetype names are the hull keys; fall back to scout if unknown.
export const shipSprite = (archetype: string, role?: ShipRole): SpriteRef => {
  let key: HullKey = archetype in HULLS ? (archetype as HullKey) : "scout";
  if (role === "hero" || role === "drone") {
    key = "scout"; // player_b silhouette
  } else if (role === "foe") {
    key = key === "heavy" || key === "fighter" ? "heavy" : "fighter"; // enemy hulls
  }
  return {
    layer0: hullLayer0[key],
    frameCount: SHIP_FRAME_COUNT,
    angleOffset: HULLS[key].flip ? Math.PI : 0,
  };
};

/**
 * Pick a banking frame layer from a signed turn amount. `turn` > 0 banks one
 * way, < 0 the other; magnitude selects how hard. Single-frame hulls ignore it.
 */
export const bankLayer = (ref: SpriteRef, turn: number): number => {
  if (ref.frameCount <= 1) return ref.layer0;
  const mid = Math.floor(ref.frameCount / 2);
  let step = 0;
  if (turn > 0.16) step = 2;
  else if (turn > 0.05) step = 1;
  else if (turn < -0.16) step = -2;
  else if (turn < -0.05) step = -1;
  const idx = Math.max(0, Math.min(ref.frameCount - 1, mid + step));
  return ref.layer0 + idx;
};

// --- Animation clips --------------------------------------------------------

export interface AnimClip {
  readonly layer0: number; // texture layer of frame 0
  readonly frames: number;
  readonly frameMs: number;
}

export const CLIP = {
  exhaust: {
    layer0: L("exhaust"),
    frames: EXHAUST_FRAMES,
    frameMs: 60,
  },
  plasma: {
    layer0: L("plasma"),
    frames: PLASMA_FRAMES,
    frameMs: 55,
  },
} as const satisfies Record<string, AnimClip>;

// Projectile bolt bodies keyed by Bullet.kind (BOLT_VULCAN/PLASMA/PROTON) — each
// a looping flicker of its SpaceRage sprite. Index order matches the BOLT_*
// constants in world/types (vulcan, plasma, proton).
export const BOLT_CLIPS: readonly AnimClip[] = [
  { layer0: L("vulcan"), frames: VULCAN_FRAMES, frameMs: 50 },
  CLIP.plasma,
  { layer0: L("proton"), frames: PROTON_FRAMES, frameMs: 50 },
];

/** Texture layer for a clip's current frame. It wraps for ever: pass start = 0
 * for a loop keyed off the global clock. */
export const clipLayer = (
  clip: AnimClip,
  start: number,
  now: number,
): number => {
  const i = Math.floor((now - start) / clip.frameMs);
  return clip.layer0 + (((i % clip.frames) + clip.frames) % clip.frames);
};

// Overlay "shape" codes consumed by gpu.ts's fragment shader. `rect` is the
// shader's fall-through branch (solid quad, no distance falloff); `sprite`
// covers every textured draw (exhaust, the pilot's bolts).
export const SHAPE = {
  rect: 0.0,
  solid: 1.0,
  ring: 2.0,
  sprite: 3.0,
  beam: 6.0,
  pad: 7.0,
  bolt: 8.0, // plasma weapon bolt: hot core + team glow, tapered streak
  vortex: 9.0, // portal; layer = the way it turns, 1 or -1
  silhouette: 10.0, // textured silhouette filled with solid tint color
  spawn: 11.0, // living enemy shot; layer = shot index + phase (0..1)
  ichor: 12.0, // splash of a burst body; layer = seed index + age (0..1)
  relic: 13.0, // pickup; layer = PickupKind + phase (0..1)
  urchin: 14.0, // mine, out to its trigger distance; layer = 1 once armed + phase (0..1)
  ward: 16.0, // lit circle on the floor of a structure; layer = WARD kind + share of the time left (0..1)
  wheel: 27.0, // the burning wheels of the Seraph, over their rims
  bone: 26.0, // rib of a dead leviathan. colour = half the quad (x, y), its middle and half the angle of the arc, for a radius of 1; layer = half its width, below 0 if the tip is at the lower angle
  sign: 25.0, // light, shadow or stone on the steps of the court, or the light of the eye; layer = SIGN kind + how lit (0..1)
  growth: 24.0, // a core opens round the pilot; layer = new level of the gun, or 0 for a new form + age (0..1)
  dart: 23.0, // shot of the pilot's stage gun; layer = drawing (pilot-shots.ts) * 8 + level + phase (0..1)
  blast: 22.0, // fire, ring or sparks; layer = BLAST kind * BLAST_SEEDS + seed + age (0..1)
  gauge: 21.0, // rounded bar on a dark track; layer = how full it is (0..1)
  seal: 20.0, // the seal of a caller; layer = share of the rite done (0..1), or 1 + age as it flares
  pulsar: 19.0, // the pulsar, beams along x; layer = share of its size that is the star
  gate: 18.0, // the elder gate; layer = 1 once its light is spent, or 2 + how far its horns have met + how bright its sign burns again
  dead: 17.0, // dead star; layer = share of its size that is the black disc
  sigil: 15.0, // lit page behind a boss; layer = how far it has mutated (0..1), or 1 + seed for bare haze
} as const;

/** What `SHAPE.sign` draws; the numbers are those of `floorSign` in overlay.wgsl. */
export const SIGN = {
  lane: 0,
  rung: 1,
  pool: 2,
  shadow: 3,
  stone: 4,
  gaze: 5,
  burn: 6,
  // The floor of the halfway fight (overlay/halfway.ts). An edge and the ring
  // have one colour, so theirs carries numbers, as `openEdge` and `openRing` say.
  edge: 7,
  ring: 8,
  elder: 9,
  shade: 10, // behind a rock that stands in the light of the eye
  // Where Father Dagon swims next, and the line and the corners of the Hound: 0.5
  // more where nothing may move.
  row: 11,
  scent: 12,
  angle: 13,
  plain: 2, // more, for the scent and the angle on low graphics
  solid: 17, // the tesseract in the corner that the Hound comes out of
  cord: 20, // feeds a docked ship: how far it has grown; black once it has no more to give
  song: 16, // the rings of the Piper; its colour carries numbers (`songRings`)
} as const;

/** What `SHAPE.blast` draws; the numbers are those of `blast` in overlay.wgsl. */
export const BLAST = {
  fire: 0,
  proton: 1,
  wave: 2,
  ripple: 3,
  muzzle: 4,
  impact: 5,
  counter: 6,
  death: 7, // the light in a dying boss; its age is `rend`, 0..1
  // The pilot's stage gun: its muzzle, and three ways to hit.
  flare: 8,
  splash: 9,
  snap: 10,
  slash: 11,
  rubble: 12, // a rock that falls to dust
} as const;
export const BLAST_SEEDS = 32;
