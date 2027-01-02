import type { Seed } from "~/engine/rng";
import { nextFloat } from "~/engine/rng";
import { type Barrel, type Gun, gunFor, type Volley } from "~/world/arsenal";
import { isRite } from "~/world/court";
import {
  acquireTarget,
  spawnBullet,
  spawnEmpMissile,
  spawnMissile,
} from "~/world/factory";
import { cockpitLine, hasBaseObjective } from "~/world/field";
import { holdsFire } from "~/world/forts";
import { deltaX, deltaY, distSq, wrapX, wrapY } from "~/world/math";
import { hit, killShip, type TickCtx } from "~/world/tick/context";
import {
  AIM_ASSIST_BIAS,
  AIM_ASSIST_CONE_COS,
  AIM_ASSIST_RANGE,
  AIMED_FAN_BARRELS,
  AIMED_FAN_CD_MULT,
  AIMED_FAN_STEP,
  ARC_CHAIN_FALLOFF,
  ARC_CHAIN_RANGE,
  ARC_DAMAGE,
  ARC_FIRE_CHANCE,
  ARC_MAX_LINKS,
  ARC_MIN_LEVEL,
  ARC_RANGE,
  BULLET_SPEED,
  BURST_EMITTER_CD_MULT,
  BURST_EMITTER_GAP,
  BURST_EMITTER_SHOTS,
  bulletDamageFor,
  CROSS_EMITTER_BARRELS,
  CROSS_EMITTER_CD_MULT,
  CROSS_EMITTER_STEP,
  CURTAIN_BEAT_GENS,
  CURTAIN_EMITTER_BARRELS,
  CURTAIN_EMITTER_CD_MULT,
  CURTAIN_EMITTER_STEP,
  carriesArc,
  carriesMissiles,
  EMITTER_AIM_REACH,
  EMP_MISSILE_LOCK,
  FAN_ANGLE_STEP,
  FOCUS_DAMAGE_MULT,
  FOCUS_SPREAD,
  fireCooldownFor,
  fireRangeFor,
  hitRadius,
  MISSILE_FIRE_CHANCE,
  MISSILE_MIN_LEVEL,
  MISSILE_RANGE,
  MUSTER_DRONE_RANGE_MULT,
  OVERCHARGE_MULT,
  PILOT_FIRE_MULT,
  RING_EMITTER_BARRELS,
  RING_EMITTER_CD_MULT,
  RING_EMITTER_STEP,
  SCORE_KILL,
  SHOTGUN_EMITTER_BARRELS,
  SHOTGUN_EMITTER_CD_MULT,
  SHOTGUN_EMITTER_STEP,
  SPIRAL_EMITTER_BARRELS,
  SPIRAL_EMITTER_CD_MULT,
  SPIRAL_EMITTER_STEP,
  SPREAD_EMITTER_BARRELS,
  SPREAD_EMITTER_REACH,
  SPREAD_EMITTER_STEP,
  SWEEP_EMITTER_BARRELS,
  SWEEP_EMITTER_CD_MULT,
  SWEEP_EMITTER_STEP,
  VORTEX_EMITTER_BARRELS,
  VORTEX_EMITTER_CD_MULT,
  VORTEX_EMITTER_STEP,
  type WeaponProfile,
  weaponFor,
} from "~/world/tuning";
import {
  ARENA,
  BURST_ARC,
  BURST_MUZZLE,
  type Bullet,
  DEFAULT_GRID_H,
  type LightCycle,
  MAX_LEVEL,
  type Missile,
  type Mutable,
  type Rgb,
  type ShotLook,
  TEAM_BASES,
} from "~/world/types";

type Aim = { x: number; y: number };

// Engagement reach for a ship: muster drone ships fire deliberately short (the
// bolt-life half of the nerf is applied in spawnBullet).
const shipFireRange = (s: Mutable<LightCycle>): number =>
  fireRangeFor(s.level, s.archetype) *
  (s.droneShip ? MUSTER_DRONE_RANGE_MULT : 1);

