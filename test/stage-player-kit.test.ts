import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type MatchConfig,
  STAGE_ONE,
  type StageScript,
  setGridBounds,
  syncField,
  update,
  type World,
  XP_ORB_KIND,
} from "~/world";
import { tick } from "~/world/tick";
import {
  BREAK_INVULN_GENS,
  BREAK_KILL_CHARGE,
  BREAK_MAX_CHARGE,
  BREAK_ORB_CAP,
  BREAK_START_CHARGE,
  DEFAULT_CONFIG,
  FOCUS_DAMAGE_MULT,
  FOCUS_SPEED_MULT,
  MAX_ARCADE_SHIPS,
  MAX_SCROLL_SHIPS,
} from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const scrollConfig = (stage: StageScript = STAGE_ONE): MatchConfig => ({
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

const emptyStage: StageScript = { name: "empty", entries: [] };

const scrollWorld = (stage: StageScript = emptyStage): World => {
  const w = initArcadeWorld(7 as Seed, scrollConfig(stage));
  syncField(w);
  return w;
};

const pilot = (w: World) => {
  const s = w.ships.items.find((x) => x.id === w.controlledShipId);
  if (!s) throw new Error("pilot missing");
  return s;
};

// --- Clean corridor & higher ship cap ---------------------------------------

test("scripted scroll stages start clean with no random asteroids or pickups", () => {
  let w = scrollWorld(STAGE_ONE);
  expect(w.asteroids.items.length).toBe(0);
  expect(w.pickups.items.length).toBe(0);
  for (let i = 0; i < 30; i++) w = tick(w, 1, 16 * (i + 1));
  expect(w.asteroids.items.length).toBe(0);
  expect(w.pickups.items.length).toBe(0);
});

test("scroll stages allow more concurrent ships than MAX_ARCADE_SHIPS", () => {
  const dense: StageScript = {
    name: "dense",
    entries: [
      {
        at: 2,
        x: 120,
        shape: "line",
        count: 6,
        hull: "scout",
        level: 1,
        path: "straight",
      },
      {
        at: 2,
        x: 240,
        shape: "line",
        count: 6,
        hull: "scout",
        level: 1,
        path: "straight",
      },
      {
        at: 2,
        x: 360,
        shape: "line",
        count: 6,
        hull: "scout",
        level: 1,
        path: "straight",
      },
      {
        at: 2,
        x: 240,
        shape: "vee",
        count: 5,
        hull: "scout",
        level: 1,
        path: "straight",
      },
    ],
  };
  let w = scrollWorld(dense);
  for (let i = 0; i < 12; i++) w = tick(w, 1, 16 * (i + 1));
  expect(w.ships.items.length).toBeGreaterThan(MAX_ARCADE_SHIPS);
  expect(w.ships.items.length).toBeLessThanOrEqual(MAX_SCROLL_SHIPS);
});

// --- Focus mode (slow dodge + tight high-DPS corridor stream) ---------------

test("holding Focus slows direct movement to FOCUS_SPEED_MULT", () => {
  const base = update(
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: true,
      space: false,
    },
    scrollWorld(),
  );
  const focused = update(
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: true,
      space: false,
      focus: true,
    },
    scrollWorld(),
  );
  const fastVx = pilot(tick(base, 1, 16)).vx;
  const slowVx = pilot(tick(focused, 1, 16)).vx;
  expect(slowVx).toBeCloseTo(fastVx * FOCUS_SPEED_MULT, 5);
});

test("corridor fire switches between wide fan (unfocused) and tight high-DPS stream (focused)", () => {
  const ready = (): World => {
    const w = scrollWorld();
    return {
      ...w,
      ships: {
        ...w.ships,
        items: w.ships.items.map((s) => ({ ...s, fireCooldown: 0 })),
      },
    };
  };
  const wide = tick(
    update(
      {
        kind: "controlKeys",
        up: false,
        down: false,
        left: false,
        right: false,
        space: true,
      },
      ready(),
    ),
    1,
    16,
  );
  const narrow = tick(
    update(
      {
        kind: "controlKeys",
        up: false,
        down: false,
        left: false,
        right: false,
        space: true,
        focus: true,
      },
      ready(),
    ),
    1,
    16,
  );
  expect(wide.bullets.items.length).toBeGreaterThanOrEqual(3);
  expect(wide.bullets.items.some((b) => Math.abs(b.vx) > 0.05)).toBe(true);
  expect(narrow.bullets.items.length).toBe(wide.bullets.items.length);
  for (const b of narrow.bullets.items) {
    expect(Math.abs(b.vx)).toBeLessThan(1e-6);
  }
  expect(narrow.bullets.items[0].damage).toBeCloseTo(
    wide.bullets.items[0].damage * FOCUS_DAMAGE_MULT,
    5,
  );
});

