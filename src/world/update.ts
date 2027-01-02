import { assertNever } from "@onrails/pattern";
import { nextInt } from "~/engine/rng";
import { goesDark, joinedBy, lastLight } from "~/world/adrift";
import { bakeCaps, pilotMods } from "~/world/augments";
import { deltaX, deltaY, inField, wrapX, wrapY } from "~/world/math";
import {
  hurtShip,
  rollShip,
  spawnBullet,
  spawnEmpMissile,
  spawnMissile,
} from "./factory";
import { initArcadeWorld, initWorld, spawnShip } from "./init";
import { cycleLock } from "./lock";
import { isPath } from "./paths";
import { tick } from "./tick";
import { startNextStage } from "./tick/arcade";
import {
  ABILITY_FUEL,
  BREAK_DAMAGE,
  BREAK_INVULN_GENS,
  BREAK_MAX_CHARGE,
  BREAK_ORB_CAP,
  BREAK_RADIUS,
  BULLET_CANCEL_ORB_LIFE,
  BULLET_CANCEL_ORB_SPEED,
  diesOnStage,
  fireCooldownFor,
  goreOf,
  MINE_ARM,
  MINE_LIFE,
  maxHpFor,
  NOVA_ARC,
  NOVA_ARC_STEP,
  NOVA_DAMAGE,
  NOVA_DAMAGE_STEP,
  NOVA_FUEL_COST,
  NOVA_RADIUS,
  NOVA_RADIUS_STEP,
  OVERCHARGE_MULT,
  PILOT_MISSILE_RANGE,
  pilotHasMissiles,
  SCORE_KILL,
  shieldForLevel,
  shipRadius,
  speedForLevel,
  weaponFor,
} from "./tuning";
import {
  ARENA,
  BURST_EXPLOSION,
  BURST_MUZZLE,
  BURST_SHIELD,
  BURST_SIGN,
  type Bullet,
  type Burst,
  baseByName,
  type LightCycle,
  MAX_LEVEL,
  type Mine,
  type Missile,
  type Msg,
  type OfferId,
  type Pickup,
  type RallyBeacon,
  type Rgb,
  setOrbitPhase,
  TEAMS,
  type World,
  XP_ORB_KIND,
} from "./types";

const RALLY_TTL = 360; // ~8s at 45 gen/s

type LaunchSpec = {
  x: number;
  y: number;
  color: string;
  dx: number;
  dy: number;
};

function launchSpec(dir: "a" | "b" | "c" | "d"): LaunchSpec {
  switch (dir) {
    case "a":
      return { x: 15, y: 135, color: "cyan", dx: 1, dy: 0 };
    case "b":
      return { x: ARENA.w - 15, y: 70, color: "orange", dx: -1, dy: 0 };
    case "c":
      return { x: 240, y: 15, color: "emerald", dx: 0, dy: 1 };
    default:
      return { x: 240, y: ARENA.h - 15, color: "pink", dx: 0, dy: -1 };
  }
}

/** Launch a fresh L1 ship from the requested edge, heading inward. */
function launchShip(world: World, dir: "a" | "b" | "c" | "d"): World {
  const spec = launchSpec(dir);
  const cruise = speedForLevel(1);
  return spawnShip(world, spec.x, spec.y, spec.color, {
    dx: spec.dx,
    dy: spec.dy,
    vx: spec.dx * cruise,
    vy: spec.dy * cruise,
    angle: Math.atan2(spec.dx, spec.dy),
  });
}

/** The eligible (base alive) team with the fewest ships, tiebroken by low score. */
const underdogTeam = (world: World): string | null => {
  const eligible = TEAMS.filter((t) => (world.baseHp[t.name] ?? 0) > 0);
  if (eligible.length === 0) return null;
  const counts = new Map<string, number>(eligible.map((t) => [t.name, 0]));
  for (const s of world.ships.items) {
    if (counts.has(s.colorName))
      counts.set(s.colorName, (counts.get(s.colorName) ?? 0) + 1);
  }
  return [...eligible].sort((a, b) => {
    const dc = (counts.get(a.name) ?? 0) - (counts.get(b.name) ?? 0);
    return dc !== 0
      ? dc
      : (world.score[a.name] ?? 0) - (world.score[b.name] ?? 0);
  })[0].name;
};

