// The authored half of a scroll stage (#30): a script of formations, placed by
// distance along the stage, read by a cursor as the window climbs past them.
//
// Nothing here rolls dice. A stage is the same every run — that is what makes
// it learnable, and learnable is the whole reason a shmup stage is authored
// rather than generated. The trickle in scroll.ts stays as the fallback for a
// run with no script (see scrollStep).

import { normalize } from "~/engine/physics";
import type { HullTier } from "~/hull/catalog";
import { bossVelocity, isBossPath } from "./boss-motion";
import { CALLED_HOLD_GENS, riteShare } from "./calls";
import { markFor } from "./court";
import { skinFor } from "./enemies";
import { placePickup, placeShip } from "./factory";
import { isWarded } from "./forts";
import { huntVelocity } from "./hunter";
import { isUnder, TIDE_GENS } from "./mini-boss";
import { pathsOf } from "./paths";
import { scrollSpeed } from "./scroll";
import { gateAt } from "./structures";
import {
  activeTeams,
  BOSS_BURST_GENS,
  BOSS_CLEAR_BONUS,
  BOSS_CLEAR_GENS,
  BOSS_RUPTURE_GENS,
  BULLET_CANCEL_ORB_CAP,
  BULLET_CANCEL_ORB_LIFE,
  BULLET_CANCEL_ORB_SPEED,
  FORM_GROWTH,
  FORT_CLEAR_BONUS,
  hitRadius,
  MOULT_GENS,
  MOULT_TEAR_GENS,
} from "./tuning";
import {
  ARENA,
  BURST_EXPLOSION,
  BURST_RITE,
  BURST_SIGN,
  type Bullet,
  type Burst,
  type Called,
  CORE_KIND,
  DEFAULT_GRID_H,
  type FormationShape,
  type FormationSpec,
  type FortSpec,
  type LightCycle,
  type MiniBossSpec,
  type Pickup,
  type RunConfig,
  type StageBossSpec,
  type StageBossState,
  type StageDrop,
  type StageEntry,
  type StagePathKind,
  type StagePathState,
  type World,
  XP_ORB_KIND,
} from "./types";

/** Spacing between neighbouring ships in a formation, in cells. */
const FORMATION_GAP = 22;

/** How far beyond the leading edge a formation forms up, in cells. */
const FORM_AHEAD = 40;

/**
 * Where ship `i` of `count` sits relative to the formation's centre. Forward is
 * -y, so a positive dy is *behind* the formation's nose: a vee trails its
 * wings, a column strings out astern.
 */
const formationOffset = (
  shape: FormationShape,
  i: number,
  count: number,
): [number, number] => {
  const off = i - (count - 1) / 2;
  switch (shape) {
    case "line":
      return [off * FORMATION_GAP, 0];
    case "vee":
      return [off * FORMATION_GAP, Math.abs(off) * FORMATION_GAP];
    case "column":
      return [0, i * FORMATION_GAP];
    case "echelon":
      return [off * FORMATION_GAP, off * FORMATION_GAP];
  }
};

/** Cells of stage flown so far. Forward is -y, so travel is a falling scrollY. */
export const stageTravelled = (world: World): number => -world.scrollY;

/** Margin kept between a formation's outermost ship and the corridor edge. */
const EDGE_MARGIN = 8;

/**
 * Slide the whole formation inside the corridor rather than clamping each ship
 * to the edge: a per-ship clamp stacks the outer ships on one x and throws away
 * the spacing the shape was authored for.
 */
const formationCentre = (
  spec: FormationSpec,
  offsets: [number, number][],
  margin: number,
) => {
  const xs = offsets.map(([ox]) => ox);
  const lo = ARENA.x0 + margin - Math.min(...xs);
  const hi = ARENA.x0 + ARENA.w - margin - Math.max(...xs);
  // A formation wider than the corridor can't fit; centre it and let the edges
  // spill rather than pinning it to one side.
  if (hi < lo) return (lo + hi) / 2;
  return Math.min(hi, Math.max(lo, spec.x));
};

const makeStagePath = (
  spec: FormationSpec,
  anchorX: number,
): StagePathState | undefined =>
  spec.path
    ? {
        kind: spec.path,
        age: 0,
        anchorX,
        ...(spec.holdY !== undefined ? { holdY: spec.holdY } : {}),
        ...(spec.holdGens !== undefined ? { holdGens: spec.holdGens } : {}),
      }
    : undefined;

/**
 * Build one formation's ships around `noseY`, the y its leading ship sits on.
 * They face nose-down (+y) — pointed at the pilot, who is flying up-stage at
 * them. The corridor forms them up beyond the leading edge; the flip beat (#31)
 * plants them inside the window, which is the only difference between the two.
 */
export const buildFormation = (
  world: World,
  spec: FormationSpec,
  firstId: number,
  noseY: number,
  margin = EDGE_MARGIN,
): LightCycle[] => {
  const teams = activeTeams(world.config);
  const name = spec.team ?? world.config.run?.enemyTeams[0];
  const team = teams.find((t) => t.name === name) ?? teams[teams.length - 1];
  const offsets: [number, number][] = [];
  for (let i = 0; i < spec.count; i++)
    offsets.push(formationOffset(spec.shape, i, spec.count));
  const centre = formationCentre(spec, offsets, margin);
  return offsets.map(([ox, oy], i) => {
    const sx = centre + ox;
    const ship = placeShip(
      firstId + i,
      sx,
      noseY + oy,
      spec.level,
      spec.hull,
      team,
      [0, 1],
    );
    const stagePath = makeStagePath(spec, sx);
    return {
      ...ship,
      skin: spec.calls ? "cantor" : skinFor(spec.hull, spec.emitter),
      ...(spec.calls ? { calls: spec.calls } : {}),
      ...(spec.emitter ? { emitter: spec.emitter } : {}),
      ...(stagePath ? { stagePath } : {}),
    };
  });
};

