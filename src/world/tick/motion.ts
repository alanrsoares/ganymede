import { angleTo, easeAngle, elastic, lerp, normalize } from "~/engine/physics";
import type { PilotMods } from "~/world/augments";
import { isAtEase } from "~/world/dock";
import { advanceAsteroid, advanceMissile } from "~/world/factory";
import { hasBaseObjective, inView } from "~/world/field";
import { isMoored, isWarded } from "~/world/forts";
import { BUFF_GENS, growGear } from "~/world/gear";
import { isHunter } from "~/world/hunter";
import { deltaX, deltaY, wrapX, wrapY } from "~/world/math";
import { isMini, isUnder } from "~/world/mini-boss";
import { scrollSpeed } from "~/world/scroll";
import { stagePathVelocity } from "~/world/stage";
import { flockSteer, fuelCarriers } from "~/world/steering";
import {
  BOOST_MULT,
  cruiseFor,
  DRONE_ORBIT_RADIUS,
  DRONE_ORBIT_SPEED,
  ENGAGE_RADIUS,
  FOCUS_SPEED_MULT,
  FUEL_BURN,
  FUEL_DRIFT_SPEED,
  LEAN_EASE,
  PICKUP_MAGNET_RADIUS,
  PICKUP_MAGNET_SPEED,
  PICKUP_VACUUM_LINE,
  PICKUP_VACUUM_SPEED,
  regenForLevel,
  SPEED_EASE_LVL,
  STICK_TURN_EASE,
  shipRadius,
  TURN_EASE_LVL,
} from "~/world/tuning";
import {
  ARENA,
  type Asteroid,
  type Bullet,
  CORE_KIND,
  type Drone,
  type LightCycle,
  type Mine,
  type Missile,
  type Mutable,
  type Pickup,
  type Projectile,
  type World,
} from "~/world/types";
import { gridNeighbors } from "./broadphase";
import type { TickCtx } from "./context";

export interface MotionState {
  rocks: Mutable<Asteroid>[];
  bubbles: Mutable<Pickup>[];
  shards: Mutable<Projectile>[];
  mines: Mutable<Mine>[];
  bullets: Mutable<Bullet>[];
  missiles: Mutable<Missile>[];
  drones: Mutable<Drone>[];
  projId: number;
  mineId: number;
  bulletId: number;
  missileId: number;
}

type BaseHp = Readonly<Record<string, number>>;

// Broad-phase cell band for flock neighbour queries = the widest per-ship range
// term (max engage radius). Every flock term re-gates to its own smaller radius.
const FLOCK_BAND = Math.max(...ENGAGE_RADIUS);

/** Cruise speed target: dead engine drifts slowly; else per-class cruise × boost. */
const shipCruise = (s: LightCycle, empty: boolean): number =>
  empty
    ? FUEL_DRIFT_SPEED
    : cruiseFor(s.archetype, s.level) * (s.boostTime > 0 ? BOOST_MULT : 1);

const clampAnalog = (sx: number, sy: number): [number, number] => {
  const len = Math.hypot(sx, sy);
  return len > 1 ? [sx / len, sy / len] : [sx, sy];
};

// The stick vector in the unit disk (zero when centred). An analog stick
// (`sx`, `sy`) takes precedence and keeps its sub-unit magnitude for fine
// micro-dodging/partial thrust; boolean keys normalise to unit length so a
// diagonal is not a free speed bonus in either control model.
const manualInput = (keys: World["controlKeys"]): [number, number] => {
  if (keys.sx || keys.sy) return clampAnalog(keys.sx ?? 0, keys.sy ?? 0);
  const ix = Number(keys.right) - Number(keys.left);
  const iy = Number(keys.down) - Number(keys.up);
  if (ix === 0 && iy === 0) return [0, 0];
  const len = Math.hypot(ix, iy);
  return [ix / len, iy / len];
};

/** Thrust the inertial model puts behind a fully-deflected stick. */
const MANUAL_THRUST = 3.5;