/** Nearest alive enemy base within fire range (the raid target when no ship is closer). */
const nearestEnemyBaseAim = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
): Aim | null => {
  // A stage flies past where the bases are (hasArenaFurniture): there is
  // nothing out there to strafe, and firing at it lobbed bolts off the map.
  if (!hasBaseObjective(ctx.world)) return null;
  const range = shipFireRange(s);
  let best = range * range;
  let tx: number | null = null;
  let ty: number | null = null;
  for (const base of TEAM_BASES) {
    if (base.name === s.colorName || ctx.baseHp[base.name] <= 0) continue;
    const d2 = distSq(s.x, s.y, base.x, base.y);
    if (d2 >= best) continue;
    best = d2;
    tx = base.x;
    ty = base.y;
  }
  return tx !== null && ty !== null ? { x: tx, y: ty } : null;
};

/** A horror spits in the colour of its shots, not in its team tint. */
const SPIT_FLASH: Rgb = [1.0, 0.25, 0.6];

/** Tinted muzzle flash at the ship's nose, oriented along the bolt heading. */
const muzzleFlash = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  angle: number,
  look?: ShotLook,
): void => {
  const muzzle = hitRadius(s) + 1; // where the bolt leaves the body
  ctx.burstAt.push({
    x: Math.floor(wrapX(s.x + Math.sin(angle) * muzzle)),
    y: Math.floor(wrapY(s.y + Math.cos(angle) * muzzle)),
    kind: BURST_MUZZLE,
    rgb: s.skin ? SPIT_FLASH : s.color,
    rot: angle,
    look,
  });
};

const inScrollCorridor = (world: TickCtx["world"]): boolean =>
  world.config.format === "scroll" && world.flip?.phase !== "fight";

const pilotDamageMul = (ctx: TickCtx, s: Mutable<LightCycle>): number => {
  if (s.id !== ctx.world.controlledShipId) return 1;
  const focusMul =
    inScrollCorridor(ctx.world) && ctx.world.controlKeys.focus
      ? FOCUS_DAMAGE_MULT
      : 1;
  return ctx.mods.damageMul * focusMul;
};

/**
 * Fire one salvo at `aim`: a burst fires a single bolt (its rhythm comes from
 * the cadence), while parallel/single patterns fire `barrels` bolts abreast,
 * centered on the nose and fanned out by the profile's spread. Returns the
 * advanced bullet-id counter.
 */
const spawnSalvo = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  aim: Aim,
  bullets: Mutable<Bullet>[],
  bulletId: number,
  wp: WeaponProfile,
  coneStep = 0,
): number => {
  const shots = wp.pattern === "burst" ? 1 : wp.barrels;
  const mid = (shots - 1) / 2;
  // The pilot's bolts carry the run's Caliber augment (plus Focus damage in a
  // scroll corridor); every other shooter (and all of autobattle) fires at 1×.
  const dmgMul = pilotDamageMul(ctx, s);
  // For a cone (coneStep > 0) we rotate each barrel's aim apart into a shotgun
  // spread; otherwise barrels offset perpendicular (a parallel wall).
  const ax = deltaX(s.x, aim.x);
  const ay = deltaY(s.y, aim.y);
  let id = bulletId;
  for (let i = 0; i < shots; i++) {
    const off = i - mid;
    const ca = Math.cos(off * coneStep);
    const sa = Math.sin(off * coneStep);
    const bolt =
      coneStep > 0
        ? spawnBullet(id, s, s.x + ax * ca - ay * sa, s.y + ax * sa + ay * ca)
        : spawnBullet(id, s, aim.x, aim.y, off * wp.spread);
    bullets.push(
      dmgMul === 1 ? bolt : { ...bolt, damage: bolt.damage * dmgMul },
    );
    muzzleFlash(ctx, s, bolt.angle);
    id += 1;
  }
  return id;
};

