// Headless simulated playtest harness for Stage Mode.
// Runs deterministic bot archetypes through STAGE_ONE in ~400ms and prints a
// compact telemetry scorecard (~250 tokens) to guide pacing & balance tuning.
//
// Usage: bun run scripts/playtest-stage.ts [--difficulty=normal] [--hull=fighter]
// Add --path=b for the second path of the hull. The bots take the first.
// Add --window=210x400 for the stage window of a phone held upright.
// Add --campaign to fly all stages as one run, on the lobby's own config, with
// each carried stage printed next to the same stage flown fresh.

import type { Seed } from "~/engine/rng";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  type ArcadeDifficulty,
  type Archetype,
  BURST_DETONATION,
  CORE_KIND,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  isPath,
  type LightCycle,
  type MatchConfig,
  PATHS,
  SCROLL_FIELD_W,
  STAGES,
  type StageBossState,
  type StageScript,
  setGridBounds,
  syncField,
  update,
  type World,
} from "~/world";
import { type Bone, bonesOn, stops } from "~/world/bones";
import { DOOR, doorOf } from "~/world/breath";
import { columnFill, type FloorSign, floorSigns } from "~/world/court";
import { fallen, lapOf, SWIM, THROW } from "~/world/dagon";
import { shotFor } from "~/world/enemies";
import { isTarget } from "~/world/forts";
import { finds, GAZE, shaded } from "~/world/gaze";
import { LINE, offLine, smoked } from "~/world/hound";
import { DANCE, RING, songOf, soundsAt } from "~/world/piper";
import { standing } from "~/world/structures";
import { tick } from "~/world/tick";
import {
  BREAK_MAX_CHARGE,
  COCKPIT_SHARE,
  DEFAULT_CONFIG,
  hitRadius,
} from "~/world/tuning";

type BotKind = "center-hold" | "casual" | "skilled";
type ActKey = "act1" | "flip" | "act3" | "boss";

const TEMPO = DEFAULT_CONFIG.tempo;
const MAX_GENS = 18000;

const parseArg = (prefix: string, fallback: string): string =>
  process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ??
  fallback;

const DIFF_LIVES: Record<ArcadeDifficulty, number> = {
  easy: 5,
  normal: 3,
  hard: 2,
  endless: 3,
};

const stageConfig = (
  difficulty: ArcadeDifficulty,
  hull: Archetype,
  stage: StageScript,
): MatchConfig => ({
  ...DEFAULT_CONFIG,
  format: "scroll",
  reinforceGens: 0,
  run: {
    playerRole: "pilot",
    difficulty,
    playerTeam: "cyan",
    playerArchetype: hull,
    victory: { kind: "none" },
    defeat: { kind: "lives", count: DIFF_LIVES[difficulty] },
    enemyTeams: ["orange"],
    stage,
  },
});

const findPilot = (w: World): LightCycle | undefined =>
  w.ships.items.find((s) => s.id === w.controlledShipId);

interface Spot {
  readonly x: number;
  readonly y: number;
}

/** Does a bone lie between these two? Both bots see the bones: they are drawn
 * as solid things. */
const isCovered = (bones: readonly Bone[], a: Spot, b: Spot): boolean => {
  if (bones.length === 0) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8));
  const [vx, vy] = [(b.x - a.x) / n, (b.y - a.y) / n];
  return Array.from({ length: n }, (_, i) => i + 1).some((i) =>
    bones.some((bone) =>
      stops(bone, { x: a.x + vx * i, y: a.y + vy * i, vx, vy }, 1),
    ),
  );
};

/** The column under the foe, or the nearest to it that no bone covers. */
const clearColumn = (
  bones: readonly Bone[],
  p: LightCycle,
  foe: LightCycle,
): number =>
  [0, -12, 12, -24, 24]
    .map((off) => foe.x + off)
    .find((x) => !isCovered(bones, { x, y: p.y }, { x, y: foe.y })) ?? foe.x;

const dangerVector = (w: World, p: LightCycle, radius: number) => {
  const bones = bonesOn(w);
  let dx = 0;
  let dy = 0;
  let count = 0;
  const r2 = radius * radius;
  for (const b of w.bullets.items) {
    if (b.team === p.colorName) continue;
    const bx = p.x - b.x;
    const by = p.y - b.y;
    const d2 = bx * bx + by * by;
    if (d2 >= r2 || d2 < 1e-4 || isCovered(bones, b, p)) continue;
    const dist = Math.sqrt(d2);
    const weight = (radius - dist) / (radius * dist);
    dx += bx * weight;
    dy += by * weight;
    count += 1;
  }
  return { dx, dy, count };
};

