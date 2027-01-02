// The pilot's hull grows what the pilot carries: the easing, and the one mesh.
import { expect, test } from "bun:test";
import { makePilotMesh } from "~/hull/bake";
import { ENGINES, RECIPES, SHIP_CLASSES } from "~/hull/catalog";
import { GEAR_CHANNELS, gearFlux, pilotParts, shownSpans } from "~/hull/gear";
import { meshStride } from "~/render/mesh";
import { createOverlay } from "~/render/overlay";
import {
  initArcadeWorld,
  type LightCycle,
  MAX_WEAPON,
  type MatchConfig,
  pathsOf,
  update,
} from "~/world";
import { growGear } from "~/world/gear";
import { ARCADE_TIERS } from "~/world/tuning";

const arcadeConfig = (): MatchConfig => {
  const tier = ARCADE_TIERS.normal;
  return {
    teams: 3,
    initialShips: 0,
    reinforceRate: 0,
    tempo: 52,
    reinforceGens: 0,
    format: "arcade",
    run: {
      playerRole: "pilot",
      difficulty: "normal",
      playerTeam: "cyan",
      playerArchetype: "fighter",
      victory: { kind: "none" },
      defeat: { kind: "lives", count: tier.lives },
      waves: {
        intermissionMinGens: tier.intermissionGens,
        spawn: tier.spawn,
      },
      enemyTeams: ["orange", "emerald"],
    },
  };
};

const pilot = (over: Partial<LightCycle> = {}): LightCycle => {
  const w = initArcadeWorld(3, arcadeConfig());
  const s = w.ships.items.find((x) => x.id === w.controlledShipId);
  if (!s) throw new Error("no pilot");
  return {
    ...s,
    boostTime: 0,
    overchargeTime: 0,
    invulnTime: 0,
    forceFieldTime: 0,
    ...over,
  };
};

test("an upgrade grows in over time and stops at its stack count", () => {
  const plain = pilot();
  let s = { ...plain, gear: growGear(plain, {}, 1) };
  expect(s.gear.spread).toBe(0);
  s = { ...s, gear: growGear(s, { augments: { spread: 2 } }, 10) };
  expect(s.gear.spread).toBeGreaterThan(0);
  expect(s.gear.spread).toBeLessThan(1);
  expect(gearFlux(s.gear)).toBeGreaterThan(0);
  for (let i = 0; i < 20; i++)
    s = { ...s, gear: growGear(s, { augments: { spread: 2 } }, 10) };
  expect(s.gear.spread).toBe(2);
  expect(gearFlux(s.gear)).toBe(0);
});

test("a power-up's shape is gone by the time the power-up is", () => {
  let s = pilot({ boostTime: 80 });
  s = { ...s, gear: { ...growGear(pilot(), {}, 1) } };
  let most = 0;
  for (let left = 80; left >= 0; left--) {
    s = { ...s, boostTime: left, gear: growGear(s, {}, 1) };
    most = Math.max(most, s.gear?.boost ?? 0);
  }
  expect(most).toBe(1);
  expect(s.gear?.boost).toBeCloseTo(0);
});

test("every class carries every channel, and its whole recipe", () => {
  for (const cls of SHIP_CLASSES) {
    const parts = pilotParts(cls);
    // A path decides who wears a part, and never grows one itself.
    const silent: string[] = ["pathA", "pathB"];
    for (const c of GEAR_CHANNELS.filter((x) => !silent.includes(x)))
      expect(parts.some((p) => p.gear?.channel === c)).toBe(true);
    // The mesh only ever grows, so a part that retires at a rank would stay on.
    for (const p of RECIPES[cls] as readonly { maxLevel?: number }[])
      expect(p.maxLevel).toBeUndefined();
    const mesh = makePilotMesh(cls);
    expect(mesh.entry).toBe("vsPilot");
    expect(meshStride(mesh)).toBe(21);
  }
});

test("a path and a weapon level grow in, and the arena shows neither", () => {
  const s = pilot();
  const arena = growGear(s, { augments: {} }, 1);
  expect([arena.weapon, arena.pathA, arena.pathB]).toEqual([0, 0, 0]);
  const stage = growGear(s, { weapon: 4, path: "shoal" }, 1);
  expect([stage.weapon, stage.pathA, stage.pathB]).toEqual([4, 0, 1]);
  const turning = growGear({ ...s, gear: arena }, { path: "maw" }, 10);
  expect(turning.pathA).toBeGreaterThan(0);
  expect(turning.pathA).toBeLessThan(1);
});

