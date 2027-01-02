// view: ship rendering — shadow, exhaust, smoke, shield, hull, status FX,
// beam and HP bar. Pure — reads world, animation is derived from `now`.
// Hull bodies are 3D part-assemblies (hull/bake.ts) drawn by gpu.ts's
// instanced ship passes; everything else stays on the sprite/solid layer.

import { onFloor } from "~/drydock/mat3";
import { clamp01 } from "~/engine/physics";
import { spineOffset } from "~/hull/articulation";
import {
  type ArticulationDef,
  CLASS_SLOT,
  classEnginesForLevel,
  type HullTier,
  hullTierForLevel,
  SHIP_CLASSES,
  type ShipClass,
} from "~/hull/catalog";
import { GEAR_CHANNELS, type Gear, gearFlux, gearStretch } from "~/hull/gear";
import { HULL_IDS, type HullId, hullArticulation, tiersOf } from "~/hull/ids";
import { either } from "~/render/palette";
import { maskOf } from "~/render/scenery";
import { BLAST, BLAST_SEEDS, SHAPE, silhouetteLayer } from "~/render/sprites";
import {
  ARENA,
  CORE_KIND,
  type LightCycle,
  type RunState,
  SCROLL_FIELD_W,
  type StageBossState,
  type World,
} from "~/world";
import { isWarded } from "~/world/forts";
import { isHunter } from "~/world/hunter";
import { hasRaidedAllEnemyBases } from "~/world/math";
import { isMini, openOf, risen } from "~/world/mini-boss";
import {
  BOSS_BURST_GENS,
  BOSS_CLEAR_GENS,
  hitRadius,
  MOULT_GENS,
  MUSTER_DRONE_SIZE_MULT,
  SHIELD_FLASH,
} from "~/world/tuning";
import { type Tell, tellOf } from "./court";
import {
  MAX_MESH_SHIPS,
  MAX_PLUMES,
  MAX_SHIELDS,
  PILOT_LAYOUT,
  PLUME_LAYOUT,
  SHIELD_LAYOUT,
  SHIP_LAYOUT,
  type ShipBuckets,
} from "./frame";
import { type Hatching, hatching } from "./halfway";
import { carriersOf, PICKUP_RGB } from "./hazards";
import { horrorPose, moultPose, moultScale } from "./horror-pose";
import { gunRgb } from "./pilot-shots";
import { type Pull, pullsOf, pullsOn } from "./pulls";
import type { PushFn, Rgba } from "./push";

const SHIP_LEVEL_SIZES = [4.5, 5.9, 7.0, 8.1, 9.2];

export const shipSize = (level: number): number => SHIP_LEVEL_SIZES[level - 1];

// Fixed camera tilt leaning every hull toward the viewer so its 3D form reads
// under the top-down camera — same default the drydock inspector uses.
const HULL_TILT = (28 * Math.PI) / 180;
// A stage looks into the distance, so its ships lie on a floor that runs away
// from the viewer. This is how steep it is, in degrees. The user chose it from
// pictures: at 50 the long hulls get short, and at 0 the nose points at us.
const FLOOR_DEG = 28;
const FLOOR_PITCH = (FLOOR_DEG * Math.PI) / 180;
// How much larger the near end of the hull is, per radius that it is nearer.
const FLOOR_DEPTH = 0.35;
// Banking gain/cap: a hull rolls about its thrust axis toward the side it is
// moving to, whether it is turning or strafing with its nose held.
const ROLL_GAIN = 1.4;
const ROLL_MAX = 0.7;
const BOSS_BANK = 0.14; // roll per cell/gen of sideways speed
// Spine bend: the same lean swings the flexible tail out behind the move
// (ship.wgsl spineDeform), so its sign opposes roll.
const BEND_GAIN = 0.5;
const BEND_MAX = 0.35;
const BOSS_DRAG = 0.05; // limbs trail behind a sideways move
// Limbs reach past the body they grow from, so a horror draws wider than its
// hitbox: only the core takes hits.
const HORROR_SIZE_MULT = 1.5;
// A great horror fills the window: the pilot fights at the feet of it.
const GREAT_SIZE_MULT = 2.4;
/** The colour of a hull with its lamps out: ship.wgsl knows it by a tint below 0. */
export const DARK = [-0.01, -0.01, -0.01] as const;

/** Hull mesh for a ship: archetype = class, unknown archetypes fly the scout. */
const hullClass = (archetype: string): ShipClass =>
  (SHIP_CLASSES as readonly string[]).includes(archetype)
    ? (archetype as ShipClass)
    : "scout";

/** The body a ship wears: its horror skin on a stage, else its class hull. */
const hullOf = (cycle: LightCycle): HullId =>
  cycle.skin ?? hullClass(cycle.archetype);

/** The hull that is drawn for a ship, and its rank or form. */
export const bodyOf = (cycle: LightCycle): readonly [HullId, HullTier] => [
  hullOf(cycle),
  cycle.skin ? (cycle.form ?? 0) : hullTierForLevel(cycle.level),
];

/** Drawn half-length in cells. */
const drawnSize = (cycle: LightCycle): number =>
  (cycle.bodyRadius ?? shipSize(cycle.level)) *
  (cycle.droneShip ? MUSTER_DRONE_SIZE_MULT : 1) *
  (cycle.skin ? (cycle.bodyRadius ? GREAT_SIZE_MULT : HORROR_SIZE_MULT) : 1);

const TAIL_REACH = 2.7; // of the longest body that swims, in drawn half-lengths

/** The edges of the fight that a mini-boss swims in are one. A body over one of
 * them shows at the other also, and where it stops it goes down: how far aside,
 * in cells, for each time. What is all under shows nowhere. */
export const placesOf = (cycle: LightCycle): readonly number[] => {
  const { kind } = cycle.stagePath ?? {};
  if (risen(cycle) === 0) return [];
  if (kind !== "swim" && kind !== "sink") return [0];
  const reach = drawnSize(cycle) * TAIL_REACH;
  return [
    0,
    ...(cycle.x - reach < ARENA.x0 ? [ARENA.w] : []),
    ...(cycle.x + reach > ARENA.x0 + ARENA.w ? [-ARENA.w] : []),
  ];
};