/** Four times as far, if a bone is in the way. */
const COVER_COST = 16;

const nearestTarget = (w: World, p: LightCycle): LightCycle | null => {
  const bones = bonesOn(w);
  let best: LightCycle | null = null;
  let bestD2 = Infinity;
  for (const s of w.ships.items) {
    if (s.colorName === p.colorName || !isTarget(s)) continue;
    const covered = isCovered(bones, { x: s.x, y: p.y }, s);
    const d2 =
      ((s.x - p.x) ** 2 + (s.y - p.y) ** 2) * (covered ? COVER_COST : 1);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = s;
    }
  }
  return best;
};

const clampUnit = (x: number, y: number): [number, number] => {
  const len = Math.hypot(x, y);
  return len > 1 ? [x / len, y / len] : [x, y];
};

/** Where the court tells a pilot to be (world/court.ts), and until when. */
interface Refuge {
  readonly x?: number;
  readonly y?: number;
  readonly until: number;
}
let refuge: Refuge = { until: 0 };
/** Gens that a pilot stays on a lane whose light has gone out: the row that it
 * warned of is still on its way. */
const HOLD_GENS = 70;

const nearest = <T extends { x: number; y: number }>(
  all: readonly T[],
  p: LightCycle,
): T | undefined =>
  all.reduce<T | undefined>(
    (a, b) =>
      a && Math.hypot(a.x - p.x, a.y - p.y) <= Math.hypot(b.x - p.x, b.y - p.y)
        ? a
        : b,
    undefined,
  );

/** The half without light, while the columns of the other one fill. */
const readColumns = (seen: number, w: World): Refuge | null => {
  const [left, right] = columnFill(w);
  if (w.boss || Math.max(left, right) <= seen) return null;
  const mid = ARENA.x0 + ARENA.w / 2;
  return { x: mid + (left > right ? 40 : -40), until: w.age + 30 };
};

/** Out of the shadow, then behind the stone. */
const readRuin = (w: World, { kind, x, y }: FloorSign): Refuge =>
  kind === "stone"
    ? { x, y: y + 44, until: w.age + 1 }
    : { x: x + (x > ARENA.x0 + ARENA.w / 2 ? -52 : 52), until: w.age + 1 };

/** Is this the light of the next row that comes to the pilot? */
const lightsUp = ({ kind, x, y, hw, hh }: FloorSign, p: LightCycle): boolean =>
  kind === "lane" ? Math.abs(y - p.y) <= hh : Math.abs(x - p.x) <= hw;

const readFloor = (w: World, p: LightCycle, signs: FloorSign[]): Refuge => {
  const last = signs.at(-1);
  if (!last) return refuge.until > w.age ? refuge : { until: 0 };
  if (last.kind === "stone" || last.kind === "shadow") return readRuin(w, last);
  const until = w.age + HOLD_GENS;
  if (last.kind === "pool") return { x: last.x, y: last.y, until };
  const here = nearest(
    signs.filter((s) => lightsUp(s, p)),
    p,
  );
  if (!here) return refuge;
  return here.kind === "lane" ? { x: here.x, until } : { y: here.y, until };
};

/** Cells at which a bot sees that the dead star will draw it in, and how far to
 * the side of the black disc it then flies. */
const STAR_NEAR = 80;
const STAR_BERTH = 50;

/** Past the dead star, on the side that is nearer. Both bots know it. */
const readStar = (w: World, p: LightCycle): Refuge | null => {
  const star = standing(w).find(
    ({ kind, x, y }) =>
      kind === "star" && Math.hypot(x - p.x, y - p.y) < STAR_NEAR,
  );
  if (!star) return null;
  const berth = p.x < star.x ? -STAR_BERTH : STAR_BERTH;
  return { x: star.x + berth, until: w.age + 1 };
};

/** Shots nearby at which a bot steps behind a bone. */
const HIDE_AT = { skilled: 2, casual: 3 };
/** Cells that a bot goes for cover, and how far under the bone it stands. */
const COVER_REACH = 60;
const COVER_GAP = 20;

/** Under the middle of the nearest bone, if shots come and one is near. */
const readBones = (kind: BotKind, w: World, p: LightCycle): Refuge | null => {
  const shots = dangerVector(w, p, 60).count;
  if (shots < HIDE_AT[kind === "skilled" ? "skilled" : "casual"]) return null;
  const spots = bonesOn(w)
    .map(({ x, y, r, root, tip }) => {
      const mid = (root + tip) / 2;
      const deep = r - COVER_GAP;
      return { x: x + Math.cos(mid) * deep, y: y + Math.sin(mid) * deep };
    })
    .filter((s) => Math.hypot(s.x - p.x, s.y - p.y) < COVER_REACH);
  const spot = nearest(spots, p);
  return spot ? { ...spot, until: w.age + 1 } : null;
};

