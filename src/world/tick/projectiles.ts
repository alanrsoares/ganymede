import { angleTo, normalize } from "~/engine/physics";
import { nextRange } from "~/engine/rng";
import { spawnShrapnel } from "~/world/factory";
import { hasArenaFurniture } from "~/world/field";
import { deltaX, deltaY, within, wrapX, wrapY } from "~/world/math";
import {
  BASE_RADIUS,
  BULLET_RADIUS,
  CENTER_PAD_RADIUS,
  CENTER_PAD_XP_CAP,
  CENTER_PAD_XP_LIFE,
  CENTER_PAD_XP_SHOTS,
  CENTER_PAD_XP_SPEED,
  hitRadius,
  MISSILE_RADIUS,
  SCORE_KILL,
  shipRadius,
  XP_LEVEL_CAP,
  XP_PER_ROCK,
} from "~/world/tuning";
import {
  ARENA,
  type Asteroid,
  type Base,
  BURST_DETONATION,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_SHIELD,
  CENTER_PAD,
  type LightCycle,
  MAX_LEVEL,
  type Mutable,
  PORTALS,
  type Rgb,
  TEAM_BASES,
  XP_ORB_KIND,
} from "~/world/types";
import { gridCrossPairs, type PairList, runCrossPairs } from "./broadphase";
import {
  awardXp,
  creditBaseHit,
  damageBase,
  detonateBlast,
  hit,
  killShip,
  type TickCtx,
} from "./context";
import type { HazardState } from "./hazard-collisions";
import { arcFrom } from "./interactions/weapons";
import type { MotionState } from "./motion";

export interface ProjectileState {
  removedBullets: Set<number>;
  removedMissiles: Set<number>;
}

export const createProjectileState = (): ProjectileState => ({
  removedBullets: new Set<number>(),
  removedMissiles: new Set<number>(),
});

type Ship = Mutable<LightCycle>;
type Step = "break" | "next"; // inner-loop control returned by a pair handler
// Common shape of a bullet or missile for the base-impact path.
type Munition = {
  x: number;
  y: number;
  id: number;
  damage: number;
  owner: number;
};

/** Shatter a rock: boom, spill seed-rolled shrapnel (mutates ctx.seed/projId). */
const shatterRock = (
  ctx: TickCtx,
  motion: MotionState,
  r: Mutable<Asteroid>,
): void => {
  ctx.burstAt.push({
    x: Math.floor(r.x),
    y: Math.floor(r.y),
    kind: BURST_EXPLOSION,
  });
  const [frags, s2, nid] = spawnShrapnel(ctx.seed, motion.projId, r);
  ctx.seed = s2;
  motion.projId = nid;
  for (const f of frags) motion.shards.push(f);
};

type Bolt = MotionState["bullets"][number];

const boltHits = (ctx: TickCtx, s: Ship, bt: Bolt): void => {
  hit(ctx, s, bt.damage, "pierce", bt.owner);
  if (s.hp <= 0) {
    ctx.score[bt.team] += SCORE_KILL;
    killShip(ctx, s);
  }
};

/** The shell takes everything around `struck`, which it already hit. */
const burstShell = (
  ctx: TickCtx,
  struck: Ship,
  bt: Bolt,
  blast: number,
): void => {
  const near = ctx.moved.filter(
    (e) =>
      e !== struck &&
      e.colorName !== bt.team &&
      within(e.x, e.y, bt.x, bt.y, blast + hitRadius(e)),
  );
  for (const e of near) if (!ctx.removed.has(e.id)) boltHits(ctx, e, bt);
};

/** What a bolt of the pilot's stage gun does around the ship it hit. */
const playTraits = (ctx: TickCtx, s: Ship, bt: Bolt): void => {
  const { blast, arc, drink } = bt.traits ?? {};
  if (blast) burstShell(ctx, s, bt, blast);
  if (!arc && !drink) return;
  const owner = ctx.moved.find(
    (m) => m.id === bt.owner && !ctx.removed.has(m.id),
  );
  if (!owner) return;
  if (arc) arcFrom(ctx, owner, s, arc, bt.damage);
  if (drink) owner.shield = Math.min(owner.maxShield, owner.shield + drink);
};

const bulletVsShip = (
  ctx: TickCtx,
  s: Ship,
  bt: Bolt,
  projectiles: ProjectileState,
): Step => {
  if (ctx.removed.has(s.id) || s.colorName === bt.team) return "next";
  const rad = BULLET_RADIUS + (bt.traits?.girth ?? 0) + hitRadius(s);
  if (!within(s.x, s.y, bt.x, bt.y, rad)) return "next";
  const struck = bt.struck ?? [];
  if (struck.includes(s.id)) return "next";
  const blast = bt.traits?.blast;
  ctx.burstAt.push({
    x: Math.floor(bt.x),
    y: Math.floor(bt.y),
    kind: blast ? BURST_DETONATION : BURST_IMPACT,
    rgb: bt.rgb,
    rot: bt.angle, // spray the flash along the bolt's travel direction
    look: bt.look,
    reach: blast,
  });
  boltHits(ctx, s, bt);
  playTraits(ctx, s, bt);
  if (struck.length < (bt.traits?.pierce ?? 0)) {
    bt.struck = [...struck, s.id];
    return "next";
  }
  projectiles.removedBullets.add(bt.id);
  return "break";
};

