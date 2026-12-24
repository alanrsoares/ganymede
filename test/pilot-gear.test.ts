// The pilot's hull grows what the pilot carries: the easing, and the one mesh.
import { expect, test } from "bun:test";
import { makePilotMesh } from "~/hull/bake";
import { RECIPES, SHIP_CLASSES } from "~/hull/catalog";
import { GEAR_CHANNELS, gearFlux, pilotParts } from "~/hull/gear";
import { meshStride } from "~/render/mesh";
import { createOverlay } from "~/render/overlay";
import {
  initArcadeWorld,
  type LightCycle,
  type MatchConfig,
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
  s = { ...s, gear: growGear(s, { spread: 2 }, 10) };
  expect(s.gear.spread).toBeGreaterThan(0);
  expect(s.gear.spread).toBeLessThan(1);
  expect(gearFlux(s.gear)).toBeGreaterThan(0);
  for (let i = 0; i < 20; i++)
    s = { ...s, gear: growGear(s, { spread: 2 }, 10) };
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
    // A cloak grows nothing: it folds the wings, in the shader.
    for (const c of GEAR_CHANNELS.filter((x) => x !== "cloak"))
      expect(parts.some((p) => p.gear?.channel === c)).toBe(true);
    // The mesh only ever grows, so a part that retires at a rank would stay on.
    for (const p of RECIPES[cls] as readonly { maxLevel?: number }[])
      expect(p.maxLevel).toBeUndefined();
    const mesh = makePilotMesh(cls);
    expect(mesh.entry).toBe("vsPilot");
    expect(meshStride(mesh)).toBe(17);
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
