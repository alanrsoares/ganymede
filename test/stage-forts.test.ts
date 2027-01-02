// Enemy bases: warded until the guns fall, fixed to the floor, and always gone
// before the scroll next stops.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readObjective } from "~/ui/hudState";
import {
  BURST_SIGN,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type LightCycle,
  OVERCHARGE_KIND,
  STAGES,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { base } from "~/world/enemies";
import { hurtShip } from "~/world/factory";
import { isWarded } from "~/world/forts";
import { cycleLock } from "~/world/lock";
import { tick } from "~/world/tick";
import { FORT_CLEAR_BONUS } from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const SCRIPT: StageScript = {
  name: "test",
  entries: [
    base(
      0,
      240,
      {
        name: "Fort",
        body: "picket",
        hp: 12,
        radius: 13,
        guns: [
          { dx: -60, dy: 14, hull: "fighter", level: 2, emitter: "spread" },
          { dx: 60, dy: 14, hull: "fighter", level: 2, emitter: "spread" },
        ],
      },
      "burst",
      OVERCHARGE_KIND,
    ),
  ],
};

/** Fly until the base is on screen. The pilot cannot be hurt. */
const arrive = (): World => {
  let w = initArcadeWorld(
    7 as Seed,
    buildRunConfig("fighter", "normal", "stage", SCRIPT),
  );
  syncField(w);
  w = {
    ...w,
    asteroids: { items: [], nextId: 1 },
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) => ({ ...s, invulnTime: 1e6 })),
    },
  };
  for (let i = 0; i < 300; i++) w = tick(w, 1, i * 16);
  return w;
};
const coreOf = (w: World) => w.ships.items.find((s) => s.guards) as LightCycle;
const without = (w: World, dead: (s: LightCycle) => boolean): World => ({
  ...w,
  ships: { ...w.ships, items: w.ships.items.filter((s) => !dead(s)) },
});

test("a base stands still on the floor and its ward takes every hit", () => {
  const w = arrive();
  const core = coreOf(w);
  expect(core.guards).toHaveLength(2);
  const later = coreOf(tick(w, 1, 5000));
  expect([later.x, later.y]).toEqual([core.x, core.y]);
  const struck = { ...core };
  hurtShip(struck, 99);
  expect(struck.hp).toBe(core.hp);
  expect(struck.hitFlash).toBeGreaterThan(0);
  // A lock on it would waste the pilot's fire.
  const { x, y } = core;
  const near: World = {
    ...w,
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) =>
        s.id === w.controlledShipId ? { ...s, x, y: y + 60 } : s,
      ),
    },
  };
  for (let i = 0, at = near; i < 4; i++) {
    const lockedTargetId = cycleLock(at, 1);
    expect(lockedTargetId).not.toBeNull();
    expect(lockedTargetId).not.toBe(core.id);
    at = { ...at, lockedTargetId };
  }
  expect(readObjective(w)?.note).toBe("Fort: break the guns");
});

test("the core opens when the last gun falls, and pays when it dies", () => {
  const w = arrive();
  const [first, second] = coreOf(w).guards as number[];
  const one = tick(
    without(w, (s) => s.id === first),
    1,
    5000,
  );
  expect(coreOf(one).guards).toEqual([second]);
  const open = tick(
    without(one, (s) => s.id === second),
    1,
    5016,
  );
  expect(isWarded(coreOf(open))).toBe(false);
  expect(readObjective(open)?.note).toBe("Fort: the core lies open");

  const team = open.config.run?.playerTeam ?? "";
  const won = tick(
    without(open, (s) => s.guards !== undefined),
    1,
    5032,
  );
  expect(won.run?.forts).toBe(1);
  expect((won.score[team] ?? 0) - (open.score[team] ?? 0)).toBe(
    FORT_CLEAR_BONUS,
  );
  expect(won.pickups.items.some((p) => p.kind === OVERCHARGE_KIND)).toBe(true);
  expect(won.bursts.items.some((b) => b.kind === BURST_SIGN)).toBe(true);
  expect(won.bullets.items.some((b) => b.team !== team)).toBe(false);
});

test("a base the pilot flies past pays nothing", () => {
  let w = arrive();
  for (let i = 0; i < 900; i++) w = tick(w, 1, 5000 + i * 16);
  expect(coreOf(w)).toBeUndefined();
  expect(w.run?.forts ?? 0).toBe(0);
  expect(w.stageDrops).toHaveLength(0);
});

test("no authored base is on screen when the scroll stops", () => {
  const PASS = DEFAULT_GRID_H + 120; // the window, then the wake it is culled in
  for (const stage of STAGES)
    for (const e of stage.entries) {
      if (!e.fort) continue;
      const stops = [
        ...(stage.flips ?? []).map((f) => f.at),
        stage.landing?.at ?? Infinity,
        stage.length ?? Infinity,
      ].filter((at) => at > e.at);
      expect(Math.min(...stops) - e.at, e.fort.name).toBeGreaterThan(PASS);
      const depths = [0, ...e.fort.guns.map((g) => g.dy)];
      expect(Math.max(...depths) - Math.min(...depths)).toBeLessThan(81);
    }
});
