import { capExcept, type EntityList, retain, spawn } from "~/engine/entities";
import { nextInt, type Seed } from "~/engine/rng";
import { rollAsteroid, rollMany, rollPickup } from "~/world/factory";
import { isHunter } from "~/world/hunter";
import { resolveLock } from "~/world/lock";
import { inField } from "~/world/math";
import {
  BREAK_KILL_CHARGE,
  BREAK_MAX_CHARGE,
  BULLET_CANCEL_ORB_CAP,
  BULLET_CANCEL_ORB_LIFE,
  BULLET_CANCEL_ORB_SPEED,
  burstLife,
  CHAIN_WINDOW_GENS,
  CHAIN_WINDOW_WAVE_GENS,
  chainMultiplier,
  EXPLOSION_VARIANTS,
  GRAZE_BREAK_CHARGE,
  GRAZE_CHAIN_GENS,
  MAX_ARCADE_SHIPS,
  MAX_SCROLL_SHIPS,
  MAX_SHIPS,
  NUM_ASTEROIDS,
  NUM_PICKUPS,
  SCORE_GRAZE,
  SCORE_KILL,
} from "~/world/tuning";
import {
  ARCADE_PICKUP_KINDS,
  type Asteroid,
  BURST_SHIELD,
  type Burst,
  type Drone,
  type LightCycle,
  MAX_WEAPON,
  type MatchConfig,
  PICKUP_KINDS,
  type Pickup,
  type Rgb,
  type RunState,
  type World,
  XP_ORB_KIND,
} from "~/world/types";
import type { BurstSpec, TickCtx } from "./context";
import type { HazardState } from "./hazard-collisions";
import type { InteractionState } from "./interactions";
import type { MotionState } from "./motion";
import type { ProjectileState } from "./projectiles";

/** Spawn this tick's queued bursts, then drop any that have finished playing. */
const commitBursts = (
  base: EntityList<Burst>,
  specs: readonly BurstSpec[],
  now: number,
  seed: Seed,
): [EntityList<Burst>, Seed] => {
  let bursts = base;
  let s = seed;
  for (const b of specs) {
    const [variant, s2] = nextInt(s, EXPLOSION_VARIANTS);
    s = s2;
    bursts = spawn(bursts, (id) => ({
      id,
      x: b.x,
      y: b.y,
      start: now,
      variant,
      kind: b.kind,
      rgb: b.rgb,
      rot: b.rot,
      x2: b.x2,
      y2: b.y2,
      gore: b.gore,
      points: b.points,
      look: b.look,
      reach: b.reach,
    }));
  }
  return [retain(bursts, (b) => now - b.start < burstLife(b)), s];
};

/** Top a survivor pool back up to `target` with seed-rolled fresh entities. */
const refillPool = <T>(
  kept: T[],
  base: number,
  target: number,
  seed: Seed,
  roll: (seed: Seed, id: number) => [T, Seed],
): [{ items: T[]; nextId: number }, Seed] => {
  const [fresh, s] = rollMany(
    Math.max(0, target - kept.length),
    seed,
    (sd, i) => roll(sd, base + i),
  );
  return [{ items: [...kept, ...fresh], nextId: base + fresh.length }, s];
};

/**
 * Once reinforcements stop, a lone surviving team wins (empty field = draw).
 * An "endless" match never decides — it runs until reset.
 */
const decideWinner = (
  current: string | null,
  nextAge: number,
  ships: readonly LightCycle[],
  config: MatchConfig,
): string | null => {
  // Only a standard match is decided here. A stage latches its own winner on
  // the clear (see world/stage.ts), so pass that through rather than wipe it.
  if (config.format !== "standard") return current;
  if (current !== null || nextAge < config.reinforceGens) return current;
  const teams = new Set(ships.map((s) => s.colorName));
  return teams.size <= 1 ? ([...teams][0] ?? "draw") : null;
};

const decayRally = (world: World, steps: number): World["rally"] => {
  if (!world.rally) return null;
  const ttl = world.rally.ttl - steps;
  return ttl > 0 ? { ...world.rally, ttl } : null;
};

// One cull rule for the whole world: anything that has drifted out of the
// inflated field rect is gone. On a torus `inField` is always true, so every
// filter below is a no-op for autobattle and arcade — the scroll stage is the
// only topology with an outside to fall off.
const onField = <T extends { x: number; y: number }>(e: T): boolean =>
  inField(e.x, e.y);