const getManualSteer = (keys: World["controlKeys"]): [number, number] => {
  const [ix, iy] = manualInput(keys);
  return [ix * MANUAL_THRUST, iy * MANUAL_THRUST];
};

/** Steering acceleration: none when out of fuel, else the flocking/AI steer. */
const shipAccel = (
  s: LightCycle,
  empty: boolean,
  world: World,
  baseHp: BaseHp,
  neighbors: readonly LightCycle[],
  carriers: readonly LightCycle[],
): [number, number] => {
  if (empty) return [0, 0];
  if (world.controlledShipId === s.id) {
    return getManualSteer(world.controlKeys);
  }
  return flockSteer(
    s,
    world.ships.items,
    world.asteroids.items,
    world.pickups.items,
    baseHp,
    world.rally,
    s.level,
    world.age,
    neighbors,
    carriers,
    hasBaseObjective(world),
  );
};

/** Advance one ship `steps` gens: steer, cruise-regulate, move, decay timers. */
// Where a ship lands this step. The pilot alone is walled into the field — a
// no-op on a wrapping one, so it only bites on a scroll stage, where it keeps
// them on screen (and carried along by the window) without caging the enemies.
const nextPosition = (
  s: Mutable<LightCycle>,
  world: World,
  dx: number,
  dy: number,
): { x: number; y: number } => {
  const x = wrapX(s.x + dx);
  const y = wrapY(s.y + dy);
  if (world.controlledShipId !== s.id) return { x, y };
  return inView(world, { x, y }, shipRadius(s.level));
};

// Where a ship is going this step: velocity plus the heading the hull points
// along (they part company only when a direct-control stick is centred).
interface Velocity {
  vx: number;
  vy: number;
  hx: number;
  hy: number;
  /** How hard a direct stick is pushed, 0..1: a light push turns slowly. */
  push?: number;
  /** The part of `vy` that is the stage moving, which leans nobody. */
  drift?: number;
}

/**
 * Inertial flight — every AI ship, and the pilot under the "inertial" model.
 * Steering is thrust: it bends the existing velocity, and speed is eased back
 * toward cruise every step, so a ship always carries momentum through a turn
 * and never comes to a stop.
 */
const inertialVelocity = (
  s: LightCycle,
  ax: number,
  ay: number,
  cruise: number,
  steps: number,
): Velocity => {
  const speedEase = SPEED_EASE_LVL[s.level - 1] ?? 0.08;
  const sp = Math.hypot(s.vx, s.vy) || cruise;
  const [hx, hy] = normalize(
    [s.vx + ax * steps, s.vy + ay * steps],
    [s.dx, s.dy],
  );
  const nextSp = lerp(sp, cruise, Math.min(1, speedEase * steps));
  return { vx: hx * nextSp, vy: hy * nextSp, hx, hy };
};

/**
 * Direct flight (#29) — the classic vertical shmup: the stick *is* velocity.
 * Full speed on press, dead stop on release, nothing accumulated in between.
 *
 * Two details keep "stopped" honest. The heading holds when the stick is
 * centred, so a parked hull keeps its nose where the pilot last pointed it
 * rather than snapping to a default. Only in a stage's corridor does it come
 * back to face up-stage, where the guns fire. And on a scroll stage the window
 * is moving underneath, so stopped has to mean stopped *on screen*: a centred
 * stick rides the stage at its own rate instead of sliding off the trailing edge.
 */
const directVelocity = (
  s: LightCycle,
  world: World,
  cruise: number,
): Velocity => {
  const [ix, iy] = manualInput(world.controlKeys);
  // Whatever the stage is doing this tick, including the part-rate easing at
  // either end of a flip beat — a brake the pilot has to fight is not a stop.
  const drift = -scrollSpeed(world);
  const still = ix === 0 && iy === 0;
  const corridor =
    world.config.format === "scroll" && world.flip?.phase !== "fight";
  const rest: [number, number] = corridor ? [0, -1] : [s.dx, s.dy];
  // Heading stays unit-length even at partial analog tilt.
  const [hx, hy] = still ? rest : normalize([ix, iy], rest);
  const speed = world.controlKeys.focus ? cruise * FOCUS_SPEED_MULT : cruise;
  return {
    vx: ix * speed,
    vy: iy * speed + drift,
    hx,
    hy,
    push: still ? 1 : Math.hypot(ix, iy),
    drift,
  };
};