/** A phone held upright has small cells, so the pilot's hull is drawn larger
 * there. Only drawn: the hit radius stays. */
const TALL_PILOT_ZOOM = 1.6;
export const pilotZoom = (world: Pick<World, "config">): number =>
  world.config.format === "scroll" && ARENA.seen < SCROLL_FIELD_W
    ? TALL_PILOT_ZOOM
    : 1;

/** An arena is a map seen from above, and has no floor that leans. */
export const floorOf = ({ config }: Pick<World, "config">): number =>
  config.format === "scroll" ? FLOOR_PITCH : 0;

/** A boss faces the viewer, and stands up. The lean of a creature that comes at us
 * is a floor already, and a steeper one squashes what it was drawn to be. */
const pitchOf = ({ bodyRadius, skin }: LightCycle, floor: number): number =>
  bodyRadius ? 0 : Math.min(floor, skin ? HULL_TILT : floor);

/** The angles for ship.wgsl and plume.wgsl. The lean turns with the hull, so on
 * a floor it goes: it would hold the nose of a hull up to the viewer. */
const lie = (heading: number, roll: number, pitch: number) =>
  pitch === 0
    ? { heading, tilt: HULL_TILT, roll }
    : onFloor(pitch, heading, Math.max(0, HULL_TILT - pitch), roll);

/** Share of its length that a hull on the floor shows toward `angle`: what runs
 * up the screen runs away from the viewer. */
export const shownAlong = (angle: number, pitch: number): number => {
  const [x, y] = [Math.sin(angle) * Math.cos(pitch), Math.cos(angle)];
  const long = Math.cos(pitch) / Math.hypot(x, y);
  return long / (1 - FLOOR_DEPTH * y * long * Math.tan(pitch));
};

export interface ShipVisual {
  scx: number;
  scy: number;
  size: number;
  /** Mesh-pass heading. NEGATED game angle: ship.wgsl's Rz sends the nose to
   * (-sin h, cos h) in screen space while the sim flies (sin a, cos a), so
   * h = a renders every ship x-mirrored (only visible off the vertical axis). */
  heading: number;
  roll: number;
  /** Pitch of the floor it lies on, in radians. */
  pitch: number;
  /** Share of its length that shows, from the middle to the nose and the tail. */
  nose: number;
  tail: number;
  hpFrac: number;
  distress: number;
  hx: number;
  hy: number;
  /** Engine output 0..1, speed-normalised — shared by plumes + wave amp. */
  drive: number;
  /** Spine wave phase — stateless, derived from `now` + ship id. */
  wavePhase: number;
  /** Spine lean: the tail trails the side the ship moves to. */
  bendCurve: number;
  /** Class articulation with the *effective* amp (drive/drift scaled) —
   * exactly what the instance row and the plume anchor shift both use. */
  art: ArticulationDef;
}

/** Close to `gain` for a slight lean, never past `max` for a hard one. */
const softCap = (x: number, gain: number, max: number): number =>
  max * Math.tanh((x * gain) / max);

// Resolves the per-ship screen transform + derived render state shared by
// the shadow, exhaust, smoke, shield, hull and beam draws below.
export function computeShipVisual(
  cycle: LightCycle,
  cellPx: number,
  cellPy: number,
  now: number,
  zoom = 1,
  floor = 0,
): ShipVisual {
  const scx = (cycle.x + 0.5) * cellPx;
  // Out of fuel: the hull bobs gently like a drifting power-up orb.
  const drifting = cycle.fuel <= 0;
  const scy =
    (cycle.y + 0.5) * cellPy +
    (drifting ? Math.sin(now / 420 + cycle.id * 1.7) * 1.4 * cellPy : 0);
  // Muster drone ships render pint-sized: every size-keyed layer (shadow,
  // exhaust, shield, hull) scales together so the escort reads as a wingman,
  // not a fifth hero. Sim hitbox (shipRadius) is unchanged.
  const boss = cycle.bodyRadius !== undefined;
  // A boss breathes, slowly for its size, and faster as it mutates.
  const breath = boss
    ? 1 + 0.035 * Math.sin(now * (0.0012 + 0.0007 * (cycle.form ?? 0)))
    : 1;
  const up = risen(cycle);
  const size =
    drawnSize(cycle) * breath * moultScale(cycle) * zoom * (0.5 + 0.5 * up);

  // Positive roll drops the hull's +x wing away from the viewer, and positive
  // lean is a move toward that wing: the leading wing dips.
  const lean = cycle.lean ?? 0;
  const stock = hullArticulation(hullOf(cycle));
  const turn = stock.turn ?? 1;
  // On its edge a body is a line, so a Hound folds out of a corner and into one.
  const folded = (1 - openOf(cycle.stagePath)) * (Math.PI / 2);
  const roll = boss
    ? softCap(cycle.vx, BOSS_BANK, ROLL_MAX) * turn + folded
    : softCap(lean, ROLL_GAIN, ROLL_MAX);

  // Distress ramp: 0 above 30% HP → 1 near death. Drives smoke + a reddening
  // hull so a dying ship reads at a glance. Render-only (no sim state).
  const hpFrac = clamp01(cycle.hp / cycle.maxHp);
  const distress = hpFrac < 0.3 ? 1 - hpFrac / 0.3 : 0;

  const drive = Math.max(0.35, Math.min(1, Math.hypot(cycle.vx, cycle.vy) / 3));
  // Spine articulation. Phase rate is fixed per class (speed changes modulate
  // amplitude, not rate — a rate change would jump the phase); a drifting
  // ship keeps a slow dying ripple instead of a confident swim.
  const art = {
    ...stock,
    amp: stock.amp * (drifting ? 0.25 : 0.4 + 0.6 * drive),
  };

  const pitch = pitchOf(cycle, floor);
  return {
    scx,
    scy,
    size,
    heading: -cycle.angle * turn,
    roll,
    pitch,
    nose: shownAlong(cycle.angle, pitch),
    tail: shownAlong(cycle.angle + Math.PI, pitch),
    hpFrac,
    distress,
    hx: Math.sin(cycle.angle),
    hy: Math.cos(cycle.angle),
    drive,
    wavePhase: now * 0.004 * stock.speed + cycle.id * 1.7,
    bendCurve: boss
      ? softCap(-cycle.vx, BOSS_DRAG, BEND_MAX)
      : softCap(-lean, BEND_GAIN, BEND_MAX),
    art,
  };
}

