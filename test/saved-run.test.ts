// A run kept and opened again must go on as if nothing had happened.

import { expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import { type Memory, NO_MEMORY } from "~/runtime/marks";
import { clearRun, fitsRun, loadRun, saveRun } from "~/runtime/savedRun";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  initArcadeWorld,
  type MatchConfig,
  STAGES,
  update,
  type World,
} from "~/world";
import { patchRun, runOf } from "./arcade-helpers";

const box = (): Kv => {
  let held: string | null = null;
  return {
    getItem: () => held,
    setItem: (_key, text) => {
      held = text;
    },
  };
};

const NEVER_DIES = 99;

/** Weave and shoot, and take every growth offer. */
const fly = (from: World, gens: number): World => {
  let w = patchRun(from, { lives: NEVER_DIES });
  for (let i = 0; i < gens; i++) {
    const sx = Math.sin(w.age / 40);
    w = update(
      {
        kind: "controlKeys",
        up: false,
        down: false,
        left: false,
        right: false,
        space: true,
        sx,
      },
      w,
    );
    const [offer] = w.run?.offer ?? [];
    if (offer) w = update({ kind: "pickAugment", id: offer }, w);
    w = update({ kind: "tick", steps: 1, now: w.age * 16 }, w);
  }
  return w;
};

const RUNS: [string, MatchConfig][] = [
  ["arena", buildRunConfig("fighter", "normal")],
  ...STAGES.map((s): [string, MatchConfig] => [
    s.name,
    buildRunConfig("fighter", "normal", "stage", s),
  ]),
];

test.each(RUNS)("%s goes on the same after a reload", (_name, launched) => {
  const world = fly(initArcadeWorld(5, launched), 2400);
  expect(world.bursts.items.length + world.ships.items.length).toBeGreaterThan(
    1,
  );
  const store = box();
  saveRun({ world, launched }, store);
  const saved = loadRun(store);
  expect(saved?.launched).toEqual(launched);
  expect(saved?.world.config.run?.stage).toBe(launched.run?.stage);
  const plain = (w: World) => JSON.parse(JSON.stringify({ ...w, bursts: 0 }));
  expect(plain(fly(saved?.world as World, 1500))).toEqual(
    plain(fly(world, 1500)),
  );
});

test("a cleared stage is kept as the start of the next one", () => {
  const [first, second] = STAGES;
  const launched = buildRunConfig("heavy", "normal", "stage", first);
  const fresh = initArcadeWorld(7, launched);
  const world = patchRun(
    { ...fresh, winner: "cyan", scrollY: -2000 },
    { over: true, kills: 31 },
  );
  ARENA.y0 = -2000;
  const store = box();
  saveRun({ world, launched }, store);
  const saved = loadRun(store);
  expect(saved?.world.config.run?.stage).toBe(second);
  expect(saved?.launched.run?.stage).toBe(first);
  expect(saved && runOf(saved.world)).toMatchObject({ over: false, kills: 31 });
  // The live world is still on screen.
  expect(ARENA.y0).toBe(-2000);
});

test("a resumed run keeps its marks, and a save without them opens", () => {
  const launched = buildRunConfig("heavy", "normal", "stage", STAGES[3]);
  const world = initArcadeWorld(7, launched);
  const memory: Memory = {
    ...NO_MEMORY,
    marks: { bones: "approach-bones", listened: null },
    orders: 2,
    reply: { to: "heard", at: 30 },
  };
  const store = box();
  saveRun({ world, launched, memory }, store);
  expect(loadRun(store)?.memory).toEqual(memory);
  saveRun({ world, launched }, store);
  expect(loadRun(store)).toMatchObject({ launched });
  expect(loadRun(store)?.memory).toBeUndefined();
});

test("nothing is kept of a finished run, and nothing broken is opened", () => {
  const launched = buildRunConfig("scout", "easy");
  const world = initArcadeWorld(3, launched);
  const store = box();
  expect(loadRun(store)).toBeNull();
  saveRun({ world: patchRun(world, { over: true }), launched }, store);
  expect(loadRun(store)).toBeNull();
  saveRun({ world, launched }, store);
  expect(loadRun(store)).not.toBeNull();
  const text = store.getItem("") ?? "";
  store.setItem("", text.replace('"sim":"dev"', '"sim":"older"'));
  expect(loadRun(store)).toBeNull();
  store.setItem("", text.slice(0, 200));
  expect(loadRun(store)).toBeNull();
  store.setItem("", text);
  clearRun(store);
  expect(loadRun(store)).toBeNull();
});

test("only a kept run holds a version with another sim back", () => {
  const launched = buildRunConfig("heavy", "normal", "stage", STAGES[0]);
  const store = box();
  expect(fitsRun("another", store)).toBe(true);
  saveRun({ world: initArcadeWorld(7, launched), launched }, store);
  expect(fitsRun("another", store)).toBe(false);
  expect(fitsRun("dev", store)).toBe(true);
  clearRun(store);
  expect(fitsRun("another", store)).toBe(true);
});