/** A tank that outlasts the slowest pass over a base. */
const FORT_FUEL = 1e6;

/** Build a base: its guns, then the core they guard. The part nearest the pilot
 * sits on `noseY`, so all of it scrolls in from beyond the window. */
const buildFort = (
  world: World,
  entry: StageEntry,
  fort: FortSpec,
  firstId: number,
  noseY: number,
): LightCycle[] => {
  const low = Math.max(0, ...fort.guns.map((g) => g.dy));
  const part = (spec: Partial<StageEntry>, id: number, dy: number) => {
    const [ship] = buildFormation(
      world,
      { ...entry, ...spec, shape: "line", count: 1, path: "moored" },
      id,
      noseY - low + dy,
    );
    return { ...ship, fuel: FORT_FUEL, maxFuel: FORT_FUEL };
  };
  const guns = fort.guns.map(({ dx, dy, ...gun }, i) =>
    part({ ...gun, x: entry.x + dx }, firstId + i, dy),
  );
  const core: LightCycle = {
    ...part({}, firstId + guns.length, 0),
    skin: undefined,
    bodyRadius: fort.radius,
    fort: fort.body,
    hp: fort.hp,
    maxHp: fort.hp,
    shield: 0,
    maxShield: 0,
    guards: guns.map((g) => g.id),
  };
  return [...guns, core];
};

/** Default screen-relative depth (cells from window top) for a hovering anchor. */
const DEFAULT_HOLD_Y = 68;
/** Default hold duration (gens) before a hovering anchor peels off. */
const DEFAULT_HOLD_GENS = 200;
/** Gens allotted for a hover anchor's entry descent before the hold clock ends. */
const HOVER_ENTRY_GENS = 80;

const midX = (): number => ARENA.x0 + ARENA.w / 2;
/** Gens a swoop formation descends straight before banking across the corridor. */
const SWOOP_LEAD_GENS = 45;

const orientedVelocity = (vx: number, vy: number) => {
  const [hx, hy] = normalize([vx, vy], [0, 1]);
  return { vx, vy, hx, hy };
};

const swoopVelocity = (path: StagePathState, cruise: number) => {
  const dir = path.kind === "swoop-left" ? -1 : 1;
  const t =
    path.age <= SWOOP_LEAD_GENS
      ? 0
      : Math.min(1, (path.age - SWOOP_LEAD_GENS) / 35);
  return orientedVelocity(dir * cruise * 0.95 * t, cruise * (0.75 - 0.5 * t));
};

const hoverVelocity = (
  s: LightCycle,
  path: StagePathState,
  world: World,
  cruise: number,
) => {
  const holdY = path.holdY ?? DEFAULT_HOLD_Y;
  const holdEnd = HOVER_ENTRY_GENS + (path.holdGens ?? DEFAULT_HOLD_GENS);
  if (path.age >= holdEnd) {
    const dir = path.anchorX < midX() ? -1 : 1;
    return orientedVelocity(dir * cruise * 0.7, cruise * 0.6);
  }
  const dy = world.scrollY + holdY - s.y;
  const drift = -scrollSpeed(world);
  if (dy > 6) {
    return { vx: 0, vy: Math.min(cruise * 0.9, dy + drift), hx: 0, hy: 1 };
  }
  return {
    vx: Math.sin(path.age * 0.035 + s.id * 0.7) * cruise * 0.22,
    vy: drift + dy * 0.15,
    hx: 0,
    hy: 1,
  };
};

const pincerVelocity = (path: StagePathState, cruise: number) => {
  const dir = path.anchorX < midX() ? 1 : -1;
  const t = Math.min(1, path.age / 70);
  return orientedVelocity(
    dir * cruise * (0.95 - 0.5 * t),
    cruise * (0.2 + 0.65 * t),
  );
};

const strafeVelocity = (
  s: LightCycle,
  path: StagePathState,
  world: World,
  cruise: number,
) => {
  const holdY = path.holdY ?? DEFAULT_HOLD_Y;
  const holdEnd = HOVER_ENTRY_GENS + (path.holdGens ?? DEFAULT_HOLD_GENS);
  if (path.age >= holdEnd) {
    const dir = path.anchorX < midX() ? -1 : 1;
    return orientedVelocity(dir * cruise * 0.7, cruise * 0.6);
  }
  const dy = world.scrollY + holdY - s.y;
  const drift = -scrollSpeed(world);
  if (dy > 6) {
    return { vx: 0, vy: Math.min(cruise * 0.9, dy + drift), hx: 0, hy: 1 };
  }
  // Sweep smoothly across the corridor while keeping away from the side walls.
  const margin = 56;
  const rawVx = Math.cos(path.age * 0.028 + s.id * 0.9) * cruise * 0.95;
  const vx =
    s.x < ARENA.x0 + margin
      ? Math.abs(rawVx)
      : s.x > ARENA.x0 + ARENA.w - margin
        ? -Math.abs(rawVx)
        : rawVx;
  return { vx, vy: drift + dy * 0.15, hx: 0, hy: 1 };
};