// --- Break Special (screen-wide bullet cancel + shockwave) ------------------

test("Break Special starts charged, cancels hostile bullets into XP orbs, and grants invuln", () => {
  let w = scrollWorld();
  expect(w.run?.breakCharge).toBe(BREAK_START_CHARGE);
  const p = pilot(w);
  const hostileBullets = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    x: 40 + i * 20,
    y: w.scrollY + 80,
    vx: 0,
    vy: 1,
    team: "orange",
    rgb: [1, 0.5, 0] as [number, number, number],
    angle: 0,
    damage: 1,
    life: 100,
    owner: 999,
    bounces: 0,
    kind: 0,
  }));
  w = {
    ...w,
    bullets: { items: hostileBullets, nextId: hostileBullets.length + 1 },
  };
  const after = update({ kind: "action", actionId: 9 }, w);
  expect(after.run?.breakCharge).toBe(0);
  expect(after.bullets.items.length).toBe(0);
  expect(pilot(after).invulnTime).toBeGreaterThanOrEqual(BREAK_INVULN_GENS);
  const orbs = after.pickups.items.filter((x) => x.kind === XP_ORB_KIND);
  expect(orbs.length).toBe(BREAK_ORB_CAP);
  // Firing again while depleted is a no-op.
  expect(update({ kind: "action", actionId: 9 }, after)).toBe(after);
  // Pilot position untouched.
  expect(pilot(after).x).toBe(p.x);
});

test("killing enemies in scroll mode recharges Break Special", () => {
  const oneEnemy: StageScript = {
    name: "charge",
    entries: [
      {
        at: 2,
        x: 240,
        shape: "line",
        count: 1,
        hull: "scout",
        level: 1,
        path: "straight",
      },
    ],
  };
  let w = scrollWorld(oneEnemy);
  for (let i = 0; i < 20 && w.stageCursor === 0; i++) {
    w = tick(w, 1, 16 * (i + 1));
  }
  const foe = w.ships.items.find((s) => s.id !== w.controlledShipId);
  if (!foe) throw new Error("foe missing");
  const depleted: World = {
    ...w,
    run: w.run ? { ...w.run, breakCharge: 0 } : null,
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) =>
        s.id === foe.id ? { ...s, hp: 1, shield: 0 } : s,
      ),
    },
    bullets: {
      items: [
        {
          id: 1,
          x: foe.x,
          y: foe.y,
          vx: 0,
          vy: -1,
          team: "cyan",
          rgb: [0, 1, 1],
          angle: Math.PI,
          damage: 50,
          life: 20,
          owner: w.controlledShipId ?? 0,
          bounces: 0,
          kind: 0,
        },
      ],
      nextId: 2,
    },
  };
  const after = tick(depleted, 1, 999);
  expect(after.run?.breakCharge).toBe(
    Math.min(BREAK_MAX_CHARGE, BREAK_KILL_CHARGE),
  );
});

// --- Pickup magnetism & auto-vacuum -----------------------------------------

test("releasing fire vacuums distant pickups toward the pilot in scroll mode", () => {
  let w = scrollWorld();
  const p = pilot(w);
  const farX = Math.max(20, p.x - 160);
  const farY = w.scrollY + 40;
  w = {
    ...w,
    pickups: {
      items: [
        {
          id: 1,
          x: farX,
          y: farY,
          vx: 0,
          vy: 0,
          kind: XP_ORB_KIND,
          bob: 0,
          life: 200,
        },
      ],
      nextId: 2,
    },
  };
  // Space is released (false) → vacuum engages across the corridor.
  const distBefore = Math.hypot(farX - p.x, farY - p.y);
  const after = tick(w, 1, 16);
  const orb = after.pickups.items[0];
  const pAfter = pilot(after);
  const distAfter = Math.hypot(orb.x - pAfter.x, orb.y - pAfter.y);
  expect(distAfter).toBeLessThan(distBefore - 4);
});

test("close pickups magnetize toward the pilot even while firing", () => {
  let w = update(
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: false,
      space: true,
    },
    scrollWorld(),
  );
  const p = pilot(w);
  const nearX = p.x + 40;
  const nearY = p.y;
  w = {
    ...w,
    pickups: {
      items: [
        {
          id: 1,
          x: nearX,
          y: nearY,
          vx: 0,
          vy: 0,
          kind: XP_ORB_KIND,
          bob: 0,
          life: 200,
        },
      ],
      nextId: 2,
    },
  };
  const after = tick(w, 1, 16);
  const orb = after.pickups.items[0];
  expect(orb.x).toBeLessThan(nearX - 2);
  expect(ARENA.w).toBeGreaterThan(0);
});