/** How bright a light is when a bot sees it. A casual one sees each one later. */
const SEEN_AT = { skilled: 0.2, casual: 0.55 };
const seenAt = (kind: BotKind): number =>
  SEEN_AT[kind === "skilled" ? "skilled" : "casual"];

/** In the dark lane of the Door, as far from its light as the window allows. */
const readDoor = (kind: BotKind, w: World): Refuge | null => {
  const door = doorOf(w);
  if (!door || door.open < seenAt(kind)) return null;
  const far = ARENA.h * (0.85 - DOOR.deep);
  return {
    x: door.x + Math.sin(door.lane) * far,
    y: door.y + Math.cos(door.lane) * far,
    until: w.age + 1,
  };
};

/** The nearest of these columns, and of the one the pilot is in, that will do. */
const nearestColumn = (
  p: LightCycle,
  columns: readonly number[],
  r: number,
  willDo: (x: number) => boolean,
): number | undefined =>
  [p.x, ...columns]
    .filter((x) => x > ARENA.x0 + r && x < ARENA.x0 + ARENA.w - r && willDo(x))
    .toSorted((a, b) => Math.abs(a - p.x) - Math.abs(b - p.x))[0];

/** The looks of the eye that a bot sees. A casual one sees each one later. */
const looksSeen = (kind: BotKind, w: World) =>
  (w.looks ?? []).filter(
    ({ t, warn }) => t > seenAt(kind) * warn && t < warn + GAZE.burn,
  );

/** The nearest place out of the light of the eye. */
const readGaze = (kind: BotKind, w: World, p: LightCycle): Refuge | null => {
  const seen = looksSeen(kind, w);
  if (seen.length === 0) return null;
  const r = hitRadius(p) + 4;
  const edges = seen.flatMap(({ x }) => [
    x - GAZE.half - r - 1,
    x + GAZE.half + r + 1,
  ]);
  const rocks = w.asteroids.items;
  const dark = (x: number) =>
    !seen.some((l) => finds(l, x, r)) || shaded(rocks, { x, y: p.y });
  const x = nearestColumn(p, [...edges, ...rocks.map((k) => k.x)], r, dark);
  return { x, until: w.age + 1 };
};

/** Cells ahead at which a bot starts to turn for a way through a belt. */
const BELT_AT = { skilled: 150, casual: 90 };

/** The nearest way through the belt ahead. Its shots open one too. */
const readBelt = (kind: BotKind, w: World, p: LightCycle): Refuge | null => {
  const far = BELT_AT[kind === "skilled" ? "skilled" : "casual"];
  const rocks = w.asteroids.items.filter(
    ({ moored, y, size }) => moored && y < p.y + size && y > p.y - far,
  );
  const r = hitRadius(p) + 2;
  const open = (x: number) =>
    !rocks.some((k) => Math.abs(k.x - x) < k.size + r);
  if (open(p.x)) return null;
  const edges = rocks.flatMap(({ x, size }) => [
    x - size - r - 1,
    x + size + r + 1,
  ]);
  const x = nearestColumn(p, edges, r, open);
  return x === undefined ? null : { x, until: w.age + 1 };
};

/** Out of the place where the ice of Father Dagon falls next. */
const readIce = (kind: BotKind, w: World, p: LightCycle): Refuge | null => {
  const far = THROW.reach + hitRadius(p) + 4;
  const falls = (w.boss?.falls ?? []).filter((f) => fallen(f) > seenAt(kind));
  const over = falls.find((f) => Math.hypot(f.x - p.x, f.y - p.y) < far);
  if (!over) return null;
  const [dx, dy] = [p.x - over.x || 1, p.y - over.y];
  const k = (far + 4) / Math.hypot(dx, dy);
  return { x: over.x + dx * k, y: over.y + dy * k, until: w.age + 1 };
};