const diveVelocity = (path: StagePathState, world: World, cruise: number) => {
  if (path.age < 38) return { vx: 0, vy: cruise * 1.1, hx: 0, hy: 1 };
  if (path.age < 92) return { vx: 0, vy: -scrollSpeed(world), hx: 0, hy: 1 };
  return { vx: 0, vy: cruise * 1.25, hx: 0, hy: 1 };
};

/**
 * Deterministic velocity and heading for a ship following an authored corridor
 * flight path. Keeps stage formations flying readable shmup choreography
 * instead of dissolving into all-range boids.
 */
export const stagePathVelocity = (
  s: LightCycle,
  world: World,
  cruise: number,
): { vx: number; vy: number; hx: number; hy: number } => {
  const path = s.stagePath;
  if (!path) return { vx: s.vx, vy: s.vy, hx: s.dx, hy: s.dy };
  if (isBossPath(path.kind)) return bossVelocity(s, world, path.kind);
  switch (path.kind) {
    case "straight":
      return { vx: 0, vy: cruise * 0.55, hx: 0, hy: 1 };
    case "sine":
      return orientedVelocity(
        Math.cos(path.age * 0.042) * cruise * 1.05,
        cruise * 0.45,
      );
    case "swoop-left":
    case "swoop-right":
      return swoopVelocity(path, cruise);
    case "hover":
      return hoverVelocity(s, path, world, cruise);
    case "pincer":
      return pincerVelocity(path, cruise);
    case "strafe":
      return strafeVelocity(s, path, world, cruise);
    case "dive":
      return diveVelocity(path, world, cruise);
    case "hunt":
      return huntVelocity(s, world);
    case "moored":
      return { vx: 0, vy: 0, hx: 0, hy: 1 };
  }
};

/** The ships of one entry, and the reward they owe if it carries one. */
const enterEntry = (
  world: World,
  entry: StageEntry,
  firstId: number,
): { flight: LightCycle[]; drops: StageDrop[] } => {
  const noseY = world.scrollY - FORM_AHEAD;
  const { fort, drop } = entry;
  const flight = fort
    ? buildFort(world, entry, fort, firstId, noseY)
    : buildFormation(world, entry, firstId, noseY);
  if (drop === undefined) return { flight, drops: [] };
  // Only the core of a base pays.
  const payers = fort ? flight.slice(-1) : flight;
  return {
    flight,
    drops: [
      {
        ids: payers.map((s) => s.id),
        kind: drop,
        x: entry.x,
        y: world.scrollY,
        ...(fort ? { fort: fort.name } : {}),
      },
    ],
  };
};

/** The pilot is still owed this core, by the next formation that has no reward
 * of its own: a level of the gun must not hang on one formation. */
export const owed = (d: StageDrop): StageDrop => ({ ...d, ids: [] });

const isOwed = (d: StageDrop): boolean => d.ids.length === 0;

/** The first core that is owed passes to a formation with no reward of its own. */
const payDebt = (
  drops: StageDrop[],
  entry: StageEntry,
  flight: readonly LightCycle[],
): void => {
  const debt = drops.findIndex(isOwed);
  if (debt >= 0 && entry.drop === undefined)
    drops[debt] = { ...drops[debt], ids: flight.map((s) => s.id) };
};

/** A mini-boss of the corridor. It owes what a formation would. */
const enterLord = (world: World, { mini, drop, x }: StageEntry): World => {
  const cfg = world.config.run;
  if (!mini || !cfg) return world;
  const ids = [world.ships.nextId];
  const debt = { ids, kind: drop, x, y: world.scrollY };
  const stageDrops = drop === undefined ? [] : [{ ...debt, kind: drop }];
  return spawnBoss(
    { ...world, stageDrops: [...world.stageDrops, ...stageDrops] },
    mini,
    cfg,
  );
};

// Enter every formation the stage has now reached, and open a pending reward
// for each one authored to carry a drop.
const enterFormations = (world: World): World => {
  const script = world.config.run?.stage;
  if (!script) return world;
  const travelled = stageTravelled(world);
  let cursor = world.stageCursor;
  let nextId = world.ships.nextId;
  let lord: StageEntry | undefined;
  const items = [...world.ships.items];
  const drops = [...world.stageDrops];
  while (cursor < script.entries.length) {
    const entry = script.entries[cursor];
    if (entry.at > travelled) break;
    if (entry.mini) {
      lord = entry;
      cursor += 1;
      break; // the window stops for it, so nothing else is due
    }
    const entered = enterEntry(world, entry, nextId);
    items.push(...entered.flight);
    drops.push(...entered.drops);
    payDebt(drops, entry, entered.flight);
    nextId += entered.flight.length;
    cursor += 1;
  }
  if (cursor === world.stageCursor) return world;
  const entered: World = {
    ...world,
    stageCursor: cursor,
    stageDrops: drops,
    ships: { items, nextId },
  };
  return lord ? enterLord(entered, lord) : entered;
};

