// The night-gaunt: a sigil calls it, it kills small enemies by touch, and it
// goes home.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { readCues } from "~/runtime/rewards";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  ENEMY_WASP,
  initArcadeWorld,
  type LightCycle,
  SIGIL_KIND,
  STAGES,
  type StageScript,
  setGridBounds,
  type World,
  wave,
} from "~/world";
import { HUNT_GENS, isHunter } from "~/world/hunter";
import { tick } from "~/world/tick";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const start = (stage: StageScript): World => {
  const config = buildRunConfig("fighter", "normal", "stage", stage);
  const w = initArcadeWorld(7 as Seed, config);
  return {
    ...w,
    controlModel: "direct",
    asteroids: { items: [], nextId: 1 },
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) => ({ ...s, invulnTime: 1e6 })),
    },
  };
};
const withSigil = (w: World, at: { x: number; y: number }): World => ({
  ...w,
  pickups: {
    items: [
      { id: 1, x: at.x, y: at.y, vx: 0, vy: 0, kind: SIGIL_KIND, bob: 0 },
    ],
    nextId: 2,
  },
});
const pilotOf = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId) as LightCycle;
const fly = (w: World, gens: number): World => {
  let next = w;
  for (let i = 0; i < gens; i++) next = tick(next, 1, i * 16);
  return next;
};
const EMPTY: StageScript = { name: "test", length: 9000, entries: [] };

test("a sigil calls a night-gaunt that waits by the pilot and then leaves", () => {
  const w = start(EMPTY);
  const before = withSigil(w, pilotOf(w));
  const after = tick(before, 1, 0);
  const gaunt = after.ships.items.find(isHunter);
  expect(gaunt?.colorName).toBe(pilotOf(w).colorName);
  expect(after.pickups.items).toHaveLength(0);
  expect(readCues(before, after, 0)).toContainEqual({
    kind: "ally",
    name: "Night-gaunt",
  });
  const waiting = fly(after, 300);
  const beside = waiting.ships.items.find(isHunter) as LightCycle;
  const pilot = pilotOf(waiting);
  expect(Math.hypot(beside.x - pilot.x, beside.y - pilot.y)).toBeLessThan(30);
  expect(waiting.bullets.items).toHaveLength(0);
  expect(fly(waiting, HUNT_GENS + 200).ships.items.some(isHunter)).toBe(false);
});

test("it tears down small enemies that the pilot never shot", () => {
  const stage: StageScript = {
    name: "test",
    entries: [wave(0, 240, ENEMY_WASP), wave(120, 240, ENEMY_WASP)],
  };
  const w = start(stage);
  const foes = (x: World) =>
    x.ships.items.filter((s) => s.colorName !== pilotOf(w).colorName).length;
  const seen = fly(tick(withSigil(w, pilotOf(w)), 1, 0), 60);
  expect(foes(seen)).toBeGreaterThan(0);
  const alone = fly(start(stage), 420);
  const helped = fly(seen, 359);
  expect(helped.score[pilotOf(w).colorName] ?? 0).toBeGreaterThan(
    alone.score[pilotOf(w).colorName] ?? 0,
  );
});

test("an enemy cannot take a sigil", () => {
  const w = fly(start({ ...EMPTY, entries: [wave(0, 240, ENEMY_WASP)] }), 60);
  const foe = w.ships.items.find((s) => s.id !== w.controlledShipId);
  const after = tick(withSigil(w, foe as LightCycle), 1, 0);
  expect(after.pickups.items).toHaveLength(1);
});

test("each stage with bases gives one sigil", () => {
  for (const s of STAGES.filter((s) => s.entries.some((e) => e.fort)))
    expect(s.entries.filter((e) => e.drop === SIGIL_KIND)).toHaveLength(1);
});
