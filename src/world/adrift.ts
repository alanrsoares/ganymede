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
  { flip }: Pick<World, "flip">,
  { id }: Pick<LightCycle, "id">,
): boolean =>
  flip?.phase === "fight" && flip.goesDark === true && flip.ids.includes(id);

/** Its lights go out in one ring, in place of the blast of a kill. */
export const lastLight = (s: LightCycle) =>
  ({
    x: Math.floor(s.x),
    y: Math.floor(s.y),
    kind: BURST_SHIELD,
    rgb: s.color,
  }) satisfies Partial<Burst>;

const darkened = (s: LightCycle): LightCycle => ({
  ...s,
  dark: 0,
  // To finish it, the pilot has to break the whole hull once more.
  hp: s.maxHp,
  shield: 0,
  fuel: 0,
  fireCooldown: 0,
  hitFlash: 0,
  boostTime: 0,
  overchargeTime: 0,
  invulnTime: 0,
  forceFieldTime: 0,
  beamActive: false,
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