/** Mean position of a formation's survivors, or null once they are all gone. */
const survivorCentre = (
  world: World,
  ids: readonly number[],
): [number, number] | null => {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (const s of world.ships.items) {
    if (!ids.includes(s.id)) continue;
    sx += s.x;
    sy += s.y;
    n += 1;
  }
  return n === 0 ? null : [sx / n, sy / n];
};

/**
 * True when the formation left the field alive rather than being shot down.
 * Ships are culled once they fall behind the window, so a formation the pilot
 * simply flew away from vanishes the same way a destroyed one does — the last
 * place it was seen is what tells the two apart, and a wake-side exit pays
 * nothing. Otherwise every formation is a guaranteed power-up for dodging.
 */
const escaped = (d: StageDrop): boolean =>
  d.y > ARENA.y0 + ARENA.h || d.x < ARENA.x0 || d.x > ARENA.x0 + ARENA.w;

/** What stays pending of a reward, or "due" once it must be paid. */
const follow = (world: World, d: StageDrop): StageDrop[] | "due" => {
  if (isOwed(d)) return [d];
  const centre = survivorCentre(world, d.ids);
  if (centre) return [{ ...d, x: centre[0], y: centre[1] }];
  if (!escaped(d)) return "due";
  return d.kind === CORE_KIND ? [owed(d)] : [];
};

// Settle the pending rewards: track the survivors, and pay out where the last
// of them died.
const resolveDrops = (world: World, now: number): World => {
  if (world.stageDrops.length === 0) return world;
  const broken: StageDrop[] = [];
  const pending: StageDrop[] = [];
  const dropped: Pickup[] = [];
  let nextId = world.pickups.nextId;
  for (const d of world.stageDrops) {
    const left = follow(world, d);
    if (left !== "due") {
      pending.push(...left);
      continue;
    }
    if (d.fort) broken.push(d);
    dropped.push(placePickup(nextId, d.x, d.y, d.kind));
    nextId += 1;
  }
  if (dropped.length === 0 && pending.length === world.stageDrops.length) {
    return { ...world, stageDrops: pending };
  }
  const paid: World = {
    ...world,
    stageDrops: pending,
    pickups: {
      items: [...world.pickups.items, ...dropped],
      nextId,
    },
  };
  return broken.reduce((w, d) => breakFort(w, d, now), paid);
};

const bossPhaseIndex = (spec: StageBossSpec, frac: number): number => {
  let idx = 0;
  for (let i = 1; i < spec.phases.length; i++) {
    // The slack lets HP held exactly on the line count as over it.
    if (frac <= spec.phases[i].hpFraction + 1e-9) idx = i;
  }
  return idx;
};