/** Spawn one reinforcement onto the underdog team's base (no-op in sudden death). */
function reinforceUnderdog(world: World): World {
  if (world.age >= world.config.reinforceGens) return world;
  const name = underdogTeam(world);
  if (name === null) return world;
  const [ship, seed] = rollShip(world.seed, world.ships.nextId, 0, 0, 1, name);
  const base = baseByName.get(ship.colorName);
  const placed = base ? { ...ship, x: base.x, y: base.y } : ship;
  return {
    ...world,
    seed,
    ships: {
      items: [...world.ships.items, placed],
      nextId: world.ships.nextId + 1,
    },
  };
}

type RallyCandidate = { team: string; d2: number };

function rallyCandidate(
  team: string,
  ox: number,
  oy: number,
  x: number,
  y: number,
): RallyCandidate {
  const dx = ox - x;
  const dy = oy - y;
  return { team, d2: dx * dx + dy * dy };
}

function nearestRallyTeam(world: World, x: number, y: number): string | null {
  const live = (team: string) => (world.baseHp[team] ?? 0) > 0;
  const candidates = [
    ...world.ships.items
      .filter((s) => live(s.colorName))
      .map((s) => rallyCandidate(s.colorName, s.x, s.y, x, y)),
    ...[...baseByName.values()]
      .filter((base) => live(base.name))
      .map((base) => rallyCandidate(base.name, base.x, base.y, x, y)),
  ];
  return candidates.sort((a, b) => a.d2 - b.d2)[0]?.team ?? null;
}

function rallyTeam(world: World, x: number, y: number): World {
  const team = nearestRallyTeam(world, x, y);
  if (!team) return world;
  const rally: RallyBeacon = {
    team,
    x: Math.max(0, Math.min(ARENA.w - 1, x)),
    y: Math.max(0, Math.min(ARENA.h - 1, y)),
    ttl: RALLY_TTL,
  };
  return { ...world, rally };
}

function handleFire(
  s: LightCycle,
  nextShips: LightCycle[],
  idx: number,
  nextBullets: Bullet[],
  nextBursts: Burst[],
  bulletId: number,
  burstId: number,
): [number, number] {
  if (s.fireCooldown > 0) return [bulletId, burstId];
  const wp = weaponFor(s.archetype, s.level);
  const tx = s.x + s.dx * 100;
  const ty = s.y + s.dy * 100;

  const shots = wp.pattern === "burst" ? 1 : wp.barrels;
  const mid = (shots - 1) / 2;
  let nextIdBullets = bulletId;
  let nextIdBursts = burstId;
  for (let i = 0; i < shots; i++) {
    const bolt = spawnBullet(nextIdBullets, s, tx, ty, (i - mid) * wp.spread);
    nextBullets.push(bolt);

    const muzzle = shipRadius(s.level) + 1;
    const burstAngle = bolt.angle;
    nextBursts.push({
      id: nextIdBursts++,
      x: Math.floor(wrapX(s.x + Math.sin(burstAngle) * muzzle)),
      y: Math.floor(wrapY(s.y + Math.cos(burstAngle) * muzzle)),
      kind: BURST_MUZZLE,
      rgb: s.color,
      rot: burstAngle,
      start: performance.now(),
      variant: 0,
    });
    nextIdBullets++;
  }

  const oc = s.overchargeTime > 0 ? OVERCHARGE_MULT : 1;
  const full = fireCooldownFor(s.archetype, s.level) * oc;
  let nextBurstCount = s.burstCount;
  let nextFireCooldown = full;
  if (wp.pattern === "burst") {
    nextBurstCount += 1;
    if (nextBurstCount >= wp.burstShots) {
      nextBurstCount = 0;
      nextFireCooldown = full;
    } else {
      nextFireCooldown = wp.burstGap * oc;
    }
  }

  nextShips[idx] = {
    ...s,
    fireCooldown: nextFireCooldown,
    burstCount: nextBurstCount,
  };
  return [nextIdBullets, nextIdBursts];
}

function handleMine(
  s: LightCycle,
  nextShips: LightCycle[],
  idx: number,
  nextMines: Mine[],
  mineId: number,
) {
  if (s.mines <= 0) return;
  const back = shipRadius(s.level) + 3;
  nextMines.push({
    id: mineId,
    x: wrapX(s.x - s.dx * back),
    y: wrapY(s.y - s.dy * back),
    team: s.colorName,
    rgb: s.color,
    arm: MINE_ARM,
    life: MINE_LIFE,
    spin: 0,
    spinRate: 0.06,
  });
  nextShips[idx] = {
    ...s,
    mines: s.mines - 1,
  };
}

