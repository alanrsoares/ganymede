import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type MatchConfig,
  SCROLL_RATE,
  STAGE_ONE,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
  XP_ORB_KIND,
} from "~/world";
import { tick } from "~/world/tick";
import {
  BOSS_CLEAR_BONUS,
  CHAIN_WINDOW_GENS,
  chainMultiplier,
  DEFAULT_CONFIG,
  SCORE_KILL,
} from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const scrollConfig = (stage: StageScript): MatchConfig => ({
  ...DEFAULT_CONFIG,
  format: "scroll",
  reinforceGens: 0,
  run: {
    playerRole: "pilot",
    difficulty: "normal",
    playerTeam: "cyan",
    playerArchetype: "fighter",
    victory: { kind: "none" },
    defeat: { kind: "lives", count: 3 },
    enemyTeams: ["orange"],
    stage,
  },
});

const makeWorld = (stage: StageScript): World => {
  const w = initArcadeWorld(7 as Seed, scrollConfig(stage));
  syncField(w);
  return w;
};

const killAllEnemies = (w: World): World => {
  const enemies = w.ships.items.filter((s) => s.id !== w.controlledShipId);
  const bullets = enemies.map((e, i) => ({
    id: w.bullets.nextId + i,
    x: e.x,
    y: e.y,
    vx: 0,
    vy: -1,
    team: "cyan",
    rgb: [0, 1, 1] as [number, number, number],
    angle: Math.PI,
    damage: 100,
    life: 20,
    owner: w.controlledShipId ?? 0,
    bounces: 0,
    kind: 0,
  }));
  return tick(
    {
      ...w,
      ships: {
        ...w.ships,
        items: w.ships.items.map((s) =>
          s.id === w.controlledShipId ? s : { ...s, hp: 1, shield: 0 },
        ),
      },
      bullets: {
        items: [...w.bullets.items, ...bullets],
        nextId: w.bullets.nextId + bullets.length,
      },
    },
    1,
    999,
  );
};

// --- Chain scoring ----------------------------------------------------------

test("rapid kills build chain multiplier, award bonus score, and decay after grace window", () => {
  const script: StageScript = {
    name: "chain",
    entries: [
      {
        at: 2,
        x: 240,
        shape: "line",
        count: 4,
        hull: "scout",
        level: 1,
        path: "straight",
      },
    ],
  };
  let w = makeWorld(script);
  for (let i = 0; i < 20 && w.stageCursor === 0; i++) {
    w = tick(w, 1, 16 * (i + 1));
  }
  const afterKill = killAllEnemies(w);
  expect(afterKill.run?.chain).toBe(4);
  expect(afterKill.run?.maxChain).toBe(4);
  expect(chainMultiplier(4)).toBe(2);
  // 4 kills at ×2 multiplier = 8 * SCORE_KILL total.
  expect(afterKill.score.cyan).toBe(4 * SCORE_KILL * chainMultiplier(4));

  // Let the chain timer expire without further kills.
  let decayed = afterKill;
  for (let i = 0; i < CHAIN_WINDOW_GENS + 2; i++) {
    decayed = tick(decayed, 1, 16 * (i + 1));
  }
  expect(decayed.run?.chain).toBe(0);
  expect(decayed.run?.maxChain).toBe(4);
});

// --- Multi-phase Stage Boss -------------------------------------------------

const bossStage: StageScript = {
  name: "boss-test",
  length: 20,
  entries: [],
  boss: {
    name: "TEST-BOSS",
    hull: "heavy",
    level: 5,
    hp: 30,
    shield: 10,
    holdY: 56,
    phases: [
      { emitter: "spread", hpFraction: 1.0 },
      { emitter: "sweep", hpFraction: 0.6 },
      { emitter: "ring", hpFraction: 0.3 },
    ],
  },
};

const flyToBoss = (): World => {
  let w = makeWorld(bossStage);
  for (let i = 0; i < Math.ceil(20 / SCROLL_RATE) + 10 && !w.boss; i++) {
    w = tick(w, 1, 16 * (i + 1));
  }
  return w;
};

test("reaching stage length with a boss spawns it and halts scroll", () => {
  const w = flyToBoss();
  expect(w.boss).toBeDefined();
  expect(w.boss?.name).toBe("TEST-BOSS");
  expect(w.boss?.phase).toBe(0);
  const frozenY = w.scrollY;
  const next = tick(w, 5, 100);
  expect(next.scrollY).toBe(frozenY);
});

test("boss phase transition swaps emitter and cancels live boss bullets into XP orbs", () => {
  let w = flyToBoss();
  const bossId = w.boss?.shipId ?? -1;
  // Seed 4 live boss bullets and drop boss HP below 60% (phase 1 → "sweep").
  const bossBullets = Array.from({ length: 4 }, (_, i) => ({
    id: i + 1,
    x: 200 + i * 20,
    y: w.scrollY + 80,
    vx: 0,
    vy: 1,
    team: "orange",
    rgb: [1, 0.5, 0] as [number, number, number],
    angle: 0,
    damage: 1,
    life: 100,
    owner: bossId,
    bounces: 0,
    kind: 0,
  }));
  w = {
    ...w,
    bullets: { items: bossBullets, nextId: bossBullets.length + 1 },
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) =>
        s.id === bossId ? { ...s, hp: 20, shield: 0 } : s,
      ),
    },
  };
  const next = tick(w, 1, 100);
  expect(next.boss?.phase).toBe(1);
  const bossShip = next.ships.items.find((s) => s.id === bossId);
  expect(bossShip?.emitter).toBe("sweep");
  expect(next.bullets.items.some((b) => b.owner === bossId)).toBe(false);
  expect(
    next.pickups.items.filter((p) => p.kind === XP_ORB_KIND).length,
  ).toBeGreaterThanOrEqual(4);
});

test("destroying the boss clears the stage and awards BOSS_CLEAR_BONUS", () => {
  const w = flyToBoss();
  const scoreBefore = w.score.cyan ?? 0;
  const cleared = killAllEnemies(w);
  expect(cleared.boss).toBeNull();
  expect(cleared.run?.over).toBe(true);
  expect(cleared.winner).toBe("cyan");
  expect((cleared.score.cyan ?? 0) - scoreBefore).toBeGreaterThanOrEqual(
    BOSS_CLEAR_BONUS,
  );
});

test("STAGE_ONE defines a multi-phase boss with descending hpFractions", () => {
  const boss = STAGE_ONE.boss;
  expect(boss).toBeDefined();
  expect(boss?.phases.length).toBeGreaterThanOrEqual(3);
  if (!boss) return;
  for (let i = 1; i < boss.phases.length; i++) {
    expect(boss.phases[i].hpFraction).toBeLessThan(
      boss.phases[i - 1].hpFraction,
    );
  }
});