/**
 * Tank after this step. A scroll stage burns nothing: it has no bases to dock
 * at and no pads to sip from, so a burning tank there is a countdown to a dead
 * engine wedged against the trailing edge of the window with no way back. Fuel
 * stays a real resource in the arena, where there is somewhere to refill it,
 * and abilities still spend it on a stage — only thrust is free.
 */
const burnFuel = (s: LightCycle, world: World, steps: number): number =>
  world.config.format === "scroll"
    ? s.fuel
    : Math.max(0, s.fuel - FUEL_BURN * steps);

const followsStagePath = (
  s: LightCycle,
  world: World,
  manual: boolean,
  empty: boolean,
): boolean =>
  !manual &&
  !empty &&
  s.stagePath !== undefined &&
  world.config.format === "scroll" &&
  (world.flip?.phase !== "fight" ||
    isHunter(s) ||
    isUnder(s) ||
    isMini(world, s));

/** Share of its speed that a ship loses each gen in a full hold. Without it the
 * inertial model would never stop there. It grows with the hold, so a pilot who
 * only coasts over a pad for a moment keeps their speed. */
const DOCK_BRAKE = 0.2;

const resolveVelocity = (
  s: LightCycle,
  world: World,
  empty: boolean,
  manual: boolean,
  onStagePath: boolean,
  cruise: number,
  baseHp: BaseHp,
  steps: number,
  neighbors: readonly LightCycle[],
  carriers: readonly LightCycle[],
): Velocity => {
  if (manual && s.dock && (empty || isAtEase(world.controlKeys))) {
    const k = (1 - DOCK_BRAKE * s.dock.hold) ** steps;
    return { vx: s.vx * k, vy: s.vy * k, hx: s.dx, hy: s.dy };
  }
  if (manual && !empty && world.controlModel === "direct") {
    return directVelocity(s, world, cruise);
  }
  if (onStagePath) return stagePathVelocity(s, world, cruise);
  const [ax, ay] = shipAccel(s, empty, world, baseHp, neighbors, carriers);
  return inertialVelocity(s, ax, ay, cruise, steps);
};

const regenHp = (
  s: LightCycle,
  world: World,
  piloted: boolean,
  mods: PilotMods,
  steps: number,
): number =>
  world.boss?.shipId === s.id || isMoored(s)
    ? s.hp
    : Math.min(
        s.maxHp,
        s.hp + regenForLevel(s.level) * (piloted ? mods.regenMul : 1) * steps,
      );

// Where the nose points and how far the hull leans. The lean is eased because a
// direct stick changes velocity in one step, and a hull that snaps over with it
// reads as a glitch.
const attitude = (
  s: LightCycle,
  { vx, vy, hx, hy, push, drift = 0 }: Velocity,
  turnEase: number,
  cruise: number,
  steps: number,
) => {
  const ease = push === undefined ? turnEase : STICK_TURN_EASE * push;
  const angle = easeAngle(
    s.angle,
    angleTo([hx, hy]),
    Math.min(1, ease * steps),
  );
  const across =
    (vx * Math.cos(angle) - (vy - drift) * Math.sin(angle)) / cruise;
  const lean = lerp(s.lean ?? 0, across, Math.min(1, LEAN_EASE * steps));
  return { dx: hx, dy: hy, angle, lean };
};

/** Who flies with the pilot now, for the hull that answers to it. The wing of
 * the Brood card is always there, so only a ship more than that is a muster. */
