// A tall screen's stage: the window reaches the bottom of the screen, and the
// arena and a boss are fought where all of it shows.

import { afterEach, expect, test } from "bun:test";
import { fieldViewport, stageWindow } from "~/render/view";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  type FlipState,
  initArcadeWorld,
  SCROLL_FIELD_W,
  STAGE_ONE,
  setGridBounds,
  syncField,
  update,
  type World,
} from "~/world";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const [W, H] = [390, 844];
const WIDE = { w: SCROLL_FIELD_W, h: DEFAULT_GRID_H };
const SHOWN = stageWindow(W, H).w;
const launched = buildRunConfig("fighter", "normal", "stage", STAGE_ONE);
const start = (window = stageWindow(W, H)): World => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  return initArcadeWorld(5, launched);
};

test("a wide screen keeps the 480x270 window, whatever its shape", () => {
  for (const [w, h] of [
    [1280, 800],
    [844, 390],
    [1024, 768],
    [900, 900],
  ])
    expect(stageWindow(w, h)).toEqual(WIDE);
});

test("held down, the ship comes to the bottom of a tall screen", () => {
  let w = start();
  const vp = fieldViewport(W, H, ARENA.seen, ARENA.h);
  // Larger than on the same phone held sideways.
  expect(vp.scale).toBeGreaterThan(W / DEFAULT_GRID_H);
  const down = { up: false, left: false, right: false, space: false };
  w = update({ kind: "controlKeys", ...down, down: true }, w);
  for (let i = 0; i < 200; i++)
    w = update({ kind: "tick", steps: 1, now: i * 16 }, w);
  const me = w.ships.items.find((s) => s.id === w.controlledShipId);
  const onScreen = ((me?.y ?? 0) - ARENA.y0) * vp.scale + vp.offsetY;
  expect(onScreen).toBeGreaterThan(H * 0.88);
  expect(onScreen).toBeLessThan(H);
});

test("the walls close in for the arena and for the boss, and nowhere else", () => {
  const w = start();
  const flip = (phase: FlipState["phase"], gens: number): World => ({
    ...w,
    flip: { phase, gens, maxGens: 900, banner: "", spawns: [], ids: [] },
  });
  const width = (at: World) => {
    syncField(at);
    expect(ARENA.x0 * 2 + ARENA.w).toBeCloseTo(SCROLL_FIELD_W);
    return ARENA.w;
  };
  expect(width(w)).toBe(SCROLL_FIELD_W);
  expect(width(flip("fight", 10))).toBe(SHOWN);
  expect(width(flip("halt", 18))).toBeCloseTo((SHOWN + SCROLL_FIELD_W) / 2);
  const length = STAGE_ONE.length ?? 0;
  expect(width({ ...w, scrollY: -length - 1 })).toBe(SHOWN);
  expect(width({ ...w, scrollY: -length + 30 })).toBeCloseTo(
    (SHOWN + SCROLL_FIELD_W) / 2,
  );
  // A wide screen has room for the whole of it.
  start(WIDE);
  expect(width(flip("fight", 10))).toBe(SCROLL_FIELD_W);
});
