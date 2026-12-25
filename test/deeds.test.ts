// What sounds without a burst: read from two worlds, once for each time it is.
import { expect, test } from "bun:test";
import { readDeeds } from "~/runtime/deeds";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, type World } from "~/world";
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
