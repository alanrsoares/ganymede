// The timeline writes moves back into the hand-written text of the stages.

import { expect, test } from "bun:test";
import { FLIGHTS, flown } from "~/gallery/flights";
import { type Move, moveInSource, movesOf } from "~/gallery/stageSource";
import { STAGE_FOUR, STAGE_ONE, STAGES, stageTravelled } from "~/world";

const text = await Bun.file("src/world/stages.ts").text();

test.each(STAGES.map((s) => [s.name, s] as const))(
  "every item of %s can be found in the source",
  (_name, stage) => {
    // Moved by nothing, each item has to match its own place in the text.
    const still = (["entries", "structures"] as const).flatMap((list) =>
      (stage[list] ?? []).map(({ at, x }, index): Move => {
        return { list, index, from: [at, x], to: [at, x] };
      }),
    );
    expect(still.length).toBeGreaterThan(10);
    expect(moveInSource(text, stage.name, still)).toBe(text);
  },
);

test("an item that passes another trades places with it, and nothing else changes", () => {
  const [first, second] = STAGE_FOUR.entries;
  const entries = STAGE_FOUR.entries.with(0, { ...first, at: 225, x: 60 });
  const moves = movesOf(STAGE_FOUR, { ...STAGE_FOUR, entries });
  expect(moves).toEqual([
    { list: "entries", index: 0, from: [120, 110], to: [225, 60] },
  ]);
  expect(second.at).toBe(120);
  const lines = moveInSource(text, STAGE_FOUR.name, moves).split("\n");
  const was = text.split("\n");
  const at = was.indexOf(
    "    wave(120, 110, ENEMY_LANCER, { drop: CORE_KIND }),",
  );
  expect(lines.slice(at, at + 3)).toEqual([
    "    wave(120, 370, ENEMY_LANCER),",
    "    wave(220, 240, ENEMY_VEIL, { drop: SHIELD_KIND }),",
    "    wave(225, 60, ENEMY_LANCER, { drop: CORE_KIND }),",
  ]);
  expect(lines.toSpliced(at, 3)).toEqual(was.toSpliced(at, 3));
});

test("a move from a place that the source no longer has is refused", () => {
  const stale: Move = {
    list: "entries",
    index: 0,
    from: [31, 110],
    to: [40, 110],
  };
  expect(() => moveInSource(text, STAGE_ONE.name, [stale])).toThrow("changed");
  const wild = {
    ...stale,
    from: [30, 110],
    to: ["0); evil(", 1],
  } as unknown as Move;
  expect(() => moveInSource(text, STAGE_ONE.name, [wild])).toThrow(
    "not a move",
  );
  expect(() => moveInSource(text, "Nowhere", [])).toThrow("no stage");
});

test("a flight goes to any point of its stage, and a moved item comes there", () => {
  const kept = flown(STAGE_ONE);
  expect(kept).toHaveLength((STAGE_ONE.length ?? 0) / 5 + 1);
  for (const i of [0, 100, kept.length - 1])
    expect(stageTravelled(kept[i])).toBeCloseTo(i * 5, -1);
  const [first] = STAGE_ONE.entries;
  const entries = STAGE_ONE.entries.with(0, { ...first, at: 2000 });
  const [flight] = FLIGHTS;
  const foes = () =>
    flight.pose({ dial: 0, now: 0, hit: false }).world.ships.items.length - 1;
  flight.seek(60 / 2290);
  expect(foes()).toBe(first.count);
  flight.fly({ ...STAGE_ONE, entries });
  expect(foes()).toBe(0);
});
