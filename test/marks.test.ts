// A mark is earned by flying. These pilots fly the real stages, and nothing of
// the story is told to them that they did not do.

import { expect, test } from "bun:test";
import { spare } from "~/gallery/autopilot";
import {
  type Mark,
  type Memory,
  NO_MEMORY,
  remember,
  remembered,
} from "~/runtime/marks";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { LINES, type LineId, lineFor, shown } from "~/ui/lines";
import {
  type Archetype,
  initArcadeWorld,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_THREE,
  STAGE_TWO,
  type StageScript,
  update,
  type World,
} from "~/world";
import { BREAK_MAX_CHARGE } from "~/world/tuning";

/** Where on the screen a pilot wants to be: across, and down from the top. */
type Goal = readonly [x: number, y: number];
type Plan = (world: World) => Goal | null;

const flown = (world: World): number => -world.scrollY;
const pilotOf = (world: World) =>
  world.ships.items.find((s) => s.id === world.controlledShipId);

/** Full stick toward the place, and let go of it there. */
const stick = (world: World, goal: Goal | null) => {
  const me = pilotOf(world);
  if (!goal || !me) return { sx: 0, sy: 0 };
  const [dx, dy] = [goal[0] - me.x, goal[1] - (me.y - world.scrollY)];
  const far = Math.hypot(dx, dy);
  return far < 3 ? { sx: 0, sy: 0 } : { sx: dx / far, sy: dy / far };
};

interface Flight {
  readonly world: World;
  readonly memory: Memory;
  readonly said: readonly LineId[];
}

/** Fly a stage by a plan up to a moment. The pilot can not die or kill. */
const fly = (
  stage: StageScript,
  plan: Plan,
  until: (world: World) => boolean,
  from: { memory?: Memory; hull?: Archetype; steps?: number } = {},
): Flight => {
  const { memory: had = NO_MEMORY, hull = "fighter", steps = 1 } = from;
  let memory = had;
  let world = initArcadeWorld(
    5,
    buildRunConfig(hull, "normal", "stage", stage),
  );
  const said: LineId[] = [];
  for (let i = 0; i < 9000 && !until(world); i++) {
    const [offer] = world.run?.offer ?? [];
    if (offer) world = update({ kind: "pickAugment", id: offer }, world);
    const keys = {
      up: false,
      down: false,
      left: false,
      right: false,
      space: false,
    };
    world = update(
      { kind: "controlKeys", ...keys, ...stick(world, plan(world)) },
      spare(world),
    );
    const before = world;
    world = update({ kind: "tick", steps, now: world.age * 16 }, before);
    memory = remember(memory, before, world);
    const line = lineFor(world, memory.marks);
    if (line && line !== said.at(-1)) said.push(line);
  }
  expect(until(world)).toBe(true);
  return { world, memory, said };
};

const marksOf = ({ memory }: Flight) => Object.keys(memory.marks);
const cells = (n: number) => (world: World) => flown(world) >= n;
const landed = (n: number) => (world: World) => (world.landed ?? 0) >= n;

/** Under the first rib, for so many cells of the stage, and else in the open. */
const underRib =
  (from: number, to: number): Plan =>
  (world) =>
    flown(world) > from && flown(world) < to ? [85, 150] : [240, 200];

/** Beside the singer, or as far from it as the walls allow. */
const byTheSinger =
  (away: number): Plan =>
  (world) => {
    const singer = world.ships.items.find((s) => s.calls);
    return singer ? [singer.x + away, 100] : [240, 230];
  };

/** To the side that the voice named last. */
const obey: Plan = (world) => {
  const line = lineFor(world);
  const text = line ? LINES[line].text : "";
  if (/left/i.test(text)) return [150, 200];
  return /right/i.test(text) ? [330, 200] : null;
};
/** The same, but not at one of the orders. */
const disobeyAt =
  (from: number, to: number): Plan =>
  (world) => {
    const goal = obey(world);
    const no = (world.landed ?? 0) > from && (world.landed ?? 0) < to;
    return goal && no ? [480 - goal[0], goal[1]] : goal;
  };

const EARNED: [Mark, string, StageScript, Plan, (w: World) => boolean][] = [
  ["bones", "stage 1", STAGE_ONE, underRib(300, 460), cells(1026)],
  ["listened", "stage 2", STAGE_TWO, byTheSinger(60), cells(982)],
  ["listened", "stage 3", STAGE_THREE, byTheSinger(-60), cells(1600)],
  ["listened", "stage 4", STAGE_FOUR, byTheSinger(60), cells(1100)],
  ["obeyed", "stage 4", STAGE_FOUR, obey, landed(980)],
];
test.each(EARNED)("%s is earned in %s", (mark, _in, stage, plan, until) => {
  for (const hull of ["heavy", "scout"] as const)
    for (const steps of [1, 3])
      expect(marksOf(fly(stage, plan, until, { hull, steps }))).toEqual([mark]);
});