// Drop shadow: a soft dark disc offset down-right, drawn first (under
// everything) so each ship reads as floating above the field.
function drawShipShadow(
  push: PushFn,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
  height = 1,
) {
  push(
    v.scx + 2.0 * height * cellPx,
    v.scy + 2.6 * height * cellPy,
    v.size * 0.95 * cellPx,
    v.size * 0.95 * Math.cos(v.pitch) * cellPy,
    0,
    SHAPE.solid,
    [0, 0, 0, 0.3],
  );
}

const HAZE: Rgba = [0.8, 0.43, 0.16, 0.62];
/** Behind one that carries a core. */
const CORE_HAZE: Rgba = [...PICKUP_RGB[CORE_KIND], 0.55];

/** Lamplight behind a small horror. Its skin is ink, so without this it is a
 * black shape on a black sky; a boss has its page instead. */
function drawHorrorHaze(
  push: PushFn,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
  carries: boolean,
) {
  const reach = v.size * 2.4;
  push(
    v.scx,
    v.scy,
    reach * cellPx,
    reach * cellPy,
    0,
    SHAPE.sigil,
    isHunter(cycle) ? [...cycle.color, 0.5] : carries ? CORE_HAZE : HAZE,
    1 + (cycle.id % 16) / 16,
  );
}

/** Mirror: `wheelFire` in overlay.wgsl, which draws in half-lengths of the hull. */
const WHEEL_REACH = 1.6;

/** The fire on the wheels of the Seraph. It catches as the last form opens, and
 * goes out as the body comes apart. */
function drawWheels(
  push: PushFn,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
  { corpse, rend }: Around,
) {
  if (cycle.skin !== "seraph" || cycle.form !== 2) return;
  const caught =
    cycle.moult === undefined ? 1 : clamp01((cycle.moult / MOULT_GENS) * 2 - 1);
  const gone = cycle === corpse ? clamp01(rend / REND_BURST) : 0;
  const reach = v.size * WHEEL_REACH;
  push(
    v.scx,
    v.scy,
    reach * cellPx,
    reach * Math.cos(v.pitch) * cellPy,
    0,
    SHAPE.wheel,
    [1, 1, 1, caught * (1 - gone)],
  );
}

const EXHAUST_SPEED = 2.5; // cells per generation, for how far a wake drifts

/** The exhaust keeps the ship's old course, so a slide bends the wake away. */
const jetDrift = ({ vx, vy }: LightCycle, { hx, hy }: ShipVisual): number => {
  const ahead = vx * hx + vy * hy;
  const aside = vx * hy - vy * hx;
  return softCap(-aside / Math.max(1, EXHAUST_SPEED + ahead), 1, 0.7);
};

// Engine jets: one strip per ENGINES nozzle anchor, carried through the same
// heading/tilt/roll transform as the hull (plume.wgsl), so every jet sits
// exactly on its nozzle at any bank angle. Throttle scales length/brightness
// with real thrust, boost drives it past 1; a dead tank cuts the engines.
function packShipPlumes(
  ships: ShipBuckets,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  isControlled: boolean,
) {
  // Horrors swim; they have no engines.
  if (cycle.fuel <= 0 || cycle.skin) return;
  const boosted = cycle.boostTime > 0;
  const throttle = boosted ? 1.6 : v.drive * 0.85;
  const reach = (1 + 3.6 * v.drive) * (boosted ? 1.7 : 1);
  const bend = v.bendCurve + jetDrift(cycle, v);
  const P = PLUME_LAYOUT.idx;
  const d = ships.plumes;
  const [across, along] =
    isControlled && cycle.gear ? gearStretch(cycle.gear) : [1, 1];
  const pose = lie(v.heading, v.roll, v.pitch);
  classEnginesForLevel(hullClass(cycle.archetype), cycle.level).forEach(
    (eng, i) => {
      if (ships.plumeCount >= MAX_PLUMES) return;
      const o = ships.plumeCount * PLUME_LAYOUT.floats;
      d[o + P.cx] = v.scx;
      d[o + P.cy] = v.scy;
      d[o + P.radius] = v.size * cellPx;
      d[o + P.roll] = pose.roll;
      d[o + P.heading] = pose.heading;
      d[o + P.tilt] = pose.tilt;
      d[o + P.depth] = isControlled && v.pitch > 0 ? FLOOR_DEPTH : 0;
      d[o + P.throttle] = throttle;
      d[o + P.phase] = (cycle.id % 97) * 1.7 + i;
      // Tail-follow: shift the nozzle by the spine's lateral offset at its y —
      // same deformation the hull vertices get in ship.wgsl, applied CPU-side.
      const ny = eng.pos[1] * along;
      d[o + P.nx] =
        eng.pos[0] * across + spineOffset(ny, v.wavePhase, v.bendCurve, v.art);
      d[o + P.ny] = ny;
      d[o + P.nz] = eng.pos[2];
      d[o + P.w] = eng.w;
      d[o + P.r] = cycle.color[0];
      d[o + P.g] = cycle.color[1];
      d[o + P.b] = cycle.color[2];
      d[o + P.alpha] = cycle.invulnTime > 0 ? 0.4 : 1;
      d[o + P.bend] = bend;
      d[o + P.reach] = reach;
      d[o + P.drive] = CLASS_SLOT[hullClass(cycle.archetype)];
      ships.plumeCount++;
    },
  );
}

