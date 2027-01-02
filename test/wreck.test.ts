// The ship of the last pilot who fell drifts through the next run. These pilots
// fly the real stages, with every enemy that comes there.

import { expect, test } from "bun:test";
import { spare } from "~/gallery/autopilot";
import { HULL_IDS } from "~/hull/ids";
import { createOverlay } from "~/render/overlay";
import { type FrameInstances, SHIP_LAYOUT } from "~/render/overlay/frame";
import { stageWindow } from "~/render/view";
import type { LastFlight } from "~/runtime/lastFlight";
import { type Memory, memoryAfter, NO_MEMORY, remember } from "~/runtime/marks";
import { goneDark, wreckBody, wreckClip } from "~/runtime/wreck";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readObjective } from "~/ui/hudState";
import {
  isReply,
  type LineId,
  lineFor,
  shown,
  UP_GENS,
  wreckSays,
} from "~/ui/lines";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  STAGE_ONE,
  STAGE_TWO,
  STAGES,
  type StageScript,
  setGridBounds,
  update,
  type World,
} from "~/world";
import { patchRun, runOf } from "./arcade-helpers";

const LAST: LastFlight = {
  hull: "heavy",
  grown: { playerLevel: 3, weapon: 1, path: undefined, augments: {} },
  stage: STAGE_ONE,
  won: false,
  memo: "trench-memo-4",
};

type Goal = readonly [x: number, y: number];
type Plan = (world: World, memory: Memory) => Goal;

/** A tick of a pilot who cannot die, holds fire and steers to this place. The
 * stage waits for a card to be taken. */
const steer = (world: World, [x, y]: Goal): [before: World, after: World] => {
  const [card] = runOf(world).offer ?? [];
  const w = card ? update({ kind: "pickAugment", id: card }, world) : world;
  const me = w.ships.items.find((s) => s.id === w.controlledShipId);
  const [dx, dy] = me ? [x - me.x, y + w.scrollY - me.y] : [0, 0];
  const far = Math.max(3, Math.hypot(dx, dy));
  const keys = { up: false, down: false, left: false, right: false };
  const stick = { space: false, sx: dx / far, sy: dy / far };
  const before = update({ kind: "controlKeys", ...keys, ...stick }, spare(w));
  return [before, update({ kind: "tick", steps: 1, now: w.age * 16 }, before)];
};

/** What a frame shows of the wreck, and that nothing hides what it says. */
const look = (world: World, memory: Memory) => {
  const says = wreckSays(world, memory);
  if (says) expect(lineFor(world, memory)).toBeNull();
  if (says)
    expect(readObjective(world, memory)?.note).toBe(`RECORDER: ${shown(says)}`);
  return { seen: wreckBody(world, memory.wreck) !== null, says: says !== null };
};

/** Fly a stage from its start until nothing is left of the wreck. */
const fly = (stage: StageScript, plan: Plan, last = LAST) => {
  let memory = memoryAfter(last);
  const run = buildRunConfig("fighter", "normal", "stage", stage);
  let world = initArcadeWorld(5, run);
  const clips: string[] = [];
  const answers = new Set<LineId>();
  const gens = { seen: 0, says: 0 };
  while (memory.wreck) {
    const [before, after] = steer(world, plan(world, memory));
    const next = remember(memory, before, after);
    clips.push(
      ...[wreckClip(memory.wreck, next.wreck)].filter((c) => c !== null),
    );
    [world, memory] = [after, next];
    const { seen, says } = look(world, memory);
    gens.seen += Number(seen);
    gens.says += Number(says);
    const line = lineFor(world, memory);
    if (line && isReply(line)) answers.add(line);
  }
  return { clips, gens, answers: [...answers] };
};

/** Beside the wreck once it is well on the screen, and else in the middle. */
const toTheWreck = (world: World, { wreck }: Memory): Goal => {
  const body = wreckBody(world, wreck);
  const y = body ? body.y - world.scrollY : 0;
  return body && y > 40 && y < 240 ? [body.x - 30, y] : [240, 200];
};

const WINDOWS = { desktop: [1280, 800], phone: [390, 844] } as const;
const PLACES = STAGES.flatMap((stage) =>
  (["desktop", "phone"] as const).map((on) => [stage.name, on, stage] as const),
);
test.each(PLACES)(
  "in %s on a %s the wreck says all of its memo once, to who is close",
  (_name, on, stage) => {
    const [w, h] = WINDOWS[on];
    setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, stageWindow(w, h));
    const near = fly(stage, toTheWreck);
    expect(near.clips).toEqual(["trench-memo-4-heavy"]);
    expect(near.gens.says).toBe(UP_GENS);
    // Who never steers to it flies past, and so does who keeps away.
    for (const plan of [(): Goal => [240, 200], (): Goal => [120, 200]]) {
      const { clips, gens } = fly(stage, plan);
      expect(clips).toEqual([]);
      expect(gens.says).toBe(0);
      expect(gens.seen / 52).toBeGreaterThan(10); // seconds
    }
  },
);

