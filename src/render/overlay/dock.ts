// view: the cords that feed a docked ship (world/dock.ts). They grow out of the
// dock as it closes, light runs in along them, and they go dark once it is full.

import { SHAPE, SIGN } from "~/render/sprites";
import type { World } from "~/world";
import { type Feed, feedsOf, givesOf } from "~/world/dock";
import { deltaX, deltaY } from "~/world/math";
import { shipRadius } from "~/world/tuning";
import type { DockId } from "~/world/types";
import { PHASE_COLOR, stationsOf } from "./field";
import type { PushFn } from "./push";

/** Where the cords leave each body, as hull/stations.ts builds it: lamps at equal
 * angles, `r` from the middle. The star is in the way of all but the nearest. */
const SOCKETS: Record<DockId, { n: number; r: number; cords: number }> = {
  home: { n: 4, r: 1.68, cords: 4 },
  center: { n: 3, r: 0.71, cords: 1 },
  heal0: { n: 3, r: 1.0, cords: 3 },
  heal1: { n: 3, r: 1.0, cords: 3 },
};
const HALF_WIDTH = 3; // cells, with the room that a slack cord needs

type Cord = Exclude<Feed, "base">;
const isCord = (feed: Feed): feed is Cord => feed !== "base";

export const drawDock = (
  push: PushFn,
  cell: number,
  now: number,
  world: World,
): void => {
  const ship = world.ships.items.find((s) => s.id === world.controlledShipId);
  if (!ship?.dock) return;
  const { at, hold } = ship.dock;
  const body = { home: "home", center: "center", heal0: "heal", heal1: "heal" }[
    at
  ];
  // Of two alike, the one that holds the ship is the nearer.
  const far = (s: { x: number; y: number }) =>
    Math.hypot(deltaX(ship.x, s.x), deltaY(ship.y, s.y));
  const [dock] = stationsOf(world, now)
    .filter((s) => s.body === body)
    .toSorted((a, b) => far(a) - far(b));
  if (!dock) return;
  const gives = givesOf(world, at).filter(isCord);
  const flows = feedsOf(world, ship);
  const { n, r, cords } = SOCKETS[at];
  Array.from({ length: n }, (_, i) => {
    const a = (i * Math.PI * 2) / n - dock.spin;
    return {
      x: dock.x + Math.sin(a) * dock.r * r,
      y: dock.y + Math.cos(a) * dock.r * r,
      feed: gives[i % gives.length],
    };
  })
    .toSorted((a, b) => far(a) - far(b))
    .slice(0, cords)
    .forEach(({ x, y, feed }) => {
      const [dx, dy] = [deltaX(x, ship.x), deltaY(y, ship.y)];
      const d = Math.hypot(dx, dy) || 1;
      // It ends on the skin of the hull, not in the middle of it.
      const k = Math.max(0, 1 - (shipRadius(ship.level) * 0.7) / d);
      const [r, g, b] = flows.includes(feed) ? PHASE_COLOR[feed] : [0, 0, 0];
      push(
        (x + 0.5 + (dx * k) / 2) * cell,
        (y + 0.5 + (dy * k) / 2) * cell,
        HALF_WIDTH * cell,
        ((d * k) / 2) * cell,
        Math.atan2(dx, dy),
        SHAPE.sign,
        [r, g, b, 1],
        SIGN.cord + Math.min(0.999, hold),
      );
    });
};
