// Cosmic structures: what the dead star, the gate and the pulsar do, and where the
// stages put them.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { stageWindow } from "~/render/view";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type LightCycle,
  STAGES,
  type StageScript,
  setGridBounds,
  type World,
} from "~/world";
import { LANDING_HALT_GENS, SCROLL_RATE } from "~/world/scroll";
import {
  beamAngle,
  PULSAR_SPIN,
  STAR_CORE,
  STRUCTURE_REACH,
  standing,
} from "~/world/structures";
import { tick } from "~/world/tick";
import { STAR_PULL } from "~/world/tick/structures";
import { cruiseFor } from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const SCRIPT: StageScript = {
  name: "test",
  entries: [],
  // Its middle is on row 100, inside the first window.
  structures: [{ at: -100 - STRUCTURE_REACH.star, x: 240, kind: "star" }],
};

const pilotOf = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId) as LightCycle;

/** The pilot at rest `(dx, dy)` from the star, with nothing else about. */
const near = (dx: number, dy: number, script = SCRIPT): World => {
  const config = buildRunConfig("fighter", "normal", "stage", script);
  const w = initArcadeWorld(7 as Seed, config);
  const ship = {
    ...pilotOf(w),
    x: 240 + dx,
    y: 100 + dy,
    invulnTime: 0,
    shield: 0,
  };
  return {
    ...w,
    controlModel: "direct",
    asteroids: { items: [], nextId: 1 },
    ships: { ...w.ships, items: [ship] },
  };
};
const shoot = (w: World, x: number, y: number, vx: number, vy: number) => ({
  ...w,
  bullets: {
    items: [
      {
        id: 1,
        x,
        y,
        vx,
        vy,
        team: "orange",
        rgb: [1, 0, 0] as const,
        angle: 0,
        damage: 1,
        life: 500,
        owner: 99,
        bounces: 0,
        kind: 3,
      },
    ],
    nextId: 2,
  },
});

test("the dead star draws a ship in and burns it at the core", () => {
  const before = pilotOf(near(60, 0));
  const after = pilotOf(tick(near(60, 0), 1, 0));
  expect(after.x).toBeLessThan(before.x);
  const far = pilotOf(tick(near(STRUCTURE_REACH.star + 5, 0), 1, 0));
  expect(far.x).toBe(240 + STRUCTURE_REACH.star + 5);
  const burnt = pilotOf(tick(near(STAR_CORE - 5, 0), 1, 0));
  expect(burnt.hp).toBeLessThan(before.hp);
});

test("every hull can leave, whatever its rank", () => {
  for (const hull of ["scout", "fighter", "heavy", "interceptor"] as const)
    expect(cruiseFor(hull, 1), hull).toBeGreaterThan(STAR_PULL);
});

test("a shot bends toward the star at the same speed, and none crosses it", () => {
  const w = near(0, 150);
  const bent = tick(shoot(w, 200, 40, 0, 1.5), 1, 0).bullets.items[0];
  expect(bent.vx).toBeGreaterThan(0);
  expect(Math.hypot(bent.vx, bent.vy)).toBeCloseTo(1.5);
  let fed = shoot(w, 240, 60, 0, 1.5) as World;
  for (let i = 0; i < 40; i++) fed = tick(fed, 1, i * 16);
  expect(fed.bullets.items.some((b) => b.owner === 99)).toBe(false);
});

test("the elder gate mends the pilot and turns enemy shots, once", () => {
  const at = -100 - STRUCTURE_REACH.gate;
  const script: StageScript = {
    name: "test",
    entries: [],
    structures: [{ at, x: 240, kind: "gate" }],
  };
  const w = shoot(near(0, 0, script), 60, 40, 0, 0.1);
  const lit = tick(w, 1, 0);
  const pilot = pilotOf(lit);
  expect(pilot.shield).toBeGreaterThan(0);
  expect(pilot.shield).toBe(pilot.maxShield);
  expect(lit.bullets.items).toEqual([]);
  expect(lit.pickups.items.length).toBe(1);
  expect(lit.run?.gate).toBe(at);
  const again = tick(shoot(lit, 60, 40, 0, 0.1), 1, 16);
  expect(again.bullets.items.length).toBe(1);
  // Beside the horns there is nothing.
  const beside = tick(shoot(near(60, 0, script), 60, 40, 0, 0.1), 1, 0);
  expect(beside.run?.gate).toBeUndefined();
});