test("the wreck waits for an answer to the pilot, and not for ever", () => {
  /** Beside the wall, with the stick let go until the water has the ship. */
  const drift: Plan = (world, memory) => {
    if ("carried" in memory.marks) return toTheWreck(world, memory);
    const me = world.ships.items.find((s) => s.id === world.controlledShipId);
    const free = world.scrollY < -240 && me;
    return free ? [me.x, me.y - world.scrollY] : [100, 200];
  };
  for (const [w, h] of Object.values(WINDOWS)) {
    setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, stageWindow(w, h));
    const { clips, gens, answers } = fly(STAGE_TWO, drift);
    expect(answers).toEqual(["trench-dreamer-carried", "trench-steer"]);
    expect(clips).toEqual(["trench-memo-4-heavy"]);
    expect(gens.says).toBe(UP_GENS);
  }
  // Nor does an answer come over the wreck.
  const run = buildRunConfig("fighter", "normal", "stage", STAGE_TWO);
  const world = { ...initArcadeWorld(5, run), scrollY: -500 };
  const next = { ...world, age: world.age + 1 };
  const { wreck } = memoryAfter(LAST);
  const answered = (at: number | null) => {
    const reply = { to: "carried", at: null } as const;
    const told = wreck && { ...wreck, at };
    const memory = { ...NO_MEMORY, reply, wreck: told };
    return remember(memory, world, next).reply?.at;
  };
  expect(answered(null)).toBe(next.age);
  expect(answered(world.age)).toBeNull();
});

test("a pilot who dies hears no more of it", () => {
  const run = buildRunConfig("fighter", "normal", "stage", STAGE_ONE);
  const world = initArcadeWorld(5, run);
  const { wreck } = memoryAfter(LAST);
  const told = { ...NO_MEMORY, wreck: wreck && { ...wreck, at: world.age } };
  expect(wreckSays(world, told)).toBe("trench-memo-4");
  expect(wreckSays(patchRun(world, { over: true }), told)).toBeNull();
});

test("a pilot who recorded nothing leaves a silent wreck", () => {
  const { clips, gens } = fly(STAGE_ONE, toTheWreck, { ...LAST, memo: null });
  expect(clips).toEqual([]);
  expect(gens.seen).toBeGreaterThan(0);
});

test("who flies next knows of the one before, and finds a wreck only after a loss", () => {
  expect(memoryAfter(null)).toEqual(NO_MEMORY);
  expect(memoryAfter({ ...LAST, won: true })).toEqual({
    ...NO_MEMORY,
    follows: true,
  });
  expect(memoryAfter(LAST)).toMatchObject({
    follows: true,
    wreck: { hull: "heavy", level: 3, memo: "trench-memo-4", at: null },
  });
});

test("the wreck is a bare hull with its light out, and no part of the world", () => {
  const start = initArcadeWorld(
    5,
    buildRunConfig("fighter", "normal", "stage", STAGE_ONE),
  );
  const { wreck } = memoryAfter(LAST);
  expect(wreckBody(start, wreck)).toBeNull();
  const world = { ...start, scrollY: -440 };
  const draw = (body: ReturnType<typeof wreckBody>) =>
    createOverlay().build({
      ...{ cellPx: 2, now: 5000, world, wreck: body, showHp: true },
    });
  const [frame, without] = [draw(wreckBody(world, wreck)), draw(null)];
  const hulls = (f: FrameInstances) =>
    HULL_IDS.flatMap((id) => f.ships.counts[id]).reduce((a, b) => a + b, 0);
  expect(hulls(frame)).toBe(hulls(without) + 1);
  // The hull and its shadow: no engine, no shield and no bar.
  expect(frame.count).toBe(without.count + 1);
  expect(frame.ships.plumeCount).toBe(without.ships.plumeCount);
  expect(frame.shieldCount).toBe(without.shieldCount);
  const tier = frame.ships.counts.heavy.findIndex((n) => n > 0);
  const { r, g, b } = SHIP_LAYOUT.idx;
  for (const at of [r, g, b])
    expect(frame.ships.instances.heavy[tier][at]).toBeLessThan(0);
});

test("only the ship of the pilot who stays goes dark", () => {
  const world = initArcadeWorld(1, buildRunConfig("heavy", "normal", "stage"));
  const other = { ...world.ships.items[0], id: 99 };
  const both = {
    ...world,
    ships: { ...world.ships, items: [...world.ships.items, other] },
  };
  const [me, them] = goneDark(both, 1).ships.items;
  expect(goneDark(both, 1).controlledShipId).toBeNull();
  expect(me).toMatchObject({ fuel: 0, shield: 0 });
  expect(Math.max(...me.color)).toBeLessThan(0);
  expect(them).toBe(other);
});