/** Over or under the row that he swims, whichever is nearer. */
const readRow = (kind: BotKind, w: World, p: LightCycle): Refuge | null => {
  const lap = lapOf(w);
  if (!lap || lap.gens > SWIM.up) return null;
  const shown = SWIM.out - SWIM.set;
  if (lap.gens < seenAt(kind) * (shown + SWIM.down) - shown) return null;
  const far = SWIM.reach + hitRadius(p) + 6;
  if (Math.abs(p.y - lap.y) > far) return null;
  const floor = ARENA.y0 + ARENA.h * 0.94;
  const under = lap.y + far < floor && p.y >= lap.y;
  return { y: lap.y + (under ? far : -far), until: w.age + 1 };
};

/** Cells and ways to look for a place off the lines of the Hound. */
const STEPS = [0, 12, 24, 36, 50, 66, 84];
const WAYS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/** The nearest place off each line that the smoke shows, and out of the light. */
const readHound = (kind: BotKind, w: World, p: LightCycle): Refuge | null => {
  const age = w.boss?.body.stagePath?.age ?? 0;
  const seen = (w.boss?.runs ?? []).filter(
    (r) => r.out > r.smoke && smoked(r, age) > seenAt(kind) && age < r.home,
  );
  if (seen.length === 0) return null;
  const looks = looksSeen(kind, w);
  const isFree = (at: Spot): boolean =>
    !looks.some((l) => finds(l, at.x, hitRadius(p) + 4)) &&
    seen.every((r) => {
      const { off, t } = offLine(r, at);
      return off > LINE + 5 || t < (age - r.out) / (r.home - r.out) - 0.08;
    });
  const spot = STEPS.flatMap((far) =>
    WAYS.map((a) => ({
      x: p.x + Math.cos(a) * far,
      y: p.y + Math.sin(a) * far,
    })),
  ).find(
    (at) =>
      Math.abs(at.x - ARENA.x0 - ARENA.w / 2) < ARENA.w / 2 - 12 &&
      Math.abs(at.y - ARENA.y0 - ARENA.h * 0.55) < ARENA.h * 0.39 &&
      isFree(at),
  );
  return spot ? { ...spot, until: w.age + 1 } : null;
};

/** In light on the floor that the Piper plays on, and clear of its dancers. A
 * pilot who has not yet seen which ring sounds next stays where it is. */
const readSong = (kind: BotKind, w: World, p: LightCycle): Refuge | null => {
  const song = songOf(w);
  if (!song || song.come < seenAt(kind)) return null;
  const { from, form, next } = song;
  const [aside, down] = [p.x - from.x, ARENA.y0 + ARENA.h * 0.92 - from.y];
  const now = Math.hypot(aside, p.y - from.y);
  const spots = Array.from({ length: RING.most }, (_, ring) => ring)
    .filter((ring) => ring >= 1 && ring % 3 !== soundsAt(form, next))
    .map((ring) => {
      const near = RING.from + ring * RING.wide + 6;
      return Math.max(near, Math.min(near + RING.wide - 12, now));
    })
    .filter((r) => r > Math.abs(aside) && r > DANCE.far + 16 && r < down)
    .sort((a, b) => Math.abs(a - now) - Math.abs(b - now));
  if (spots.length === 0) return null;
  const y = from.y + Math.sqrt(spots[0] ** 2 - aside ** 2);
  return { y, until: w.age + 1 };
};

/** What a bot sees of the court. */
const readCourt = (kind: BotKind, w: World, p: LightCycle): Refuge => {
  const seen = seenAt(kind);
  const signs = floorSigns(w).filter((s) => s.lit > seen);
  return readColumns(seen, w) ?? readFloor(w, p, signs);
};

const toward = (to: number | undefined, at: number): number =>
  to === undefined ? 0 : Math.max(-1.6, Math.min(1.6, (to - at) * 0.12));

/** No two hands are alike. The stage itself barely uses its seed, so without this
 * each seed would fly the same flight. */
const wobble = (w: World): number =>
  0.3 * Math.sin(w.age * 0.021 + seed * 2.4) * Math.sin(w.age * 0.0043 + seed);

/** Low in the window, but near enough to a mini-boss that holds its place. */
const restOf = ({ scrollY, boss }: World): number => {
  const low = scrollY + ARENA.h * 0.78;
  const { stagePath, y } = boss?.body ?? {};
  const holds = ["cling", "play", "pick", "carry"].includes(
    stagePath?.kind ?? "",
  );
  return holds && y ? Math.min(low, y + 136) : low;
};