/** Turn every bolt that `struck` picks into an XP orb, up to a cap. */
const cancelBullets = (world: World, struck: (b: Bullet) => boolean): World => {
  const kept = [];
  const orbs: Pickup[] = [];
  let nextPickupId = world.pickups.nextId;
  for (const b of world.bullets.items) {
    if (!struck(b)) {
      kept.push(b);
      continue;
    }
    if (orbs.length < BULLET_CANCEL_ORB_CAP) {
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
    ...world,
    bullets: { ...world.bullets, items: kept },
    pickups: {
      items: [...world.pickups.items, ...orbs],
      nextId: nextPickupId,
    },
  };
};

/** Spread the three body forms over however many phases a boss has. A mini-boss
 * has two of each. */
export const bossForm = (phase: number, phases: number): HullTier => {
  if (phases < 3) return phase > 0 ? 1 : 0;
  return phase >= phases - 1 ? 2 : phase * 2 >= phases - 1 ? 1 : 0;
};

/** The HP this form holds on to until it has moulted: where the next begins. */
const hpFloorFor = (
  spec: StageBossSpec,
  form: HullTier,
): { hpFloor?: number } => {
  const next = spec.phases.find(
    (_, i) => bossForm(i, spec.phases.length) > form,
  );
  return {
    hpFloor: next && next.hpFraction * (spec.hp + spec.shield),
  };
};

/** Where on its HP bar a boss changes body, as shares of the whole. */
export const formMarks = ({ phases }: StageBossSpec): number[] =>
  phases
    .filter(
      (_, i) =>
        i > 0 && bossForm(i, phases.length) > bossForm(i - 1, phases.length),
    )
    .map((p) => p.hpFraction);

/** A mini-boss holds its place, so in a tall window it stands lower: the shots
 * of a pilot must reach it. */
const holdOf = (spec: StageBossSpec | MiniBossSpec): number =>
  "stay" in spec
    ? spec.holdY + Math.max(0, ARENA.h - DEFAULT_GRID_H) / 2
    : spec.holdY;

/** A mini-boss comes up in its place. The Hound is in a corner from the start. */
const entrance = (
  spec: StageBossSpec | MiniBossSpec,
): Pick<StagePathState, "kind" | "open"> => {
  const kind = spec.phases[0]?.path ?? "hover";
  if (kind === "pounce") return { kind, open: 0 };
  return { kind: "stay" in spec ? "rise" : kind };
};

/** A boss flies in over the top edge. A mini-boss is in its place, and it cannot
 * be hurt until it is all there. */
export const spawnBoss = (
  world: World,
  spec: StageBossSpec | MiniBossSpec,
  cfg: RunConfig,
): World => {
  const mini = "stay" in spec ? spec : null;
  const way = entrance(spec);
  const teams = activeTeams(world.config);
  const name = spec.team ?? cfg.enemyTeams[0];
  const team = teams.find((t) => t.name === name) ?? teams[teams.length - 1];
  const id = world.ships.nextId;
  const cx = midX();
  const base = placeShip(
    id,
    cx,
    world.scrollY + (mini ? holdOf(mini) : -30),
    spec.level,
    spec.hull,
    team,
    [0, 1],
  );
  const bossShip: LightCycle = {
    ...base,
    skin: spec.skin,
    form: 0,
    bodyRadius: spec.radius,
    hp: spec.hp,
    maxHp: spec.hp,
    shield: spec.shield,
    maxShield: spec.shield,
    ...(way.kind === "rise" ? { hpFloor: spec.hp } : hpFloorFor(spec, 0)),
    emitter: spec.phases[0]?.emitter ?? "spread",
    stagePath: {
      ...way,
      age: 0,
      anchorX: cx,
      holdY: holdOf(spec),
      holdGens: 999999,
    },
  };
  return {
    ...world,
    ships: { items: [...world.ships.items, bossShip], nextId: id + 1 },
    boss: {
      shipId: id,
      name: spec.name,
      phase: 0,
      maxHp: spec.hp + spec.shield,
      body: bossShip,
      ...(mini ? { mini, since: 0 } : {}),
    },
  };
};

/** Upward kick (cells/gen) when a boss loses a phase. */
const BOSS_RECOIL = 3.5;
/** Gens a new form looks about before its first shot. */
const BOSS_WAKE_GENS = 24;

/** Where the k-th tear opens on a dying body: a golden-angle walk, so it never
 * tears twice in one place and needs no roll. */
const tearAt = (body: LightCycle, k: number): [number, number] => {
  const r = hitRadius(body) * (0.35 + 0.65 * ((k * 0.618) % 1));
  return [body.x + Math.cos(k * 2.4) * r, body.y + Math.sin(k * 2.4) * r];
};

/** The last burst: [tear, size] of smaller splashes round one over the body. */
const BURST_SPLASHES = [
  [1, 1.1],
  [2, 0.9],
  [4, 1.2],
  [0, 2.3],
] as const;

type Splash = readonly [x: number, y: number, gore?: number];

/** Splashes a dying body throws between two ages: a tear on each beat, then
 * the burst. Half-open, so no batch size skips or repeats one. */
const deathSplashes = (
  body: LightCycle,
  from: number,
  to: number,
): Splash[] => {
  const out: Splash[] = [];
  const r = hitRadius(body);
  const last = Math.min(to, BOSS_BURST_GENS - 1);
  const first = Math.ceil(from / BOSS_RUPTURE_GENS);
  for (let k = first; k * BOSS_RUPTURE_GENS < last; k++)
    out.push([...tearAt(body, k), r * 0.65]);
  if (from >= BOSS_BURST_GENS || to < BOSS_BURST_GENS) return out;
  for (const [k, size] of BURST_SPLASHES) {
    const [x, y] = k ? tearAt(body, k) : [body.x, body.y];
    out.push([x, y, r * size]);
  }
  return out;
};

const throwSplashes = (
  world: World,
  splashes: readonly Splash[],
  now: number,
): World["bursts"] => ({
  items: [
    ...world.bursts.items,
    ...splashes.map(
      ([x, y, gore], i): Burst => ({
        id: world.bursts.nextId + i,
        x,
        y,
        gore,
        start: now,
        variant: 0,
        kind: BURST_EXPLOSION,
      }),
    ),
  ],
  nextId: world.bursts.nextId + splashes.length,
});

/** Gens an opened core, or a thing just called, waits before it fights. */
const STUN_GENS = 70;

/** Forget the guns that fell. When the last one goes, the ward bursts. */
const openForts = (world: World, now: number): World => {
  if (!world.ships.items.some(isWarded)) return world;
  const alive = new Set(world.ships.items.map((s) => s.id));
  const splashes: Splash[] = [];
  const items = world.ships.items.map((s): LightCycle => {
    if (!isWarded(s)) return s;
    const guards = s.guards?.filter((id) => alive.has(id)) ?? [];
    if (guards.length === s.guards?.length) return s;
    if (guards.length > 0) return { ...s, guards };
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const r = hitRadius(s) * 1.7;
      splashes.push([s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, 6]);
    }
    return { ...s, guards, fireCooldown: STUN_GENS };
  });
  return {
    ...world,
    ships: { ...world.ships, items },
    bursts: throwSplashes(world, splashes, now),
  };
};

const pilotOf = (world: World): LightCycle | undefined =>
  world.ships.items.find((s) => s.id === world.controlledShipId);

/** An elder sign burns here, gold unless `rgb` says: enemy bolts turn to orbs,
 * and the pilot's shield mends. */
const lightSign = (
  world: World,
  { x, y }: { readonly x: number; readonly y: number },
  now: number,
  rgb?: Burst["rgb"],
): World => {
  const team = world.config.run?.playerTeam;
  const w = cancelBullets(world, (b) => b.team !== team);
  const pilot = pilotOf(w);
  const sign: Burst = {
    id: w.bursts.nextId,
    x,
    y,
    start: now,
    variant: 0,
    kind: BURST_SIGN,
    ...(rgb ? { rgb } : {}),
  };
  return {
    ...w,
    bursts: { items: [...w.bursts.items, sign], nextId: sign.id + 1 },
    ships: pilot ? withShip(w, { ...pilot, shield: pilot.maxShield }) : w.ships,
  };
};