// Distress smoke: a hurt ship trails a few dark puffs from its tail that
// grow + fade. Deterministic from `now` + ship id, so it costs no sim.
function drawShipDistressSmoke(
  push: PushFn,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
  now: number,
) {
  if (v.distress <= 0 || cycle.skin) return; // flesh does not smoke
  for (let k = 0; k < 3; k++) {
    const phase = now * 0.004 + cycle.id * 1.7 + k * 0.37;
    const t = phase - Math.floor(phase); // 0..1 puff lifetime
    const back = v.size * v.tail * (0.7 + t * 2.6);
    const drift = (k - 1) * v.size * 0.25 * t;
    push(
      v.scx - v.hx * back * cellPx - v.hy * drift * cellPx,
      v.scy - v.hy * back * cellPy + v.hx * drift * cellPy,
      v.size * (0.35 + t * 0.7) * cellPx,
      v.size * (0.35 + t * 0.7) * cellPy,
      0,
      SHAPE.solid,
      [0.35 + 0.3 * (1 - t), 0.3, 0.3, (1 - t) * 0.4 * v.distress],
    );
  }
}

// How hard the last hit burns, 0..1. Below zero, the bubble burns without the
// elder sign (shield.wgsl).
const shieldFlash = ({ hitFlash, skin, guards }: LightCycle): number =>
  Math.min(1, hitFlash / SHIELD_FLASH) * (skin || guards ? -1 : 1);

/** A standing bubble would hide a horror's body, and what the pilot's hull has
 * grown, so their shields show on hits. A ship that was let go keeps its gear. */
const showsBody = (s: LightCycle, isControlled: boolean): boolean =>
  Boolean(s.skin || (isControlled && s.gear)) &&
  s.hitFlash <= 0 &&
  s.forceFieldTime <= 0;

// Shield bubble: a translucent 3D sphere drawn by the shield mesh pass. A
// force field builds on the same orb — bigger, angrier (violet-white), and
// always shown while active even with no shield.
function drawShipShield(
  shieldInstances: Float32Array<ArrayBuffer>,
  shieldCount: number,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  isControlled = false,
): number {
  if (showsBody(cycle, isControlled)) return shieldCount;
  const forceField = cycle.forceFieldTime > 0;
  if (!(cycle.shield > 0 || forceField) || shieldCount >= MAX_SHIELDS) {
    return shieldCount;
  }
  const frac = cycle.maxShield ? clamp01(cycle.shield / cycle.maxShield) : 0;
  const o = shieldCount * SHIELD_LAYOUT.floats;
  const S = SHIELD_LAYOUT.idx;
  shieldInstances[o + S.cx] = v.scx;
  shieldInstances[o + S.cy] = v.scy;
  shieldInstances[o + S.radius] = v.size * (forceField ? 2.0 : 1.55) * cellPx;
  shieldInstances[o + S.strength] = forceField ? 1 : frac;
  shieldInstances[o + S.r] = forceField ? 0.85 : 0.4;
  shieldInstances[o + S.g] = forceField ? 0.5 : 0.78;
  shieldInstances[o + S.b] = 1.0;
  // Decays over SHIELD_FLASH gens; the shader brightens, expands and ripples the
  // bubble when a hit lands.
  shieldInstances[o + S.flash] = shieldFlash(cycle);
  return shieldCount + 1;
}

/** What a horror looks at, and what moves its limbs. */
interface Around {
  readonly pilot: LightCycle | undefined;
  readonly pulls: readonly Pull[];
  /** How the boss warns of its attack. */
  readonly tell: Tell;
  /** The boss in its death throes, and how far it has come apart. */
  readonly corpse: LightCycle | null;
  readonly rend: number;
  readonly pilotZoom: number;
  readonly floor: number;
  readonly run: World["run"];
  readonly carriers: ReadonlySet<number>;
  readonly hatching: Hatching;
}

/** A docked hull sits low, and its shadow closes up under it. */
const landedOf = ({ dock }: LightCycle): number => dock?.hold ?? 0;

const zoomOf = (cycle: LightCycle, isControlled: boolean, around: Around) => {
  if (isControlled) return around.pilotZoom;
  const { ships, grown } = around.hatching;
  return ships.includes(cycle) ? grown : 1;
};

/** What a creature adds to its hull: the pose of its limbs and eyes. */
function packHorror(
  ships: ShipBuckets,
  data: Float32Array,
  o: number,
  cycle: LightCycle,
  v: ShipVisual,
  spin: number,
  now: number,
  { pilot, pulls, corpse, rend, tell }: Around,
) {
  const S = SHIP_LAYOUT.idx;
  const heading = spin - v.heading;
  const warns = cycle.bodyRadius ? tell : null;
  const pose = horrorPose(cycle, heading, pilot, now, warns);
  data[o + S.dragX] = pose.dragX;
  data[o + S.dragY] = pose.dragY;
  data[o + S.clench] = pose.clench;
  data[o + S.gaze] = pose.gaze;
  data[o + S.moult] = pose.moult;
  data[o + S.heat] = cycle === corpse ? deathHeat(rend) : pose.heat;
  data[o + S.rend] = cycle === corpse ? rend : 0;
  const all = warns ? [...pulls, ...warns.pulls] : pulls;
  data[o + S.limbRow] = ships.limbs.bend({
    hull: hullOf(cycle),
    tier: cycle.form ?? 0,
    ship: cycle,
    heading,
    pose,
    pulls: pullsOn(all, cycle, heading, v.size),
    clock: v.wavePhase,
    speed: v.art.speed,
    now,
  });
}

// Ship hull: one instance into the class's 3D mesh pass. The shader applies
// the near-white team multiply itself, so we pass the raw team color, scaled
// by rank brightness and the distress reddening dip. Cloak fades the alpha.
function packShipHull(
  ships: ShipBuckets,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  now: number,
  around: Around,
) {
  const [cls, tier] = bodyOf(cycle);
  const n = ships.counts[cls][tier];
  if (n >= MAX_MESH_SHIPS) return;
  const data = ships.instances[cls][tier];
  const { floats, idx } = SHIP_LAYOUT;
  const o = n * floats;
  const spin = ((v.art.spin ?? 0) * now) / 1000;
  packBody(data, o, cycle, v, cellPx, now, spin);
  if (cycle.skin) packHorror(ships, data, o, cycle, v, spin, now, around);
  const places = placesOf(cycle).slice(0, MAX_MESH_SHIPS - n);
  places.forEach((aside, i) => {
    data.copyWithin(o + i * floats, o, o + floats);
    data[o + i * floats + idx.cx] = v.scx + aside * cellPx;
  });
  ships.counts[cls][tier] = n + places.length;
}