function findNearestMissileTarget(
  s: LightCycle,
  ships: readonly LightCycle[],
): LightCycle | null {
  let bestTgt: LightCycle | null = null;
  let bestD2 = PILOT_MISSILE_RANGE ** 2;
  for (const other of ships) {
    if (other.id === s.id || other.colorName === s.colorName) continue;
    if (!inField(other.x, other.y, 0)) continue;
    const dx = other.x - s.x;
    const dy = other.y - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestTgt = other;
    }
  }
  return bestTgt;
}

function handleMissile(
  s: LightCycle,
  nextShips: LightCycle[],
  idx: number,
  nextMissiles: Missile[],
  missileId: number,
  ships: readonly LightCycle[],
): number {
  if (!pilotHasMissiles(s.archetype, s.level) || s.fuel <= ABILITY_FUEL.missile)
    return missileId;
  const bestTgt = findNearestMissileTarget(s, ships);
  if (bestTgt) {
    const launch = s.level >= MAX_LEVEL ? spawnEmpMissile : spawnMissile;
    nextMissiles.push(launch(missileId, s, bestTgt));
    nextShips[idx] = {
      ...s,
      fuel: Math.max(0, s.fuel - ABILITY_FUEL.missile),
    };
    return missileId + 1;
  }
  return missileId;
}

function handleBuffs(
  s: LightCycle,
  nextShips: LightCycle[],
  idx: number,
  actionId: number,
) {
  if (actionId === 4 && s.fuel > ABILITY_FUEL.boost) {
    nextShips[idx] = {
      ...s,
      boostTime: s.boostTime + 120,
      fuel: Math.max(0, s.fuel - ABILITY_FUEL.boost),
    };
  } else if (
    actionId === 5 &&
    s.fuel > ABILITY_FUEL.shield &&
    s.maxShield > 0
  ) {
    nextShips[idx] = {
      ...s,
      shield: Math.min(s.maxShield, s.shield + 2),
      fuel: Math.max(0, s.fuel - ABILITY_FUEL.shield),
    };
  } else if (actionId === 6 && s.fuel > ABILITY_FUEL.cloak) {
    nextShips[idx] = {
      ...s,
      invulnTime: s.invulnTime + 120,
      fuel: Math.max(0, s.fuel - ABILITY_FUEL.cloak),
    };
  } else if (actionId === 7 && s.fuel > ABILITY_FUEL.field) {
    nextShips[idx] = {
      ...s,
      forceFieldTime: s.forceFieldTime + 120,
      fuel: Math.max(0, s.fuel - ABILITY_FUEL.field),
    };
  }
}

/** Execute a manually-triggered quick action on the user-controlled ship. */
// Mutable working copies of every pool a manual action can touch, plus their id
// cursors. Handlers mutate this in place; handleUserAction freezes it back.
type ActionPools = {
  ships: LightCycle[];
  bullets: Bullet[];
  missiles: Missile[];
  mines: Mine[];
  bursts: Burst[];
  idBullets: number;
  idMissiles: number;
  idMines: number;
  idBursts: number;
  scoreGain: number; // points banked this action (nova kills)
};

type NovaCone = { cosArc: number; radius: number; dmg: number };

// An enemy caught in the pilot's nova cone → a damage-applied copy, or null when
// it's an ally, out of reach, or outside the facing arc.
const novaStrike = (
  s: LightCycle,
  e: LightCycle,
  cone: NovaCone,
): LightCycle | null => {
  if (e.colorName === s.colorName) return null;
  const ex = deltaX(s.x, e.x);
  const ey = deltaY(s.y, e.y);
  const dist = Math.hypot(ex, ey);
  if (dist < 1 || dist > cone.radius) return null;
  if ((ex * s.dx + ey * s.dy) / dist < cone.cosArc) return null;
  const wounded = { ...e };
  hurtShip(wounded, cone.dmg);
  return wounded;
};

const novaBurst = (id: number, e: LightCycle): Burst => ({
  id,
  x: Math.floor(e.x),
  y: Math.floor(e.y),
  kind: BURST_EXPLOSION,
  rgb: e.color,
  gore: goreOf(e),
  rot: 0,
  start: performance.now(),
  variant: 0,
});