const steerBot = (kind: BotKind, w: World, p: LightCycle) => {
  const skilled = kind === "skilled";
  const danger = dangerVector(w, p, skilled ? 48 : 34);
  const foe = nearestTarget(w, p);
  refuge =
    readIce(kind, w, p) ??
    readRow(kind, w, p) ??
    readHound(kind, w, p) ??
    readSong(kind, w, p) ??
    readDoor(kind, w) ??
    readGaze(kind, w, p) ??
    readStar(w, p) ??
    readBelt(kind, w, p) ??
    readBones(kind, w, p) ??
    readCourt(kind, w, p);
  let mx =
    danger.dx * (skilled ? 2.4 : 1.5) + toward(refuge.x, p.x) + wobble(w);
  const my =
    danger.dy * (skilled ? 2.2 : 1.0) +
    (refuge.y === undefined ? (restOf(w) - p.y) * 0.04 : toward(refuge.y, p.y));
  if (foe && danger.count < 2 && refuge.x === undefined) {
    const x = clearColumn(bonesOn(w), p, foe);
    mx += Math.max(-1, Math.min(1, (x - p.x) * 0.025));
  }
  if (p.x < 36) mx += 1.2;
  if (p.x > ARENA.w - 36) mx -= 1.2;
  const [sx, sy] = clampUnit(mx, my);
  return { sx, sy, danger, foe };
};

const botDrive = (kind: BotKind, w: World, p: LightCycle) => {
  if (kind === "center-hold") {
    return { sx: 0, sy: 0, space: true, focus: false, useBreak: false };
  }
  const skilled = kind === "skilled";
  const { sx, sy, danger, foe } = steerBot(kind, w, p);
  const focus =
    skilled &&
    (w.boss != null || (foe?.archetype === "heavy" && danger.count <= 3));
  const useBreak =
    (w.run?.breakCharge ?? 0) >= BREAK_MAX_CHARGE &&
    danger.count >= (skilled ? 5 : 8);
  const space = skilled ? foe !== null || w.pickups.items.length === 0 : true;
  return { sx, sy, space, focus, useBreak };
};

interface Tracker {
  corridorGens: number;
  activeCorridorGens: number;
  currentGap: number;
  maxGap: number;
  /** Empty stretches over two seconds: where each began, and its length. */
  gaps: { at: number; gens: number }[];
  peakShips: number;
  peakEnemyBullets: number;
  /** Enemy shots, and those that started where the pilot could not look. */
  shots: number;
  blindShots: number;
  lastBullet: number;
  peakLevel: number;
  breaks: number;
  forts: number;
  sawFlip: boolean;
  /** Length of the halfway fight. */
  fightGens: number;
  /** Ships of the lost patrol that were left alive, of all of them. */
  spared?: string;
  prevLives: number;
  deathsByAct: Record<ActKey, number>;
  /** Cells flown at each death, or the phase of the boss, and what killed. */
  died: string[];
  bossPhaseGens: number[];
  /** The same for the mini-boss, and did it fall? */
  miniGens: number[];
  miniFell: boolean;
  cores: Set<number>;
  /** Gens of this stage at which each rank and weapon level came. */
  growth: { what: string; at: number }[];
}

const makeTracker = (lives: number): Tracker => ({
  corridorGens: 0,
  activeCorridorGens: 0,
  currentGap: 0,
  maxGap: 0,
  gaps: [],
  peakShips: 0,
  peakEnemyBullets: 0,
  shots: 0,
  blindShots: 0,
  lastBullet: 0,
  peakLevel: 2,
  breaks: 0,
  forts: 0,
  sawFlip: false,
  fightGens: 0,
  prevLives: lives,
  deathsByAct: { act1: 0, flip: 0, act3: 0, boss: 0 },
  died: [],
  bossPhaseGens: [],
  miniGens: [],
  miniFell: false,
  cores: new Set(),
  growth: [],
});

const actOf = (w: World, sawFlip: boolean): ActKey => {
  if (w.boss && !w.boss.mini) return "boss";
  if (w.flip) return "flip";
  return sawFlip ? "act3" : "act1";
};

const recordCorridor = (t: Tracker, hostiles: number, at: number): void => {
  t.corridorGens += 1;
  t.activeCorridorGens += hostiles > 0 ? 1 : 0;
  t.currentGap = hostiles > 0 ? 0 : t.currentGap + 1;
  t.maxGap = Math.max(t.maxGap, t.currentGap);
  if (t.currentGap === 2 * TEMPO) t.gaps.push({ at, gens: 0 });
  const open = t.gaps.at(-1);
  if (open && t.currentGap >= 2 * TEMPO) open.gens = t.currentGap;
};

