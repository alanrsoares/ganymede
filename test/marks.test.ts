// A mark is earned by flying. These pilots fly the real stages, and nothing of
// the story is told to them that they did not do.

import { expect, test } from "bun:test";
import { spare, weave } from "~/gallery/autopilot";
import {
  MARKS,
  type Mark,
  type Memory,
  NO_MEMORY,
  remember,
  remembered,
} from "~/runtime/marks";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { LINES, type LineId, lineFor, shown, spokenFor } from "~/ui/lines";
import {
  ARCHETYPES,
  type Archetype,
  initArcadeWorld,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_THREE,
  STAGE_TWO,
  type StageScript,
  syncField,
  update,
  type World,
} from "~/world";
import { BREAK_MAX_CHARGE } from "~/world/tuning";
import { flyTo, having } from "../scripts/lib/moment";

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

const IDLE = {
  up: false,
  down: false,
  left: false,
  right: false,
  space: false,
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
  from: {
    memory?: Memory;
    hull?: Archetype;
    steps?: number;
    start?: World;
  } = {},
): Flight => {
  const { memory: had = NO_MEMORY, hull = "fighter", steps = 1 } = from;
  let memory = had;
  let world =
    from.start ??
    initArcadeWorld(5, buildRunConfig(hull, "normal", "stage", stage));
  syncField(world);
  const said: LineId[] = [];
  for (let i = 0; i < 18000 && !until(world); i++) {
    const [offer] = world.run?.offer ?? [];
    if (offer) world = update({ kind: "pickAugment", id: offer }, world);
    world = update(
      { kind: "controlKeys", ...IDLE, ...stick(world, plan(world)) },
      spare(world),
    );
    const before = world;
    world = update({ kind: "tick", steps, now: world.age * 16 }, before);
    memory = remember(memory, before, world);
    const line = lineFor(world, memory);
    if (line && line !== said.at(-1)) said.push(line);
  }
  expect(until(world)).toBe(true);
  return { world, memory, said };
};

const marksOf = ({ memory }: Pick<Flight, "memory">) =>
  Object.keys(memory.marks);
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

/** Beside the wall, with the stick let go for so many cells from one on. */
const letGo =
  (from: number, long: number, x = 100): Plan =>
  (w) =>
    flown(w) > from && flown(w) < from + long ? null : [x, 200];