const passGate = (world: World, now: number): World => {
  const pilot = pilotOf(world);
  const gate = pilot && gateAt(world, pilot);
  if (!gate || !world.run) return world;
  return {
    ...lightSign(world, gate, now),
    run: { ...world.run, gate: gate.at },
  };
};

/** What was called tears out of the caller. It keeps the id, so it owes the
 * drop that the caller owed. */
const comeThrough = (s: LightCycle, it: Called): LightCycle => ({
  ...s,
  calls: undefined,
  called: it.name,
  skin: it.skin,
  emitter: it.emitter,
  bodyRadius: it.radius,
  hp: it.hp,
  maxHp: it.hp,
  shield: 0,
  maxShield: 0,
  fireCooldown: STUN_GENS,
  stagePath: {
    kind: it.path,
    age: 0,
    anchorX: s.x,
    holdY: s.stagePath?.holdY,
    holdGens: CALLED_HOLD_GENS,
  },
});

const answerRites = (world: World, now: number): World => {
  const due = world.ships.items.filter((s) => riteShare(s) >= 1);
  if (due.length === 0) return world;
  const splashes = due.flatMap((s) =>
    [0, 1, 2, 3, 4, 5, 6].map((k): Splash => {
      const a = (k / 7) * Math.PI * 2;
      return [s.x + Math.cos(a) * 20, s.y + Math.sin(a) * 20, 7];
    }),
  );
  const torn = throwSplashes(world, splashes, now);
  const seals = due.map(
    ({ x, y }, i): Burst => ({
      id: torn.nextId + i,
      x,
      y,
      start: now,
      variant: 0,
      kind: BURST_RITE,
    }),
  );
  return {
    ...world,
    ships: {
      ...world.ships,
      items: world.ships.items.map((s) =>
        s.calls && due.includes(s) ? comeThrough(s, s.calls) : s,
      ),
    },
    bursts: {
      items: [...torn.items, ...seals],
      nextId: torn.nextId + seals.length,
    },
  };
};

/** The core is dead: it bursts, the pilot's sign burns there, the score pays. */
const breakFort = (world: World, at: StageDrop, now: number): World => {
  const team = world.config.run?.playerTeam ?? "";
  const bursts = throwSplashes(
    world,
    BURST_SPLASHES.map(([k, size]): Splash => {
      const a = k * 2.4;
      const r = k ? 14 : 0;
      return [at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, 11 * size];
    }),
    now,
  );
  const rgb = pilotOf(world)?.color;
  const w = lightSign({ ...world, bursts }, at, now, rgb);
  return {
    ...w,
    score: { ...w.score, [team]: (w.score[team] ?? 0) + FORT_CLEAR_BONUS },
    run: w.run ? { ...w.run, forts: (w.run.forts ?? 0) + 1 } : w.run,
  };
};

/** One step of a boss death: its brood dies with it, it tears open, it bursts.
 * Nothing hostile is left, so the pilot cannot lose a fight already won. The
 * rocks of the halfway fight stay: more would come in their place at once. */
const bossDeath = (
  world: World,
  boss: StageBossState,
  dying: number,
  cfg: RunConfig,
  now: number,
): World => {
  const ours = <T extends { readonly team: string }>(p: {
    readonly items: readonly T[];
    readonly nextId: number;
  }) => ({ ...p, items: p.items.filter((e) => e.team === cfg.playerTeam) });
  const mine = (s: LightCycle) => s.colorName === cfg.playerTeam;
  const brood = world.ships.items.filter((s) => !mine(s));
  const rocks = boss.mini ? [] : world.asteroids.items;
  const splashes: Splash[] = [
    ...brood.map((s): Splash => [s.x, s.y, hitRadius(s)]),
    ...rocks.map((r): Splash => [r.x, r.y]),
    ...deathSplashes(boss.body, boss.dying ?? 0, dying),
  ];
  return {
    ...world,
    bursts: throwSplashes(world, splashes, now),
    ships: { ...world.ships, items: world.ships.items.filter(mine) },
    bullets: ours(world.bullets),
    missiles: ours(world.missiles),
    mines: ours(world.mines),
    asteroids: boss.mini ? world.asteroids : { ...world.asteroids, items: [] },
    boss: { ...boss, dying, falls: undefined, runs: undefined },
  };
};

/** The stage is won. A mini-boss ends only its own fight. */
const clearBoss = (
  world: World,
  { mini }: StageBossState,
  cfg: RunConfig,
): World => ({
  ...world,
  boss: null,
  ...(mini ? {} : wonStage(world, cfg)),
});

const wonStage = (world: World, cfg: RunConfig): Partial<World> => ({
  winner: cfg.playerTeam,
  score: {
    ...world.score,
    [cfg.playerTeam]: (world.score[cfg.playerTeam] ?? 0) + BOSS_CLEAR_BONUS,
  },
  run: world.run ? { ...world.run, over: true } : world.run,
});

const withShip = (world: World, ship: LightCycle): World["ships"] => ({
  ...world.ships,
  items: world.ships.items.map((s) => (s.id === ship.id ? ship : s)),
});

