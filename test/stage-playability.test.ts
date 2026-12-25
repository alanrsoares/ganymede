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
  update,
  type World,
} from "~/world";
import { tick } from "~/world/tick";
import { DEFAULT_CONFIG } from "~/world/tuning";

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

const pilot = (w: World) => {
  const s = w.ships.items.find((x) => x.id === w.controlledShipId);
  if (!s) throw new Error("pilot missing");
  return s;
};

test("a scroll stage starts in direct flight mode while arcade stays inertial", () => {
  const scroll = initArcadeWorld(7 as Seed, stageConfig(STAGE_ONE));
  expect(scroll.controlModel).toBe("direct");

  const arcade = initArcadeWorld(7 as Seed, {
    ...stageConfig(STAGE_ONE),
    format: "arcade",
  });
  expect(arcade.controlModel).toBe("inertial");
});

test("in a scroll corridor the nose turns to the stick and the guns stay up-stage", () => {
  let w = initArcadeWorld(7 as Seed, stageConfig(STAGE_ONE));
  syncField(w);
  w = { ...w, asteroids: { items: [], nextId: 1 } };
  w = update(
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: true,
      space: true,
    },
    w,
  );
  const loaded = w.ships.items.map((s) => ({ ...s, fireCooldown: 0 }));
  w = { ...w, ships: { ...w.ships, items: loaded } };
  for (let i = 0; i < 6; i++) w = tick(w, 1, 16 * i);
  const p = pilot(w);
  expect(p.vx).toBeGreaterThan(0);
  expect(p.dx).toBe(1);
  const shots = w.bullets.items.filter((b) => b.owner === p.id);
  expect(shots.length).toBeGreaterThan(0);
  for (const b of shots) expect(b.vy).toBeLessThan(-Math.abs(b.vx));
});

test("wiping a flip beat authored with offer: true presents a 3-choice augment", () => {
  const script: StageScript = {
    name: "flip-offer",
    entries: [],
    flips: [
      {
        at: 20,
        banner: "ALL-RANGE MODE",
        maxGens: 400,
        offer: true,
        spawns: [
          { x: 240, y: 60, shape: "line", count: 2, hull: "scout", level: 1 },
        ],
      },
    ],
  };
  let w = initArcadeWorld(7 as Seed, stageConfig(script));
  syncField(w);
  w = {
    ...w,
    asteroids: { items: [], nextId: 1 },
    pickups: { items: [], nextId: 1 },
  };
  for (let i = 0; i < 500 && w.flip?.phase !== "fight"; i++) {
    w = tick(w, 1, 16 * i);
  }
  expect(w.flip?.phase).toBe("fight");
  // Wipe the ambush ships.
  const wiped: World = {
    ...w,
    ships: {
      ...w.ships,
      items: w.ships.items.filter((s) => s.id === w.controlledShipId),
    },
  };
  const after = tick(wiped, 1, 16);
  expect(after.flip?.phase).toBe("resume");
  expect(after.run?.offer).toHaveLength(3);
});

test("crossing stage length with all enemies cleared triggers stage clear", () => {
  const shortStage: StageScript = {
    name: "short",
    length: 120,
    entries: [
      { at: 40, x: 240, shape: "line", count: 1, hull: "scout", level: 1 },
    ],
  };
  let w = initArcadeWorld(7 as Seed, stageConfig(shortStage));
  syncField(w);
  w = { ...w, asteroids: { items: [], nextId: 1 } };
  // Fly until the single formation enters, then clear it and fly past `length`.
  for (let i = 0; i < 400 && w.stageCursor === 0; i++) {
    w = tick(w, 1, 16 * i);
  }
  w = {
    ...w,
    ships: {
      ...w.ships,
      items: w.ships.items.filter((s) => s.id === w.controlledShipId),
    },
  };
  for (let i = 0; i < Math.ceil(120 / SCROLL_RATE) + 20 && !w.run?.over; i++) {
    w = tick(w, 1, 16 * i);
  }
  expect(w.run?.over).toBe(true);
  expect(w.winner).toBe("cyan");
});