/** The transient entity pools (shards, mines, bullets, missiles), survivors kept. */
const retainPools = (
  motion: MotionState,
  hazards: HazardState,
  interactions: InteractionState,
  projectiles: ProjectileState,
) => ({
  projectiles: {
    items: motion.shards.filter(
      (f) => !hazards.removedShards.has(f.id) && onField(f),
    ),
    nextId: motion.projId,
  },
  mines: {
    items: motion.mines.filter(
      (m) => !interactions.removedMines.has(m.id) && onField(m),
    ),
    nextId: motion.mineId,
  },
  bullets: {
    items: motion.bullets.filter(
      (b) => !projectiles.removedBullets.has(b.id) && onField(b),
    ),
    nextId: motion.bulletId,
  },
  missiles: {
    items: motion.missiles.filter(
      (m) => !projectiles.removedMissiles.has(m.id) && onField(m),
    ),
    nextId: motion.missileId,
  },
});

// Commit escort drones: motion advanced/expired the existing ones; new ones
// queued by drone pickups get their ids here. Any whose owner died this tick drop.
const commitDrones = (ctx: TickCtx, motion: MotionState): EntityList<Drone> => {
  const base = ctx.world.drones.nextId;
  const fresh = ctx.spawnedDrones.map((d, i) => ({ ...d, id: base + i }));
  return {
    items: [...motion.drones, ...fresh].filter(
      (d) => !ctx.removed.has(d.ownerId) && onField(d),
    ),
    nextId: base + fresh.length,
  };
};

// Ships the trim must never evict: the piloted ship and (in arcade) any
// player-team ship, summons included — trimming one reads downstream as a death.
const trimProtected =
  (world: World) =>
  (s: LightCycle): boolean =>
    s.id === world.controlledShipId ||
    (world.config.run?.playerTeam !== undefined &&
      s.colorName === world.config.run.playerTeam);

// Scenery culls and refills through one pool per kind: a rock or bubble that
// falls behind the camera is replaced by one rolled onto the live field's edge,
// which is spawn-ahead for free (see rollAsteroid). On a torus nothing is ever
// culled, so both pools behave exactly as they always have.
const isCleanScrollCorridor = (world: World): boolean =>
  world.config.format === "scroll" &&
  world.config.run?.stage !== undefined &&
  world.flip?.phase !== "fight";

/** A stage's brawl gets its pickups once. They come to a pilot who holds fire,
 * so an endless pool of them won the brawl for one who did nothing. */
const pickupTarget = ({ flip }: World): number =>
  flip && flip.gens > 0 ? 0 : NUM_PICKUPS;

const commitScenery = (
  ctx: TickCtx,
  motion: MotionState,
  hazards: HazardState,
  interactions: InteractionState,
  seed0: Seed,
): [{ asteroids: EntityList<Asteroid>; pickups: EntityList<Pickup> }, Seed] => {
  const { world } = ctx;
  const liveRocks = motion.rocks.filter(
    (r) => !hazards.removedRocks.has(r.id) && onField(r),
  );
  const surviving = motion.bubbles.filter(
    (p) => !interactions.takenPickups.has(p.id) && onField(p),
  );
  if (isCleanScrollCorridor(world)) {
    let nextPickupId = world.pickups.nextId;
    const spawnedOrbs: Pickup[] = ctx.spawnedPickups.map((p) => ({
      ...p,
      id: nextPickupId++,
    }));
    return [
      {
        asteroids: { items: liveRocks, nextId: world.asteroids.nextId },
        pickups: {
          items: [...surviving, ...spawnedOrbs],
          nextId: nextPickupId,
        },
      },
      seed0,
    ];
  }
  const [asteroids, sRocks] = refillPool(
    liveRocks,
    world.asteroids.nextId,
    NUM_ASTEROIDS,
    seed0,
    rollAsteroid,
  );
  // A piloted run adds the muster kind (9) to the pool; autobattle keeps kinds
  // 0..8, so its pickup rolls — and the golden characterization — are unchanged.
  // Temporary XP orbs ejected from the center pad live alongside the pool so
  // they neither starve normal power-ups nor trigger refills when they expire.
  const pickupKinds = world.run ? ARCADE_PICKUP_KINDS : PICKUP_KINDS;
  const poolPickups = surviving.filter((p) => p.kind !== XP_ORB_KIND);
  const xpOrbs = surviving.filter((p) => p.kind === XP_ORB_KIND);
  const [refilled, seed] = refillPool(
    poolPickups,
    world.pickups.nextId,
    pickupTarget(world),
    sRocks,
    (sd, id) => rollPickup(sd, id, pickupKinds),
  );
  let nextPickupId = refilled.nextId;
  const spawnedOrbs: Pickup[] = ctx.spawnedPickups.map((p) => ({
    ...p,
    id: nextPickupId++,
  }));
  const pickups: EntityList<Pickup> = {
    items: [...refilled.items, ...xpOrbs, ...spawnedOrbs],
    nextId: nextPickupId,
  };
  return [{ asteroids, pickups }, seed];
};