const escortOf = (s: LightCycle, world: World, { wingSize }: PilotMods) => ({
  muster:
    world.ships.items.filter((a) => a.droneShip && a.colorName === s.colorName)
      .length > wingSize,
  drones: world.drones.items.some(
    (d) => d.ownerId === s.id && d.life > BUFF_GENS,
  ),
});

const advanceShip = (
  s: LightCycle,
  world: World,
  mods: PilotMods,
  baseHp: BaseHp,
  steps: number,
  neighbors: readonly LightCycle[],
  carriers: readonly LightCycle[],
): Mutable<LightCycle> => {
  // Out of fuel = dead engine: no thrust, just a slow aimless drift like a
  // power-up orb — defenseless flotsam until it's tugged home or picked off.
  const empty = s.fuel <= 0;
  // Only the piloted arcade ship carries the run's speed/regen mods; everyone
  // else (and all of autobattle) advances at 1×.
  const piloted = world.run != null && world.controlledShipId === s.id;
  const cruise = shipCruise(s, empty) * (piloted ? mods.speedMul : 1);
  const manual = world.controlledShipId === s.id;
  const onStagePath = followsStagePath(s, world, manual, empty);
  const turnEase =
    manual || onStagePath ? 0.35 : (TURN_EASE_LVL[s.level - 1] ?? 0.14);
  const velocity = resolveVelocity(
    s,
    world,
    empty,
    manual,
    onStagePath,
    cruise,
    baseHp,
    steps,
    neighbors,
    carriers,
  );
  const { vx, vy } = velocity;
  const beamTime = s.beamActive ? s.beamTime - steps : s.beamTime;
  return {
    ...s,
    ...nextPosition(s, world, vx * steps, vy * steps),
    ...(onStagePath && s.stagePath
      ? { stagePath: { ...s.stagePath, age: s.stagePath.age + steps } }
      : {}),
    ...(manual && {
      gear: growGear(s, { ...world.run, ...escortOf(s, world, mods) }, steps),
    }),
    vx,
    vy,
    ...attitude(s, velocity, turnEase, cruise, steps),
    beamTime,
    beamActive: s.beamActive && beamTime > 0,
    hitCooldown: Math.max(0, s.hitCooldown - steps),
    hitFlash: Math.max(0, s.hitFlash - steps),
    overchargeTime: Math.max(0, s.overchargeTime - steps),
    invulnTime: Math.max(0, s.invulnTime - steps),
    forceFieldTime: Math.max(0, s.forceFieldTime - steps),
    hp: regenHp(s, world, piloted, mods, steps),
    boostTime: Math.max(0, s.boostTime - steps),
    portalCooldown: Math.max(0, s.portalCooldown - steps),
    fireCooldown: Math.max(0, s.fireCooldown - steps),
    fuel: burnFuel(s, world, steps),
  };
};

/** Resolve one overlapping rock pair: elastic bounce + positional separation. */
const bounceRocks = (a: Mutable<Asteroid>, b: Mutable<Asteroid>): void => {
  const nx = deltaX(a.x, b.x);
  const ny = deltaY(a.y, b.y);
  const rad = a.size + b.size;
  const dist = Math.hypot(nx, ny);
  if (dist >= rad || dist < 1e-3) return;
  const ma = a.size * 3;
  const mb = b.size * 3;
  const [av, bv] = elastic([a.vx, a.vy], [b.vx, b.vy], [nx, ny], ma, mb);
  a.vx = av[0];
  a.vy = av[1];
  b.vx = bv[0];
  b.vy = bv[1];
  const ux = nx / dist;
  const uy = ny / dist;
  const overlap = rad - dist;
  const aShare = mb / (ma + mb);
  const bShare = ma / (ma + mb);
  a.x = wrapX(a.x - ux * overlap * aShare);
  a.y = wrapY(a.y - uy * overlap * aShare);
  b.x = wrapX(b.x + ux * overlap * bShare);
  b.y = wrapY(b.y + uy * overlap * bShare);
};