// Deflect a bolt off a rock: reflect its velocity about the surface normal
// (rock centre → bolt, toroidal), park it just outside the hit radius so it
// can't immediately re-collide, and spend one bounce.
const ricochetOffRock = (
  bt: MotionState["bullets"][number],
  r: Asteroid,
  rad: number,
): void => {
  // Outward surface normal (rock centre → bolt) so the bolt is parked back on
  // the side it arrived from; wrapDelta(r, bt) = bt - r.
  const [nx, ny] = normalize(
    [deltaX(r.x, bt.x), deltaY(r.y, bt.y)],
    [-bt.vx, -bt.vy], // degenerate (dead-centre) hit: bounce straight back
  );
  const vdotn = bt.vx * nx + bt.vy * ny;
  bt.vx -= 2 * vdotn * nx;
  bt.vy -= 2 * vdotn * ny;
  bt.x = wrapX(r.x + nx * (rad + 1));
  bt.y = wrapY(r.y + ny * (rad + 1));
  bt.angle = angleTo([bt.vx, bt.vy]);
  bt.bounces -= 1;
};

const bulletVsRock = (
  ctx: TickCtx,
  motion: MotionState,
  hazards: HazardState,
  r: Mutable<Asteroid>,
  bt: MotionState["bullets"][number],
  projectiles: ProjectileState,
): Step => {
  if (hazards.removedRocks.has(r.id)) return "next";
  const rad = BULLET_RADIUS + r.size;
  if (!within(r.x, r.y, bt.x, bt.y, rad)) return "next";
  ctx.burstAt.push({
    x: Math.floor(bt.x),
    y: Math.floor(bt.y),
    kind: BURST_IMPACT,
    rgb: bt.rgb,
    rot: bt.angle, // spray the flash along the bolt's travel direction
  });
  r.hp -= bt.damage;
  if (r.hp <= 0) {
    hazards.removedRocks.add(r.id);
    shatterRock(ctx, motion, r);
    awardXp(ctx, bt.owner, XP_PER_ROCK, XP_LEVEL_CAP); // capped catch-up trickle
    projectiles.removedBullets.add(bt.id); // a shattered rock absorbs the bolt
  } else if (bt.bounces > 0) {
    ricochetOffRock(bt, r, rad); // surviving rock deflects it
  } else {
    projectiles.removedBullets.add(bt.id); // no bounces left → spent
  }
  return "break";
};

/** Bullet/missile impact on an enemy base: chip HP, credit the raid, flash. */
const munitionVsBase = (
  ctx: TickCtx,
  base: Base,
  m: Munition,
  team: string,
  removedSet: Set<number>,
  kind: number,
  rgb?: Rgb,
  rot?: number,
): Step => {
  if (base.name === team || ctx.baseHp[base.name] <= 0) return "next";
  if (!within(base.x, base.y, m.x, m.y, BASE_RADIUS)) return "next";
  removedSet.add(m.id);
  damageBase(ctx, base.name, m.damage);
  creditBaseHit(ctx, m.owner, base.name);
  ctx.burstAt.push({ x: Math.floor(m.x), y: Math.floor(m.y), kind, rgb, rot });
  return "break";
};

const missileVsShip = (
  ctx: TickCtx,
  s: Ship,
  mi: MotionState["missiles"][number],
  projectiles: ProjectileState,
): Step => {
  if (ctx.removed.has(s.id) || s.colorName === mi.team) return "next";
  const rad = MISSILE_RADIUS + hitRadius(s);
  if (!within(s.x, s.y, mi.x, mi.y, rad)) return "next";
  projectiles.removedMissiles.add(mi.id);
  // AoE missile: contact is just the fuse — damage everything in the blast.
  if (mi.blast) {
    detonateBlast(ctx, mi.x, mi.y, mi.team, mi.damage, mi.blast, mi.owner);
    return "break";
  }
  ctx.burstAt.push({
    x: Math.floor(mi.x),
    y: Math.floor(mi.y),
    kind: BURST_DETONATION,
  });
  hit(ctx, s, mi.damage, "pierce", mi.owner);
  if (s.hp <= 0) {
    ctx.score[mi.team] += SCORE_KILL;
    killShip(ctx, s);
  }
  return "break";
};