/** Behind a pilot in the lower half, or under the cockpit. */
const recordShots = (t: Tracker, w: World): void => {
  // A level shot leaves a wall that warned of it (world/court.ts).
  const fresh = w.bullets.items.filter(
    (b) => b.team !== "cyan" && b.id >= t.lastBullet && b.vy !== 0,
  );
  t.lastBullet = w.bullets.nextId;
  if (w.flip) return;
  const y = findPilot(w)?.y ?? 0;
  const line = ARENA.y0 + ARENA.h * (1 - COCKPIT_SHARE);
  const back = y > ARENA.y0 + ARENA.h / 2 ? Math.min(y + 10, line) : line;
  t.shots += fresh.length;
  t.blindShots += fresh.filter((b) => b.y > back).length;
};

const recordGrowth = (t: Tracker, was: World, is: World, gens: number) => {
  for (const p of is.pickups.items) if (p.kind === CORE_KIND) t.cores.add(p.id);
  const [a, b] = [was.run, is.run];
  if (!a || !b) return;
  if (b.playerLevel > a.playerLevel)
    t.growth.push({ what: `L${b.playerLevel}`, at: gens });
  if ((b.weapon ?? 1) > (a.weapon ?? 1))
    t.growth.push({ what: `W${b.weapon}`, at: gens });
};

const ATTACKS = [
  "burst",
  "spread",
  "sweep",
  "ring",
  "spiral",
  "cross",
  "shotgun",
  "aimed-fan",
] as const;

const isNear = (p: Spot, at: Partial<Spot>): boolean =>
  Math.hypot((at.x ?? Infinity) - p.x, (at.y ?? Infinity) - p.y) < 16;

/** The attack that took a life: lightning, a mine or a missile leave a burst, and
 * a shot was next to the pilot. The rest is a hull, a beam or the star. */
const killer = (was: World, w: World): string => {
  const p = findPilot(was);
  if (!p) return "touch";
  const fresh = w.bursts.items.filter((b) => b.id >= was.bursts.nextId);
  if (fresh.some((b) => isNear(p, { x: b.x2, y: b.y2 }))) return "arc";
  if (was.boss?.falls?.some((f) => f.left <= 1 && isNear(p, f))) return "ice";
  if (fresh.some((b) => b.kind === BURST_DETONATION && isNear(p, b)))
    return was.mines.items.some((m) => isNear(p, m)) ? "mine" : "missile";
  const shots = was.bullets.items.filter((b) => b.team !== "cyan");
  const shot = nearest(shots, p);
  if (!shot || !isNear(p, shot)) return "touch";
  return ATTACKS.find((a) => shotFor(a) === shot.kind) ?? "spit";
};

const recordDeaths = (t: Tracker, was: World, w: World): void => {
  const lives = w.run?.lives ?? 0;
  if (lives < t.prevLives) {
    t.deathsByAct[actOf(w, t.sawFlip)] += t.prevLives - lives;
    const who = w.boss?.mini ? "M" : "P";
    const at = w.boss
      ? `${who}${w.boss.phase + 1}`
      : `${Math.round(-w.scrollY)}`;
    t.died.push(`${at}/${killer(was, w)}`);
    t.prevLives = lives;
  }
};

const recordBoss = (t: Tracker, { mini, phase, dying }: StageBossState) => {
  const gens = mini ? t.miniGens : t.bossPhaseGens;
  gens[phase] = (gens[phase] ?? 0) + 1;
  t.miniFell ||= Boolean(mini) && dying !== undefined;
};

const recordTick = (t: Tracker, was: World, w: World): void => {
  recordShots(t, w);
  if (w.flip) t.sawFlip = true;
  if (w.flip?.phase === "fight") {
    t.fightGens += 1;
    if (w.adrift) t.spared = `${w.adrift.hulls.length}/${w.adrift.ids.length}`;
  }
  recordDeaths(t, was, w);
  const hostiles = w.ships.items.filter((s) => s.colorName !== "cyan").length;
  const enemyBullets = w.bullets.items.filter((b) => b.team !== "cyan").length;
  t.forts = w.run?.forts ?? 0;
  t.peakShips = Math.max(t.peakShips, w.ships.items.length);
  t.peakEnemyBullets = Math.max(t.peakEnemyBullets, enemyBullets);
  if (!w.flip && !w.boss)
    recordCorridor(t, hostiles, Math.round(0 - w.scrollY));
  if (w.boss) recordBoss(t, w.boss);
};

const side = parseArg("--path=", "a");

const chooseGrowth = (w: World): World => {
  const offer = w.run?.offer;
  if (!offer?.length) return w;
  const path = offer.find((id) => isPath(id) && PATHS[id].side === side);
  return update({ kind: "pickAugment", id: path ?? offer[0] }, w);
};

