import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { readBossHud } from "~/runtime/frame";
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
  BOSS_BURST_GENS,
  BOSS_CLEAR_BONUS,
  BOSS_CLEAR_GENS,
  BOSS_RUPTURE_GENS,
  CHAIN_WINDOW_GENS,
  chainMultiplier,
  DEFAULT_CONFIG,
  hitRadius,
  MOULT_GENS,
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

const bossOf = (w: World) => w.ships.items.find((s) => s.id === w.boss?.shipId);

/** Fly until the boss has settled into the form it is changing into. */
const flyMoult = (w0: World): World => {
  let w = w0;
  for (let i = 0; i <= MOULT_GENS && bossOf(w)?.moult !== undefined; i++) {
    w = tick(w, 1, 2000 + i * 20);
  }
  return w;
};

/** One hit of `damage` on the boss, from the pilot. */
const strike = (w: World, damage: number): World => {
  const boss = bossOf(w);
  if (!boss) return w;
  const shot = {
    id: w.bullets.nextId,
    x: boss.x,
    y: boss.y,
    vx: 0,
    vy: -1,
    team: "cyan",
    rgb: [0, 1, 1] as [number, number, number],
    angle: Math.PI,
    damage,
    life: 20,
    owner: w.controlledShipId ?? 0,
    bounces: 0,
    kind: 0,
  };
  return tick(
    { ...w, bullets: { items: [shot], nextId: shot.id + 1 } },
    1,
    1500,
  );
};

test("no blow, however hard, skips a form of a boss", () => {
  let w = flyToBoss();
  const seen = [bossOf(w)?.form];
  for (let i = 0; i < 2; i++) {
    // The first hit spends the shield; the rest cannot get below the floor.
    w = strike(strike(w, 999), 999);
    expect(bossOf(w)?.moult).toBeDefined();
    w = flyMoult(w);
    seen.push(bossOf(w)?.form);
  }
  expect(seen).toEqual([0, 1, 2]);
  w = strike(strike(w, 999), 999);
  expect(bossOf(w)).toBeUndefined();
  expect(w.boss?.dying).toBeGreaterThan(0);
});

test("a moulting boss takes no harm, fires nothing, then wakes bigger", () => {
  const w = strike(strike(flyToBoss(), 999), 999);
  const hp = bossOf(w)?.hp;
  let mid = w;
  for (let i = 0; i < MOULT_GENS - 5; i++) {
    mid = i % 10 ? tick(mid, 1, 2000 + i * 20) : strike(mid, 50);
    expect(bossOf(mid)?.hp).toBe(hp);
    expect(mid.bullets.items.some((b) => b.owner === w.boss?.shipId)).toBe(
      false,
    );
  }
  const awake = flyMoult(mid);
  expect(bossOf(awake)?.moult).toBeUndefined();
  expect(bossOf(strike(awake, 5))?.hp).toBeLessThan(hp ?? 0);
});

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
  expect(bossOf(flyMoult(next))?.emitter).toBe("sweep");
  expect(next.bullets.items.some((b) => b.owner === bossId)).toBe(false);
  expect(
    next.pickups.items.filter((p) => p.kind === XP_ORB_KIND).length,
  ).toBeGreaterThanOrEqual(4);
});

test("a killed boss dies on stage, harmlessly, then clears it for BOSS_CLEAR_BONUS", () => {
  const w = flyToBoss();
  const scoreBefore = w.score.cyan ?? 0;
  let cleared = killAllEnemies(w);
  // The body stays to die in view while the run is still open.
  expect(cleared.boss?.dying).toBe(1);
  expect(cleared.run?.over).toBe(false);
  let tears = 0;
  for (let i = 1; i < BOSS_CLEAR_GENS; i++) {
    const before = cleared.bursts.nextId;
    cleared = tick(cleared, 1, 1000 + i * 22);
    tears += cleared.bursts.nextId - before;
    const foes = cleared.ships.items.filter((s) => s.colorName !== "cyan");
    expect(foes).toHaveLength(0);
    expect(cleared.bullets.items.every((b) => b.team === "cyan")).toBe(true);
  }
  // One tear per rupture beat after the first, then the four-splash burst.
  expect(tears).toBe(Math.floor((BOSS_BURST_GENS - 2) / BOSS_RUPTURE_GENS) + 4);
  expect(cleared.boss).toBeNull();
  expect(cleared.run?.over).toBe(true);
  expect(cleared.winner).toBe("cyan");
  expect((cleared.score.cyan ?? 0) - scoreBefore).toBeGreaterThanOrEqual(
    BOSS_CLEAR_BONUS,
  );
});

test("a boss kill leaves no rock and no burst but its own first tear", () => {
  const w = flyToBoss();
  const rock = {
    id: 1,
    x: 20,
    y: w.scrollY + 40,
    vx: 0,
    vy: 0,
    spin: 0,
    spinRate: 0,
    curl: 0,
    size: 4,
    variant: 0,
    portalCooldown: 0,
    hp: 5,
    maxHp: 5,
  };
  const dead = killAllEnemies({
    ...w,
    asteroids: { items: [rock], nextId: 2 },
  });
  expect(dead.boss?.dying).toBe(1);
  expect(dead.asteroids.items).toHaveLength(0);
  const gore = dead.bursts.items.flatMap((b) => b.gore ?? []);
  const radius = w.boss ? hitRadius(w.boss.body) : 0;
  expect(gore).toEqual([radius * 0.65]);
});

test("one long batch still throws every death splash before it clears", () => {
  const w = killAllEnemies(flyToBoss());
  const stepped = tick(w, BOSS_CLEAR_GENS, 1022);
  expect(stepped.winner).toBe("cyan");
  expect(stepped.bursts.nextId - w.bursts.nextId).toBe(
    Math.floor((BOSS_BURST_GENS - 2) / BOSS_RUPTURE_GENS) + 4,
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

test("a boss drops its callsign for its true name at the first change", () => {
  const spec = STAGE_ONE.boss;
  const w = makeWorld(STAGE_ONE);
  const ship = w.ships.items[0];
  const at = (over: object) =>
    readBossHud({
      ...w,
      ships: { ...w.ships, items: [{ ...ship, ...over }] },
      boss: {
        shipId: ship.id,
        name: spec?.name ?? "",
        phase: 0,
        maxHp: 1,
        body: ship,
      },
    });
  expect(at({})).toMatchObject({ name: spec?.name, omen: undefined });
  expect(at({ form: 1, moult: 5 })).toMatchObject({
    name: spec?.trueName,
    omen: spec?.omens?.[0],
  });
  expect(at({ form: 2 })?.omen).toBeUndefined();
});
