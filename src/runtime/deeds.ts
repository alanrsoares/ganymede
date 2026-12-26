// What makes a sound but leaves no burst behind, read by comparing the world of
// the last frame with this one. The sim stays silent about it.
import type { LightCycle, World } from "~/world";
import { within } from "~/world/math";
import {
  ABILITY_FUEL,
  BOSS_BURST_GENS,
  NOVA_FUEL_COST,
  PICKUP_RADIUS,
  shipRadius,
} from "~/world/tuning";
import { CORE_KIND, XP_ORB_KIND } from "~/world/types";
import { gunGrew } from "./rewards";

/** Each has a clip of its name in `sfx/`. */
export type Deed =
  | "missile"
  | "mine"
  | "boost"
  | "shield"
  | "cloak"
  | "field"
  | "nova"
  | "prize"
  | "boss-breaks"
  | "boss-bursts";

/** The engine burns, and a graze pays, while an ability takes its cost. */
const FUEL_SLACK = 25;

const breakOf = (world: World): number => world.run?.breakCharge ?? 0;

/** The abilities that show on the ship. A power-up that starts one is heard as
 * the same thing, since it is. */
const abilityDeeds = (
  [prev, was]: readonly [World, LightCycle],
  [next, is]: readonly [World, LightCycle],
): Partial<Record<Deed, boolean>> => {
  const shown = {
    missile: next.missiles.items.some(
      (m) => m.id >= prev.missiles.nextId && m.owner === is.id,
    ),
    boost: is.boostTime > was.boostTime,
    // A Break covers the pilot too, and has a sound of its own.
    cloak: is.invulnTime > was.invulnTime && breakOf(next) >= breakOf(prev),
    field: is.forceFieldTime > was.forceFieldTime,
  };
  // The other two show only in the tank: a full shield takes the fuel all the
  // same, and so does a Nova that meets nothing.
  let spent = was.fuel - is.fuel;
  for (const id of ["missile", "boost", "cloak", "field"] as const)
    if (shown[id]) spent -= ABILITY_FUEL[id];
  const paid = (cost: number) => Math.abs(spent - cost) < FUEL_SLACK;
  return {
    ...shown,
    mine: is.mines < was.mines,
    shield: paid(ABILITY_FUEL.shield),
    nova: paid(NOVA_FUEL_COST),
  };
};

// A bubble is pulled in and taken between two frames (see rewards.ts).
const TAKE_SLACK = 12;

const tookPrize = (prev: World, next: World, pilot: LightCycle): boolean => {
  const left = new Set(next.pickups.items.map((p) => p.id));
  const reach = shipRadius(pilot.level) + PICKUP_RADIUS + TAKE_SLACK;
  return prev.pickups.items.some(
    (p) =>
      p.kind !== XP_ORB_KIND &&
      !(p.kind === CORE_KIND && gunGrew(prev, next)) &&
      !left.has(p.id) &&
      within(p.x, p.y, pilot.x, pilot.y, reach),
  );
};

/** Gens since the killing blow, -1 while the boss stands. */
const dyingOf = (world: World): number => world.boss?.dying ?? -1;

const bossDeeds = (
  prev: World,
  next: World,
): Partial<Record<Deed, boolean>> => {
  const [was, is] = [dyingOf(prev), dyingOf(next)];
  return {
    "boss-breaks": prev.boss != null && was < 0 && is >= 0,
    "boss-bursts": was >= 0 && was < BOSS_BURST_GENS && is >= BOSS_BURST_GENS,
  };
};

const pilotOf = (world: World): LightCycle | undefined =>
  world.ships.items.find((s) => s.id === world.controlledShipId);

export const readDeeds = (prev: World, next: World): Deed[] => {
  // A new run, or the next stage of this one, rewinds the clock.
  if (prev === next || next.age < prev.age) return [];
  const [was, is] = [pilotOf(prev), pilotOf(next)];
  const done = {
    ...(was && is?.id === was.id
      ? {
          ...abilityDeeds([prev, was], [next, is]),
          prize: tookPrize(prev, next, is),
        }
      : {}),
    ...bossDeeds(prev, next),
  };
  return (Object.keys(done) as Deed[]).filter((deed) => done[deed]);
};