/** Pairwise asteroid collisions (O(n²); n = NUM_ASTEROIDS is small). */
const collideRocks = (rocks: Mutable<Asteroid>[]): void => {
  for (let i = 0; i < rocks.length; i++) {
    for (let j = i + 1; j < rocks.length; j++) bounceRocks(rocks[i], rocks[j]);
  }
};

const stepBubble = (
  p: Pickup,
  world: World,
  pilot: LightCycle | undefined,
  vacuum: boolean,
  steps: number,
): Mutable<Pickup> => {
  const life = p.life !== undefined ? { life: p.life - steps } : {};
  if (pilot && world.config.format === "scroll") {
    const dx = deltaX(p.x, pilot.x);
    const dy = deltaY(p.y, pilot.y);
    const d = Math.hypot(dx, dy);
    // A core comes from any distance: a missed one would cost the whole campaign.
    const pulled = vacuum || p.kind === CORE_KIND || d <= PICKUP_MAGNET_RADIUS;
    if (d > 0.5 && pulled) {
      const pull = (vacuum ? PICKUP_VACUUM_SPEED : PICKUP_MAGNET_SPEED) * steps;
      const move = Math.min(d, pull) / d;
      return {
        ...p,
        x: wrapX(p.x + dx * move),
        y: wrapY(p.y + dy * move),
        ...life,
      };
    }
  }
  return {
    ...p,
    x: wrapX(p.x + p.vx * steps),
    y: wrapY(p.y + p.vy * steps),
    ...life,
  };
};

const advanceBubbles = (
  world: World,
  pilot: LightCycle | undefined,
  steps: number,
): Mutable<Pickup>[] => {
  const vacuum =
    pilot !== undefined &&
    world.config.format === "scroll" &&
    (!world.controlKeys.space ||
      pilot.y < world.scrollY + ARENA.h * PICKUP_VACUUM_LINE);
  return world.pickups.items
    .map((p) => stepBubble(p, world, pilot, vacuum, steps))
    .filter((p) => p.life === undefined || p.life > 0);
};

const advanceShards = (world: World, steps: number): Mutable<Projectile>[] =>
  world.projectiles.items
    .map((p) => ({
      ...p,
      x: wrapX(p.x + p.vx * steps),
      y: wrapY(p.y + p.vy * steps),
      spin: p.spin + p.spinRate * steps,
      life: p.life - steps,
    }))
    .filter((p) => p.life > 0);

const advanceMines = (world: World, steps: number): Mutable<Mine>[] =>
  world.mines.items
    .map((m) => ({
      ...m,
      arm: Math.max(0, m.arm - steps),
      life: m.life - steps,
      spin: m.spin + m.spinRate * steps,
    }))
    .filter((m) => m.life > 0);

/** How far a seeking bolt sees. */
const SEEK_REACH = 170;

const seekTurn = (
  b: Bullet,
  ships: readonly LightCycle[],
  most: number,
): number => {
  let best = SEEK_REACH * SEEK_REACH;
  let turn = 0;
  // Only what is on screen, can be hurt, and was not struck yet.
  const prey = ships.filter(
    (s) =>
      s.colorName !== b.team &&
      s.y > ARENA.y0 &&
      !isWarded(s) &&
      !b.struck?.includes(s.id),
  );
  for (const s of prey) {
    const dx = deltaX(b.x, s.x);
    const dy = deltaY(b.y, s.y);
    const d2 = dx * dx + dy * dy;
    if (d2 >= best) continue;
    best = d2;
    turn = easeAngle(b.angle, angleTo([dx, dy]), 1) - b.angle;
  }
  return Math.max(-most, Math.min(most, turn));
};

/** Bend the path of a bolt that curls or seeks (arsenal.ts). */
const steerBullet = (
  b: Bullet,
  ships: readonly LightCycle[],
  steps: number,
): Bullet => {
  const { seek = 0, curl = 0 } = b.traits ?? {};
  if (!seek && !curl) return b;
  const turn = curl * steps + (seek ? seekTurn(b, ships, seek * steps) : 0);
  const angle = b.angle + turn;
  const speed = Math.hypot(b.vx, b.vy);
  return {
    ...b,
    angle,
    vx: Math.sin(angle) * speed,
    vy: Math.cos(angle) * speed,
  };
};