// The pilot's live weapon in the arena: its archetype profile, fanned wider by
// each Spread augment stack (extra barrels + a diverging cone).
const pilotWeapon = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
): { wp: WeaponProfile; coneStep: number } => {
  const base = weaponFor(s.archetype, s.level);
  const fan = ctx.mods.fanBarrels;
  return fan > 0
    ? {
        wp: {
          ...base,
          pattern: "parallel",
          barrels: base.barrels + fan,
          spread: 0,
        },
        coneStep: FAN_ANGLE_STEP,
      }
    : { wp: base, coneStep: 0 };
};

const RAD = Math.PI / 180;

/** Gens a bolt flies in a corridor, enough to cross the window. */
const CORRIDOR_LIFE = 110;

/** A short bolt flies as many cells more as a tall window has: what hovers at
 * its top edge is that much further from the pilot. */
const shortLife = (life: number): number =>
  Math.round(life + (ARENA.h - DEFAULT_GRID_H) / BULLET_SPEED);

/** Fire each barrel of one volley of the stage gun. Returns the next bolt id. */
const fireVolley = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  aim: Aim,
  bullets: Mutable<Bullet>[],
  firstId: number,
  volley: Volley,
  look: ShotLook,
  focus: number | null,
): number => {
  const { barrels, damage, speed = 1, life, ...traits } = volley;
  const curl = (traits.curl ?? 0) * RAD;
  const ax = deltaX(s.x, aim.x);
  const ay = deltaY(s.y, aim.y);
  const power = damage * bulletDamageFor(s.level) * pilotDamageMul(ctx, s);
  const least = inScrollCorridor(ctx.world) ? CORRIDOR_LIFE : 0;
  barrels.forEach(([deg, side], i) => {
    const a = deg * RAD * (focus ?? 1);
    const lateral =
      focus === 0 ? (i - (barrels.length - 1) / 2) * FOCUS_SPREAD : side;
    const bolt = spawnBullet(
      firstId + i,
      s,
      s.x + ax * Math.cos(a) - ay * Math.sin(a),
      s.y + ax * Math.sin(a) + ay * Math.cos(a),
      lateral,
    );
    bullets.push({
      ...bolt,
      vx: bolt.vx * speed,
      vy: bolt.vy * speed,
      damage: power,
      life: life ? shortLife(life) : Math.max(bolt.life, least),
      look,
      // The angles of the sim run against the clock on the screen, so a barrel
      // on the right turns back to the left with a positive one.
      traits: curl ? { ...traits, curl: Math.sign(deg) * curl } : traits,
    });
    muzzleFlash(ctx, s, bolt.angle, look);
  });
  return firstId + barrels.length;
};

/** Each "New mouth" adds a small bolt on both sides of the fan, and together
 * they are worth this share of the gun. */
const MOUTH_SHARE = 0.2;
const MOUTH_STEP = 9;

const mouths = ({ barrels, damage }: Gun, stacks: number): Volley => {
  const wide = Math.max(
    ...barrels.map(([a]) => (Math.abs(a) < 90 ? Math.abs(a) : 0)),
  );
  return {
    damage: (damage * barrels.length * MOUTH_SHARE) / 2,
    barrels: Array.from(
      { length: stacks },
      (_, k) => wide + (k + 1) * MOUTH_STEP,
    ).flatMap((a): Barrel[] => [
      [-a, 0],
      [a, 0],
    ]),
  };
};

