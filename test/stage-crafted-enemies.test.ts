import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  ENEMY_BASTION,
  ENEMY_CYCLONE,
  ENEMY_LANCER,
  ENEMY_REAPER,
  initArcadeWorld,
  type MatchConfig,
  SCROLL_RATE,
  STAGE_THREE,
  STAGE_TWO,
  STAGES,
  type StageScript,
  setGridBounds,
  stageRank,
  syncField,
  type World,
  wave,
} from "~/world";
import { tick } from "~/world/tick";
import {
  CROSS_EMITTER_BARRELS,
  DEFAULT_CONFIG,
  MOULT_GENS,
  SHOTGUN_EMITTER_BARRELS,
  SPIRAL_EMITTER_BARRELS,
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

const enemies = (w: World) =>
  w.ships.items.filter((s) => s.id !== w.controlledShipId);

const flyToEntry = (w: World): World => {
  let out = w;
  for (let i = 0; i < 400; i++) {
    out = tick(out, 1, 16 * (i + 1));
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

const firstSalvoSize = (w0: World, ownerId: number): number => {
  let w = w0;
  for (let i = 0; i < 140; i++) {
    w = tick(w, 1, 16 * (i + 1));
    const owned = w.bullets.items.filter((b) => b.owner === ownerId);
    if (owned.length > 0) return owned.length;
  }
  return 0;
};

// --- New crafted emitters ---------------------------------------------------

test("Cyclone (spiral) and Bastion (cross) fire their 4-way patterns with no target in range", () => {
  let wSpiral = flyToEntry(
    makeWorld({ name: "spiral", entries: [wave(4, 40, ENEMY_CYCLONE)] }),
  );
  wSpiral = parkPilot(wSpiral, ARENA.w - 15, ARENA.y0 + ARENA.h - 15);
  expect(firstSalvoSize(wSpiral, enemies(wSpiral)[0].id)).toBe(
    SPIRAL_EMITTER_BARRELS,
  );

  let wCross = flyToEntry(
    makeWorld({ name: "cross", entries: [wave(4, 40, ENEMY_BASTION)] }),
  );
  wCross = parkPilot(wCross, ARENA.w - 15, ARENA.y0 + ARENA.h - 15);
  expect(firstSalvoSize(wCross, enemies(wCross)[0].id)).toBe(
    CROSS_EMITTER_BARRELS,
  );
});

test("Reaper (shotgun) fires a 7-way aimed buckshot salvo at the pilot", () => {
  let w = flyToEntry(
    makeWorld({
      name: "shotgun",
      entries: [wave(4, 240, ENEMY_REAPER, { count: 1, path: "hover" })],
    }),
  );
  w = parkPilot(w, 240, w.scrollY + 180);
  expect(firstSalvoSize(w, enemies(w)[0].id)).toBe(SHOTGUN_EMITTER_BARRELS);
});

// --- New choreographed paths ------------------------------------------------

test("strafe path holds depth and sweeps horizontally across the corridor", () => {
  let w = flyToEntry(
    makeWorld({ name: "strafe", entries: [wave(4, 240, ENEMY_BASTION)] }),
  );
  w = parkPilot(w, ARENA.w - 15, ARENA.y0 + ARENA.h - 15);
  const xs: number[] = [];
  for (let i = 0; i < 160; i++) {
    w = tick(w, 1, 16 * (i + 1));
    xs.push(enemies(w)[0].x);
  }
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(25);
});

test("dive path enters briskly, brakes mid-corridor, then accelerates off-stage", () => {
  let w = flyToEntry(
    makeWorld({
      name: "dive",
      entries: [wave(4, 240, ENEMY_LANCER, { count: 1 })],
    }),
  );
  w = parkPilot(w, ARENA.w - 15, ARENA.y0 + ARENA.h - 15);
  // During brake phase (age ~55), ship matches scroll (vy < 0).
  for (let i = 0; i < 55; i++) w = tick(w, 1, 16 * (i + 1));
  expect(enemies(w)[0].vy).toBeLessThan(0);
  // After age >= 92, ship accelerates back down-stage (vy > 0).
  for (let i = 0; i < 50; i++) w = tick(w, 1, 16 * (i + 60));
  expect(enemies(w)[0].vy).toBeGreaterThan(0);
});

// --- Boss per-phase path switch & escort summons ----------------------------

test("boss phase transition switches path to strafe and summons phase escorts", () => {
  const script: StageScript = {
    name: "escort-boss",
    length: 16,
    entries: [],
    boss: {
      name: "ESCORT-01",
      hull: "heavy",
      level: 5,
      hp: 40,
      shield: 0,
      holdY: 56,
      phases: [
        { emitter: "cross", hpFraction: 1.0, path: "hover" },
        {
          emitter: "shotgun",
          hpFraction: 0.6,
          path: "strafe",
          escort: {
            x: 240,
            shape: "line",
            count: 2,
            hull: "scout",
            level: 1,
            path: "pincer",
          },
        },
      ],
    },
  };
  let w = makeWorld(script);
  for (let i = 0; i < Math.ceil(16 / SCROLL_RATE) + 10 && !w.boss; i++) {
    w = tick(w, 1, 16 * (i + 1));
  }
  const bossId = w.boss?.shipId ?? -1;
  expect(enemies(w)).toHaveLength(1);
  // Drop boss HP below 60% to trigger phase 1.
  const hurt: World = {
    ...w,
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) => (s.id === bossId ? { ...s, hp: 18 } : s)),
    },
  };
  let next = tick(hurt, 1, 500);
  expect(next.boss?.phase).toBe(1);
  // It changes body first; the new behaviour comes with the new form.
  for (let i = 0; i < MOULT_GENS; i++) next = tick(next, 1, 520 + i * 20);
  const bossShip = next.ships.items.find((s) => s.id === bossId);
  expect(bossShip?.emitter).toBe("shotgun");
  expect(bossShip?.stagePath?.kind).toBe("strafe");
  // Boss + 2 summoned escort scouts = 3 hostile ships.
  expect(enemies(next)).toHaveLength(3);
});