// A boss or the core of a base is wider than any rank, so it widens the
// broad-phase band.
const shipBand = (ctx: TickCtx, rankBand: number): number => {
  let band = rankBand;
  for (const s of ctx.moved)
    if (s.bodyRadius)
      band = Math.max(band, BULLET_RADIUS + MISSILE_RADIUS + hitRadius(s));
  return band;
};

// Widest bullet↔ship hit radius (bullet + the largest ship). Ships don't move
// during projectile resolution, so the snapshot grid is exact — no drift margin.
const BULLET_SHIP_BAND = BULLET_RADIUS + shipRadius(MAX_LEVEL);

/** Candidate bullet×ship pairs for this tick (grouped by bullet, ship asc). */
export const bulletShipPairs = (
  ctx: TickCtx,
  motion: MotionState,
): PairList | null =>
  gridCrossPairs(
    motion.bullets,
    ctx.moved,
    ARENA,
    shipBand(ctx, BULLET_SHIP_BAND) +
      motion.bullets.reduce((g, b) => Math.max(g, b.traits?.girth ?? 0), 0),
  );

// With `pairs`, replay only the candidate bullet×ship pairs (broad-phase); the
// per-bullet break and per-pair narrow-phase are identical to the nested loop, so
// the outcome matches bit-for-bit. Without `pairs`, the brute nested scan.
export const bulletsVsShips = (
  ctx: TickCtx,
  motion: MotionState,
  projectiles: ProjectileState,
  pairs?: PairList | null,
): void => {
  if (pairs) {
    runCrossPairs(pairs, (bi, ai) => {
      const bt = motion.bullets[bi];
      return projectiles.removedBullets.has(bt.id)
        ? true
        : bulletVsShip(ctx, ctx.moved[ai], bt, projectiles) === "break";
    });
    return;
  }
  for (const bt of motion.bullets) {
    if (projectiles.removedBullets.has(bt.id)) continue;
    for (const s of ctx.moved) {
      if (bulletVsShip(ctx, s, bt, projectiles) === "break") break;
    }
  }
};

const bulletsVsRocks = (
  ctx: TickCtx,
  motion: MotionState,
  hazards: HazardState,
  projectiles: ProjectileState,
): void => {
  for (const bt of motion.bullets) {
    if (projectiles.removedBullets.has(bt.id)) continue;
    for (const r of motion.rocks) {
      if (bulletVsRock(ctx, motion, hazards, r, bt, projectiles) === "break")
        break;
    }
  }
};

const bulletsVsBases = (
  ctx: TickCtx,
  motion: MotionState,
  projectiles: ProjectileState,
): void => {
  for (const bt of motion.bullets) {
    if (projectiles.removedBullets.has(bt.id)) continue;
    for (const base of TEAM_BASES) {
      const step = munitionVsBase(
        ctx,
        base,
        bt,
        bt.team,
        projectiles.removedBullets,
        BURST_IMPACT,
        bt.rgb,
        bt.angle, // impact flash oriented along the bolt
      );
      if (step === "break") break;
    }
  }
};

// Widest missile↔ship hit radius; ships are static during projectile resolution.
const MISSILE_SHIP_BAND = MISSILE_RADIUS + shipRadius(MAX_LEVEL);

/** Candidate missile×ship pairs for this tick (grouped by missile, ship asc). */
export const missileShipPairs = (
  ctx: TickCtx,
  motion: MotionState,
): PairList | null =>
  gridCrossPairs(
    motion.missiles,
    ctx.moved,
    ARENA,
    shipBand(ctx, MISSILE_SHIP_BAND),
  );

// Broad-phase (with `pairs`) or brute nested scan — bit-identical (see bulletsVsShips).
export const missilesVsShips = (
  ctx: TickCtx,
  motion: MotionState,
  projectiles: ProjectileState,
  pairs?: PairList | null,
): void => {
  if (pairs) {
    runCrossPairs(pairs, (bi, ai) => {
      const mi = motion.missiles[bi];
      return projectiles.removedMissiles.has(mi.id)
        ? true
        : missileVsShip(ctx, ctx.moved[ai], mi, projectiles) === "break";
    });
    return;
  }
  for (const mi of motion.missiles) {
    if (projectiles.removedMissiles.has(mi.id)) continue;
    for (const s of ctx.moved) {
      if (missileVsShip(ctx, s, mi, projectiles) === "break") break;
    }
  }
};

const missilesVsBases = (
  ctx: TickCtx,
  motion: MotionState,
  projectiles: ProjectileState,
): void => {
  for (const mi of motion.missiles) {
    if (projectiles.removedMissiles.has(mi.id)) continue;
    for (const base of TEAM_BASES) {
      const step = munitionVsBase(
        ctx,
        base,
        mi,
        mi.team,
        projectiles.removedMissiles,
        BURST_DETONATION,
      );
      if (step === "break") break;
    }
  }
};