/** One pull of the stage gun: the row of the hull or its path (arsenal.ts). */
const fireArsenal = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  aim: Aim,
  bullets: Mutable<Bullet>[],
  bulletId: number,
): number => {
  const { run, controlKeys } = ctx.world;
  const arm = run?.path ?? s.archetype;
  const level = run?.weapon ?? 1;
  const gun = gunFor(arm, level);
  const focused = controlKeys.focus && inScrollCorridor(ctx.world);
  const focus = focused ? (gun.focus ?? 0) : null;
  const shoot = (id: number, volley: Volley, look: ShotLook) =>
    fireVolley(ctx, s, aim, bullets, id, volley, look, focus);
  let id = shoot(bulletId, gun, { arm, level });
  if (ctx.mods.fanBarrels > 0) {
    id = shoot(id, mouths(gun, ctx.mods.fanBarrels), { arm, level });
  }
  s.burstCount += 1;
  if (gun.special && s.burstCount % gun.special.nth === 0) {
    id = shoot(id, gun.special, { arm, level, special: true });
  }
  const rush = s.overchargeTime > 0 ? OVERCHARGE_MULT : 1;
  s.fireCooldown = gun.every * rush * ctx.mods.cooldownMul;
  return id;
};

/**
 * Cooldown after a shot, advancing burst state as a side effect: a burst uses
 * the short intra-salvo gap until its last shot, then the full reload; every
 * other pattern always reloads fully. Overcharge scales both.
 */
const applyFireCadence = (
  s: Mutable<LightCycle>,
  wp: WeaponProfile,
): number => {
  const oc = s.overchargeTime > 0 ? OVERCHARGE_MULT : 1;
  const full = fireCooldownFor(s.archetype, s.level) * oc;
  if (wp.pattern !== "burst") return full;
  s.burstCount += 1;
  if (s.burstCount >= wp.burstShots) {
    s.burstCount = 0;
    return full;
  }
  return wp.burstGap * oc;
};

/** Fire at the nearest enemy ship in range, else strafe the nearest alive enemy base. */
// Where a piloted ship shoots: along the live steering input, so holding two
// direction keys fires a clean diagonal instead of chasing the momentum-lagged
// heading. Coasting (no keys) falls back to the heading, so it still fires
// forward when you let go.
const manualAim = (
  s: LightCycle,
  keys: { left: boolean; right: boolean; up: boolean; down: boolean },
): Aim => {
  const ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const iy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  return ix || iy
    ? { x: s.x + ix * 100, y: s.y + iy * 100 }
    : { x: s.x + s.dx * 100, y: s.y + s.dy * 100 };
};

// Distance to `e` if it lies within the aim-assist cone of unit direction
// (dx, dy) and in range, else null. Toroidal.
const coneDist = (
  s: Mutable<LightCycle>,
  e: LightCycle,
  dx: number,
  dy: number,
): number | null => {
  const ex = deltaX(s.x, e.x);
  const ey = deltaY(s.y, e.y);
  const dist = Math.hypot(ex, ey);
  if (dist < 1 || dist > AIM_ASSIST_RANGE) return null;
  return (ex * dx + ey * dy) / dist >= AIM_ASSIST_CONE_COS ? dist : null;
};

// Nearest live enemy within the aim-assist cone of a unit direction (dx, dy).
const assistCandidate = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  dx: number,
  dy: number,
): Mutable<LightCycle> | null => {
  let best: Mutable<LightCycle> | null = null;
  let bestDist = Infinity;
  for (const e of ctx.moved) {
    if (e.colorName === s.colorName || ctx.removed.has(e.id)) continue;
    const dist = coneDist(s, e, dx, dy);
    if (dist !== null && dist < bestDist) {
      bestDist = dist;
      best = e;
    }
  }
  return best;
};

// Subtle arcade aim assist: if an enemy sits within a narrow cone of the shot,
// bias the aim toward it (partial, not a lock). Toroidal-aware.
const assistAim = (ctx: TickCtx, s: Mutable<LightCycle>, aim: Aim): Aim => {
  const ax = deltaX(s.x, aim.x);
  const ay = deltaY(s.y, aim.y);
  const ad = Math.hypot(ax, ay) || 1;
  const dx = ax / ad;
  const dy = ay / ad;
  const best = assistCandidate(ctx, s, dx, dy);
  if (!best) return aim;
  const tx = deltaX(s.x, best.x);
  const ty = deltaY(s.y, best.y);
  const td = Math.hypot(tx, ty) || 1;
  const nx = dx + (tx / td - dx) * AIM_ASSIST_BIAS;
  const ny = dy + (ty / td - dy) * AIM_ASSIST_BIAS;
  return { x: s.x + nx * 100, y: s.y + ny * 100 };
};