// --- Stage 2 & lobby config invariants --------------------------------------

test("all 3 crafted stages are sorted, fit inside stage length, and wire into buildRunConfig", () => {
  expect(STAGES).toHaveLength(3);
  expect(STAGE_TWO.boss?.name).toBe("HYPERION-02");
  expect(STAGE_TWO.boss?.phases).toHaveLength(4);
  expect(STAGE_THREE.boss?.name).toBe("NEMESIS-03");
  expect(STAGE_THREE.boss?.phases).toHaveLength(5);
  for (const st of STAGES) {
    for (let i = 1; i < st.entries.length; i++) {
      expect(st.entries[i].at).toBeGreaterThanOrEqual(st.entries[i - 1].at);
    }
    const last = st.entries[st.entries.length - 1];
    expect(last.at).toBeLessThan(st.length ?? 0);
  }
  const cfg = buildRunConfig("fighter", "normal", "stage", STAGE_THREE);
  expect(cfg.run?.stage?.name).toBe("Ganymede Core");
});

test("stageRank grades S/A/B/C from remaining lives and peak chain", () => {
  const base = makeWorld(STAGE_TWO);
  expect(stageRank(base)).toBe("S"); // full starting lives (3/3)
  expect(
    stageRank({
      ...base,
      run: base.run ? { ...base.run, lives: 2, maxChain: 14 } : null,
    }),
  ).toBe("S");
  expect(
    stageRank({
      ...base,
      run: base.run ? { ...base.run, lives: 2, maxChain: 4 } : null,
    }),
  ).toBe("A");
  expect(
    stageRank({
      ...base,
      run: base.run ? { ...base.run, lives: 1, maxChain: 6 } : null,
    }),
  ).toBe("B");
  expect(
    stageRank({
      ...base,
      run: base.run ? { ...base.run, lives: 1, maxChain: 2 } : null,
    }),
  ).toBe("C");
});
