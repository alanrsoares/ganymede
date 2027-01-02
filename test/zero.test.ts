import { expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import type { Seed } from "~/engine/rng";
import { NO_MEMORY } from "~/runtime/marks";
import {
  DOOR_SHOWS,
  doorComes,
  isZero,
  keepZero,
  STAGE_ZERO,
  touchesDoor,
  unharmed,
  ZERO_DOOR,
  zeroIsDue,
} from "~/story/zero";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readCruise, readObjective, readRunHud } from "~/ui/hudState";
import { DOOR_WORDS, LINES, type LineId, lineFor, shown } from "~/ui/lines";
import {
  ARENA,
  initArcadeWorld,
  STAGE_ONE,
  STAGE_TWO,
  STAGES,
  type StageScript,
  type World,
} from "~/world";
import { SCROLL_FIELD_W } from "~/world/scroll";
import { tick } from "~/world/tick";
import { secondsOf } from "../scripts/lib/speakers";

const GENS_PER_SECOND = 52;
const runOf = (stage: StageScript) =>
  buildRunConfig("fighter", "normal", "stage", stage);
const start = (): World => initArcadeWorld(5 as Seed, runOf(STAGE_ZERO));

const storage = (): Kv => {
  const kept = new Map<string, string>();
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, text) => void kept.set(key, text),
  };
};

/** The whole chapter, with nobody at the stick. */
const flight = (): World[] => {
  const worlds = [start()];
  while ((worlds.at(-1)?.landed ?? 0) < 1200)
    worlds.push(unharmed(tick(worlds.at(-1) as World, 1, worlds.length * 20)));
  return worlds;
};
const FLIGHT = flight();

test("it comes once, before the first run into stage 1 and no other", () => {
  const kv = storage();
  const first = runOf(STAGE_ONE);
  expect(zeroIsDue(first, kv)).toBe(true);
  expect(zeroIsDue(runOf(STAGE_TWO), kv)).toBe(false);
  const again = { run: first.run && { ...first.run, skipCruise: true } };
  expect(zeroIsDue(again, kv)).toBe(false);
  keepZero(kv);
  expect(zeroIsDue(first, kv)).toBe(false);
  expect(STAGES).not.toContain(STAGE_ZERO);
});

test("nobody is there, and the stage waits at its door for ever", () => {
  for (const w of FLIGHT) {
    expect(w.ships.items.every((s) => s.id === w.controlledShipId)).toBe(true);
    expect(w.boss ?? null).toBeNull();
    expect(w.run?.over).toBe(false);
  }
  expect(FLIGHT.at(-1)?.scrollY).toBe(FLIGHT.at(-DOOR_SHOWS)?.scrollY);
});

test("each line has its turn, and its voice ends before the next", async () => {
  const from = new Map<LineId, number>();
  FLIGHT.forEach((w, i) => {
    const id = lineFor(w, NO_MEMORY);
    if (id && !from.has(id)) from.set(id, i);
  });
  const ids = (Object.keys(LINES) as LineId[]).filter(
    (id) => LINES[id].stage === STAGE_ZERO && LINES[id].when !== "door",
  );
  expect([...from.keys()]).toEqual(ids);
  for (const [i, id] of ids.entries()) {
    const clip = `src/assets/audio/voice/${id}.ogg`;
    const end = (from.get(id) ?? 0) + (await secondsOf(clip)) * GENS_PER_SECOND;
    const next = ids[i + 1];
    if (next) expect(from.get(next)).toBeGreaterThan(end);
  }
  expect(DOOR_WORDS).toEqual(["zero-light", "zero-seraph", "zero-order"]);
});

test("the radio hides who speaks, and the pilot has no name", () => {
  for (const id of ["zero-hear", "zero-losing", "zero-answer"] as const)
    expect(shown(id)).toStartWith("CONTROL: ");
  // CONTROL sends this one. It must look like a line of the pilot.
  expect(LINES["zero-light"].by).toBe(LINES["zero-warm"].by);
  expect(shown("zero-light")).toBe(LINES["zero-light"].text);
});

test("only a door that has come can break", () => {
  const at = (landed: number, y: number): World => {
    const w = { ...start(), landed };
    const [ship] = w.ships.items;
    const there = { ...ship, x: SCROLL_FIELD_W / 2, y: w.scrollY + y };
    return { ...w, ships: { ...w.ships, items: [there] } };
  };
  const door = ZERO_DOOR.deep * ARENA.h;
  expect(doorComes(at(DOOR_SHOWS, door))).toBe(0);
  expect(touchesDoor(at(DOOR_SHOWS + 50, door))).toBe(false);
  expect(touchesDoor(at(900, door))).toBe(true);
  expect(touchesDoor(at(900, door + 60))).toBe(false);
});

test("it shows its words in the middle, and no score and no goal", () => {
  const w = FLIGHT.find((f) => lineFor(f, NO_MEMORY) === "zero-hear") as World;
  expect(isZero(w)).toBe(true);
  expect(readCruise(w, NO_MEMORY)).toBe(shown("zero-hear"));
  expect(readObjective(w)).toBeNull();
  expect(readRunHud(w, 0)).toBeNull();
});