/** Easy and Normal forgive small misses toward nearby enemies. */
const forgive = (ctx: TickCtx, s: Mutable<LightCycle>, aim: Aim): Aim => {
  const diff = ctx.world.config.run?.difficulty;
  return diff === "easy" || diff === "normal" ? assistAim(ctx, s, aim) : aim;
};

// Final aim for a piloted shot: by hand, at the lock, or along the steering.
const pilotAim = (ctx: TickCtx, s: Mutable<LightCycle>): Aim => {
  // The right stick beats the lock: the pilot points the gun by hand.
  const { ax = 0, ay = 0 } = ctx.world.controlKeys;
  if (ax || ay)
    return forgive(ctx, s, { x: s.x + ax * 100, y: s.y + ay * 100 });
  // Hard lock: fire tracks the locked enemy's current position, fully decoupled
  // from steering, so the pilot can dodge while staying on target.
  const lockId = ctx.world.lockedTargetId;
  if (lockId != null) {
    const t = ctx.moved.find((m) => m.id === lockId && !ctx.removed.has(m.id));
    if (t && t.colorName !== s.colorName)
      return {
        x: s.x + deltaX(s.x, t.x),
        y: s.y + deltaY(s.y, t.y),
      };
  }
  // No lock (no enemy in range): a scrolling corridor under direct flight aims
  // up-stage, where the next ones come from, whichever way the nose points;
  // otherwise follow the steering stick.
  const corridorDirect =
    ctx.world.config.format === "scroll" &&
    ctx.world.flip?.phase !== "fight" &&
    ctx.world.controlModel === "direct";
  const aim = corridorDirect
    ? { x: s.x, y: s.y - 100 }
    : manualAim(s, ctx.world.controlKeys);
  return forgive(ctx, s, aim);
};

const projectedAim = (s: Mutable<LightCycle>, angle: number): Aim => ({
  x: s.x + Math.sin(angle) * SPREAD_EMITTER_REACH,
  y: s.y + Math.cos(angle) * SPREAD_EMITTER_REACH,
});

// What an AI shooter aims at. An aimed weapon needs a target and holds fire
// without one; un-aimed stage emitters ("spread", "ring", "sweep", "spiral",
// "cross") fire on their authored rhythm regardless of target proximity.
const aiAim = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  target: { ship: LightCycle; dist: number } | null,
  range: number,
): Aim | null => {
  switch (s.emitter) {
    case "spread":
      return { x: s.x, y: s.y + SPREAD_EMITTER_REACH };
    case "ring":
      return projectedAim(s, ctx.world.age * 0.018 + s.id * 0.5);
    case "sweep":
      return projectedAim(s, Math.sin(ctx.world.age * 0.06 + s.id) * 0.65);
    case "spiral":
      return projectedAim(s, ctx.world.age * 0.085 + s.id * 0.7);
    case "curtain":
      return projectedAim(
        s,
        Math.floor(ctx.world.age / CURTAIN_BEAT_GENS) % 2
          ? CURTAIN_EMITTER_STEP / 2
          : 0,
      );
    case "vortex":
      return projectedAim(s, Math.sin(ctx.world.age * 0.012) * Math.PI);
    case "cross":
      return projectedAim(
        s,
        Math.floor(ctx.world.age / 30) % 2 === 0 ? 0 : Math.PI / 4,
      );
    default:
      if (target && target.dist <= range)
        return { x: target.ship.x, y: target.ship.y };
      return nearestEnemyBaseAim(ctx, s);
  }
};

