// view: enemy bases on a stage floor. The core is a team base in the enemy's
// colour, on a dark seal, and a cord of light runs to it from each living gun.
// Never the elder sign: that one means safe.

import { clamp01 } from "~/engine/physics";
import { SHAPE } from "~/render/sprites";
import type { LightCycle, World } from "~/world";
import { isWarded } from "~/world/forts";
import { hitRadius } from "~/world/tuning";
import type { Station } from "./field";
import type { PushFn } from "./push";

const coresOf = (world: World): readonly LightCycle[] =>
  world.ships.items.filter((s) => s.guards);

const SEAL_REACH = 3.1; // radius of the seal, in core radii

/** What lies on the floor under each base: its seal, then its cords. */
export const drawFortFloors = (
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
): void => {
  for (const core of coresOf(world)) {
    const cx = (core.x + 0.5) * cellPx;
    const cy = (core.y + 0.5) * cellPy;
    const reach = hitRadius(core) * SEAL_REACH;
    const seal: [number, number, number, number] = [1.1, 0.62, 0.5, 0.9];
    push(cx, cy, reach * cellPx, reach * cellPy, 0, SHAPE.sigil, seal, 0.5);
    for (const gun of world.ships.items) {
      if (!core.guards?.includes(gun.id)) continue;
      const dx = (gun.x + 0.5) * cellPx - cx;
      const dy = (gun.y + 0.5) * cellPy - cy;
      const beat = 0.55 + 0.3 * Math.sin(now * 0.005 + gun.id * 2.1);
      const [r, g, b] = core.color;
      push(
        cx + dx / 2,
        cy + dy / 2,
        2.6 * cellPx,
        Math.hypot(dx, dy) / 2,
        Math.atan2(dx, dy),
        SHAPE.beam,
        [r, g, b, beat],
      );
    }
  }
};

/** The cores that stand on the floor now. One opens as its ward falls, and closes
 * up again as it is hurt. */
export const fortsOf = (world: World, now: number): readonly Station[] =>
  coresOf(world).flatMap((core) => {
    if (!core.fort) return [];
    const damage = 1 - clamp01(core.hp / core.maxHp);
    // A hand that turned right round would not read as one.
    const spin =
      core.fort === "hand"
        ? 0.12 * Math.sin(now * 0.0007)
        : now * -0.0003 + core.id;
    return [
      {
        body: core.fort,
        x: core.x,
        y: core.y,
        r: hitRadius(core),
        spin,
        rgb: core.color,
        damage,
        wake: isWarded(core) ? 0 : 1 + damage,
      },
    ];
  });
