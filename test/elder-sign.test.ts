import { expect, test } from "bun:test";
import { elderSignDistance } from "~/render/elder-sign";
import { createOverlay } from "~/render/overlay";
import {
  BURST_SIGN,
  initArcadeWorld,
  initWorld,
  type LightCycle,
  STAGE_ONE,
  TEAM_BASES,
  update,
  type World,
} from "~/world";
import { tick } from "~/world/tick";
import { DEFAULT_CONFIG, HOME_RADIUS, WARD_REACH } from "~/world/tuning";

test("the sign is ink at its flame and its points, and open between them", () => {
  expect(elderSignDistance(0, 0)).toBeLessThan(0);
  expect(elderSignDistance(0.93, -0.2)).toBeLessThan(0.01); // right point
  expect(elderSignDistance(-0.77, -0.51)).toBeLessThan(0.01); // upper left point
  expect(elderSignDistance(0, 0.25)).toBeGreaterThan(0.02); // under the eye
  expect(elderSignDistance(0, 0.9)).toBeGreaterThan(0.1); // between two points
});

test("a base's ward mends its own ships and pushes intruders out", () => {
  const base = initWorld(7);
  const home = TEAM_BASES[0];
  const x = home.x + (HOME_RADIUS + WARD_REACH) / 2;
  const stand = (colorName: string): LightCycle => {
    const ship = { ...base.ships.items[0], x, y: home.y, vx: 0, vy: 0 };
    const w: World = {
      ...base,
      asteroids: { items: [], nextId: 1 },
      ships: {
        items: [{ ...ship, colorName, shield: 0, maxShield: 100 }],
        nextId: 99,
      },
    };
    return tick(w, 1, 100).ships.items[0];
  };
  const own = stand(home.name);
  const intruder = stand(TEAM_BASES[1].name);
  expect(own.shield).toBeGreaterThan(intruder.shield);
  expect(intruder.vx).toBeGreaterThan(own.vx);
});

test("Break casts one elder sign from the ship", () => {
  const w = initArcadeWorld(1, {
    ...DEFAULT_CONFIG,
    format: "scroll",
    run: {
      playerRole: "pilot",
      difficulty: "normal",
      playerTeam: "cyan",
      playerArchetype: "fighter",
      victory: { kind: "none" },
      defeat: { kind: "lives", count: 3 },
      enemyTeams: ["orange"],
      stage: STAGE_ONE,
    },
  });
  const after = update({ kind: "action", actionId: 9 }, w);
  expect(after.bursts.items.filter((b) => b.kind === BURST_SIGN)).toHaveLength(
    1,
  );
  // It lies on the floor, under every hull, also where a stage has no bases.
  const floor = createOverlay().build({
    cellPx: 4,
    now: after.bursts.items[0].start + 100,
    world: after,
    showHp: false,
  }).portalCount;
  expect(floor).toBe(1);
});