/** The piloted ship flies its own mesh, grown to what it carries. */
function packPilotHull(
  ships: ShipBuckets,
  cycle: LightCycle,
  gear: Gear,
  v: ShipVisual,
  cellPx: number,
  now: number,
) {
  packBody(ships.pilot, 0, cycle, v, cellPx, now, 0);
  for (const c of GEAR_CHANNELS) ships.pilot[PILOT_LAYOUT.idx[c]] = gear[c];
  ships.pilot[PILOT_LAYOUT.idx.flux] = gearFlux(gear);
  ships.pilot[PILOT_LAYOUT.idx.depth] = v.pitch > 0 ? FLOOR_DEPTH : 0;
  ships.pilotClass = hullClass(cycle.archetype);
  ships.pilotGear = gear;
}

// The part of an instance row that every hull layout starts with.
function packBody(
  data: Float32Array,
  o: number,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  now: number,
  spin: number,
) {
  // Reddening dip: a distressed hull loses green/blue toward an angry red.
  const dr = v.distress * 0.4;
  // Rank brightness: higher tiers glow brighter (distinguishes tiers that
  // share a silhouette, and makes aces catch the bloom). ~1.0 → 1.24.
  const lvl = 1 + (cycle.level - 1) * 0.06;
  // Cloak: a phased (invulnerable) hull renders faint + shimmering.
  const cloak = cycle.invulnTime > 0 ? 0.35 + 0.15 * Math.sin(now / 60) : 1;
  const S = SHIP_LAYOUT.idx;
  data[o + S.cx] = v.scx;
  data[o + S.cy] = v.scy;
  data[o + S.radius] = v.size * cellPx;
  // Roll is about the hull's own axis, so a spinning body banks only while
  // that axis lines up with its travel.
  const pose = lie(v.heading - spin, v.roll * Math.cos(spin), v.pitch);
  data[o + S.heading] = pose.heading;
  data[o + S.roll] = pose.roll;
  data[o + S.tilt] = pose.tilt;
  data[o + S.wavePhase] = v.wavePhase;
  data[o + S.bendCurve] = v.bendCurve;
  data[o + S.amp] = v.art.amp;
  data[o + S.freq] = v.art.freq;
  data[o + S.headStiff] = v.art.headStiff;
  data[o + S.segLen] = v.art.segLen;
  data[o + S.r] = cycle.color[0] * lvl;
  data[o + S.g] = cycle.color[1] * (1 - dr) * lvl;
  data[o + S.b] = cycle.color[2] * (1 - dr) * lvl;
  data[o + S.alpha] = 0.95 * cloak * risen(cycle);
}

function drawShipStatusEffects(
  push: PushFn,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
  now: number,
) {
  if (cycle.boostTime > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 90 + cycle.id);
    push(
      v.scx - v.hx * v.size * v.tail * 0.9 * cellPx,
      v.scy - v.hy * v.size * v.tail * 0.9 * cellPy,
      v.size * (0.9 + pulse * 0.35) * cellPx,
      v.size * (0.55 + pulse * 0.2) * cellPy,
      cycle.angle,
      SHAPE.ring,
      [1.0, 0.78, 0.25, 0.45],
    );
  }
  if (cycle.overchargeTime > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 70 + cycle.id);
    push(
      v.scx + v.hx * v.size * v.nose * 0.9 * cellPx,
      v.scy + v.hy * v.size * v.nose * 0.9 * cellPy,
      v.size * (0.55 + pulse * 0.2) * cellPx,
      v.size * (0.55 + pulse * 0.2) * cellPy,
      0,
      SHAPE.solid,
      [1.0, 0.42, 0.12, 0.25 + pulse * 0.2],
    );
  }
  if (cycle.invulnTime > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 110 + cycle.id);
    push(
      v.scx,
      v.scy,
      v.size * 1.35 * cellPx,
      v.size * 1.35 * cellPy,
      0,
      SHAPE.ring,
      [0.78, 0.48, 1.0, 0.32 + pulse * 0.22],
    );
  }
  if (cycle.fuel < cycle.maxFuel * 0.25) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 120 + cycle.id);
    push(
      v.scx,
      v.scy + v.size * 1.25 * cellPy,
      v.size * 0.22 * cellPx,
      v.size * 0.22 * cellPy,
      0,
      SHAPE.solid,
      [1.0, 0.22, 0.1, 0.45 + pulse * 0.35],
    );
  }
}

// Primed marker: a ship that has raided every enemy base (ready to cash the
// level-up at the center pad) wears a pulsing gold halo, so the "run for the
// center" state reads at a glance. Render-only (derived from baseHp + baseHits).
function drawShipPrimed(
  push: PushFn,
  cycle: LightCycle,
  v: ShipVisual,
  baseHp: Readonly<Record<string, number>>,
  cellPx: number,
  cellPy: number,
  now: number,
) {
  if (cycle.level >= 5 || !hasRaidedAllEnemyBases(cycle, baseHp)) return;
  const pulse = 0.5 + 0.5 * Math.sin(now / 80 + cycle.id);
  push(
    v.scx,
    v.scy,
    v.size * (1.45 + pulse * 0.2) * cellPx,
    v.size * (1.45 + pulse * 0.2) * cellPy,
    now / 300,
    SHAPE.ring,
    [1.0, 0.85, 0.3, 0.4 + 0.35 * pulse],
  );
}

// Laser beam capsule.
function drawShipBeam(
  push: PushFn,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
) {
  if (!cycle.beamActive) return;
  const tcx = (cycle.beamX + 0.5) * cellPx;
  const tcy = (cycle.beamY + 0.5) * cellPy;
  const dxPx = tcx - v.scx;
  const dyPx = tcy - v.scy;
  const len = Math.sqrt(dxPx * dxPx + dyPx * dyPx);
  push(
    (v.scx + tcx) / 2,
    (v.scy + tcy) / 2,
    1.2 * cellPx,
    len / 2,
    cycle.angle,
    SHAPE.beam,
    [...cycle.color, 0.85] as unknown as Rgba,
  );
}