const EARNED: [Mark, string, StageScript, Plan, (w: World) => boolean][] = [
  ["bones", "stage 1", STAGE_ONE, underRib(300, 460), cells(1026)],
  ["carried", "stage 2", STAGE_TWO, letGo(300, 25), cells(700)],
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
  // A second of the water is 21 cells of the stage.
  ["who soon steers again", STAGE_TWO, letGo(330, 18), cells(700)],
  ["who holds against the water", STAGE_TWO, () => [100, 200], cells(700)],
  ["who drifts later", STAGE_TWO, letGo(500, 200), cells(700)],
  ["whom the water can not move", STAGE_TWO, () => null, cells(700)],
  ["whom the wall holds", STAGE_TWO, () => [7, 200], cells(700)],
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

test("a ship that only coasts is not carried", () => {
  const launched = buildRunConfig("scout", "normal", "stage", STAGE_TWO);
  const start: World = {
    ...initArcadeWorld(5, launched),
    controlModel: "inertial",
  };
  // The water wakes at 240, and moves next to nothing yet.
  const plan: Plan = (w) => (flown(w) < 219 ? [100, 200] : null);
  const { memory } = fly(STAGE_TWO, plan, cells(243), { start });
  expect(memory.drift.gens).toBeGreaterThan(52);
  expect(memory.marks).toEqual({});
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

test("the Dreamer answers who drifts, as soon as it has said one word", () => {
  const drifts = letGo(245, 25);
  // Its line comes on at 290, and the word takes two seconds of 21 cells.
  expect(fly(STAGE_TWO, drifts, cells(328)).said.at(-1)).toBe(
    "trench-dreamer-0",
  );
  expect(fly(STAGE_TWO, drifts, cells(334)).said.at(-1)).toBe(
    "trench-dreamer-carried",
  );
  const { said } = fly(STAGE_TWO, drifts, cells(880));
  expect(said.slice(-4)).toEqual([
    "trench-dreamer-0",
    "trench-dreamer-carried",
    "trench-steer",
    "trench-memo-5",
  ]);
});

const WINDOW = { w: 480, h: 270 };
const START = flyTo("fighter-2/1:boss@0.9", WINDOW).world;
/** Fight the Seraph up to its last form, and fire or not by the gens since it
 * began to speak in this one. The boss can not die, and the pilot can not. */
const duel = (
  fires: (spoken: number, form: number) => boolean,
  { steps = 1, second = 800, start = START } = {},
): Flight & { begins: number[] } => {
  let [world, memory] = [start, NO_MEMORY];
  syncField(world);
  const said: (LineId | null)[] = [];
  /** Gens since the Seraph spoke, as each line comes on. */
  const begins: number[] = [];
  for (let gens = 0; gens < second + 900; gens += steps) {
    const form = gens < second ? 1 : 2;
    const { controlKeys } = weave(world);
    const space = fires(spokenFor(world, form), form);
    const before = update(
      { kind: "controlKeys", ...controlKeys, space },
      spare(world, form === 1 ? 0.6 : 0.3),
    );
    world = update({ kind: "tick", steps, now: before.age * 16 }, before);
    memory = remember(memory, before, world);
    const line = lineFor(world, memory);
    if (line && line !== said.at(-1)) begins.push(spokenFor(world, form));
    said.push(line);
  }
  const heard = said.filter((l, i) => l !== null && l !== said[i - 1]);
  return { world, memory, said: heard as LineId[], begins };
};

/** The trigger let go from here to there, in gens since the Seraph spoke. */
const hold =
  (from: number, to: number, inForm?: number) =>
  (spoken: number, form: number): boolean =>
    spoken < from || spoken >= to || form !== (inForm ?? form);

test("who holds fire as the Seraph speaks is heard, and the next time told so", () => {
  for (const steps of [1, 3]) {
    const { said, memory } = duel(hold(5, 60), { steps });
    expect(memory.marks).toEqual({ answered: "approach-seraph-2" });
    expect(said).toEqual([
      "approach-seraph-2",
      "approach-seraph-heard",
      "approach-lies",
      "approach-seraph-3",
      "approach-seraph-again",
    ]);
  }
});

test("the answer comes after one sentence, and a new form ends it", () => {
  // It breaks into the words of the Seraph, and they do not come back.
  expect(duel(hold(5, 60)).begins).toEqual([0, 145, 315, 0, 240]);
  const third = duel(hold(50, 94, 2));
  expect(third.said).toEqual([
    "approach-seraph-2",
    "approach-seraph-3",
    "approach-seraph-heard",
    "approach-lies",
  ]);
  expect(third.begins).toEqual([0, 0, 240, 410]);
  // It is said once in a change, and the third form cuts it off.
  const twice = (s: number, form: number) =>
    form === 2 || (hold(5, 47)(s, 1) && hold(50, 93)(s, 1));
  expect(duel(twice, { second: 300 }).said).toEqual([
    "approach-seraph-2",
    "approach-seraph-heard",
    "approach-seraph-3",
  ]);
});

test("only a change of the Seraph asks for it", () => {
  const spoke = (w: World) => !!w.boss && spokenFor(w, 0) > 94;
  const { memory, said } = fly(STAGE_ONE, () => [240, 200], spoke);
  expect(said.at(-1)).toBe("approach-seraph-1");
  expect(memory.marks).toEqual({});
  const start = flyTo("fighter-2/2:boss@0.9", WINDOW).world;
  expect(duel(() => false, { start }).memory.marks).toEqual({});
});

test("a key steers as the stick does", () => {
  const { world, memory } = fly(STAGE_TWO, letGo(330, 25), cells(337));
  expect(memory.drift.gens).toBeGreaterThan(10);
  const after = (keys: object) => {
    const before = update({ kind: "controlKeys", ...IDLE, ...keys }, world);
    const next = update({ kind: "tick", steps: 1, now: 0 }, before);
    return remember(memory, before, next).drift.gens;
  };
  expect(after({ space: true })).toBeGreaterThan(10);
  for (const key of ["up", "down", "left", "right"])
    expect(after({ [key]: true }), key).toBe(0);
});

test.each([
  ["who fires on", hold(0, 0)],
  ["who fires again too soon", hold(5, 40)],
  [
    "who fires in between",
    (s: number) => hold(5, 40)(s, 1) && hold(45, 80)(s, 1),
  ],
  ["who holds before it speaks", hold(-45, 30)],
  ["who holds only as it fires", hold(60, 300)],
])("a pilot %s is not heard", (_who, fires) => {
  const { said, memory } = duel(fires);
  expect(memory.marks).toEqual({});
  expect(said).toEqual(["approach-seraph-2", "approach-seraph-3"]);
});

/** The pilot with this share of their hit points, here on the screen. */
const put = (world: World, share: number, [x, y]: Goal): World => {
  const items = world.ships.items.map((s) =>
    s.id === world.controlledShipId
      ? {
          ...{ ...s, x, y: world.scrollY + y },
          ...{ hp: s.maxHp * share, shield: s.maxShield * share },
        }
      : s,
  );
  return { ...world, ships: { ...world.ships, items } };
};

/** The pilot lets go of everything, as when a thumb lifts, for as long as it
 * takes or up to the mark, then flies on for a second. This one can die. */
const letGoOfAll = (from: World, gens: number, mark?: Mark) => {
  let [world, memory] = [from, NO_MEMORY];
  let shots = 0;
  syncField(world);
  const tick = (before: World) => {
    world = update({ kind: "tick", steps: 1, now: before.age * 16 }, before);
    memory = remember(memory, before, world);
  };
  for (let i = 0; i < gens && !(mark && mark in memory.marks); i++) {
    tick(update({ kind: "controlKeys", ...IDLE, sx: 0, sy: 0 }, world));
    shots += world.bullets.items.filter(
      (b) => b.owner === from.boss?.shipId && b.id >= from.bullets.nextId,
    ).length;
  }
  for (let i = 0; i < 52; i++) world = weave(world);
  const alive = pilotOf(world)?.id === pilotOf(from)?.id;
  return { marks: marksOf({ memory }), alive, shots };
};

/** The pilot and the boss, without the small ones that a stage may have left:
 * now and then one hangs on the pilot, and that is no fault of the boss. */
const alone = (world: World): World => {
  const two = [world.controlledShipId, world.boss?.shipId];
  const ships = world.ships.items.filter((s) => two.includes(s.id));
  const shots = world.bullets.items.filter((b) => two.includes(b.owner));
  return {
    ...world,
    ships: { ...world.ships, items: ships },
    bullets: { ...world.bullets, items: shots },
  };
};

const CHANGES = ARCHETYPES.flatMap((h) => [1, 2].map((f) => [h, f] as const));
test.each(CHANGES)(
  "a %s that holds fire in form %i of the Seraph is not shot down",
  (hull, form) => {
    const [from, share] = form === 1 ? [0.9, 0.6] : [0.5, 0.3];
    let { world } = flyTo(`${hull}-2/1:boss@${from}`, WINDOW);
    while (spokenFor(world, form) < 0) world = weave(spare(world, share));
    world = alone(world);
    // Up to the tick before its first shot.
    for (const x of [40, 120, 180, 240, 300, 360, 440])
      for (const y of [150, 190, 230])
        expect(letGoOfAll(put(world, 1, [x, y]), 93), `${x},${y}`).toEqual({
          marks: ["answered"],
          alive: true,
          shots: 0,
        });
  },
);

test.each(ARCHETYPES)("a hurt %s that lets the water take it lives", (hull) => {
  const stage = { ...STAGE_TWO, cruise: undefined };
  for (const x of [60, 150, 330, 420]) {
    let start: World | undefined;
    for (let at = 245; at < 440; at += 32) {
      const plan: Plan = () => [x, 200];
      start = fly(stage, plan, cells(at), { hull, start }).world;
      const { marks, alive } = letGoOfAll(
        put(start, 0.5, [x, 200]),
        156,
        "carried",
      );
      expect([alive, ...marks], `${x} at ${at}`).toEqual([true, "carried"]);
    }
  }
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

test("the results name each mark in the order of the story", () => {
  expect(remembered(having(Object.keys(MARKS).toReversed()).marks)).toEqual([
    "You waited behind the bones.",
    "You left the lost patrol alive.",
    "You held your fire when it spoke.",
    "You let the water take you.",
    "You stayed near the song.",
    "You stood where CONTROL said.",
  ]);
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
  // The last of them is what the wreck says.
  expect(four.memory.memos).toEqual([
    "approach-memo-1",
    "approach-memo-1b",
    "approach-memo-1c",
    "approach-memo-1d",
    "approach-memo-1e",
    "approach-memo-1f",
    "approach-memo-2",
    "trench-memo-4",
    "trench-memo-4b",
    "trench-memo-4c",
    "trench-memo-4d",
    "trench-memo-4e",
    "trench-memo-4f",
    "trench-memo-5",
    "court-cruise-1",
    "court-cruise-2",
    "court-cruise-3",
    "court-cruise-4",
    "court-cruise-5",
    "court-cruise-6",
    "court-memo-11",
  ]);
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
