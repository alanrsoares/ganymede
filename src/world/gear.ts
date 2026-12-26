// Eases the pilot's hull toward what it carries. Cosmetic: nothing reads it back
// into the fight. It lives in the sim so a replay grows the same ship.

import { GEAR_CHANNELS, type Gear } from "~/hull/gear";
import { augCount } from "./augments";
import { PATHS } from "./paths";
import type { LightCycle, RunState } from "./types";

/** The arena has no weapon level and no path, so there both stay off the hull. */
export type Grown = Pick<RunState, "weapon" | "path"> & {
  readonly augments?: RunState["augments"];
  /** Wingmen from a muster, and an escort of drones, that are with it now. */
  readonly muster?: boolean;
  readonly drones?: boolean;
};

const STACK_GENS = 55; // to grow one stack's worth
export const BUFF_GENS = 22; // to take a power-up's shape, and to lose it

/** On while a buff has time to spare, so the hull is back as it runs out. */
const buff = (left: number): number => (left > BUFF_GENS ? 1 : 0);

const wanted = (
  s: LightCycle,
  { augments: stacks = {}, weapon = 0, path, muster, drones }: Grown,
): Gear => ({
  boost: buff(s.boostTime),
  overcharge: buff(s.overchargeTime),
  cloak: buff(s.invulnTime),
  force: buff(s.forceFieldTime),
  spread: augCount(stacks, "spread"),
  power: augCount(stacks, "caliber") + 2 * augCount(stacks, "overdrive"),
  haste: augCount(stacks, "overclock"),
  nova: augCount(stacks, "nova"),
  armour:
    augCount(stacks, "hull") +
    augCount(stacks, "plating") +
    2 * augCount(stacks, "aegis"),
  thrust: augCount(stacks, "thrusters"),
  rank: s.level,
  weapon,
  pathA: path && PATHS[path].side === "a" ? 1 : 0,
  pathB: path && PATHS[path].side === "b" ? 1 : 0,
  brood: augCount(stacks, "wing"),
  // In thirds: each hit that eats a third of the shield casts off a pair.
  shield: s.maxShield > 0 ? Math.ceil((3 * s.shield) / s.maxShield) : 0,
  muster: muster ? 1 : 0,
  drones: drones ? 1 : 0,
});

const BUFFS: ReadonlySet<string> = new Set([
  "boost",
  "overcharge",
  "cloak",
  "force",
  "shield",
  "muster",
  "drones",
]);

/** A ship newly taken over already wears its gear; only changes are played. */
export const growGear = (
  s: LightCycle,
  grown: Grown | null | undefined,
  steps: number,
): Gear => {
  const goal = wanted(s, grown ?? {});
  const now = s.gear;
  if (!now) return goal;
  return Object.fromEntries(
    GEAR_CHANNELS.map((c) => {
      const step = steps / (BUFFS.has(c) ? BUFF_GENS : STACK_GENS);
      const gap = goal[c] - now[c];
      return [c, now[c] + Math.max(-step, Math.min(step, gap))];
    }),
  ) as Gear;
};