const stepBot = (bot: BotKind, w0: World, t: Tracker, gens: number): World => {
  let w = chooseGrowth(w0);
  const p = findPilot(w);
  if (p) {
    t.peakLevel = Math.max(t.peakLevel, p.level);
    const d = botDrive(bot, w, p);
    if (d.useBreak) {
      w = update({ kind: "action", actionId: 9 }, w);
      t.breaks += 1;
    }
    w = update(
      {
        kind: "controlKeys",
        up: false,
        down: false,
        left: false,
        right: false,
        space: d.space,
        focus: d.focus,
        sx: d.sx,
        sy: d.sy,
      },
      w,
    );
  }
  const next = tick(w, 1, gens * 16);
  recordTick(t, w, next);
  recordGrowth(t, w, next, gens);
  return next;
};

interface RunMetrics {
  bot: BotKind;
  outcome: "CLEAR" | "GAME_OVER" | "TIMEOUT";
  end: World;
  secs: number;
  lives: number;
  score: number;
  kills: number;
  maxChain: number;
  peakLevel: number;
  breaks: number;
  forts: number;
  activePct: number;
  maxGapSecs: number;
  gaps: string[];
  peakShips: number;
  peakEnemyBullets: number;
  shots: number;
  blindShots: number;
  fightSecs: number;
  spared?: string;
  deathsByAct: Record<ActKey, number>;
  died: string[];
  bossPhaseSecs: number[];
  /** `12.1+9.8s fell`, or `left`. */
  mini?: string;
  /** Cores that formations left, of all that the stage can pay. */
  cores: string;
  growth: Tracker["growth"];
}

const resolveOutcome = (w: World): RunMetrics["outcome"] =>
  !w.run?.over ? "TIMEOUT" : w.winner === "cyan" ? "CLEAR" : "GAME_OVER";

const miniOf = ({ miniGens, miniFell }: Tracker): string | undefined => {
  const secs = miniGens.map((g) => (g / TEMPO).toFixed(1)).join("+");
  return secs && `${secs}s ${miniFell ? "fell" : "left"}`;
};

const runBot = (bot: BotKind, start: World): RunMetrics => {
  let w = start;
  refuge = { until: 0 };
  syncField(w);
  const t = makeTracker(w.run?.lives ?? 3);
  let gens = 0;
  while (gens < MAX_GENS && !w.run?.over) {
    w = stepBot(bot, w, t, gens);
    gens += 1;
  }
  const activePct =
    t.corridorGens > 0
      ? Math.round((t.activeCorridorGens / t.corridorGens) * 100)
      : 0;
  return {
    bot,
    outcome: resolveOutcome(w),
    end: w,
    secs: +(gens / TEMPO).toFixed(1),
    lives: w.run?.lives ?? 0,
    score: w.score.cyan ?? 0,
    kills: w.run?.kills ?? 0,
    maxChain: w.run?.maxChain ?? 0,
    peakLevel: t.peakLevel,
    breaks: t.breaks,
    forts: t.forts,
    activePct,
    maxGapSecs: +(t.maxGap / TEMPO).toFixed(1),
    gaps: t.gaps.map((g) => `${g.at}:${(g.gens / TEMPO).toFixed(1)}s`),
    peakShips: t.peakShips,
    peakEnemyBullets: t.peakEnemyBullets,
    shots: t.shots,
    blindShots: t.blindShots,
    fightSecs: +(t.fightGens / TEMPO).toFixed(1),
    spared: t.spared,
    deathsByAct: t.deathsByAct,
    died: t.died,
    bossPhaseSecs: t.bossPhaseGens.map((g) => +(g / TEMPO).toFixed(1)),
    mini: miniOf(t),
    cores: `${t.cores.size}/${start.config.run?.stage?.entries.filter((e) => e.drop === CORE_KIND).length}`,
    growth: t.growth,
  };
};

const bossFlags = (secs: readonly number[]): string[] =>
  secs.flatMap((s, i) =>
    s > 0 && s < 2.5
      ? [`boss-P${i + 1}-too-fast(${s}s)`]
      : s > 25
        ? [`boss-P${i + 1}-drags(${s}s)`]
        : [],
  );

const flagsFor = (m: RunMetrics): string[] => {
  const out: string[] = [];
  if (m.maxGapSecs > 3.5) out.push(`dead-air(${m.maxGapSecs}s)`);
  if (m.bot === "center-hold" && m.outcome === "CLEAR") {
    out.push("center-too-safe");
  }
  if (m.bot === "skilled" && m.outcome !== "CLEAR") out.push("skilled-failed");
  return [...out, ...bossFlags(m.bossPhaseSecs)];
};