// Shield sub-bar under the HP bar (blue). Returns the stack Y for the next
// sub-bar (fuel).
function drawShipShieldSubBar(
  push: PushFn,
  cycle: LightCycle,
  scx: number,
  barW: number,
  stackY: number,
  subH: number,
  cellPy: number,
): number {
  if (cycle.maxShield <= 0) return stackY;
  const sfrac = clamp01(cycle.shield / cycle.maxShield);
  const y = stackY + subH / 2 + 0.25 * cellPy;
  push(
    scx,
    y,
    barW / 2,
    subH / 2,
    0,
    SHAPE.gauge,
    either([0.25, 0.8, 1.0, 1], [0.2, 0.5, 1.0, 1]),
    sfrac,
  );
  return y + subH / 2;
}

// Fuel gauge sub-bar under the HP bar (amber → red as the tank drains).
function drawShipFuelSubBar(
  push: PushFn,
  cycle: LightCycle,
  scx: number,
  barW: number,
  stackY: number,
  subH: number,
  cellPy: number,
) {
  const ffrac = clamp01(cycle.fuel / cycle.maxFuel);
  const y = stackY + subH / 2 + 0.25 * cellPy;
  const amber: Rgba = [1.0, 0.35 + 0.37 * ffrac, 0.1 + 0.14 * ffrac, 1];
  push(scx, y, barW / 2, subH / 2, 0, SHAPE.gauge, amber, ffrac);
}

// Team indicator: a filled ship silhouette in the team color, left of the HP bar.
function drawShipTeamDot(
  push: PushFn,
  cycle: LightCycle,
  scx: number,
  barW: number,
  barH: number,
  barY: number,
  cellPx: number,
) {
  const dotR = barH * 1.45;
  push(
    scx - barW / 2 - dotR - 2.2 * cellPx,
    barY,
    dotR,
    dotR,
    0,
    SHAPE.silhouette,
    [...cycle.color, 0.95] as unknown as Rgba,
    silhouetteLayer(cycle.archetype),
  );
}

// Rank insignia: one gold pip (diamond) per level, like military rank, in a
// row just above the HP bar.
function drawShipRankPips(
  push: PushFn,
  cycle: LightCycle,
  scx: number,
  barY: number,
  cellPy: number,
) {
  const pip = 0.9 * cellPy;
  const gap = 2.4 * cellPy;
  const rankY = barY - 2.6 * cellPy;
  const rankX0 = scx - ((cycle.level - 1) * gap) / 2;
  for (let p = 0; p < cycle.level; p++) {
    push(
      rankX0 + p * gap,
      rankY,
      pip,
      pip,
      Math.PI / 4, // rotate the square into a diamond pip
      SHAPE.rect,
      [1.0, 0.85, 0.25, 0.95],
    );
  }
}

// Togglable HP bar floating above the ship, with stacked shield/fuel
// sub-bars, a team dot and rank pips.
function drawShipHpBar(
  push: PushFn,
  cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
) {
  const frac = v.hpFrac;
  const barW = v.size * 2.2 * cellPx;
  const barH = 1.7 * cellPy;
  const barY = v.scy - (v.size * 1.4 + 3.5) * cellPy; // clear of the nose
  // The cockpit's hull colour, and red as it goes. To red-green blind sight a
  // red one is dark, so there the length alone tells it.
  push(
    v.scx,
    barY,
    barW / 2,
    barH / 2,
    0,
    SHAPE.gauge,
    either(
      [1 - 0.17 * frac, 0.25 + 0.71 * frac, 0.2 + 0.7 * frac, 1],
      [0.95, 0.97, 1, 1],
    ),
    frac,
  );
  // Stacked sub-bars under the HP bar: shield (blue) then fuel (amber).
  const subH = 1.2 * cellPy;
  const stackY = drawShipShieldSubBar(
    push,
    cycle,
    v.scx,
    barW,
    barY + barH / 2,
    subH,
    cellPy,
  );
  drawShipFuelSubBar(push, cycle, v.scx, barW, stackY, subH, cellPy);
  drawShipTeamDot(push, cycle, v.scx, barW, barH, barY, cellPx);
  drawShipRankPips(push, cycle, v.scx, barY, cellPy);
}

/** Times the size of the hull. */
const CROWN = 3.2;
const FORM_CROWN = 4.2;

/** What a core or a new form does round the hull, for as long as the hull takes
 * to grow it. It lies under the hull and under all shots. */
export const drawGrowth = (
  push: PushFn,
  { archetype, gear }: Pick<LightCycle, "archetype" | "gear">,
  run: Pick<RunState, "weapon" | "path"> | null | undefined,
  v: Pick<ShipVisual, "scx" | "scy" | "size">,
  cellPx: number,
): void => {
  if (!gear || !run) return;
  const { weapon = 1, path } = run;
  const crown = (level: number, age: number, size: number) => {
    const reach = size * v.size * cellPx;
    const tint: Rgba = [...gunRgb(path ?? archetype), 0.9];
    push(v.scx, v.scy, reach, reach, 0, SHAPE.growth, tint, level + age * 0.98);
  };
  const turned = Math.max(gear.pathA, gear.pathB) % 1;
  if (turned > 0) crown(0, turned, FORM_CROWN);
  if (weapon > gear.weapon && gear.weapon % 1 > 0)
    crown(Math.ceil(gear.weapon), gear.weapon % 1, CROWN);
};

// Controlled ship indicator: a pulsing cyan selection ring around the ship.
function drawShipControlledRing(
  push: PushFn,
  _cycle: LightCycle,
  v: ShipVisual,
  cellPx: number,
  cellPy: number,
  now: number,
  isControlled: boolean,
) {
  if (!isControlled) return;
  const pulse = 0.5 + 0.5 * Math.sin(now / 150);
  push(
    v.scx,
    v.scy,
    v.size * (1.6 + pulse * 0.25) * cellPx,
    v.size * (1.6 + pulse * 0.25) * Math.cos(v.pitch) * cellPy,
    0,
    SHAPE.ring,
    [0.2, 0.85, 1.0, 0.4 + 0.4 * pulse],
    now / 200, // turned in the shader: a quad that turns does not stay flat
  );
}

/** The pilot's exact centre while Focus is held: a white dot in a dark ring,
 * over the hull. Any light colour is lost on one of the hulls. */
