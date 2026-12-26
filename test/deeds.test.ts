// What sounds without a burst: read from two worlds, once for each time it is.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { DEEDS, GROW } from "~/runtime/audio";
import { readDeeds } from "~/runtime/deeds";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, update, type World } from "~/world";
import { BOSS_BURST_GENS } from "~/world/tuning";

const w = initArcadeWorld(7, buildRunConfig("fighter", "normal"));

test("a boss breaks at the last blow, and bursts once", () => {
  const at = (dying?: number): World => ({
    ...w,
    age: w.age + (dying ?? 0),
    boss: { dying } as World["boss"],
  });
  expect(readDeeds(w, at())).toEqual([]);
  expect(readDeeds(at(), at(0))).toEqual(["boss-breaks"]);
  expect(readDeeds(at(40), at(41))).toEqual([]);
  const last = BOSS_BURST_GENS - 1;
  expect(readDeeds(at(last), at(last + 3))).toEqual(["boss-bursts"]);
  expect(readDeeds(at(last + 3), at(last + 4))).toEqual([]);
  // The next stage of the run starts with a young clock and no boss.
  expect(readDeeds(at(last), w)).toEqual([]);
});

/** A pilot with a full tank, a mine, the Nova and a foe in reach. */
const armed = (fuel: number, mines = 2): World => {
  const pilot = w.ships.items.find((s) => s.id === w.controlledShipId);
  if (!pilot) throw new Error("a run has a pilot");
  const foe = { ...pilot, id: 9999, colorName: "orange", y: pilot.y - 60 };
  const ready = { ...pilot, fuel, maxFuel: 1000, level: 3, mines };
  return {
    ...w,
    ships: { ...w.ships, items: [ready, foe] },
    run: w.run && { ...w.run, augments: { nova: 1 } },
  };
};
const press = (world: World, actionId: number) =>
  readDeeds(world, update({ kind: "action", actionId }, world));

test.each([
  [2, "mine"],
  [3, "missile"],
  [4, "boost"],
  [5, "shield"],
  [6, "cloak"],
  [7, "field"],
  [9, "nova"],
] as const)(
  "ability %i gives one sound, and none on a dry tank",
  (id, deed) => {
    expect(press(armed(900), id)).toEqual([deed]);
    expect(press(armed(0), id)).toEqual([]);
    if (id !== 2) expect(press(armed(100), id)).toEqual([]);
  },
);

test("two presses in one frame are two sounds, not a third", () => {
  const before = armed(900);
  const boosted = update({ kind: "action", actionId: 4 }, before);
  const both = update({ kind: "action", actionId: 3 }, boosted);
  expect(readDeeds(before, both).sort()).toEqual(["boost", "missile"]);
});

test("time alone makes no sound, with every ability still running", () => {
  // An armed ship lays a mine now and then without being asked.
  let world = armed(900, 0);
  for (const id of [4, 6, 7])
    world = update({ kind: "action", actionId: id }, world);
  for (let i = 0; i < 90; i++) {
    const next = update({ kind: "tick", steps: 1, now: i }, world);
    expect(readDeeds(world, next)).toEqual([]);
    world = next;
  }
});

test("each deed is a file", () => {
  const grown = Object.keys(GROW).map((part) => `grow-${part}`);
  for (const deed of [...Object.keys(DEEDS), ...grown])
    expect(existsSync(`src/assets/audio/sfx/${deed}.ogg`)).toBe(true);
});
