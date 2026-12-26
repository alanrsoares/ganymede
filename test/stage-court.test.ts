import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  type CourtRite,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  STAGE_FOUR,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import {
  attackOf,
  columnFill,
  FLAIL,
  type FloorSign,
  floorSigns,
  isRite,
} from "~/world/court";
import { tick } from "~/world/tick";

/** The stage window of a phone held upright. */
const PHONE = { w: 210, h: 400 };
afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const start = (stage: StageScript, window?: { w: number; h: number }) => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const w = initArcadeWorld(
    7 as Seed,
    buildRunConfig("heavy", "normal", "stage", stage),
  );
  syncField(w);
  return w;
};

type Place = { x?: number; y?: number };
/** One gen, with the pilot put at a place and unable to shoot or to be saved. */
const step = (w: World, at: Place): World => {
  const items = w.ships.items.map((s) =>
    s.id === w.controlledShipId ? { ...s, invulnTime: 0, ...at } : s,
  );
  const run = w.run && { ...w.run, offer: null, path: "furnace" as const };
  return tick({ ...w, run, ships: { ...w.ships, items } }, 1, 0);
};
const pilot = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId);
const life = (w: World): number => {
  const p = pilot(w);
  return p ? p.hp + p.shield : 0;
};

/** The last boss with one attack only, over an empty walk. */
const fight = (rite: CourtRite, window?: { w: number; h: number }): World => {
  const { boss } = STAGE_FOUR;
  const path = boss?.phases.find((p) => p.emitter === rite)?.path;
  const only: StageScript = {
    name: rite,
    entries: [],
    length: 1,
    boss: boss && {
      ...boss,
      phases: [{ emitter: rite, hpFraction: 1, path }],
    },
  };
  let w = start(only, window);
  while (!w.boss) w = step(w, {});
  return w;
};

/** Cells per gen of the slowest hull at the rank this stage starts with. */
const SLOW = 1.33;
const fly = (w: World, to: Required<Place>): Required<Place> => {
  const { x = to.x, y = to.y } = pilot(w) ?? {};
  const far = Math.hypot(to.x - x, to.y - y);
  const k = Math.min(1, SLOW / Math.max(far, 0.001));
  return { x: x + (to.x - x) * k, y: y + (to.y - y) * k };
};

/** Is this the light at a pilot on (x, y)? A pool shines for all, once most of
 * it is there. */
const shinesOn =
  (x: number, y: number) =>
  (s: FloorSign): boolean => {
    if (s.kind === "pool") return s.lit > 0.74;
    if (s.kind === "lane") return Math.abs(s.y - y) <= s.hh;
    return Math.abs(s.x - x) <= s.hw && Math.abs(s.y - y) <= FLAIL.step / 2;
  };
/** Where the light sends whoever stands there. */
const lightAt = (w: World, x: number, y: number): Required<Place> => {
  const sign = floorSigns(w).findLast(shinesOn(x, y));
  if (!sign) return { x, y };
  return {
    x: sign.kind === "rung" ? x : sign.x,
    y: sign.kind === "lane" ? y : sign.y,
  };
};

test.each([
  ["rank", undefined],
  ["flail", undefined],
  ["doors", undefined],
  ["rank", PHONE],
  ["flail", PHONE],
  ["doors", PHONE],
] as const)(
  "%s: the slowest hull is safe in the light (%p)",
  (rite, window) => {
    let w = fight(rite, window);
    const full = life(w);
    let at = { x: ARENA.x0 + ARENA.w * 0.3, y: ARENA.y0 + ARENA.h * 0.74 };
    w = step(w, at);
    for (let i = 0; i < 1200; i++) {
      at = lightAt(w, at.x, at.y);
      w = step(w, fly(w, at));
      expect(life(w)).toBe(full);
    }
  },
);

