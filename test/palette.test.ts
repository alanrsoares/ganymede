import { afterEach, expect, test } from "bun:test";
import { PALETTE } from "~/hull/catalog";
import { SAFE_FIRE } from "~/render/overlay/pilot-shots";
import { SAFE_SHOT } from "~/render/overlay/projectiles";
import { inSeenColours, SAFE_TEAMS, setSafeColours } from "~/render/palette";
import { TEAMS } from "~/world";
import { initWorld } from "~/world/init";

type V = readonly number[];

// What each kind of sight makes of linear RGB (Machado et al. 2009).
const SIGHT: Record<string, readonly V[]> = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

const linear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const dot = (a: V, b: V) => a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0);

/** CIELAB, where equal distances look equally far apart. */
const lab = (rgb: V, sight: readonly V[]): V => {
  const l = rgb.slice(0, 3).map(linear);
  const seen = sight.map((row) => Math.min(1, Math.max(0, dot(row, l))));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f(dot([0.4124, 0.3576, 0.1805], seen) / 0.95047);
  const y = f(dot([0.2126, 0.7152, 0.0722], seen));
  const z = f(dot([0.0193, 0.1192, 0.9505], seen) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

/** The smallest distance of two colours over every kind of sight. */
const apart = (a: V, b: V): number =>
  Math.min(
    ...Object.values(SIGHT).map((s) => {
      const q = lab(b, s);
      return Math.hypot(...lab(a, s).map((x, i) => x - (q[i] ?? 0)));
    }),
  );

afterEach(() => setSafeColours(false));

test("every two safe teams stay apart for every kind of sight", () => {
  const teams = TEAMS.map(({ name }) => SAFE_TEAMS[name] ?? []);
  expect(teams.every((rgb) => rgb.length === 3)).toBe(true);
  teams.forEach((a, i) => {
    for (const b of teams.slice(i + 1)) expect(apart(a, b)).toBeGreaterThan(40);
  });
});

test("a safe enemy shot is no pilot bolt and no eye", () => {
  const focusBolt = [0.45, 0.96, 1];
  const lit = (c: V) => c.map((x) => x / Math.max(...c));
  for (const other of [
    focusBolt,
    SAFE_FIRE,
    SAFE_TEAMS.cyan ?? [],
    lit(PALETTE.gleam),
    lit(PALETTE.ichor),
  ]) {
    expect(apart(SAFE_SHOT, other)).toBeGreaterThan(35);
  }
});

test("safe colours change the picture and not the world", () => {
  const world = initWorld(7);
  const before = JSON.stringify(world.ships.items);
  expect(inSeenColours(world)).toBe(world);
  setSafeColours(true);
  const drawn = inSeenColours(world);
  expect(drawn.ships.items.length).toBeGreaterThan(0);
  for (const s of drawn.ships.items) {
    expect(s.color).toEqual(SAFE_TEAMS[s.colorName] ?? []);
  }
  expect(JSON.stringify(world.ships.items)).toBe(before);
});