// Apply the nova cone across the ship list: survivors (with the pilot's fuel
// docked), plus the enemies it killed (for bursts + score).
const applyNova = (
  s: LightCycle,
  ships: readonly LightCycle[],
  cone: NovaCone,
): { survivors: LightCycle[]; dead: LightCycle[] } => {
  const survivors: LightCycle[] = [];
  const dead: LightCycle[] = [];
  for (const e of ships) {
    if (e.id === s.id) {
      survivors.push({ ...e, fuel: Math.max(0, e.fuel - NOVA_FUEL_COST) });
      continue;
    }
    const struck = novaStrike(s, e, cone);
    if (!struck || struck.hp > 0) survivors.push(struck ?? e);
    else dead.push(e);
  }
  return { survivors, dead };
};

// Nova (arcade): a fuel-gated forward-cone blast. Damages every enemy inside the
// pilot's facing arc within reach; each stack widens the arc and adds reach +
// damage, so fuel is the only rate limit. Kills are removed here and counted by
// the arcade wave machine's death-diff next tick (see advanceWave).
function handleNova(world: World, s: LightCycle, p: ActionPools): void {
  const rank = world.run ? pilotMods(world.run.augments).novaRank : 0;
  if (rank <= 0 || s.fuel < NOVA_FUEL_COST) return;
  const cone: NovaCone = {
    cosArc: Math.cos(Math.min(Math.PI, NOVA_ARC + (rank - 1) * NOVA_ARC_STEP)),
    radius: NOVA_RADIUS + (rank - 1) * NOVA_RADIUS_STEP,
    dmg: NOVA_DAMAGE + (rank - 1) * NOVA_DAMAGE_STEP,
  };
  const { survivors, dead } = applyNova(s, p.ships, cone);
  p.ships = survivors;
  for (const e of dead)
    if (!diesOnStage(e)) p.bursts.push(novaBurst(p.idBursts++, e));
  p.scoreGain += dead.length * SCORE_KILL;
}

/** Route one manual action to its handler, mutating `p` in place. */
function dispatchAction(
  world: World,
  s: LightCycle,
  idx: number,
  actionId: number,
  p: ActionPools,
): void {
  switch (actionId) {
    case 1:
      [p.idBullets, p.idBursts] = handleFire(
        s,
        p.ships,
        idx,
        p.bullets,
        p.bursts,
        p.idBullets,
        p.idBursts,
      );
      break;
    case 2:
      handleMine(s, p.ships, idx, p.mines, p.idMines++);
      break;
    case 3:
      p.idMissiles = handleMissile(
        s,
        p.ships,
        idx,
        p.missiles,
        p.idMissiles,
        world.ships.items,
      );
      break;
    case 9:
      handleNova(world, s, p);
      break;
    default:
      handleBuffs(s, p.ships, idx, actionId);
  }
}

const BREAK_GOLD: Rgb = [1.0, 0.85, 0.35];

const breakBulletCancel = (
  world: World,
  team: string,
  bursts: Burst[],
  idBursts0: number,
): {
  bullets: Bullet[];
  pickups: Pickup[];
  nextPickupId: number;
  idBursts: number;
} => {
  const kept: Bullet[] = [];
  const orbs: Pickup[] = [];
  let nextPickupId = world.pickups.nextId;
  let idBursts = idBursts0;
  for (const b of world.bullets.items) {
    if (b.team === team) {
      kept.push(b);
      continue;
    }
    bursts.push({
      id: idBursts++,
      x: Math.floor(b.x),
      y: Math.floor(b.y),
      kind: BURST_SHIELD,
      rgb: BREAK_GOLD,
      rot: 0,
      start: performance.now(),
      variant: 0,
    });
    if (orbs.length < BREAK_ORB_CAP) {
      orbs.push({
        id: nextPickupId++,
        x: b.x,
        y: b.y,
        vx: 0,
        vy: BULLET_CANCEL_ORB_SPEED,
        kind: XP_ORB_KIND,
        bob: (b.id * 1.618) % (Math.PI * 2),
        life: BULLET_CANCEL_ORB_LIFE,
      });
    }
  }
  return {
    bullets: kept,
    pickups: [...world.pickups.items, ...orbs],
    nextPickupId,
    idBursts,
  };
};

