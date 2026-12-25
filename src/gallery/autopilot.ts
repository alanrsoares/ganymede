// A pilot who flies a stage alone, for the tools that look at one.

import { update, type World } from "~/world";

/** The pilot cannot die, and a boss stays at `share` of its hit points. */
export const spare = (world: World, share = 1): World => ({
  ...world,
  run: world.run && { ...world.run, lives: 9 },
  ships: {
    ...world.ships,
    items: world.ships.items.map((s) => {
      if (s.id === world.controlledShipId)
        return { ...s, hp: s.maxHp, shield: s.maxShield };
      if (s.id !== world.boss?.shipId) return s;
      const hp = world.boss.maxHp * share;
      return { ...s, hp, shield: share < 1 ? 0 : s.shield };
    }),
  },
});

/** One tick of a pilot who weaves and holds fire. */
export const weave = (world: World, now = world.age * 16): World => {
  let w = update(
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: false,
      space: true,
      sx: Math.sin(world.age / 40) * 0.8,
    },
    world,
  );
  if (w.run?.offer) w = update({ kind: "pickAugment", id: w.run.offer[0] }, w);
  return update({ kind: "tick", steps: 1, now }, w);
};
