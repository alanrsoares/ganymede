import { expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import {
  gearOf,
  keepFlight,
  lastFall,
  lastFlight,
  lastFlightOf,
  lostFlight,
} from "~/runtime/lastFlight";
import { NO_MEMORY } from "~/runtime/marks";
import { closeRun, placeOf } from "~/runtime/report";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { drawHull } from "~/ui/hullForm";
import { createMemoLog, heardMemos } from "~/ui/memos";
import {
  ARCHETYPES,
  type Archetype,
  initArcadeWorld,
  MAX_WEAPON,
  pathsOf,
  type RunState,
  STAGE_FOUR,
  STAGE_THREE,
  STAGES,
} from "~/world";

/** A pilot who is gone: the run is all that is left. */
const lost = (hull: Archetype, run: Partial<RunState> = {}) => {
  const world = initArcadeWorld(
    1,
    buildRunConfig(hull, "normal", "stage", STAGE_THREE),
  );
  if (!world.run) throw new Error("no run");
  return {
    ...world,
    ships: { ...world.ships, items: [] },
    run: { ...world.run, over: true, lives: 0, ...run },
  };
};

const SIZE = 48;
const paint = (hull: Archetype, run: Partial<RunState>, dead: boolean) => {
  const flight = lastFlightOf(lost(hull, run));
  if (!flight) throw new Error("no flight");
  return drawHull(hull, [gearOf(flight)], SIZE, {
    tint: [0.2, 0.8, 1],
    dead,
  })[0];
};
const sum = (rgba: Uint8ClampedArray, of: (at: number) => boolean) =>
  rgba.reduce((all, v, at) => (of(at % 4) ? all + v : all), 0);

test("a fallen hull still wears its gun and its path, and has no light", () => {
  for (const hull of ARCHETYPES) {
    const bodies = [
      { weapon: 1 },
      { weapon: MAX_WEAPON },
      ...pathsOf(hull).map((path) => ({ weapon: MAX_WEAPON, path })),
    ].map((run) => paint(hull, run, true).join());
    expect(new Set(bodies).size).toBe(bodies.length);

    const [lit, dead] = [false, true].map((d) => paint(hull, {}, d));
    const alpha = (at: number) => at === 3;
    expect(sum(dead, alpha)).toBe(sum(lit, alpha));
    const colour = (at: number) => at < 3;
    expect(sum(dead, colour)).toBeLessThan(0.6 * sum(lit, colour));
  }
});

test("only a stage has a place to fall in", () => {
  const arena = initArcadeWorld(1, buildRunConfig("heavy", "normal"));
  expect(lastFlightOf(arena)).toBeNull();
  expect(closeRun(arena).left).toBeUndefined();
  expect(closeRun(arena).story).toContain("It will let you try again.");
  expect(STAGES.map(placeOf)).toEqual([
    "the Approach",
    "the Orbital Trench",
    "Ganymede Core",
    "the Black Court",
  ]);
});

test("the pilot who fell is remembered until a win", () => {
  const map = new Map<string, string>();
  const storage: Kv = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
  expect(lostFlight(storage)).toBeNull();
  const grown = { weapon: 4, path: "maw", augments: { hull: 2 } } as const;
  const flight = lastFlightOf(lost("scout", grown), "core-memo-8");
  if (!flight) throw new Error("no flight");
  keepFlight(flight, storage);
  expect(lostFlight(storage)).toEqual(flight);
  expect(flight.memo).toBe("core-memo-8");

  const [[key, kept]] = [...map];
  for (const bad of [
    "{",
    "7",
    kept.replace("scout", "raft"),
    kept.replace("scout", "heavy"), // the path is not one of its own
    kept.replace("Ganymede Core", "Europa"),
    kept.replace('"weapon":4', '"weapon":40'),
    kept.replace('"hull":2', '"hull":"2"'),
  ]) {
    expect(bad).not.toBe(kept);
    map.set(key, bad);
    expect(lostFlight(storage)).toBeNull();
  }
  // A record from before the wreck has no memo, and CONTROL records none.
  for (const old of [
    kept.replace(',"memo":"core-memo-8"', ""),
    kept.replace("core-memo-8", "approach-open"),
    kept.replace("core-memo-8", "toString"),
  ]) {
    expect(old).not.toBe(kept);
    map.set(key, old);
    expect(lostFlight(storage)).toEqual({ ...flight, memo: null });
  }
  keepFlight({ ...flight, won: true }, storage);
  expect(lostFlight(storage)).toBeNull();
  expect(lastFlight(storage)?.won).toBe(true);
});

test("each hull remembers where its last pilot fell, until it wins", () => {
  const map = new Map<string, string>();
  const storage: Kv = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
  const falls = () => ARCHETYPES.map((hull) => lastFall(hull, storage)?.name);
  const none = undefined;
  expect(falls()).toEqual([none, none, none, none]);
  const heavy = lastFlightOf(lost("heavy"));
  const scout = lastFlightOf(lost("scout"));
  if (!heavy || !scout) throw new Error("no flight");
  // A record from before the lobby asked has the last fall alone.
  const old = { ...heavy, stage: heavy.stage.name };
  map.set("ganymede.last-flight.v1", JSON.stringify(old));
  expect(lastFall("heavy", storage)).toBe(STAGE_THREE);

  keepFlight({ ...scout, stage: STAGE_FOUR }, storage);
  keepFlight({ ...scout, stage: STAGE_FOUR }, storage); // "Another" memo
  expect(lastFall("heavy", storage)).toBe(STAGE_THREE);
  expect(lastFall("scout", storage)).toBe(STAGE_FOUR);
  keepFlight({ ...heavy, won: true }, storage);
  keepFlight(scout, storage);
  expect(lastFall("heavy", storage)).toBeUndefined();
  expect(lastFall("scout", storage)).toBe(STAGE_THREE);
});

test("the wreck says the last memo of the run, and a win leaves none", () => {
  const memos = ["core-memo-7", "core-memo-8"] as const;
  const memory = { ...NO_MEMORY, memos };
  const fell = closeRun(lost("scout"), undefined, memory).left;
  expect(fell).toMatchObject({ memos, flight: { memo: "core-memo-8" } });
  expect(closeRun(lost("scout")).left).toMatchObject({
    memos: [],
    flight: { memo: null },
  });
  const won = { ...lost("scout"), winner: "cyan" } as const;
  expect(closeRun(won, undefined, memory).left?.memos).toEqual([]);
});

test("a memo is noted once for the pilot who spoke it", () => {
  let writes = 0;
  const map = new Map<string, string>();
  const storage: Kv = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      writes++;
      map.set(key, value);
    },
  };
  expect(heardMemos(storage).size).toBe(0);
  const note = createMemoLog(storage);
  note("approach-open", "heavy"); // CONTROL, and no memo
  for (let frame = 0; frame < 3; frame++) note("approach-memo-1", "heavy");
  expect(writes).toBe(1);
  createMemoLog(storage)("approach-memo-1", "scout");
  expect([...heardMemos(storage)]).toEqual([
    "approach-memo-1-heavy",
    "approach-memo-1-scout",
  ]);
});