test("a pulsar is out when the boss comes", () => {
  const at = -100 - STRUCTURE_REACH.pulsar;
  const hurt = (length?: number) => {
    const script: StageScript = {
      name: "test",
      length,
      entries: [],
      structures: [{ at, x: 240, kind: "pulsar" }],
    };
    const w = near(0, 0, script); // the pilot stands in its heart
    return pilotOf(tick(w, 1, 0)).hp < pilotOf(w).hp;
  };
  expect(hurt()).toBe(true);
  expect(hurt(-near(0, 0, { name: "test", entries: [] }).scrollY)).toBe(false);
});

test("a pulsar's beam burns whoever it sweeps, once a pass", () => {
  const script: StageScript = {
    name: "test",
    entries: [],
    structures: [{ at: -100 - STRUCTURE_REACH.pulsar, x: 240, kind: "pulsar" }],
  };
  const start = near(0, 0, script);
  const [pulsar] = standing(start);
  const a = beamAngle(start, pulsar);
  const on = (turn: number) =>
    near(60 * Math.cos(a + turn), 60 * Math.sin(a + turn), script);
  const hp = pilotOf(start).hp;
  expect(pilotOf(tick(on(0), 1, 0)).hp).toBeLessThan(hp);
  expect(pilotOf(tick(on(Math.PI), 1, 0)).hp).toBeLessThan(hp);
  expect(pilotOf(tick(on(0.5), 1, 0)).hp).toBe(hp);
  let w = on(0);
  for (let i = 0; i < 40; i++) w = tick(w, 1, i * 16);
  // The hull mends a little meanwhile.
  expect(pilotOf(w).hp).toBeGreaterThanOrEqual(pilotOf(tick(on(0), 1, 0)).hp);
  const foe = { ...pilotOf(on(0)), id: 99, colorName: "red" };
  const both = { ...w, ships: { ...w.ships, items: [foe] } };
  expect(tick({ ...both, scrollY: 0 }, 1, 0).ships.items[0].hp).toBeLessThan(
    foe.hp,
  );
});

test("every hull can stay ahead of a beam, close in", () => {
  const sweep = (STRUCTURE_REACH.pulsar / 2) * PULSAR_SPIN * SCROLL_RATE;
  for (const hull of ["scout", "fighter", "heavy", "interceptor"] as const)
    expect(cruiseFor(hull, 1), hull).toBeGreaterThan(sweep);
});

test("no authored structure is on screen when the scroll stops", () => {
  for (const stage of STAGES)
    for (const s of stage.structures ?? []) {
      const stops = [
        ...(stage.flips ?? []).map((f) => f.at),
        stage.landing?.at ?? Infinity,
        stage.length ?? Infinity,
      ].filter((at) => at > s.at);
      const pass = DEFAULT_GRID_H + 2 * STRUCTURE_REACH[s.kind];
      expect(Math.min(...stops) - s.at, stage.name).toBeGreaterThan(pass);
      // It does not follow the pilot past the edge, either.
      const w = near(0, 0, stage);
      expect(standing({ ...w, scrollY: -s.at - pass - 1 })).toEqual([]);
    }
});

test("the tallest phone has lost every structure at a landing", () => {
  const { h } = stageWindow(9, 21);
  for (const { name, landing, structures = [] } of STAGES)
    for (const s of structures) {
      if (!landing || s.at > landing.at) continue;
      const brake = (LANDING_HALT_GENS * SCROLL_RATE) / 2;
      const left = s.at + h + 2 * STRUCTURE_REACH[s.kind];
      expect(landing.at + brake, name).toBeGreaterThan(left);
    }
});