const MISSED: [string, StageScript, Plan, (w: World) => boolean][] = [
  ["who flies past the bones", STAGE_ONE, underRib(300, 370), cells(1026)],
  [
    "who weaves under them",
    STAGE_ONE,
    (w) => [85 + 60 * Math.sin(w.age / 60), 150],
    cells(1026),
  ],
  ["who never steers", STAGE_ONE, () => null, cells(1026)],
  // The rib goes by in less than two seconds up there.
  ["who sees no bone yet", STAGE_ONE, () => [85, 20], cells(1026)],
  [
    "who leaves before the bone is near",
    STAGE_ONE,
    (w) => (flown(w) < 400 ? [85, 200] : [240, 200]),
    cells(1026),
  ],
  ["who keeps away from the singer", STAGE_TWO, byTheSinger(200), cells(1000)],
  [
    "who leaves in the middle of the song",
    STAGE_TWO,
    (w) => byTheSinger(flown(w) < 830 ? 60 : 200)(w),
    cells(1000),
  ],
  ["who never steers", STAGE_FOUR, () => null, cells(1100)],
  ["who disobeys first", STAGE_FOUR, disobeyAt(200, 400), landed(1300)],
  ["who disobeys once", STAGE_FOUR, disobeyAt(400, 600), landed(980)],
  ["who disobeys at last", STAGE_FOUR, disobeyAt(600, 800), landed(980)],
];
test.each(MISSED)("a pilot %s earns no mark", (_who, stage, plan, until) => {
  expect(marksOf(fly(stage, plan, until))).toEqual([]);
});

test("a song that ends early leaves no mark", () => {
  const near = byTheSinger(60);
  // It sings only once it is in its place.
  const early = fly(STAGE_TWO, () => [150, 60], cells(770));
  expect(early.memory.song).toBe(0);
  const w = fly(STAGE_TWO, near, cells(820));
  expect(w.memory.song).toBeGreaterThan(60);
  const items = w.world.ships.items.filter((s) => !s.calls);
  const dead = { ...w.world, ships: { ...w.world.ships, items } };
  const next = update({ kind: "tick", steps: 1, now: 0 }, dead);
  expect(remember(w.memory, dead, next)).toMatchObject({ song: 0, marks: {} });
});

/** The lost patrol, beaten by one Break, a tick later. */
const beaten = (from: Flight, finished = 0): Memory => {
  const { run, flip, ships } = from.world;
  const me = pilotOf(from.world);
  const items = ships.items.map((s) =>
    flip?.ids.includes(s.id)
      ? { ...s, x: me?.x ?? 0, y: me?.y ?? 0, hp: 1, shield: 0 }
      : s,
  );
  const ready = {
    ...from.world,
    run: run && { ...run, breakCharge: BREAK_MAX_CHARGE },
    ships: { ...ships, items },
  };
  const dark = update({ kind: "action", actionId: 9 }, ready);
  const { adrift } = dark;
  expect(adrift?.hulls).toHaveLength(8);
  const left = {
    ...dark,
    adrift: adrift && { ...adrift, hulls: adrift.hulls.slice(finished) },
  };
  const next = update({ kind: "tick", steps: 1, now: 0 }, left);
  expect(next.flip?.phase).toBe("resume");
  return remember(from.memory, left, next);
};

test("mercy is earned by who leaves all of the lost patrol alive", () => {
  const open = (w: World) => w.flip?.phase === "fight";
  const from = fly(STAGE_ONE, () => [240, 200], open);
  expect(marksOf(from)).toEqual([]);
  expect(Object.keys(beaten(from).marks)).toEqual(["mercy"]);
  expect(Object.keys(beaten(from, 1).marks)).toEqual([]);
  // One that got away from the fight was not beaten.
  const { adrift, flip } = from.world;
  const timeUp = { ...from.world, flip: flip && { ...flip, gens: 1e6 } };
  const next = update({ kind: "tick", steps: 1, now: 0 }, timeUp);
  expect(next.flip?.phase).toBe("resume");
  expect(adrift?.ids).toHaveLength(8);
  expect(remember(from.memory, timeUp, next).marks).toEqual({});
});

test("nothing is remembered of a run that is over", () => {
  const { world, memory } = fly(STAGE_TWO, byTheSinger(60), cells(820));
  const next = update({ kind: "tick", steps: 1, now: 0 }, world);
  const over = { ...next, run: next.run && { ...next.run, over: true } };
  expect(remember(memory, world, over)).toBe(memory);
});

test("the voice remembers in the same stage, and in the last one", () => {
  const one = fly(STAGE_ONE, underRib(300, 460), cells(1240));
  expect(one.said).toContain("approach-move-bones");
  expect(one.said).not.toContain("approach-move");
  const two = fly(STAGE_TWO, byTheSinger(60), cells(1000), one);
  expect(two.said).toContain("trench-nobody-listened");
  const four = fly(STAGE_FOUR, obey, cells(2070), two);
  expect(four.said).toContain("court-last-obeyed");
  expect(four.said).toContain("court-seen-bones");
  expect(remembered(four.memory.marks)).toEqual([
    "You waited behind the bones.",
    "You stayed near the song.",
    "You stood where CONTROL said.",
  ]);
});

test("a line that is up keeps its words, and the next one remembers", () => {
  // Under one of the bones round the halfway fight.
  const plan: Plan = (w) => (flown(w) > 900 ? [120, 80] : [240, 200]);
  const one = fly(STAGE_ONE, plan, cells(1240));
  expect(one.memory.marks).toEqual({ bones: "approach-move" });
  expect(one.said).toContain("approach-move");
  expect(one.said).not.toContain("approach-move-bones");
  const four = fly(STAGE_FOUR, () => null, cells(2070), one);
  expect(shown(four.said.at(-1) ?? "court-open")).toContain("the bones");
});