const difficulty = parseArg("--difficulty=", "normal") as ArcadeDifficulty;
const hull = parseArg("--hull=", "fighter") as Archetype;
const stageArg = parseArg("--stage=", "all");
const selectedStages =
  stageArg === "all"
    ? STAGES
    : [STAGES[Math.max(0, Number.parseInt(stageArg, 10) - 1)] ?? STAGES[0]];

const seed = Number(parseArg("--seed=", "7"));
const SEEDS = [7, 11, 23, 42, 77];

const campaignLine = (m: RunMetrics): string =>
  `${m.outcome} ${m.secs}s lives:${m.lives} L${m.peakLevel} deaths:${Object.values(m.deathsByAct).reduce((a, b) => a + b, 0)} boss:${m.bossPhaseSecs.reduce((a, b) => a + b, 0).toFixed(1)}s`;

const flyCampaign = (bot: BotKind, seed: number): void => {
  const fresh = (stage: StageScript) =>
    initArcadeWorld(
      seed as Seed,
      buildRunConfig(hull, difficulty, "stage", stage),
    );
  let w = fresh(STAGES[0]);
  let flown = 0;
  for (const stage of STAGES) {
    const carried = runBot(bot, w);
    const alone = stage === STAGES[0] ? null : runBot(bot, fresh(stage));
    const { run } = carried.end;
    const grown = carried.growth
      .map(({ what, at }) => `${what}@${Math.round(flown + at / TEMPO)}s`)
      .join(" ");
    flown += carried.secs;
    console.log(
      `${bot} seed=${seed} ${stage.name.padEnd(14)} | ${campaignLine(carried)}${alone ? ` | fresh: ${campaignLine(alone)}` : ""} | ${run?.path ?? hull} W${run?.weapon} cores ${carried.cores} ${grown} | augments ${JSON.stringify(run?.augments)}`,
    );
    if (carried.outcome !== "CLEAR") return;
    w = update({ kind: "nextStage" }, carried.end);
  }
};

const [winW, winH] = parseArg(
  "--window=",
  `${SCROLL_FIELD_W}x${DEFAULT_GRID_H}`,
)
  .split("x")
  .map(Number);
setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, { w: winW, h: winH });
if (process.argv.includes("--campaign")) {
  for (const bot of ["casual", "skilled"] as const) {
    for (const seed of SEEDS) flyCampaign(bot, seed);
  }
  process.exit(0);
}

for (const stage of selectedStages) {
  const t0 = performance.now();
  const results = (["center-hold", "casual", "skilled"] as const).map((b) =>
    runBot(
      b,
      initArcadeWorld(seed as Seed, stageConfig(difficulty, hull, stage)),
    ),
  );
  const elapsedMs = Math.round(performance.now() - t0);
  console.log(
    `STAGE (${stage.name}) | diff=${difficulty} | hull=${hull} | path=${side} | sim=${elapsedMs}ms`,
  );
  console.log("-".repeat(78));
  for (const m of results) {
    const d = m.deathsByAct;
    const boss = m.bossPhaseSecs.length
      ? m.bossPhaseSecs.map((s, i) => `P${i + 1}:${s}s`).join(" ")
      : "none";
    const flags = flagsFor(m);
    console.log(
      `${m.bot.padEnd(11)} | ${m.outcome.padEnd(9)} | ${String(m.secs).padStart(5)}s | lives:${m.lives} | pts:${String(m.score).padStart(5)} | kills:${String(m.kills).padStart(3)} | chain:${String(m.maxChain).padStart(2)} | L${m.peakLevel} | W${m.end.run?.weapon} | cores:${m.cores} | brk:${m.breaks} | forts:${m.forts}`,
    );
    console.log(
      `  pacing: active ${m.activePct}% · maxGap ${m.maxGapSecs}s · peakShips ${m.peakShips} · peakEBullets ${m.peakEnemyBullets} · blind ${m.blindShots}/${m.shots} · fight ${m.fightSecs}s${m.spared ? ` · spared ${m.spared}` : ""}${m.mini ? ` · mini ${m.mini}` : ""} | deaths(a1:${d.act1} fl:${d.flip} a3:${d.act3} bo:${d.boss}) | died[${m.died.join(" ")}] | boss[${boss}] | gaps[${m.gaps.join(" ")}]${flags.length ? ` | FLAGS: ${flags.join(", ")}` : ""}`,
    );
  }
}