type AiWeaponSpec = { wp: WeaponProfile; coneStep: number; cdMul: number };

const fanSpec = (
  base: WeaponProfile,
  barrels: number,
  coneStep: number,
  cdMul: number,
): AiWeaponSpec => ({
  wp: { ...base, pattern: "parallel", barrels, spread: 0 },
  coneStep,
  cdMul,
});

const FAN_EMITTERS: Readonly<
  Record<string, readonly [number, number, number]>
> = {
  spread: [SPREAD_EMITTER_BARRELS, SPREAD_EMITTER_STEP, 1],
  "aimed-fan": [AIMED_FAN_BARRELS, AIMED_FAN_STEP, AIMED_FAN_CD_MULT],
  ring: [RING_EMITTER_BARRELS, RING_EMITTER_STEP, RING_EMITTER_CD_MULT],
  sweep: [SWEEP_EMITTER_BARRELS, SWEEP_EMITTER_STEP, SWEEP_EMITTER_CD_MULT],
  spiral: [SPIRAL_EMITTER_BARRELS, SPIRAL_EMITTER_STEP, SPIRAL_EMITTER_CD_MULT],
  cross: [CROSS_EMITTER_BARRELS, CROSS_EMITTER_STEP, CROSS_EMITTER_CD_MULT],
  curtain: [
    CURTAIN_EMITTER_BARRELS,
    CURTAIN_EMITTER_STEP,
    CURTAIN_EMITTER_CD_MULT,
  ],
  vortex: [VORTEX_EMITTER_BARRELS, VORTEX_EMITTER_STEP, VORTEX_EMITTER_CD_MULT],
  shotgun: [
    SHOTGUN_EMITTER_BARRELS,
    SHOTGUN_EMITTER_STEP,
    SHOTGUN_EMITTER_CD_MULT,
  ],
};

// The salvo an AI shooter throws: its archetype profile, or the stage emitter's
// authored pattern for formations that create distinct dodging problems.
const aiWeapon = (s: Mutable<LightCycle>): AiWeaponSpec => {
  const base = weaponFor(s.archetype, s.level);
  if (s.emitter === "burst") {
    return {
      wp: {
        ...base,
        pattern: "burst",
        burstShots: BURST_EMITTER_SHOTS,
        burstGap: BURST_EMITTER_GAP,
      },
      coneStep: 0,
      cdMul: BURST_EMITTER_CD_MULT,
    };
  }
  const fan = s.emitter ? FAN_EMITTERS[s.emitter] : undefined;
  return fan
    ? fanSpec(base, fan[0], fan[1], fan[2])
    : { wp: base, coneStep: 0, cdMul: 1 };
};

const aiFireRange = (s: Mutable<LightCycle>): number => {
  const baseRange = shipFireRange(s);
  return s.emitter === "aimed-fan" ||
    s.emitter === "burst" ||
    s.emitter === "shotgun"
    ? Math.max(baseRange, EMITTER_AIM_REACH)
    : baseRange;
};

const aiCooldown = (
  s: Mutable<LightCycle>,
  wp: WeaponProfile,
  cdMul: number,
): number => {
  const rawCd = applyFireCadence(s, wp);
  return wp.pattern === "burst" && s.burstCount > 0 ? rawCd : rawCd * cdMul;
};

/** An enemy that a corridor pilot cannot watch: under the cockpit, or behind.
 * It holds its fire, because nobody can dodge what they do not see. A pilot who
 * climbs past the middle has flown over them, so there they still shoot. */
const isBehind = ({ world, moved }: TickCtx, s: LightCycle): boolean => {
  if (!inScrollCorridor(world) || s.colorName === world.config.run?.playerTeam)
    return false;
  const pilot = moved.find((p) => p.id === world.controlledShipId);
  const line = cockpitLine(world);
  const low = pilot && pilot.y > ARENA.y0 + ARENA.h / 2;
  // A bolt leaves from the rim.
  return s.y + hitRadius(s) + 1 > (low ? Math.min(pilot.y, line) : line);
};

