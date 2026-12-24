// Single source of truth for the SpaceRage sprite atlas: which image lands on
// which texture-array layer, plus the data-driven animation model. Both the GPU
// texture loader (gpu.ts) and the pure view (overlay.ts) import from here so the
// loader and the renderer can never disagree about layer indices or timings.

import { EXPLOSION_DURATION, EXPLOSION_VARIANTS } from "~/world/tuning";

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

// Three explosion variants with differing frame counts, played at random per
// blast for visual variety.
export const EXPLOSION_FRAME_COUNTS = [11, 9, 9] as const;
// The sim gates burst lifetime on the variant count and longest clip duration
// (world/tuning.ts). Validate the clip tables against those numbers at module
// init, so art changes here can't silently desync the gameplay constants.
if (EXPLOSION_FRAME_COUNTS.length !== EXPLOSION_VARIANTS) {
  throw new Error(
    `sprites: ${EXPLOSION_FRAME_COUNTS.length} explosion clips but world/tuning EXPLOSION_VARIANTS=${EXPLOSION_VARIANTS}`,
  );
}
export const EXHAUST_FRAMES = 5;
export const MINE_FRAMES = 9; // frames per mine tumble loop
export const MINE_VARIANTS = 3; // distinct mine sprites, picked per-mine for variety
export const PROTON_FRAMES = 3; // proton bolt-projectile flicker loop
export const VULCAN_FRAMES = 3; // vulcan muzzle/impact spark + bolt projectile
export const PLASMA_FRAMES = 2; // plasma bolt-body flicker loop
const EXPLOSION_URLS = EXPLOSION_FRAME_COUNTS.flatMap((count, v) =>
  frames(count, (n) => `${ROOT}/Explosions/explosion_${v + 1}_${pad2(n)}.png`),
);
const EXHAUST_URLS = frames(
  EXHAUST_FRAMES,
  (n) => `${ROOT}/FX/exhaust_${pad2(n)}.png`,
);
// Three tumble sets (each MINE_FRAMES long), laid end-to-end so variant v starts
// at layer offset v * MINE_FRAMES within the group. Picked per-mine for variety.
const MINE_SETS = ["mine_1", "mine_11", "mine_12"] as const;
const MINE_URLS = MINE_SETS.flatMap((set) =>
  frames(MINE_FRAMES, (n) => `${ROOT}/Enemies/${set}_${pad2(n)}.png`),
);
// proton_01..03 — the blue bolt projectile fired by heavies.
const PROTON_URLS = frames(
  PROTON_FRAMES,
  (n) => `${ROOT}/FX/proton_${pad2(n)}.png`,
);
// vulcan_1..3 (no zero-pad) — reused for both muzzle flash and bolt impact.
const VULCAN_URLS = frames(VULCAN_FRAMES, (n) => `${ROOT}/FX/vulcan_${n}.png`);
// plasma_1..2 (no zero-pad) — the glowing bolt body, flickered as a 2-frame loop.
const PLASMA_URLS = frames(PLASMA_FRAMES, (n) => `${ROOT}/FX/plasma_${n}.png`);

// Ordered atlas tail (everything after the ship hulls). This list is the ONE
// source of truth for both texture-upload order and layer offsets — derive both
// from it so the two can never drift out of sync. Asteroids, pickups, portals
// and bases are drawn procedurally (mesh / shader shapes), so they carry no
// texture here.
const ATLAS_TAIL = [
  { key: "explosion", urls: EXPLOSION_URLS },
  { key: "exhaust", urls: EXHAUST_URLS },
  { key: "mine", urls: MINE_URLS },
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
  readonly loop: boolean;
}

// One clip per explosion variant, laid out contiguously from the "explosion"
// group's base layer.
export const EXPLOSION_CLIPS: readonly AnimClip[] = EXPLOSION_FRAME_COUNTS.map(
  (count, v) => ({
    layer0:
      L("explosion") +
      EXPLOSION_FRAME_COUNTS.slice(0, v).reduce((a, b) => a + b, 0),
    frames: count,
    frameMs: 45,
    loop: false,
  }),
);