export function drawFocusCore(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  world: World,
) {
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  if (!pilot || !world.controlKeys.focus) return;
  const disc = (size: number, color: Rgba) =>
    push(
      (pilot.x + 0.5) * cellPx,
      (pilot.y + 0.5) * cellPy,
      size * cellPx,
      size * cellPy,
      0,
      SHAPE.solid,
      color,
    );
  disc(3, [0.01, 0.02, 0.05, 0.9]);
  disc(1.4, [1, 1, 1, 1]);
}

/** Only a boss wears a form: a called thing is as large, but it is no boss. */
const isBoss = (cycle: LightCycle): boolean => cycle.form !== undefined;

// A horror shows its bar once wounded; a boss has the HUD bar instead.
const showsHpBar = (cycle: LightCycle): boolean =>
  !cycle.skin || (!isBoss(cycle) && cycle.hp < cycle.maxHp);

/** The core of a base is a station (forts.ts); only its ward is drawn here. */
const drawFortWard = (
  shieldInstances: Float32Array<ArrayBuffer>,
  shieldCount: number,
  core: LightCycle,
  cellPx: number,
  cellPy: number,
  now: number,
): number =>
  isWarded(core)
    ? drawShipShield(
        shieldInstances,
        shieldCount,
        { ...core, shield: 1, maxShield: 1 },
        computeShipVisual(core, cellPx, cellPy, now),
        cellPx,
      )
    : shieldCount;

// Renders one ship (shadow, exhaust, smoke, shield, hull, beam, HP bar) and
// returns the shield instance count after this ship's contribution.
function drawShip(
  push: PushFn,
  shieldInstances: Float32Array<ArrayBuffer>,
  shieldCount: number,
  ships: ShipBuckets,
  cycle: LightCycle,
  baseHp: Readonly<Record<string, number>>,
  cellPx: number,
  cellPy: number,
  now: number,
  showHp: boolean,
  isControlled: boolean,
  around: Around,
): number {
  const landed = landedOf(cycle);
  const zoom = zoomOf(cycle, isControlled, around) * (1 - 0.12 * landed);
  const v = computeShipVisual(cycle, cellPx, cellPy, now, zoom, around.floor);
  if (cycle.skin && !isBoss(cycle))
    drawHorrorHaze(
      push,
      cycle,
      v,
      cellPx,
      cellPy,
      around.carriers.has(cycle.id),
    );
  // A dying boss is the light, so it throws no shadow on it.
  else if (cycle !== around.corpse)
    for (const aside of placesOf(cycle))
      drawShipShadow(
        push,
        { ...v, scx: v.scx + aside * cellPx },
        cellPx,
        cellPy,
        1 - 0.7 * landed,
      );
  drawWheels(push, cycle, v, cellPx, cellPy, around);
  packShipPlumes(ships, cycle, v, cellPx, isControlled);
  drawShipDistressSmoke(push, cycle, v, cellPx, cellPy, now);
  const nextShieldCount = drawShipShield(
    shieldInstances,
    shieldCount,
    cycle,
    v,
    cellPx,
    isControlled,
  );
  drawShipControlledRing(push, cycle, v, cellPx, cellPy, now, isControlled);
  drawGrowth(push, cycle, around.run, v, cellPx);
  drawShipPrimed(push, cycle, v, baseHp, cellPx, cellPy, now);
  if (isControlled && cycle.gear)
    packPilotHull(ships, cycle, cycle.gear, v, cellPx, now);
  else packShipHull(ships, cycle, v, cellPx, now, around);
  drawShipStatusEffects(push, cycle, v, cellPx, cellPy, now);
  drawShipBeam(push, cycle, v, cellPx, cellPy);
  if (showHp && showsHpBar(cycle))
    drawShipHpBar(push, cycle, v, cellPx, cellPy);
  return nextShieldCount;
}

// Every ship flies its class hull (team tint + controlled ring carry the
// hero-vs-foe read that sprite-era role remapping used to fake).
/** The `rend` at which the body bursts: BURST_AT in ship.wgsl. */
const REND_BURST = 0.63;

/** How far a dead boss has come apart: 0 whole, 1 all of it torn off and burnt. */
export const rendOf = (dying: number): number =>
  dying < BOSS_BURST_GENS
    ? (REND_BURST * dying) / BOSS_BURST_GENS
    : REND_BURST +
      (1 - REND_BURST) *
        clamp01(
          (dying - BOSS_BURST_GENS) / (BOSS_CLEAR_GENS - BOSS_BURST_GENS),
        );

const DEATH_HEAT = 0.8; // past this a limb turns to one white bar
/** The light breaks out of it in four steps, and dies with the pieces. */
const deathHeat = (rend: number): number => {
  const k = (rend / REND_BURST) * 4;
  if (k >= 4)
    return DEATH_HEAT * (1 - 0.6 * ((rend - REND_BURST) / (1 - REND_BURST)));
  const f = clamp01((k % 1) * 3);
  return (DEATH_HEAT * (Math.floor(k) + f * f * (3 - 2 * f))) / 4;
};

/** A boss in its death throes: it writhes and swells until it bursts, slow as
 * something that size must be, then its pieces drift where they were thrown. */
export const dyingBody = (world: World): LightCycle | null => {
  const boss = world.boss;
  if (boss?.dying === undefined) return null;
  const { body, dying } = boss;
  const k = clamp01(dying / BOSS_BURST_GENS);
  const shake = dying < BOSS_BURST_GENS ? 0.3 + 1.5 * k : 0;
  return {
    ...body,
    x: body.x + Math.sin(dying * 0.95) * shake,
    y: body.y + Math.cos(dying * 0.75) * shake,
    angle: body.angle + Math.sin(dying * 0.16) * 0.24 * k,
    // Limbs trail behind a body speed, so this is what thrashes them.
    vx: body.vx * (1 - k) + Math.sin(dying * 0.2) * 2.4 * k,
    vy: body.vy * (1 - k) + Math.sin(dying * 0.26) * 2.4 * k,
    hp: 0,
    hitFlash: 0,
    bodyRadius: hitRadius(body) * (1 + 0.22 * k * k),
  };
};

const SIGIL_REACH = 1.5; // page radius, in drawn half-lengths