// Pilot's primary blaster is free (fuel gates only abilities) and snappier
// than the base cadence, so waves clear faster / you're exposed less.
const firePilotGun = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  bullets: Mutable<Bullet>[],
  bulletId: number,
): number => {
  if (!ctx.world.controlKeys.space || s.fireCooldown > 0) return bulletId;
  const aim = pilotAim(ctx, s);
  if (ctx.world.config.format === "scroll") {
    return fireArsenal(ctx, s, aim, bullets, bulletId);
  }
  const { wp, coneStep } = pilotWeapon(ctx, s);
  const nextId = spawnSalvo(ctx, s, aim, bullets, bulletId, wp, coneStep);
  s.fireCooldown =
    applyFireCadence(s, wp) * PILOT_FIRE_MULT * ctx.mods.cooldownMul;
  return nextId;
};

export const fireWeapon = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  bullets: Mutable<Bullet>[],
  bulletId: number,
): number => {
  if (s.id === ctx.world.controlledShipId) {
    return firePilotGun(ctx, s, bullets, bulletId);
  }
  const { moved, removed } = ctx;
  if (!(s.fuel > 0 && s.fireCooldown <= 0)) return bulletId;
  if (holdsFire(s) || isRite(s.emitter) || isBehind(ctx, s)) return bulletId;

  const range = aiFireRange(s);
  const target = acquireTarget(s, moved, range, removed);
  // No enemy ship in range → strafe the nearest alive enemy base (the raid).
  const aim = aiAim(ctx, s, target, range);
  if (!aim) return bulletId;

  const { wp, coneStep, cdMul } = aiWeapon(s);
  const nextId = spawnSalvo(ctx, s, aim, bullets, bulletId, wp, coneStep);
  s.fireCooldown = aiCooldown(s, wp, cdMul);
  return nextId;
};

/** Missile-carriers roll to launch at their nearest enemy, in missile range. */
export const fireMissile = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  missiles: Mutable<Missile>[],
  missileId: number,
  seed: Seed,
): [number, Seed] => {
  if (s.id === ctx.world.controlledShipId) return [missileId, seed];
  const { moved, removed, steps } = ctx;
  if (
    !(
      s.fuel > 0 &&
      carriesMissiles(s.archetype) &&
      s.level >= MISSILE_MIN_LEVEL
    ) ||
    isBehind(ctx, s)
  ) {
    return [missileId, seed];
  }
  const [roll, nextSeed] = nextFloat(seed);
  if (roll >= MISSILE_FIRE_CHANCE * steps) return [missileId, nextSeed];

  const tgt = acquireTarget(s, moved, MISSILE_RANGE, removed);
  if (!tgt || tgt.dist > MISSILE_RANGE) return [missileId, nextSeed];

  // L5 capstone: an ace interceptor's missiles detonate as area blasts.
  const launch = s.level >= MAX_LEVEL ? spawnEmpMissile : spawnMissile;
  missiles.push(launch(missileId, s, tgt.ship));
  return [missileId + 1, nextSeed];
};

// Apply one chain-lightning node strike: pierce damage, credit + clean up a kill.
const arcStrike = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  victim: Mutable<LightCycle>,
  dmg: number,
) => {
  hit(ctx, victim, dmg, "pierce", s.id);
  if (victim.hp <= 0) {
    ctx.score[s.colorName] += SCORE_KILL;
    killShip(ctx, victim);
  }
};

// Paint one lightning link (from → to) as a team-tinted BURST_ARC.
const paintArc = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  fx: number,
  fy: number,
  to: Mutable<LightCycle>,
) => {
  ctx.burstAt.push({
    x: fx,
    y: fy,
    x2: to.x,
    y2: to.y,
    kind: BURST_ARC,
    rgb: s.color,
  });
};