const advanceBullets = (
  world: World,
  ships: readonly LightCycle[],
  steps: number,
): Mutable<Bullet>[] =>
  world.bullets.items
    .map((was) => {
      const b = steerBullet(was, ships, steps);
      return {
        ...b,
        x: wrapX(b.x + b.vx * steps),
        y: wrapY(b.y + b.vy * steps),
        life: b.life - steps,
      };
    })
    .filter((b) => b.life > 0);

const advanceMissiles = (
  world: World,
  shipById: Map<number, Mutable<LightCycle>>,
  steps: number,
): Mutable<Missile>[] =>
  world.missiles.items
    .map((m) => ({ ...advanceMissile(m, shipById.get(m.targetId), steps) }))
    .filter((m) => m.life > 0);

// Escort drones ride their owner: re-anchor to the (moved) owner each gen on an
// orbit ring, tick down life + fire cooldown, and dissipate when the timer runs
// out or the owner is gone. Firing itself happens in resolveInteractions.
const advanceDrones = (
  drones: readonly Drone[],
  shipById: Map<number, Mutable<LightCycle>>,
  steps: number,
): Mutable<Drone>[] => {
  const out: Mutable<Drone>[] = [];
  for (const d of drones) {
    const owner = shipById.get(d.ownerId);
    if (!owner) continue; // owner gone → drone dissipates
    const life = d.life - steps;
    if (life <= 0) continue;
    const phase = d.phase + DRONE_ORBIT_SPEED * steps;
    const r = shipRadius(owner.level) + DRONE_ORBIT_RADIUS;
    out.push({
      ...d,
      phase,
      x: wrapX(owner.x + Math.cos(phase) * r),
      y: wrapY(owner.y + Math.sin(phase) * r),
      life,
      fireCooldown: Math.max(0, d.fireCooldown - steps),
    });
  }
  return out;
};

/** Advance every entity for `steps` generations; returns mutable copies for collision. */
export const advanceMotion = (ctx: TickCtx): MotionState => {
  const { world, steps } = ctx;

  // Broad-phase the range-limited flock terms: one grid over ship positions at
  // the max engage radius. Returns null (→ brute full-array scan) when the arena
  // is too small to grid, e.g. the default 480×270 field — so behaviour there is
  // unchanged; the grid only engages in the large arenas high ship counts need.
  const ships = world.ships.items;
  const nbr = gridNeighbors(ships, ARENA, FLOCK_BAND);
  // Pre-filter fuel-capable carriers once so each ship's nearest-fuel-source scan
  // is O(carriers) instead of O(ships) (carriers ≪ ships) — the last O(n²) term.
  const carriers = fuelCarriers(ships);
  ctx.moved = ships.map((s, i) =>
    advanceShip(
      s,
      world,
      ctx.mods,
      ctx.baseHp,
      steps,
      nbr ? nbr[i].map((j) => ships[j]) : ships,
      carriers,
    ),
  );

  const rocks: Mutable<Asteroid>[] = world.asteroids.items.map((a) => ({
    ...advanceAsteroid(a, steps),
  }));
  collideRocks(rocks.filter((r) => !r.moored));

  const shipById = new Map(ctx.moved.map((s) => [s.id, s]));
  const pilot =
    world.controlledShipId !== null
      ? shipById.get(world.controlledShipId)
      : undefined;

  return {
    rocks,
    bubbles: advanceBubbles(world, pilot, steps),
    shards: advanceShards(world, steps),
    mines: advanceMines(world, steps),
    bullets: advanceBullets(world, ctx.moved, steps),
    missiles: advanceMissiles(world, shipById, steps),
    drones: advanceDrones(world.drones.items, shipById, steps),
    projId: world.projectiles.nextId,
    mineId: world.mines.nextId,
    bulletId: world.bullets.nextId,
    missileId: world.missiles.nextId,
  };
};