const DEATH_LIGHT: Rgba = [1, 0.8, 0.46, 1];
const DEATH_REACH = 3.4; // how far the shock runs, in drawn half-lengths

/** What was shut in the body: it shines out between the limbs as they go, then
 * leaves in one shock. One slow light, never a strobe. */
const drawDeathLight = (
  push: PushFn,
  body: LightCycle,
  dying: number,
  cellPx: number,
  cellPy: number,
): void => {
  const reach = drawnSize(body) * DEATH_REACH;
  push(
    (body.x + 0.5) * cellPx,
    (body.y + 0.5) * cellPy,
    reach * cellPx,
    reach * cellPy,
    0,
    SHAPE.blast,
    DEATH_LIGHT,
    BLAST.death * BLAST_SEEDS + rendOf(dying) * 0.98,
  );
};

/** Pages of their own: `crystal` and `sunken` in overlay.wgsl. */
const OWN_PAGE: Partial<Record<string, number>> = { elder: 5, dreamer: 6 };

/** How much of its page shows, and which one it is. The crawling chaos has none:
 * each of its masks brings its own light. */
const pageOf = (world: World, phase: number, body: LightCycle) => {
  const mask = body.skin === "chaos" ? maskOf(world) : 0;
  return mask
    ? [Math.min(1, mask), 1 + Math.max(1, mask)]
    : [
        risen(body) * openOf(body.stagePath),
        (OWN_PAGE[body.skin ?? ""] ?? 0) + Math.min(0.95, phase * 0.24),
      ];
};

/** The boss, or each of its pack: none of the three is the real one. */
const lordsOf = (world: World, { body, mini, dying }: StageBossState) =>
  mini && dying === undefined
    ? world.ships.items.filter((s) => isMini(world, s))
    : [body];

/** The lit page a boss stands against; it goes out with the body. */
export const drawBossPage = (
  push: PushFn,
  cellPx: number,
  cellPy: number,
  world: World,
): void => {
  const boss = world.boss;
  if (!boss) return;
  // The page flares while the body on it changes.
  const { moult } = boss.body;
  const flare =
    moult === undefined ? 0 : moultPose(clamp01(moult / MOULT_GENS)).heat;
  const reach = drawnSize(boss.body) * SIGIL_REACH * (1 + 0.16 * flare);
  const k = clamp01((boss.dying ?? 0) / BOSS_BURST_GENS);
  const places = lordsOf(world, boss).flatMap((s) =>
    placesOf(s).map((aside) => ({ ...s, x: s.x + aside })),
  );
  for (const body of places) {
    const [shown, page] = pageOf(world, boss.phase, body);
    if (k < 1)
      push(
        (body.x + 0.5) * cellPx,
        (body.y + 0.5) * cellPy,
        reach * cellPx,
        reach * cellPy,
        0,
        SHAPE.sigil,
        [
          1 + 0.7 * flare,
          1 + 0.5 * flare,
          1 + 0.2 * flare,
          shown * (1 - k * k),
        ],
        page,
      );
    if (boss.dying !== undefined)
      drawDeathLight(push, body, boss.dying, cellPx, cellPy);
  }
};

/** The beaten ships of the lost patrol, and the wreck of the last pilot: bare
 * hulls, under all that still fights. The lamplight behind them went out with
 * them. */
const drawDarkHulls = (
  push: PushFn,
  ships: ShipBuckets,
  hulls: readonly LightCycle[],
  cellPx: number,
  cellPy: number,
  now: number,
  around: Around,
): void => {
  for (const hull of hulls) {
    const zoom = hull.skin ? 1 : around.pilotZoom;
    const v = computeShipVisual(hull, cellPx, cellPy, now, zoom, around.floor);
    drawShipShadow(push, v, cellPx, cellPy);
    packShipHull(ships, hull, v, cellPx, now, around);
  }
};

const emptyBuckets = (ships: ShipBuckets): void => {
  for (const cls of HULL_IDS) {
    for (const tier of tiersOf(cls)) ships.counts[cls][tier] = 0;
  }
  ships.limbs.begin();
  ships.plumeCount = 0;
  ships.pilotClass = null;
};

const aroundOf = (
  world: World,
  pilot: LightCycle | undefined,
  corpse: LightCycle | null,
): Around => ({
  pilot,
  tell: tellOf(world),
  pulls: pullsOf(world, pilot),
  corpse,
  rend: rendOf(world.boss?.dying ?? 0),
  pilotZoom: pilotZoom(world),
  floor: floorOf(world),
  run: world.run,
  carriers: carriersOf(world),
  hatching: hatching(world),
});

/** The pilot comes last, so nothing of it hides under another hull. */
export function drawShips(
  push: PushFn,
  getCount: () => number,
  shieldInstances: Float32Array<ArrayBuffer>,
  ships: ShipBuckets,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
  dark: readonly LightCycle[],
  showHp: boolean,
): number {
  let shieldCount = 0;
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  emptyBuckets(ships);
  const corpse = dyingBody(world);
  const around = aroundOf(world, pilot, corpse);
  const others = world.ships.items.filter((s) => s !== pilot);
  const markPilot = () => {
    ships.pilotSprites = getCount();
    ships.pilotPlumes = ships.plumeCount;
  };
  drawDarkHulls(push, ships, dark, cellPx, cellPy, now, around);
  const bodies = [corpse, ...around.hatching.ships, ...others, pilot].filter(
    (s) => s != null,
  );
  for (const cycle of bodies) {
    if (cycle === pilot) markPilot();
    if (cycle.guards) {
      shieldCount = drawFortWard(
        shieldInstances,
        shieldCount,
        cycle,
        cellPx,
        cellPy,
        now,
      );
      continue;
    }
    const isControlled = cycle.id === world.controlledShipId;
    shieldCount = drawShip(
      push,
      shieldInstances,
      shieldCount,
      ships,
      cycle,
      world.baseHp,
      cellPx,
      cellPy,
      now,
      showHp,
      isControlled,
      around,
    );
  }
  // Nobody flies, or not yet: a pilot has its own hull from its first tick.
  if (!ships.pilotClass) markPilot();
  return shieldCount;
}
