import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  type Emitter,
  initArcadeWorld,
  type MatchConfig,
  STAGE_ONE,
  type StageEntry,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
  XP_ORB_KIND,
} from "~/world";
import { tick } from "~/world/tick";
import {
  AIMED_FAN_BARRELS,
  BULLET_CANCEL_ORB_CAP,
  BURST_EMITTER_SHOTS,
  DEFAULT_CONFIG,
  RING_EMITTER_BARRELS,
  SWEEP_EMITTER_BARRELS,
} from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const stageConfig = (stage: StageScript): MatchConfig => ({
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
  const w = initArcadeWorld(7 as Seed, stageConfig(stage));
  syncField(w);
  return {
    ...w,
    asteroids: { items: [], nextId: 1 },
    pickups: { items: [], nextId: 1 },
  };
};

const enemies = (w: World) =>
  w.ships.items.filter((s) => s.id !== w.controlledShipId);

const flyToEntry = (w: World, limit = 500): World => {
  let out = w;
  for (let i = 0; i < limit; i++) {
    out = tick(out, 1, 16 * i);
    if (out.stageCursor > w.stageCursor) return out;
  }
  throw new Error("no formation entered");
};

const parkPilot = (w: World, x: number, y: number): World => ({
  ...w,
  ships: {
    ...w.ships,
    items: w.ships.items.map((s) =>
      s.id === w.controlledShipId ? { ...s, x, y } : s,
    ),
  },
});

const stepN = (w: World, n: number): World => {
  let out = w;
  for (let i = 0; i < n; i++) out = tick(out, 1, 16 * (i + 1));
  return out;
};

// --- Choreographed corridor flight paths ------------------------------------

test("straight path holds its authored x-lane while descending", () => {
  const script: StageScript = {
    name: "straight",
    entries: [
      {
        at: 6,
        x: 180,
        shape: "line",
        count: 1,
        hull: "scout",
        level: 1,
        path: "straight",
      },
    ],
  };
  let w = flyToEntry(makeWorld(script));
  w = parkPilot(w, ARENA.w - 20, ARENA.y0 + ARENA.h - 20);
  const startY = enemies(w)[0].y;
  w = stepN(w, 40);
  const ship = enemies(w)[0];
  expect(ship.x).toBeCloseTo(180, 6);
  expect(ship.y).toBeGreaterThan(startY);
  expect(ship.dy).toBe(1);
});

test("swoop-right descends then banks smoothly to the right", () => {
  const script: StageScript = {
    name: "swoop",
    entries: [
      {
        at: 6,
        x: 120,
        shape: "line",
        count: 1,
        hull: "scout",
        level: 1,
        path: "swoop-right",
      },
    ],
  };
  let w = flyToEntry(makeWorld(script));
  w = parkPilot(w, ARENA.w - 20, ARENA.y0 + ARENA.h - 20);
  w = stepN(w, 30);
  expect(enemies(w)[0].x).toBeCloseTo(120, 6);
  w = stepN(w, 65);
  expect(enemies(w)[0].x).toBeGreaterThan(145);
});

test("hover path holds screen depth then peels off after holdGens", () => {
  const script: StageScript = {
    name: "hover",
    entries: [
      {
        at: 6,
        x: 240,
        shape: "line",
        count: 1,
        hull: "heavy",
        level: 3,
        path: "hover",
        holdY: 70,
        holdGens: 80,
      },
    ],
  };
  let w = flyToEntry(makeWorld(script));
  w = parkPilot(w, ARENA.w - 20, ARENA.y0 + ARENA.h - 20);
  // Entry completes and ship holds near scrollY + 70.
  w = stepN(w, 95);
  const held = enemies(w)[0];
  expect(Math.abs(held.y - (w.scrollY + 70))).toBeLessThan(8);
  // After entry (80) + holdGens (80), ship peels off and moves down/outward.
  const yBeforePeel = held.y - w.scrollY;
  w = stepN(w, 100);
  const peeled = enemies(w)[0];
  expect(peeled.y - w.scrollY).toBeGreaterThan(yBeforePeel + 15);
});

test("pincer path arcs inward from the left flank", () => {
  const script: StageScript = {
    name: "pincer",
    entries: [
      {
        at: 6,
        x: 40,
        shape: "line",
        count: 1,
        hull: "scout",
        level: 1,
        path: "pincer",
      },
    ],
  };
  let w = flyToEntry(makeWorld(script));
  w = parkPilot(w, ARENA.w - 20, ARENA.y0 + ARENA.h - 20);
  w = stepN(w, 40);
  expect(enemies(w)[0].x).toBeGreaterThan(65);
});

test("sine path weaves horizontally while descending", () => {
  const script: StageScript = {
    name: "sine",
    entries: [
      {
        at: 6,
        x: 240,
        shape: "line",
        count: 1,
        hull: "scout",
        level: 1,
        path: "sine",
      },
    ],
  };
  let w = flyToEntry(makeWorld(script));
  w = parkPilot(w, ARENA.w - 20, ARENA.y0 + ARENA.h - 20);
  const xs: number[] = [];
  for (let i = 0; i < 80; i++) {
    w = tick(w, 1, 16 * (i + 1));
    xs.push(enemies(w)[0].x);
  }
  expect(Math.max(...xs)).toBeGreaterThan(255);
  expect(Math.min(...xs)).toBeLessThan(240);
});

// --- Stage bullet emitters --------------------------------------------------

const singleEmitter = (
  emitter: Emitter,
  overrides: Partial<StageEntry> = {},
): StageScript => ({
  name: `emitter-${emitter}`,
  entries: [
    {
      at: 6,
      x: 240,
      shape: "line",
      count: 1,
      hull: "fighter",
      level: 2,
      path: "hover",
      holdY: 60,
      holdGens: 200,
      emitter,
      ...overrides,
    },
  ],
});

test("ring emitter fires a full radial salvo even with no target in range", () => {
  let w = flyToEntry(makeWorld(singleEmitter("ring", { x: 40 })));
  w = parkPilot(w, ARENA.w - 15, ARENA.y0 + ARENA.h - 15);
  const ownerId = enemies(w)[0].id;
  let firstSalvo = 0;
  for (let i = 0; i < 120; i++) {
    w = tick(w, 1, 16 * (i + 1));
    const owned = w.bullets.items.filter((b) => b.owner === ownerId);
    if (owned.length > 0) {
      firstSalvo = owned.length;
      break;
    }
  }
  expect(firstSalvo).toBe(RING_EMITTER_BARRELS);
});

test("sweep emitter fires twin bolts with no target in range", () => {
  let w = flyToEntry(makeWorld(singleEmitter("sweep", { x: 40 })));
  w = parkPilot(w, ARENA.w - 15, ARENA.y0 + ARENA.h - 15);
  const ownerId = enemies(w)[0].id;
  let firstSalvo = 0;
  for (let i = 0; i < 120; i++) {
    w = tick(w, 1, 16 * (i + 1));
    const owned = w.bullets.items.filter((b) => b.owner === ownerId);
    if (owned.length > 0) {
      firstSalvo = owned.length;
      break;
    }
  }
  expect(firstSalvo).toBe(SWEEP_EMITTER_BARRELS);
});

test("aimed-fan emitter fires a 3-way fan at the pilot in corridor range", () => {
  let w = flyToEntry(makeWorld(singleEmitter("aimed-fan")));
  w = parkPilot(w, 240, w.scrollY + 180);
  const ownerId = enemies(w)[0].id;
  let firstSalvo = 0;
  for (let i = 0; i < 120; i++) {
    w = tick(w, 1, 16 * (i + 1));
    const owned = w.bullets.items.filter((b) => b.owner === ownerId);
    if (owned.length > 0) {
      firstSalvo = owned.length;
      break;
    }
  }
  expect(firstSalvo).toBe(AIMED_FAN_BARRELS);
});

const countBurstWindow = (
  start: World,
  ownerId: number,
  windowGens: number,
): number => {
  let w = start;
  const seen = new Set<number>();
  let first = -1;
  for (let i = 0; i < 150; i++) {
    w = tick(w, 1, 16 * (i + 1));
    const owned = w.bullets.items.filter((b) => b.owner === ownerId);
    if (owned.length > 0 && first === -1) first = i;
    for (const b of owned) seen.add(b.id);
    if (first !== -1 && i >= first + windowGens) break;
  }
  return seen.size;
};

test("burst emitter fires a rapid 3-round sniper volley at the pilot", () => {
  let w = flyToEntry(makeWorld(singleEmitter("burst")));
  w = parkPilot(w, 240, w.scrollY + 180);
  const ownerId = enemies(w)[0].id;
  expect(countBurstWindow(w, ownerId, 15)).toBe(BURST_EMITTER_SHOTS);
});

// --- Anchor bullet-cancel payoff --------------------------------------------

test("killing an emitter anchor cancels its live bullets into XP orbs", () => {
  let w = flyToEntry(makeWorld(singleEmitter("ring")));
  w = parkPilot(w, 240, w.scrollY + 210);
  const anchorId = enemies(w)[0].id;
  // Wait until the anchor has fired its 10-bolt ring.
  for (let i = 0; i < 120; i++) {
    w = tick(w, 1, 16 * (i + 1));
    if (w.bullets.items.some((b) => b.owner === anchorId)) break;
  }
  const anchor = enemies(w).find((s) => s.id === anchorId);
  if (!anchor) throw new Error("anchor missing");
  const anchorBulletsBefore = w.bullets.items.filter(
    (b) => b.owner === anchorId,
  ).length;
  expect(anchorBulletsBefore).toBe(RING_EMITTER_BARRELS);

  // Place a lethal player bullet right on top of the weakened anchor.
  const lethal: World = {
    ...w,
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) =>
        s.id === anchorId ? { ...s, hp: 1, shield: 0 } : s,
      ),
    },
    bullets: {
      items: [
        ...w.bullets.items,
        {
          id: w.bullets.nextId,
          x: anchor.x,
          y: anchor.y,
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
      nextId: w.bullets.nextId + 1,
    },
  };

  const after = tick(lethal, 1, 9999);
  expect(enemies(after).some((s) => s.id === anchorId)).toBe(false);
  expect(after.bullets.items.some((b) => b.owner === anchorId)).toBe(false);
  const orbs = after.pickups.items.filter((p) => p.kind === XP_ORB_KIND);
  expect(orbs.length).toBe(
    Math.min(anchorBulletsBefore, BULLET_CANCEL_ORB_CAP),
  );
});

// --- Stage 1 script invariants ----------------------------------------------

test("STAGE_ONE entries are sorted by distance and fit inside stage length", () => {
  expect(STAGE_ONE.entries.length).toBeGreaterThan(20);
  expect(STAGE_ONE.length).toBeGreaterThan(0);
  for (let i = 1; i < STAGE_ONE.entries.length; i++) {
    expect(STAGE_ONE.entries[i].at).toBeGreaterThanOrEqual(
      STAGE_ONE.entries[i - 1].at,
    );
  }
  const last = STAGE_ONE.entries[STAGE_ONE.entries.length - 1];
  expect(last.at).toBeLessThan(STAGE_ONE.length ?? 0);
});
