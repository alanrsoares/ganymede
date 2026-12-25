import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import {
  type Bullet,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type MatchConfig,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { tick } from "~/world/tick";
import {
  BULLET_RADIUS,
  CHAIN_STEP_KILLS,
  DEFAULT_CONFIG,
  GRAZE_CHAIN_GENS,
  GRAZE_FUEL,
  hitRadius,
  SCORE_GRAZE,
  waveClearScore,
} from "~/world/tuning";
import { patchRun, patchWaves, runOf } from "./arcade-helpers";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const waveConfig: MatchConfig = {
  ...DEFAULT_CONFIG,
  format: "arcade",
  run: {
    playerRole: "pilot",
    difficulty: "normal",
    playerTeam: "cyan",
    playerArchetype: "fighter",
    victory: { kind: "none" },
    defeat: { kind: "lives", count: 3 },
    enemyTeams: ["orange"],
    waves: {
      spawn: () => ({ count: 1, maxLevel: 1 }),
      intermissionMinGens: 0,
    },
  },
};

/** The pilot alone in open space, away from every base and pad. */
const lonePilot = (): World => {
  const w = initArcadeWorld(7 as Seed, waveConfig);
  syncField(w);
  const pilot = w.ships.items.find((s) => s.id === w.controlledShipId);
  if (!pilot) throw new Error("the run has no pilot");
  return {
    ...patchWaves(w, { waveRemaining: 1, pending: 1 }),
    asteroids: { items: [], nextId: 1 },
    pickups: { items: [], nextId: 1 },
    ships: {
      nextId: w.ships.nextId,
      items: [
        { ...pilot, x: 60, y: 60, vx: 0, vy: 0, invulnTime: 0, fuel: 100 },
      ],
    },
  };
};

/** An orange bolt `gap` cells clear of the hull, just past it, flying up. */
const withBolt = (w: World, gap: number, vy = -2): World => {
  const pilot = w.ships.items[0];
  const bolt: Bullet = {
    id: 1,
    x: pilot.x + BULLET_RADIUS + hitRadius(pilot) + gap,
    y: pilot.y + 3 * vy,
    vx: 0,
    vy,
    team: "orange",
    rgb: [1, 0.5, 0],
    angle: 0,
    damage: 1,
    life: 60,
    owner: 900,
    bounces: 0,
    kind: 0,
  };
  return { ...w, bullets: { items: [bolt], nextId: 2 } };
};

test("a near miss pays score and fuel, once", () => {
  const w = withBolt(lonePilot(), 3);
  const once = tick(w, 1, 0);
  expect(runOf(once).grazes).toBe(1);
  expect(once.score.cyan - (w.score.cyan ?? 0)).toBe(SCORE_GRAZE);
  expect(once.ships.items[0].fuel).toBeGreaterThan(100 + GRAZE_FUEL - 5);
  expect(runOf(tick(once, 1, 20)).grazes).toBe(1);
});

test("a wide miss, a friendly bolt and a cloaked pilot pay nothing", () => {
  const w = lonePilot();
  const friendly = withBolt(w, 3);
  const cloaked = withBolt(w, 3);
  const cases: World[] = [
    withBolt(w, 30),
    {
      ...friendly,
      bullets: {
        nextId: 2,
        items: friendly.bullets.items.map((b) => ({ ...b, team: "cyan" })),
      },
    },
    {
      ...cloaked,
      ships: {
        ...cloaked.ships,
        items: cloaked.ships.items.map((s) => ({ ...s, invulnTime: 50 })),
      },
    },
  ];
  for (const c of cases) expect(runOf(tick(c, 1, 0)).grazes ?? 0).toBe(0);
});

test("a graze keeps a live chain going, and never starts one", () => {
  const w = withBolt(lonePilot(), 3);
  const live = patchRun(w, { chain: CHAIN_STEP_KILLS, chainTimer: 10 });
  const next = tick(live, 1, 0);
  expect(runOf(next).chainTimer).toBe(10 + GRAZE_CHAIN_GENS);
  expect(next.score.cyan - (w.score.cyan ?? 0)).toBe(2 * SCORE_GRAZE);
  expect(runOf(tick(w, 1, 0)).chain ?? 0).toBe(0);
});

test("a chain runs out in a wave run too", () => {
  const w = patchRun(lonePilot(), { chain: 6, chainTimer: 2 });
  expect(runOf(tick(w, 1, 0)).chain).toBe(6);
  expect(runOf(tick(tick(w, 1, 0), 1, 20)).chain).toBe(0);
});

test("a wave cleared without a death pays double", () => {
  const cleared = patchWaves(lonePilot(), { waveRemaining: 1, pending: 0 });
  const next = tick(cleared, 1, 0);
  expect(runOf(next).offer).not.toBeNull();
  expect(next.score.cyan - (cleared.score.cyan ?? 0)).toBe(
    waveClearScore(1, true),
  );
  expect(waveClearScore(3, true)).toBe(2 * waveClearScore(3, false));
});
