import { afterEach, expect, test } from "bun:test";
import { PASSAGE_MS, passageWorld, viewOf } from "~/render/passage";
import { sceneView } from "~/render/scenery";
import { stageWindow } from "~/render/view";
import { createCurtain } from "~/runtime/cast";
import { endWait, goDown, initLoopState, type Sim } from "~/runtime/frame";
import { NO_MEMORY } from "~/runtime/marks";
import {
  skipPassage,
  startPassage,
  stepPassage,
  watchSkips,
} from "~/runtime/passage";
import { loadRun, saveRun } from "~/runtime/savedRun";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  type Mine,
  setGridBounds,
  syncField,
  update,
  type World,
} from "~/world";
import { flyTo } from "../scripts/lib/moment";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

/** The world on the tick that ends stage `n`. */
const wonAt = (n: number, w = 1280, h = 800): World => {
  let { world } = flyTo(`${n}:clear+285`, stageWindow(w, h));
  for (let i = 0; !world.run?.over && i < 60; i++)
    world = update({ kind: "tick", steps: 1, now: i * 16 }, world);
  expect(world.run?.over).toBe(true);
  return world;
};

const pilotOf = (world: World) => {
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  if (!pilot) throw new Error("no pilot");
  return pilot;
};

/** The way down from a stage, and the worlds that its page opened with. */
const wayFrom = (from: World, still = false) => {
  const state = initLoopState();
  const pages: World[] = [];
  startPassage(state, from, (next) => void pages.push(next), still);
  /** True on each frame if the passage has the scene. */
  const fly = (ms: number) => {
    for (let t = 0; t < ms; t += 20)
      if (!stepPassage(state, 0.02)) return false;
    return true;
  };
  return { state, pages, fly };
};

test("the page opens once, at the end of the passage, on its last picture", () => {
  const { state, pages, fly } = wayFrom(wonAt(1));
  expect(fly(PASSAGE_MS - 100)).toBe(true);
  expect(pages).toHaveLength(0);
  expect(fly(60_000)).toBe(true);
  expect(pages).toHaveLength(1);
  expect(state.passage?.t).toBe(1);
  // The world goes on when the page lets it.
  endWait(state);
  expect(stepPassage(state, 0.02)).toBe(false);
});

test("a press skips it, but not one that was meant for the fight", () => {
  const { state, pages, fly } = wayFrom(wonAt(1));
  expect(skipPassage(state)).toBe(false);
  fly(200);
  expect(skipPassage(state)).toBe(false);
  fly(400);
  expect(skipPassage(state)).toBe(true);
  expect(pages).toHaveLength(1);
  // The page has the next press.
  expect(skipPassage(state)).toBe(false);
  expect(pages).toHaveLength(1);
  expect(skipPassage(initLoopState())).toBe(false);
});

test("with reduced motion the page opens at once", () => {
  const { state, pages } = wayFrom(wonAt(1), true);
  expect(pages).toHaveLength(1);
  expect(state.passage).toBeNull();
});

test("the press that skips goes no further", () => {
  const heard = new EventTarget();
  const before = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: heard,
  });
  let skips = true;
  watchSkips(() => skips);
  const others: string[] = [];
  for (const type of ["keydown", "pointerdown"])
    heard.addEventListener(type, () => void others.push(type));
  const press = (type: string, with_: object = {}) =>
    heard.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), with_),
    );
  expect(press("keydown", { code: "Escape" })).toBe(false);
  expect(press("pointerdown")).toBe(false);
  expect(others).toEqual([]);
  // A key that is held, and one of the browser.
  expect(press("keydown", { code: "Space", repeat: true })).toBe(true);
  expect(press("keydown", { code: "KeyR", metaKey: true })).toBe(true);
  skips = false;
  expect(press("keydown", { code: "Space" })).toBe(true);
  expect(others).toEqual(["keydown", "keydown", "keydown"]);
  globalThis.window = before;
});