// A moving munition reappears at the linked gate when it enters a portal mouth,
// keeping its heading — the same shortcut ships and asteroids take. Exit is
// nudged just past the far gate along the velocity so it doesn't re-trigger.
const PORTAL_EXIT_MARGIN = 3;
const hopMunitionsThroughPortals = <
  T extends { x: number; y: number; vx: number; vy: number; id: number },
>(
  items: T[],
  removed: Set<number>,
): void => {
  for (const it of items) {
    if (removed.has(it.id)) continue;
    for (let g = 0; g < 2; g++) {
      const from = PORTALS[g];
      if (!within(it.x, it.y, from.x, from.y, from.r)) continue;
      const to = PORTALS[1 - g];
      const [ux, uy] = normalize([it.vx, it.vy]);
      it.x = wrapX(to.x + ux * (to.r + PORTAL_EXIT_MARGIN));
      it.y = wrapY(to.y + uy * (to.r + PORTAL_EXIT_MARGIN));
      break;
    }
  }
};

const CENTER_PAD_GOLD: Rgb = [1.0, 0.78, 0.35];

const liveXpOrbCount = (ctx: TickCtx, motion: MotionState): number => {
  let count = 0;
  for (const p of motion.bubbles) if (p.kind === XP_ORB_KIND) count++;
  for (const p of ctx.spawnedPickups) if (p.kind === XP_ORB_KIND) count++;
  return count;
};

const ejectCenterPadXpOrb = (ctx: TickCtx, motion: MotionState): void => {
  if (liveXpOrbCount(ctx, motion) >= CENTER_PAD_XP_CAP) return;
  const [angle, s1] = nextRange(ctx.seed, 0, Math.PI * 2);
  const [bob, s2] = nextRange(s1, 0, Math.PI * 2);
  ctx.seed = s2;
  const dist = CENTER_PAD_RADIUS + 3;
  ctx.spawnedPickups.push({
    x: wrapX(CENTER_PAD.x + Math.cos(angle) * dist),
    y: wrapY(CENTER_PAD.y + Math.sin(angle) * dist),
    vx: Math.cos(angle) * CENTER_PAD_XP_SPEED,
    vy: Math.sin(angle) * CENTER_PAD_XP_SPEED,
    kind: XP_ORB_KIND,
    bob,
    life: CENTER_PAD_XP_LIFE,
  });
  ctx.burstAt.push({
    x: Math.floor(CENTER_PAD.x),
    y: Math.floor(CENTER_PAD.y),
    kind: BURST_SHIELD,
    rgb: CENTER_PAD_GOLD,
  });
};

// Shooting the neutral center pad banks hits and ejects collectible XP orbs.
const bulletsVsCenterPad = (
  ctx: TickCtx,
  motion: MotionState,
  projectiles: ProjectileState,
): void => {
  const rad = CENTER_PAD_RADIUS + BULLET_RADIUS;
  for (const bt of motion.bullets) {
    if (projectiles.removedBullets.has(bt.id)) continue;
    if (!within(CENTER_PAD.x, CENTER_PAD.y, bt.x, bt.y, rad)) continue;
    projectiles.removedBullets.add(bt.id);
    ctx.burstAt.push({
      x: Math.floor(bt.x),
      y: Math.floor(bt.y),
      kind: BURST_IMPACT,
      rgb: CENTER_PAD_GOLD,
      rot: bt.angle,
    });
    ctx.centerPadHits += 1;
    if (ctx.centerPadHits >= CENTER_PAD_XP_SHOTS) {
      ctx.centerPadHits = 0;
      ejectCenterPadXpOrb(ctx, motion);
    }
  }
};

/** Bullet and missile hits against ships, rocks, and enemy bases. */
export const resolveProjectiles = (
  ctx: TickCtx,
  motion: MotionState,
  hazards: HazardState,
  projectiles: ProjectileState,
) => {
  // The ring is not drawn in a corridor, so there it must not touch a shot.
  const furnished = hasArenaFurniture(ctx.world);
  // Portal hop first, so a bolt that jumps can still hit on the far side.
  if (furnished) {
    hopMunitionsThroughPortals(motion.bullets, projectiles.removedBullets);
    hopMunitionsThroughPortals(motion.missiles, projectiles.removedMissiles);
  }
  bulletsVsShips(ctx, motion, projectiles, bulletShipPairs(ctx, motion));
  bulletsVsRocks(ctx, motion, hazards, projectiles);
  if (furnished) {
    bulletsVsBases(ctx, motion, projectiles);
    bulletsVsCenterPad(ctx, motion, projectiles);
  }
  missilesVsShips(ctx, motion, projectiles, missileShipPairs(ctx, motion));
  if (furnished) missilesVsBases(ctx, motion, projectiles);
};
