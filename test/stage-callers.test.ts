// Callers: silent while they sing, replaced by what they called, and stopped by
// their death.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { readCues } from "~/runtime/rewards";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  BURST_RITE,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  ENEMY_CALLER,
  initArcadeWorld,
  type LightCycle,
  SCROLL_RATE,
  SHIELD_KIND,
  SHOGGOTH,
  STAGES,
  type StageScript,
  setGridBounds,
  type World,
  wave,
} from "~/world";
import { CALLED_HOLD_GENS, RITE_ENTRY_GENS, RITE_GENS } from "~/world/calls";
import { tick } from "~/world/tick";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const SCRIPT: StageScript = {
  name: "test",
  entries: [wave(0, 240, ENEMY_CALLER, { calls: SHOGGOTH, drop: SHIELD_KIND })],
};

/** The pilot stands aside and holds fire. */
const start = (): World => {
  const config = buildRunConfig("fighter", "normal", "stage", SCRIPT);
  const w = initArcadeWorld(7 as Seed, config);
  return {
    ...w,
    controlModel: "direct",
    asteroids: { items: [], nextId: 1 },
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) => ({ ...s, x: 30, invulnTime: 1e6 })),
    },
  };
};
const fly = (w: World, gens: number): World => {
  let next = w;
  for (let i = 0; i < gens; i++) next = tick(next, 1, i * 16);
  return next;
};
const foeOf = (w: World) =>
  w.ships.items.find((s) => s.id !== w.controlledShipId) as LightCycle;

test("a caller sings without a shot, and what it called takes its place", () => {
  const sung = fly(start(), RITE_GENS - 5);
  const caller = foeOf(sung);
  expect(caller.calls).toBe(SHOGGOTH);
  expect(sung.bullets.items.some((b) => b.owner === caller.id)).toBe(false);
  const answered = fly(sung, 10);
  const it = foeOf(answered);
  expect(it).toMatchObject({
    id: caller.id,
    called: "Shoggoth",
    maxHp: SHOGGOTH.hp,
    bodyRadius: SHOGGOTH.radius,
  });
  expect(it.calls).toBeUndefined();
  expect(answered.bursts.items.some((b) => b.kind === BURST_RITE)).toBe(true);
  expect(readCues(sung, answered, 0)).toContainEqual({
    kind: "called",
    name: "Shoggoth",
  });
  // It fights, and it still owes the drop.
  expect(answered.stageDrops[0].ids).toEqual([it.id]);
  const fought = fly(answered, 200);
  expect(fought.bullets.items.some((b) => b.owner === it.id)).toBe(true);
});

test("a dead caller calls nothing, and pays", () => {
  const sung = fly(start(), 300);
  const caller = foeOf(sung);
  const items = sung.ships.items.map((s) =>
    s.id === caller.id ? { ...s, hp: 0.01, shield: 0 } : s,
  );
  const shot = {
    id: 1,
    x: caller.x,
    y: caller.y,
    vx: 0,
    vy: 0.1,
    team: sung.config.run?.playerTeam ?? "",
    rgb: [1, 1, 1] as const,
    angle: 0,
    damage: 5,
    life: 50,
    owner: sung.controlledShipId ?? 0,
    bounces: 0,
    kind: 0,
  };
  const dead = tick(
    {
      ...sung,
      ships: { ...sung.ships, items },
      bullets: { items: [shot], nextId: 2 },
    },
    1,
    0,
  );
  expect(foeOf(dead)).toBeUndefined();
  expect(dead.bursts.items.some((b) => b.kind === BURST_RITE)).toBe(true);
  expect(dead.pickups.items.some((p) => p.kind === SHIELD_KIND)).toBe(true);
  expect(foeOf(fly(dead, RITE_GENS))).toBeUndefined();
});

test("every rite, and the visit it brings, ends before the scroll stops", () => {
  const gens = RITE_GENS + RITE_ENTRY_GENS + CALLED_HOLD_GENS;
  for (const stage of STAGES)
    for (const e of stage.entries.filter((e) => e.calls)) {
      const stops = [
        ...(stage.flips ?? []).map((f) => f.at),
        stage.length ?? Infinity,
      ].filter((at) => at > e.at);
      expect(Math.min(...stops) - e.at, stage.name).toBeGreaterThan(
        gens * SCROLL_RATE,
      );
    }
});
