// A daily run meets the same waves and offers, however it is flown.

import { expect, test } from "bun:test";
import { buildRunConfig, dayOf } from "~/ui/arcade-lobby";
import { boardOf, type Kv, loadScores, recordScore } from "~/ui/highscores";
import { initArcadeWorld, type MatchConfig, type World } from "~/world";
import { tick } from "~/world/tick";
import { patchWaves, runOf } from "./arcade-helpers";

/** What wave 3 and the offer after it are, on a seed that play has moved on. */
const meet = (config: MatchConfig, seed: number) => {
  const start = patchWaves(initArcadeWorld(1, config), { wave: 3 });
  const mustered = tick({ ...start, seed }, 1, 0);
  const isFoe = (s: World["ships"]["items"][number]) =>
    s.colorName !== config.run?.playerTeam;
  const { items } = mustered.ships;
  const cleared = tick(
    {
      ...mustered,
      seed: seed + 1,
      ships: { ...mustered.ships, items: items.filter((s) => !isFoe(s)) },
    },
    1,
    0,
  );
  return {
    foes: items.filter(isFoe).map((s) => [s.archetype, s.level, s.x, s.y]),
    offer: runOf(cleared).offer,
  };
};

const daily = buildRunConfig("fighter", "normal", "daily");
const on = (day: number) => ({ ...daily, run: { ...daily.run, daily: day } });

test("the day deals the waves and the offers", () => {
  const first = meet(on(20_000), 5);
  expect(first.foes.length).toBeGreaterThan(1);
  expect(first.offer).toHaveLength(3);
  expect(meet(on(20_000), 77)).toEqual(first);
  expect(meet(on(20_001), 5).foes).not.toEqual(first.foes);
  const arena = buildRunConfig("fighter", "normal");
  expect(meet(arena, 77).foes).not.toEqual(meet(arena, 5).foes);
});

test("a day is the pilot's own, from midnight to midnight", () => {
  const day = dayOf(new Date(2026, 4, 1, 0, 1));
  expect(dayOf(new Date(2026, 4, 1, 23, 59))).toBe(day);
  expect(dayOf(new Date(2026, 4, 2, 0, 1))).toBe(day + 1);
});

test("a new day opens an empty board and drops the old one", () => {
  const map = new Map<string, string>();
  const kv: Kv = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
  const run = {
    score: 9,
    wave: 2,
    kills: 1,
    archetype: "scout",
    at: 1,
  } as const;
  const [first, second] = [on(1), on(2)].map(({ run }) => boardOf(run));
  recordScore("normal", run, kv);
  recordScore(first, run, kv);
  expect(loadScores(kv)[second]).toBeUndefined();
  recordScore(second, run, kv);
  expect(Object.keys(loadScores(kv))).toEqual(["normal", "daily-2"]);
});
