// The beaten ships of the lost patrol. One that is beaten does not burst: it
// goes dark and drifts. It leaves `World.ships` for `World.adrift`, so nothing
// there can aim at it, wait for it or fly with it. Only the pilot's own gun can
// still finish it, and only while the fight lasts (tick/adrift.ts).

import {
  type Adrift,
  BURST_SHIELD,
  type Burst,
  type LightCycle,
  type World,
} from "./types";

/** Does this ship go dark when it is beaten? */
export const goesDark = (
  { adrift }: Pick<World, "adrift">,
  { id }: Pick<LightCycle, "id">,
): boolean => adrift?.ids.includes(id) ?? false;

/** Its lights go out in one ring, in place of the blast of a kill. */
export const lastLight = (s: LightCycle) =>
  ({
    x: Math.floor(s.x),
    y: Math.floor(s.y),
    kind: BURST_SHIELD,
    rgb: s.color,
  }) satisfies Partial<Burst>;

/** Whole hulls that the pilot has to break to finish a dark ship. A shot that
 * was meant for another ship goes through it, so one hull was lost by accident. */
export const DARK_HULLS = 3;

const darkened = (s: LightCycle): LightCycle => ({
  ...s,
  dark: 0,
  hp: s.maxHp * DARK_HULLS,
  // It is drawn as it stands: no drive, no coil before a shot and no cloak.
  fuel: 0,
  fireCooldown: 0,
  invulnTime: 0,
});

/** The dark ships, with those that were beaten now. */
export const joinedBy = (
  world: World,
  beaten: readonly LightCycle[],
): Adrift | undefined => {
  const { adrift } = world;
  const fresh = beaten.filter((s) => goesDark(world, s)).map(darkened);
  return adrift && fresh.length > 0
    ? { ...adrift, hulls: [...adrift.hulls, ...fresh] }
    : adrift;
};