const breakShockwave = (
  s: LightCycle,
  ships: readonly LightCycle[],
): { survivors: LightCycle[]; dead: LightCycle[] } => {
  const r2 = BREAK_RADIUS * BREAK_RADIUS;
  const survivors: LightCycle[] = [];
  const dead: LightCycle[] = [];
  for (const e of ships) {
    if (e.id === s.id) {
      survivors.push({
        ...e,
        invulnTime: Math.max(e.invulnTime, BREAK_INVULN_GENS),
      });
      continue;
    }
    if (e.colorName === s.colorName) {
      survivors.push(e);
      continue;
    }
    const dx = deltaX(s.x, e.x);
    const dy = deltaY(s.y, e.y);
    if (dx * dx + dy * dy > r2) {
      survivors.push(e);
      continue;
    }
    const hit = { ...e };
    hurtShip(hit, BREAK_DAMAGE);
    if (hit.hp > 0) survivors.push(hit);
    else dead.push(e);
  }
  return { survivors, dead };
};

// Break Special (scroll mode, actionId 9): the pilot casts the elder sign. A
// kill-charged screen-wide bullet cancel + close-range shockwave + brief safety invulnerability.
function handleBreakSpecial(world: World, s: LightCycle): World {
  const run = world.run;
  if (!run || (run.breakCharge ?? 0) < BREAK_MAX_CHARGE) return world;
  const bursts = [...world.bursts.items];
  const cancelled = breakBulletCancel(
    world,
    s.colorName,
    bursts,
    world.bursts.nextId,
  );
  let idBursts = cancelled.idBursts;
  bursts.push({
    id: idBursts++,
    x: s.x,
    y: s.y,
    kind: BURST_SIGN,
    rgb: BREAK_GOLD,
    start: performance.now(),
    variant: 0,
  });
  const { survivors, dead } = breakShockwave(s, world.ships.items);
  for (const e of dead) {
    const burst = novaBurst(idBursts++, e);
    bursts.push(
      goesDark(world, e)
        ? { ...burst, ...lastLight(e), gore: undefined }
        : burst,
    );
  }
  return {
    ...world,
    ships: { ...world.ships, items: survivors },
    adrift: joinedBy(world, dead),
    bullets: { ...world.bullets, items: cancelled.bullets },
    pickups: { items: cancelled.pickups, nextId: cancelled.nextPickupId },
    bursts: { items: bursts, nextId: idBursts },
    run: { ...run, breakCharge: 0, kills: run.kills + dead.length },
    score:
      dead.length > 0
        ? {
            ...world.score,
            [s.colorName]:
              (world.score[s.colorName] ?? 0) + dead.length * SCORE_KILL,
          }
        : world.score,
  };
}

function handleUserAction(world: World, actionId: number): World {
  if (world.controlledShipId === null) return world;
  const ships = world.ships.items;
  const idx = ships.findIndex((s) => s.id === world.controlledShipId);
  if (idx === -1) return world;
  const s = ships[idx];
  if (actionId === 9 && world.config.format === "scroll") {
    return handleBreakSpecial(world, s);
  }
  if (s.fuel <= 0) return world;

  const p: ActionPools = {
    ships: [...ships],
    bullets: [...world.bullets.items],
    missiles: [...world.missiles.items],
    mines: [...world.mines.items],
    bursts: [...world.bursts.items],
    idBullets: world.bullets.nextId,
    idMissiles: world.missiles.nextId,
    idMines: world.mines.nextId,
    idBursts: world.bursts.nextId,
    scoreGain: 0,
  };
  dispatchAction(world, s, idx, actionId, p);

  return {
    ...world,
    ships: { ...world.ships, items: p.ships },
    bullets: { ...world.bullets, items: p.bullets, nextId: p.idBullets },
    missiles: { ...world.missiles, items: p.missiles, nextId: p.idMissiles },
    mines: { ...world.mines, items: p.mines, nextId: p.idMines },
    bursts: { ...world.bursts, items: p.bursts, nextId: p.idBursts },
    score:
      p.scoreGain > 0
        ? {
            ...world.score,
            [s.colorName]: (world.score[s.colorName] ?? 0) + p.scoreGain,
          }
        : world.score,
  };
}