test("every form of a hull keeps the nozzles of its engines", () => {
  for (const cls of SHIP_CLASSES) {
    const bare = pilotParts(cls).filter((p) => p.worn);
    for (const { pos } of ENGINES[cls])
      expect(
        bare.some(
          (p) =>
            p.color === "acid" &&
            Math.hypot(p.pos[0] - Math.abs(pos[0]), p.pos[1] - pos[1]) < 0.12,
        ),
      ).toBe(false);
  }
});

test("each path of a hull has parts of its own at every stage of the gun", () => {
  for (const cls of SHIP_CLASSES)
    for (const side of ["a", "b"] as const) {
      const own = pilotParts(cls).filter((p) => p.worn?.join() === side);
      const levels = own.map((p) => p.gear?.to ?? 0);
      expect(Math.min(...levels)).toBeLessThanOrEqual(1);
      expect(levels).toContain(MAX_WEAPON);
    }
});

test("only the parts that show are drawn, and every one of them", () => {
  for (const cls of SHIP_CLASSES) {
    const { spans, vertexCount } = makePilotMesh(cls);
    const drawn = (g: ReturnType<typeof growGear>) =>
      shownSpans(cls, spans, g).reduce((n, [, count]) => n + count, 0);
    const [pathA, pathB] = pathsOf(cls);
    const bare = growGear(pilot(), { weapon: 1 }, 1);
    expect(drawn(bare)).toBeLessThan(vertexCount / 2);
    // Halfway through the choice the old body still folds as the new one grows.
    const turned = growGear(pilot(), { weapon: 1, path: pathA }, 1);
    const halfway = { ...bare, pathA: 0.5 };
    expect(drawn(halfway)).toBeGreaterThan(drawn(bare));
    expect(drawn(halfway)).toBeGreaterThan(drawn(turned));
    // A full gun shows more, on either path.
    const all = [pathA, pathB].map((path) =>
      growGear(pilot({ level: 5 }), { weapon: MAX_WEAPON, path }, 1),
    );
    for (const g of all) expect(drawn(g)).toBeGreaterThan(drawn(bare));
    const last = spans.at(-1);
    expect((last?.[0] ?? 0) + (last?.[1] ?? 0)).toBe(vertexCount);
  }
});

test("the piloted ship is drawn once, in its own mesh", () => {
  let w = initArcadeWorld(3, arcadeConfig());
  w = update({ kind: "tick", steps: 1, now: 16 }, w);
  const { ships } = createOverlay().build({
    cellPx: 3,
    now: 16,
    world: w,
    showHp: true,
  });
  expect(ships.pilotClass).not.toBeNull();
  const fleet = Object.values(ships.counts)
    .flat()
    .reduce((a, b) => a + b, 0);
  expect(fleet).toBe(w.ships.items.length - 1);
});

test("a shield, a muster and an escort show on the hull while they last", () => {
  const s = pilot({ shield: 2, maxShield: 3 });
  expect(growGear(s, {}, 1).shield).toBe(2);
  expect(growGear({ ...s, shield: 0 }, {}, 1).shield).toBe(0);
  // A hit on the shield must not light the hull as growth does.
  const hit = growGear({ ...s, gear: growGear(s, {}, 1), shield: 0 }, {}, 5);
  expect(hit.shield % 1).toBeGreaterThan(0);
  expect(gearFlux(hit)).toBe(0);
  const held = growGear(s, { muster: true, drones: true }, 1);
  expect([held.muster, held.drones]).toEqual([1, 1]);
  const lost = growGear({ ...s, gear: held }, {}, 30);
  expect([lost.muster, lost.drones]).toEqual([0, 0]);
});

test("a tine of The Storm comes one gun after its beam, and bends with it", () => {
  const gun = (p: (typeof parts)[number]) => p.gear?.to ?? 2;
  const parts = pilotParts("fighter").filter((p) => p.worn?.join() === "b");
  const tines = parts.filter((p) => p.rides);
  expect(new Set(tines.map(gun))).toEqual(new Set([3, 4, 5]));
  for (const tine of tines) {
    const beam = parts.find((p) => !p.rides && p.pos === tine.rides?.root);
    expect(beam && gun(beam)).toBe(gun(tine) - 1);
    expect(tine.rides?.from).toBeGreaterThan(0);
  }
});