/** A phase with no path of its own keeps the last one, but never the moult. */
const pathAfterMoult = (kind: StagePathKind): StagePathKind =>
  kind === "moult" ? "hover" : kind;

/** Take up a phase: its shots, its path and its escort. */
const enterPhase = (
  world: World,
  boss: StageBossState,
  ship: LightCycle,
  spec: StageBossSpec,
  phase: number,
): World => {
  const next = spec.phases[phase];
  const escorts = next?.escort
    ? buildFormation(
        world,
        next.escort,
        world.ships.nextId,
        world.scrollY - FORM_AHEAD,
      )
    : [];
  const body: LightCycle = {
    ...ship,
    emitter: next?.emitter ?? ship.emitter,
    ...(ship.stagePath
      ? {
          stagePath: {
            ...ship.stagePath,
            kind: next?.path ?? pathAfterMoult(ship.stagePath.kind),
            age: 0,
          },
        }
      : {}),
  };
  return {
    ...world,
    boss: { ...boss, phase, body },
    ships: {
      items: [...withShip(world, body).items, ...escorts],
      nextId: world.ships.nextId + escorts.length,
    },
  };
};

/** Begin the change into `form`. The floor under its HP keeps it whole, and the
 * long reload keeps it silent, until the new body has settled. */
const startMoult = (
  world: World,
  boss: StageBossState,
  ship: LightCycle,
  spec: StageBossSpec,
  phase: number,
  form: HullTier,
): World => {
  const body: LightCycle = {
    ...ship,
    form,
    moult: 0,
    fireCooldown: MOULT_GENS + BOSS_WAKE_GENS,
    ...(ship.bodyRadius && spec.radius
      ? { bodyRadius: spec.radius * FORM_GROWTH[form] }
      : {}),
    ...(ship.stagePath
      ? { stagePath: { ...ship.stagePath, kind: "moult", age: 0 } }
      : {}),
  };
  return {
    ...world,
    boss: { ...boss, phase, body },
    ships: withShip(world, body),
  };
};

/** Off the rim, where parts come away, so it never hides the change itself. */
const flungFrom = (body: LightCycle, k: number): readonly [number, number] => {
  const a = k * 2.4; // golden angle: no two in a row on one side
  const r = hitRadius(body) * 1.5;
  return [body.x + Math.cos(a) * r, body.y + Math.sin(a) * r];
};

/** Splashes the splitting skin throws between two ages of a moult, then a ring
 * of them as the new body shakes itself free. Half-open, like a death. */
const moultSplashes = (
  body: LightCycle,
  from: number,
  to: number,
): Splash[] => {
  const r = hitRadius(body);
  const out: Splash[] = [];
  const last = Math.min(to, MOULT_GENS);
  for (
    let k = Math.max(1, Math.ceil(from / MOULT_TEAR_GENS));
    k * MOULT_TEAR_GENS < last;
    k++
  )
    out.push([...flungFrom(body, k), r * 0.4]);
  if (to < MOULT_GENS) return out;
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    out.push([
      body.x + Math.cos(a) * r * 1.9,
      body.y + Math.sin(a) * r * 1.9,
      r * 0.5,
    ]);
  }
  return out;
};

const advanceMoult = (
  world: World,
  boss: StageBossState,
  ship: LightCycle,
  spec: StageBossSpec,
  steps: number,
  now: number,
): World => {
  const from = ship.moult ?? 0;
  const moult = from + steps;
  const bursts = throwSplashes(world, moultSplashes(ship, from, moult), now);
  if (moult >= MOULT_GENS) {
    const { moult: _, ...settled } = ship;
    const body = { ...settled, ...hpFloorFor(spec, ship.form ?? 0) };
    return enterPhase({ ...world, bursts }, boss, body, spec, boss.phase);
  }
  const body = { ...ship, moult };
  return {
    ...world,
    bursts,
    boss: { ...boss, body },
    ships: withShip(world, body),
  };
};

/** A mini-boss that its time has run out for goes down, and its people too. */
const sinkMini = (
  world: World,
  boss: StageBossState,
  { brood }: MiniBossSpec,
): World => {
  const items = world.ships.items.map((s): LightCycle => {
    if (s.id !== boss.shipId && s.skin !== brood) return s;
    // What is in a corner is down already.
    const age = isUnder(s) ? TIDE_GENS : 0;
    const stagePath: StagePathState = { kind: "sink", age, anchorX: s.x };
    return { ...s, hpFloor: s.hp, stagePath };
  });
  const body = items.find((s) => s.id === boss.shipId) ?? boss.body;
  return {
    ...world,
    boss: { ...boss, body },
    ships: { ...world.ships, items },
  };
};

/** The way up and the way down of a mini-boss. Null while it fights. */
const comeOrGo = (
  world: World,
  boss: StageBossState,
  ship: LightCycle,
  mini: MiniBossSpec,
): World | null => {
  const { kind, age = 0 } = ship.stagePath ?? {};
  if (kind !== "rise" && kind !== "sink")
    return (boss.since ?? 0) >= mini.stay &&
      ship.moult === undefined &&
      !boss.runs?.length
      ? sinkMini(world, boss, mini)
      : null;
  if (age < TIDE_GENS) return { ...world, boss: { ...boss, body: ship } };
  if (kind === "rise")
    return enterPhase(
      world,
      boss,
      { ...ship, ...hpFloorFor(mini, 0) },
      mini,
      0,
    );
  const items = world.ships.items.filter(
    (s) => s !== ship && s.skin !== mini.brood,
  );
  return { ...world, boss: null, ships: { ...world.ships, items } };
};