// A pending wave-clear offer freezes the sim: ticks and manual actions are
// identity until the pilot picks. Enforced at the sim's interface so no caller
// can keep the fight running under the offer dialog. World-replacing msgs
// (pickAugment, reset, …) still pass.
const frozenByOffer = (msg: Msg, world: World): boolean =>
  world.run?.offer != null && (msg.kind === "tick" || msg.kind === "action");

// Cut the between-waves breather short. Only the wave director has a phase, so
// this is a no-op on a run without one.
const skipIntermission = (world: World): World => {
  const run = world.run;
  const waves = run?.waves;
  return !run || waves?.phase !== "intermission"
    ? world
    : { ...world, run: { ...run, waves: { ...waves, phase: "fight" } } };
};

const setControlKeys = (
  world: World,
  msg: Extract<Msg, { kind: "controlKeys" }>,
): World => ({
  ...world,
  controlKeys: {
    up: msg.up,
    down: msg.down,
    left: msg.left,
    right: msg.right,
    space: msg.space,
    ...(msg.focus ? { focus: true } : {}),
    ...(msg.sx !== undefined || msg.sy !== undefined
      ? { sx: msg.sx ?? 0, sy: msg.sy ?? 0 }
      : {}),
    ...(msg.ax || msg.ay ? { ax: msg.ax ?? 0, ay: msg.ay ?? 0 } : {}),
  },
});

export function update(msg: Msg, world: World): World {
  if (frozenByOffer(msg, world)) return world;
  // Rotate the field furniture ring to this world's age before any handler
  // reads a base/portal/pad position (deterministic — derived only from age).
  setOrbitPhase(world.age);
  switch (msg.kind) {
    case "tick":
      return tick(world, msg.steps, msg.now);
    case "launch":
      // An arcade run has one pilot and its own waves: no free ships.
      return world.run ? world : launchShip(world, msg.dir);
    case "drop":
      return spawnShip(world, msg.x, msg.y);
    case "rally":
      return rallyTeam(world, msg.x, msg.y);
    case "reset": {
      const [seed] = nextInt(world.seed, 2 ** 31);
      // Any piloted run (arcade or a scroll stage) restarts as a piloted run;
      // resetting one through initWorld would hand back an autobattle world
      // with no pilot to fly.
      return world.config.run
        ? initArcadeWorld(seed, world.config)
        : initWorld(seed, world.config);
    }
    case "replenish":
      return reinforceUnderdog(world);
    case "control":
      return {
        ...world,
        controlledShipId: msg.shipId,
        lockedTargetId: null, // re-acquired by the tick for the new pilot
        controlKeys: {
          up: false,
          down: false,
          left: false,
          right: false,
          space: false,
        },
      };
    case "cycleTarget":
      return { ...world, lockedTargetId: cycleLock(world, msg.dir) };
    case "controlKeys":
      return setControlKeys(world, msg);
    case "controlModel":
      return { ...world, controlModel: msg.model };
    case "action":
      return handleUserAction(world, msg.actionId);
    case "arcadeSkipIntermission":
      return skipIntermission(world);
    case "nextStage":
      return startNextStage(world);
    case "pickAugment":
      return pickAugment(world, msg.id);
    default:
      return assertNever(msg);
  }
}

// Bank a wave-clear augment pick into the run's stack and clear the offer (which
// un-freezes the sim and lets the next wave muster). The live pilot's caps are
// re-baked from the level tables × the new stack — always from the base table,
// never compounding on the stored value — and topped off, since the pick is a
// reward. Offense augments (damage/cooldown/speed/regen) apply at their per-use
// read sites, so only hp/shield need baking here.
function pickAugment(world: World, id: OfferId): World {
  const a = world.run;
  if (!a?.offer?.includes(id)) return world;
  if (isPath(id)) return { ...world, run: { ...a, path: id, offer: null } };
  const augments = { ...a.augments, [id]: (a.augments[id] ?? 0) + 1 };
  const mods = pilotMods(augments);
  const items = world.ships.items.map((s) => {
    if (s.id !== world.controlledShipId) return s;
    const { maxHp, maxShield } = bakeCaps(mods, {
      maxHp: maxHpFor(s.archetype, s.level),
      maxShield: shieldForLevel(s.level),
    });
    return { ...s, maxHp, maxShield, hp: maxHp, shield: maxShield };
  });
  return {
    ...world,
    ships: { ...world.ships, items },
    run: { ...a, augments, offer: null },
  };
}