{
  const longest = Math.max(...EXPLOSION_CLIPS.map((c) => c.frames * c.frameMs));
  if (longest !== EXPLOSION_DURATION) {
    throw new Error(
      `sprites: longest explosion clip is ${longest}ms but world/tuning EXPLOSION_DURATION=${EXPLOSION_DURATION}`,
    );
  }
}

export const CLIP = {
  // Default explosion (variant 0) — used where a single clip is needed.
  explosion: EXPLOSION_CLIPS[0],
  exhaust: {
    layer0: L("exhaust"),
    frames: EXHAUST_FRAMES,
    frameMs: 60,
    loop: true,
  },
  mine: { layer0: L("mine"), frames: MINE_FRAMES, frameMs: 80, loop: true },
  vulcan: {
    layer0: L("vulcan"),
    frames: VULCAN_FRAMES,
    frameMs: 28,
    loop: false,
  },
  plasma: {
    layer0: L("plasma"),
    frames: PLASMA_FRAMES,
    frameMs: 55,
    loop: true,
  },
} as const satisfies Record<string, AnimClip>;

// One clip per mine variant, laid out contiguously from the "mine" group base
// layer (mirrors EXPLOSION_CLIPS).
export const MINE_CLIPS: readonly AnimClip[] = Array.from(
  { length: MINE_VARIANTS },
  (_, v) => ({
    layer0: L("mine") + v * MINE_FRAMES,
    frames: MINE_FRAMES,
    frameMs: 80,
    loop: true,
  }),
);

// Stable per-mine variant picked from its id, so each mine keeps one look but the
// field shows a mix.
export const mineClip = (id: number): AnimClip =>
  MINE_CLIPS[((id % MINE_VARIANTS) + MINE_VARIANTS) % MINE_VARIANTS];

// Projectile bolt bodies keyed by Bullet.kind (BOLT_VULCAN/PLASMA/PROTON) — each
// a looping flicker of its SpaceRage sprite. Index order matches the BOLT_*
// constants in world/types (vulcan, plasma, proton).
export const BOLT_CLIPS: readonly AnimClip[] = [
  { layer0: L("vulcan"), frames: VULCAN_FRAMES, frameMs: 50, loop: true },
  CLIP.plasma,
  { layer0: L("proton"), frames: PROTON_FRAMES, frameMs: 50, loop: true },
];

/** Explosion clip for a variant index (wrapped into range). */
export const explosionClip = (v: number): AnimClip =>
  EXPLOSION_CLIPS[
    ((v % EXPLOSION_VARIANTS) + EXPLOSION_VARIANTS) % EXPLOSION_VARIANTS
  ];

export const durationOf = (clip: AnimClip): number =>
  clip.frames * clip.frameMs;

/**
 * Texture layer for a clip's current frame. Looping clips wrap forever (pass
 * start=0 for a free-running loop keyed off the global clock); non-looping clips
 * return -1 once finished.
 */
export const clipLayer = (
  clip: AnimClip,
  start: number,
  now: number,
): number => {
  const i = Math.floor((now - start) / clip.frameMs);
  if (clip.loop)
    return clip.layer0 + (((i % clip.frames) + clip.frames) % clip.frames);
  return i >= 0 && i < clip.frames ? clip.layer0 + i : -1;
};

// Overlay "shape" codes consumed by gpu.ts's fragment shader. `rect` is the
// shader's fall-through branch (solid quad, no distance falloff); `sprite`
// covers every textured draw (ships, explosions, exhaust).
export const SHAPE = {
  rect: 0.0,
  solid: 1.0,
  ring: 2.0,
  sprite: 3.0,
  tintsprite: 4.0, // textured, but multiplied by the instance color (team tint)
  fxsprite: 5.0, // textured FX with a soft radial edge fade (no square cutoff)
  beam: 6.0,
  pad: 7.0,
  bolt: 8.0, // plasma weapon bolt: hot core + team glow, tapered streak
  vortex: 9.0, // procedural spiraling accretion vortex (portals); layer = spin dir
  silhouette: 10.0, // textured silhouette filled with solid tint color
  spawn: 11.0, // living enemy shot; layer = shot index + phase (0..1)
  ichor: 12.0, // splash of a burst body; layer = seed index + age (0..1)
} as const;