/** Time left on the chain: a kill refills it, a graze puts some back. */
const chainTimerAfter = (
  run: RunState,
  ctx: TickCtx,
  window: number,
): number => {
  const left = run.chainTimer ?? 0;
  if (ctx.kills > 0) return window;
  if (ctx.grazes > 0 && left > 0) {
    return Math.min(window, left + ctx.grazes * GRAZE_CHAIN_GENS);
  }
  return Math.max(0, left - ctx.steps);
};

const breakChargeAfter = (run: RunState, ctx: TickCtx): number =>
  (run.weapon ?? 1) + ctx.cores > MAX_WEAPON
    ? BREAK_MAX_CHARGE
    : Math.min(
        BREAK_MAX_CHARGE,
        (run.breakCharge ?? 0) +
          ctx.kills * BREAK_KILL_CHARGE +
          ctx.grazes * GRAZE_BREAK_CHARGE,
      );

/** What only a stage run carries. */
const stageGains = (run: RunState, ctx: TickCtx): Partial<RunState> => ({
  breakCharge: breakChargeAfter(run, ctx),
  weapon: Math.min(MAX_WEAPON, (run.weapon ?? 1) + ctx.cores),
});

const commitRun = (ctx: TickCtx): World["run"] => {
  const { run, config } = ctx.world;
  if (!run) return run;
  const scroll = config.format === "scroll";
  const window = scroll ? CHAIN_WINDOW_GENS : CHAIN_WINDOW_WAVE_GENS;
  const chainTimer = chainTimerAfter(run, ctx, window);
  const gained = ctx.kills + ctx.grazes + ctx.cores;
  if (!gained && chainTimer === (run.chainTimer ?? 0)) return run;
  const chain = chainTimer === 0 ? 0 : (run.chain ?? 0) + ctx.kills;
  return {
    ...run,
    kills: run.kills + ctx.kills,
    grazes: (run.grazes ?? 0) + ctx.grazes,
    chain,
    chainTimer,
    maxChain: Math.max(run.maxChain ?? 0, chain),
    ...(scroll && stageGains(run, ctx)),
  };
};

/** Pay the chain's share of this tick's kills and grazes, then write what the
 * kills came to on the last one, where the number pops. */
const settleScore = (ctx: TickCtx, run: World["run"]): void => {
  const team = ctx.world.config.run?.playerTeam;
  if (!team || !run) return;
  const mult = chainMultiplier(run.chain ?? 0);
  ctx.score[team] =
    (ctx.score[team] ?? 0) + (mult - 1) * SCORE_KILL * ctx.kills;
  const last = ctx.burstAt.findLast((b) => b.bounty);
  const earned = ctx.score[team] - (ctx.world.score[team] ?? 0);
  if (last && earned > 0) last.points = earned;
  ctx.score[team] += mult * SCORE_GRAZE * ctx.grazes;
};

const CANCEL_GOLD: Rgb = [1.0, 0.85, 0.35];

const isAnchorShip = (s: LightCycle, playerTeam: string | undefined): boolean =>
  s.colorName !== playerTeam &&
  (s.archetype === "heavy" ||
    (s.emitter !== undefined && s.emitter !== "aimed"));