// Nearest live enemy of `s` to point (px,py) within `range`, skipping ids in
// `skip` — used to fork the arc to a second target near the first.
const nearestEnemyTo = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  px: number,
  py: number,
  range: number,
  skip: Set<number>,
): Mutable<LightCycle> | null => {
  let best: Mutable<LightCycle> | null = null;
  let bestD2 = range * range;
  for (const e of ctx.moved) {
    if (ctx.removed.has(e.id) || e.colorName === s.colorName || skip.has(e.id))
      continue;
    const dx = e.x - px;
    const dy = e.y - py;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = e;
    }
  }
  return best;
};

// Walk the lightning from node to node: each link jumps to the nearest unstruck
// enemy within ARC_CHAIN_RANGE of the last node, up to `links` nodes, and
// deals pierce damage that decays ARC_CHAIN_FALLOFF× per hop. Deterministic —
// no RNG inside (nearest-by-distance over the fixed ship order).
const chainArc = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  first: Mutable<LightCycle> | null,
  from: Aim = s,
  struck = new Set<number>([s.id]),
  links = ARC_MAX_LINKS,
  damage = ARC_DAMAGE,
) => {
  let fx = from.x;
  let fy = from.y;
  let node = first;
  let dmg = damage;
  for (let link = 0; node && link < links; link++) {
    paintArc(ctx, s, fx, fy, node);
    arcStrike(ctx, s, node, dmg);
    struck.add(node.id);
    fx = node.x;
    fy = node.y;
    dmg *= ARC_CHAIN_FALLOFF;
    node = nearestEnemyTo(ctx, s, fx, fy, ARC_CHAIN_RANGE, struck);
  }
};

/** Lightning that leaves a ship a bolt just hit, for the ships around it. */
export const arcFrom = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  hitShip: Mutable<LightCycle>,
  links: number,
  damage: number,
): void => {
  const struck = new Set([s.id, hitShip.id]);
  const { x, y } = hitShip;
  const next = nearestEnemyTo(ctx, s, x, y, ARC_CHAIN_RANGE, struck);
  const first = damage * ARC_CHAIN_FALLOFF;
  chainArc(ctx, s, next, { x, y }, struck, links, first);
};

/**
 * Chain-lightning capstone (arc classes at ARC_MIN_LEVEL): a seeded per-gen proc
 * hitscans the nearest enemy in ARC_RANGE, then arcs from node to node (see
 * chainArc) — a tesla bolt that walks a cluster, fading with each hop.
 */
export const fireArc = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  seed: Seed,
): Seed => {
  if (s.id === ctx.world.controlledShipId) return seed;
  if (!(s.fuel > 0 && carriesArc(s.archetype) && s.level >= ARC_MIN_LEVEL)) {
    return seed;
  }
  const [roll, next] = nextFloat(seed);
  if (roll >= ARC_FIRE_CHANCE * ctx.steps) return next;

  const primary = acquireTarget(s, ctx.moved, ARC_RANGE, ctx.removed);
  if (!primary || primary.dist > ARC_RANGE) return next;
  chainArc(ctx, s, primary.ship);
  return next;
};

/**
 * EMP pickup: launch a homing missile that seeks the nearest enemy and, on
 * contact, detonates as an area blast (see missileVsShip). Returns the advanced
 * missile-id counter. No enemy in lock range → no launch.
 */
export const fireEmpMissile = (
  ctx: TickCtx,
  s: Mutable<LightCycle>,
  missiles: Mutable<Missile>[],
  missileId: number,
): number => {
  const tgt = acquireTarget(s, ctx.moved, EMP_MISSILE_LOCK, ctx.removed);
  if (!tgt) return missileId;
  missiles.push(spawnEmpMissile(missileId, s, tgt.ship));
  return missileId + 1;
};