/** The pilot in the window, and what it wears. */
const seenIn = (world: World) => {
  const { x, y, gear } = pilotOf(world);
  return { x: Math.round(x), y: Math.round(y - world.scrollY), gear };
};

const WAYS = [1, 2, 3].flatMap((n) => [
  [n, 1280, 800] as const,
  [n, 390, 844] as const,
]);

test.each(WAYS)("from stage %i it has no cut, at %ix%i", (n, w, h) => {
  const from = wonAt(n, w, h);
  const to = update({ kind: "nextStage" }, from);
  const played = update({ kind: "tick", steps: 1, now: 0 }, to);
  syncField(from);
  const start = passageWorld({ from, to, t: 0 });
  expect(start.scrollY).toBe(from.scrollY);
  expect(seenIn(start)).toEqual(seenIn(from));
  const last = { from, to, t: 1 };
  const end = passageWorld(last);
  expect(viewOf(end, 3, last)).toEqual(sceneView(to, 3));
  expect(seenIn(end)).toEqual({
    ...seenIn(to),
    gear: pilotOf(played).gear,
  });
  expect(seenIn(passageWorld({ from, to, t: 0.999 }))).toEqual(seenIn(end));
});

test.each([
  [1, 0.7],
  [2, 0.6],
  [3, 0.7],
])("nothing of stage %i hangs before the next place", (n, there) => {
  const won = wonAt(n);
  const mine: Omit<Mine, "id" | "y"> = {
    ...{ x: 100, team: "Cyan", rgb: [0, 1, 1] },
    ...{ arm: 0, life: 999, spin: 0, spinRate: 0 },
  };
  const mines = [-0.4, 0.05, 0.5, 0.95, 1.4].map((share, id) => ({
    ...mine,
    id,
    y: won.scrollY + share * ARENA.h,
  }));
  const from = { ...won, mines: { nextId: 9, items: mines } };
  const to = update({ kind: "nextStage" }, from);
  /** The mines that the window shows, and part of one is enough. */
  const seenAt = (t: number) => {
    const { mines, scrollY } = passageWorld({ from, to, t });
    const mid = scrollY + ARENA.h / 2;
    return mines.items
      .filter(({ y }) => Math.abs(y - mid) < ARENA.h / 2 + 6)
      .map(({ id }) => id);
  };
  expect(seenAt(0)).toEqual([1, 2, 3]);
  for (let t = there; t < 1; t += 0.05) expect(seenAt(t)).toEqual([]);
});

test("Go down starts the stage that the last picture shows", () => {
  const from = wonAt(1);
  const { state, pages, fly } = wayFrom(from);
  fly(PASSAGE_MS + 100);
  const sim = { world: from, memory: NO_MEMORY } as Sim;
  goDown(sim, state, (msg) => {
    sim.world = update(msg, sim.world);
  });
  expect(state.passage).toBeNull();
  const seen = JSON.stringify({ ...pages[0], controlKeys: null });
  expect(JSON.stringify({ ...sim.world, controlKeys: null })).toBe(seen);
});

test("a run that is closed on the way down begins at the next stage", () => {
  const world = wonAt(2);
  const { fly } = wayFrom(world);
  fly(1000);
  saveRun({ world, launched: world.config, memory: NO_MEMORY });
  const next = loadRun()?.world;
  expect(next?.config.run?.stage?.scenery).toBe("womb");
  expect(next?.run?.over).toBe(false);
  // The choice of the two bodies is still to come.
  expect(next?.run?.path).toBeUndefined();
});

test("the next bodies are built behind the page, with no loader", async () => {
  let left = 3;
  const shown: number[] = [];
  const loader = { at: (n: number) => void shown.push(n), done: () => {} };
  const missing = () => Array.from({ length: left }, () => () => void left--);
  const curtain = createCurtain({ missing }, loader);
  const to = update({ kind: "nextStage" }, wonAt(1));
  await curtain.prepare(to);
  expect(left).toBe(0);
  expect(curtain.isDown(to)).toBe(false);
  expect(shown).toEqual([]);
});
