// A picture on the last steps of the court: one night-gaunt flies the other way,
// past the pilot and out. It is only drawn, so no shot and no bot can meet it.

import { clamp01 } from "~/engine/physics";
import { ARENA, type World } from "~/world";
import { rollShip } from "~/world/factory";
import { stageTravelled } from "~/world/stage";

/** Cells of the stage at which it comes in and is gone, as the first eye opens. */
export const FLEES = [1985, 2035] as const;
/** Cells over each edge at which nothing of it shows. */
const EDGE = 26;
/** Where it flies, as a share of the width that the screen shows. */
const LANE = 0.17;

/** How far down the window it is, 0..1, or null when it is not there. */
const passed = (world: World): number | null => {
  const { landing, scenery } = world.config.run?.stage ?? {};
  if (scenery !== "court" || !landing || world.boss || world.run?.over)
    return null;
  if ((world.landed ?? 0) < landing.gens) return null;
  const t = (stageTravelled(world) - FLEES[0]) / (FLEES[1] - FLEES[0]);
  return t > 0 && t < 1 ? clamp01(t) : null;
};

/** The world as it is drawn, with the one that flees while it does. */
export const withFleeing = (world: World, pan: number): World => {
  const t = passed(world);
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  if (t === null || !pilot) return world;
  const x = ARENA.x0 + (ARENA.w - ARENA.seen) * pan + ARENA.seen * LANE;
  const y = world.scrollY - EDGE + (ARENA.h + 2 * EDGE) * t;
  const [ship] = rollShip(0, -1, x, y, 5, pilot.colorName, "heavy");
  // It swerves off the wall once, and never toward the pilot.
  const swerve = Math.sin(t * Math.PI * 2);
  const gaunt = {
    ...ship,
    x: x + swerve * 5,
    skin: "nightgaunt" as const,
    color: pilot.color,
    angle: -0.18 * Math.cos(t * Math.PI * 2),
    shield: 0,
    maxShield: 0,
    // The seal behind it is then that of the one that a sigil calls.
    stagePath: { kind: "hunt" as const, age: 0, anchorX: x },
  };
  return {
    ...world,
    ships: { ...world.ships, items: [...world.ships.items, gaunt] },
  };
};
