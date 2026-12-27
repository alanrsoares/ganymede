// The scene behind the title has nobody to restart it, so it must never end.

import { afterEach, expect, test } from "bun:test";
import { flyTitle, isTitle, titleWorld } from "~/runtime/title";
import {
  ARCHETYPES,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  pathsOf,
  STAGE_FOUR,
  setGridBounds,
} from "~/world";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const LOST = ARCHETYPES.flatMap((hull) =>
  pathsOf(hull).map((path) => ({
    hull,
    grown: {
      playerLevel: 5,
      weapon: 5,
      path,
      augments: { overdrive: 2, wing: 2, nova: 1, aegis: 1 },
    },
    stage: STAGE_FOUR,
    won: false,
    memo: null,
  })),
);

test.each([null, ...LOST])(
  "the title's boss and its pilot fight on %#",
  (lost) => {
    let world = titleWorld(7, lost);
    const boss = world.boss?.shipId;
    expect(boss).toBeDefined();
    for (let i = 0; i < 4000; i++) world = flyTitle(world);
    expect(world.boss?.shipId).toBe(boss);
    expect(world.boss?.phase).toBe(0);
    expect(world.run).toMatchObject({ over: false, lives: 9 });
    expect(world.controlledShipId).not.toBeNull();
    expect(world.ships.items.length).toBeLessThan(20);
    expect(isTitle(world)).toBe(true);
    const pilot = world.ships.items.find(
      (s) => s.id === world.controlledShipId,
    );
    expect(pilot?.archetype).toBe(lost?.hull ?? "fighter");
    if (lost) expect(pilot?.gear).toMatchObject({ weapon: 5, rank: 5 });
  },
);