test("whoever stands still is hit by every attack", () => {
  for (const rite of ["rank", "flail", "doors", "teeth", "ruin"] as const) {
    let w = fight(rite);
    const full = life(w);
    let least = full;
    const at = { x: ARENA.x0 + ARENA.w * 0.5, y: ARENA.y0 + ARENA.h * 0.5 };
    for (let i = 0; i < 900 && least === full; i++) {
      w = step(w, at);
      least = Math.min(least, life(w));
    }
    expect({ rite, hit: least < full }).toEqual({ rite, hit: true });
  }
});

test("a pool stops their shots and not the pilot's, and a stone stops both", () => {
  for (const [rite, kind] of [
    ["doors", "pool"],
    ["ruin", "stone"],
  ] as const) {
    let w = fight(rite);
    const on = () => floorSigns(w).find((s) => s.kind === kind && s.lit === 1);
    while (!on()) w = step(w, { x: ARENA.x0 + 20, y: ARENA.y0 + 220 });
    const sign = on();
    const shot = (team: string, id: number) => ({
      id,
      x: sign?.x ?? 0,
      y: sign?.y ?? 0,
      vx: 0,
      vy: 0,
      team,
      rgb: [1, 1, 1] as const,
      angle: 0,
      damage: 0,
      life: 9,
      owner: -1,
      bounces: 0,
      kind: 0,
    });
    const items = [shot("cyan", 90001), shot("orange", 90002)];
    w = step({ ...w, bullets: { items, nextId: 90003 } }, {});
    const left = w.bullets.items.filter((b) => b.id > 90000 && b.id < 90003);
    expect(left.map((b) => b.team)).toEqual(kind === "pool" ? ["cyan"] : []);
  }
});

test("the boss is silent while its mask changes", () => {
  const w = fight("rank");
  expect(attackOf(w)?.rite).toBe("rank");
  const items = w.ships.items.map((s) =>
    s.id === w.boss?.shipId ? { ...s, moult: 4 } : s,
  );
  expect(attackOf({ ...w, ships: { ...w.ships, items } })).toBeNull();
});

const { landing } = STAGE_FOUR;
/** The landing and nothing else. */
const LANDING: StageScript = {
  name: "stop",
  entries: [],
  length: 500,
  landing: landing && { ...landing, at: 20 },
};
const lastOrder = Math.max(...(landing?.orders ?? []).map((o) => o.at)) + 200;

test.each([undefined, PHONE])(
  "the window stops, and a pilot who moves with the light lives (%p)",
  (window) => {
    let w = start(LANDING, window);
    const full = life(w);
    const mid = ARENA.x0 + ARENA.w / 2;
    let x = mid;
    while ((w.landed ?? 0) < lastOrder) {
      const [left, right] = columnFill(w);
      if (left !== right) x = mid + (left > right ? 24 : -24);
      const y = ARENA.y0 + ARENA.h * 0.7;
      w = step(w, fly(w, { x, y }));
      expect(life(w)).toBe(full);
    }
    const still = w.scrollY;
    for (let i = 0; i < 150; i++) w = step(w, {});
    expect(w.scrollY).toBeLessThan(still - 10);
  },
);

test("each volley stays in its own half", () => {
  let w = start(LANDING);
  const mid = ARENA.x0 + ARENA.w / 2;
  const ways = new Set<number>();
  while ((w.landed ?? 0) < lastOrder) {
    w = step(w, { x: mid });
    for (const { x, vx } of w.bullets.items) {
      ways.add(Math.sign(vx));
      expect((x - mid) * vx).toBeLessThanOrEqual(0);
    }
  }
  expect(ways.size).toBe(2);
});

test("a dropped frame stops the window in the same place", () => {
  const stage: StageScript = {
    name: "stop",
    entries: [],
    length: 900,
    landing: { at: 30, gens: 200, orders: [] },
  };
  const end = (steps: number) => {
    let w = start(stage);
    for (let i = 0; i < 480; i += steps) w = tick(w, steps, 0);
    return w.scrollY;
  };
  expect(end(6)).toBeCloseTo(end(1), 6);
  expect(end(5)).toBeCloseTo(end(1), 6);
});

test("every phase of the last boss is an attack of the court", () => {
  expect(STAGE_FOUR.boss?.phases.every((p) => isRite(p.emitter))).toBeTrue();
});