/** A mini-boss dies this much faster: the stage goes on after it. */
const MINI_DEATH = 1.5;

const advanceDeath = (
  world: World,
  boss: StageBossState,
  cfg: RunConfig,
  steps: number,
  now: number,
): World => {
  const dying = (boss.dying ?? 0) + steps * (boss.mini ? MINI_DEATH : 1);
  // The death runs even on the step that clears, so a long batch skips none.
  const dead = bossDeath(world, boss, dying, cfg, now);
  return dying < BOSS_CLEAR_GENS ? dead : clearBoss(dead, boss, cfg);
};

const advanceBoss = (
  world: World,
  boss: StageBossState,
  ship: LightCycle,
  spec: StageBossSpec,
  steps: number,
  now: number,
): World => {
  if (ship.moult !== undefined)
    return advanceMoult(world, boss, ship, spec, steps, now);
  const frac = (ship.hp + ship.shield) / Math.max(1, boss.maxHp);
  const phase = bossPhaseIndex(spec, frac);
  if (phase <= boss.phase) {
    const mark = markFor(world, ship);
    return { ...world, boss: { ...boss, body: ship, mark } };
  }
  const form = bossForm(phase, spec.phases.length);
  const cancelled = cancelBullets(world, (b) => b.owner === boss.shipId);
  // The break knocks it back; the new behaviour starts from there.
  const struck = { ...ship, vy: ship.vy - BOSS_RECOIL };
  return form > (ship.form ?? 0)
    ? startMoult(cancelled, boss, struck, spec, phase, form)
    : enterPhase(cancelled, boss, struck, spec, phase);
};

const advanceMini = (
  world: World,
  was: StageBossState,
  ship: LightCycle,
  mini: MiniBossSpec,
  steps: number,
  now: number,
): World => {
  const boss = { ...was, since: (was.since ?? 0) + steps };
  return (
    comeOrGo(world, boss, ship, mini) ??
    advanceBoss(world, boss, ship, mini, steps, now)
  );
};

const bossStep = (
  world: World,
  boss: StageBossState,
  cfg: RunConfig,
  steps: number,
  now: number,
): World => {
  const ship = world.ships.items.find((s) => s.id === boss.shipId);
  const last = cfg.stage?.boss;
  if (!ship) return advanceDeath(world, boss, cfg, steps, now);
  if (boss.mini) return advanceMini(world, boss, ship, boss.mini, steps, now);
  return last ? advanceBoss(world, boss, ship, last, steps, now) : world;
};

/** Clear the stage once all scripted beats (and optional boss) are resolved. */
const checkStageClear = (world: World, steps: number, now: number): World => {
  const cfg = world.config.run;
  const script = cfg?.stage;
  if (!cfg || !script?.length || !world.run || world.run.over) return world;
  if (world.boss) return bossStep(world, world.boss, cfg, steps, now);
  if (stageTravelled(world) < script.length) return world;
  if (world.stageCursor < script.entries.length) return world;
  if (world.flipCursor < (script.flips?.length ?? 0)) return world;
  if (script.boss) return spawnBoss(world, script.boss, cfg);
  const hostiles = world.ships.items.some(
    (s) => s.colorName !== cfg.playerTeam,
  );
  if (hostiles) return world;
  return {
    ...world,
    winner: cfg.playerTeam,
    run: { ...world.run, over: true },
  };
};

export type StageGrade = "S" | "A" | "B" | "C";

/** End-of-stage Blue Revolver–style rank from lives preserved & peak chain. */
export const stageRank = (world: World): StageGrade => {
  const run = world.run;
  const defeat = world.config.run?.defeat;
  if (!run) return "C";
  const startLives = defeat?.kind === "lives" ? defeat.count : 3;
  const chain = run.maxChain ?? 0;
  if (run.lives >= startLives || (run.lives >= 2 && chain >= 12)) return "S";
  if (run.lives >= 2 || chain >= 10) return "A";
  if (run.lives >= 1 && chain >= 5) return "B";
  return "C";
};

/** Ask once which way the hull grows, at the place the script sets. */
const askPath = (world: World): World => {
  const cfg = world.config.run;
  const at = cfg?.stage?.choice;
  const run = world.run;
  if (at === undefined || !cfg || !run || run.path || run.offer) return world;
  if (stageTravelled(world) < at) return world;
  return { ...world, run: { ...run, offer: pathsOf(cfg.playerArchetype) } };
};

/**
 * Enter every formation the stage has now reached, then settle what the ones
 * already flying owe. Runs after the tick has committed, so the ships it adds
 * fly for the first time on the next one — the same deal the wave director and
 * the trickle get.
 */
export const stageStep = (world: World, steps: number, now: number): World => {
  if (world.config.format !== "scroll") return world;
  if (world.run?.over) return world;
  // Only a mini-boss can stand in the halfway fight, and the script waits there.
  if (world.flip)
    return world.boss ? checkStageClear(world, steps, now) : world;
  const asked = askPath(world);
  const met = answerRites(openForts(enterFormations(asked), now), now);
  const flown = passGate(met, now);
  return checkStageClear(resolveDrops(flown, now), steps, now);
};
