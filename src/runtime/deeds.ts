// What makes a sound but leaves no burst behind, read by comparing the world of
// the last frame with this one. The sim stays silent about it.
import type { World } from "~/world";
import { BOSS_BURST_GENS } from "~/world/tuning";

/** Each has a clip of its name in `sfx/`. */
export type Deed = "boss-breaks" | "boss-bursts";

/** Gens since the killing blow, -1 while the boss stands. */
const dyingOf = (world: World): number => world.boss?.dying ?? -1;

const bossDeeds = (prev: World, next: World): Deed[] => {
  const [was, is] = [dyingOf(prev), dyingOf(next)];
  return [
    ...(was < 0 && is >= 0 && prev.boss ? (["boss-breaks"] as const) : []),
    ...(was >= 0 && was < BOSS_BURST_GENS && is >= BOSS_BURST_GENS
      ? (["boss-bursts"] as const)
      : []),
  ];
};

export const readDeeds = (prev: World, next: World): Deed[] => {
  // A new run, or the next stage of this one, rewinds the clock.
  if (prev === next || next.age < prev.age) return [];
  return bossDeeds(prev, next);
};