const killedAnchors = (ctx: TickCtx): Set<number> => {
  const playerTeam = ctx.world.config.run?.playerTeam;
  const anchors = new Set<number>();
  for (const s of ctx.moved) {
    if (ctx.removed.has(s.id) && isAnchorShip(s, playerTeam)) anchors.add(s.id);
  }
  return anchors;
};

/**
 * Blue Revolver–style bullet-cancel payoff on scroll stages: destroying an
 * anchor enemy (a heavy or any ship carrying a stage emitter) erases all of its
 * live bullets and converts up to BULLET_CANCEL_ORB_CAP of them into XP orbs.
 */
const cancelAnchorBullets = (
  ctx: TickCtx,
  motion: MotionState,
  projectiles: ProjectileState,
): void => {
  if (ctx.world.config.format !== "scroll" || ctx.removed.size === 0) return;
  const anchors = killedAnchors(ctx);
  if (anchors.size === 0) return;
  let orbs = 0;
  for (const b of motion.bullets) {
    if (!anchors.has(b.owner) || projectiles.removedBullets.has(b.id)) continue;
    projectiles.removedBullets.add(b.id);
    ctx.burstAt.push({
      x: Math.floor(b.x),
      y: Math.floor(b.y),
      kind: BURST_SHIELD,
      rgb: CANCEL_GOLD,
    });
    if (orbs >= BULLET_CANCEL_ORB_CAP) continue;
    ctx.spawnedPickups.push({
      x: b.x,
      y: b.y,
      vx: 0,
      vy: BULLET_CANCEL_ORB_SPEED,
      kind: XP_ORB_KIND,
      bob: (b.id * 1.618) % (Math.PI * 2),
      life: BULLET_CANCEL_ORB_LIFE,
    });
    orbs += 1;
  }
};

const shipCapFor = (world: World): number =>
  world.config.format === "scroll"
    ? MAX_SCROLL_SHIPS
    : world.run
      ? MAX_ARCADE_SHIPS
      : MAX_SHIPS;

const commitShips = (ctx: TickCtx): EntityList<LightCycle> => {
  const keep = trimProtected(ctx.world);
  // A night-gaunt that has left the window has gone home.
  const survivors = ctx.moved.filter(
    (s) => !ctx.removed.has(s.id) && (onField(s) || (keep(s) && !isHunter(s))),
  );
  return capExcept(
    { items: [...survivors, ...ctx.spawned], nextId: ctx.nextId },
    shipCapFor(ctx.world),
    keep,
  );
};

/** Commit entity pools, bursts, respawns, and match outcome after all phases. */
export const finalizeTick = (
  ctx: TickCtx,
  motion: MotionState,
  hazards: HazardState,
  interactions: InteractionState,
  projectiles: ProjectileState,
): World => {
  cancelAnchorBullets(ctx, motion, projectiles);
  const { world, steps, now } = ctx;
  const ships = commitShips(ctx);
  const nextRun = commitRun(ctx);
  settleScore(ctx, nextRun);
  const [bursts, sBursts] = commitBursts(
    world.bursts,
    ctx.burstAt,
    now,
    ctx.seed,
  );
  const [{ asteroids, pickups }, seed] = commitScenery(
    ctx,
    motion,
    hazards,
    interactions,
    sBursts,
  );
  const nextAge = world.age + steps;

  return {
    ships,
    bursts,
    asteroids,
    pickups,
    drones: commitDrones(ctx, motion),
    ...retainPools(motion, hazards, interactions, projectiles),
    seed,
    score: ctx.score,
    baseHp: ctx.baseHp,
    centerPadHits: ctx.centerPadHits,
    rally: decayRally(world, steps),
    age: nextAge,
    winner: decideWinner(world.winner, nextAge, ships.items, world.config),
    config: world.config,
    run: nextRun,
    // The stage was advanced before the tick ran (see world/scroll.ts), so this
    // carries that position forward rather than deriving a new one.
    scrollY: world.scrollY,
    flip: world.flip,
    flipCursor: world.flipCursor,
    adrift: ctx.adrift,
    landed: world.landed,
    stageCursor: world.stageCursor,
    stageDrops: world.stageDrops,
    boss: world.boss ?? null,
    controlModel: world.controlModel,
    controlledShipId: world.controlledShipId,
    lockedTargetId: resolveLock(world, ships),
    controlKeys: world.controlKeys,
  };
};
