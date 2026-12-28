// Father Dagon, the mini-boss of the halfway fight in stage 2, and what the
// mini-bosses share: he comes up when the hollow wing is beaten, throws ice, lets
// go and swims over the edges of the fight, and pays the card of the beat.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { spare } from "~/gallery/autopilot";
import { createOverlay } from "~/render/overlay";
import { FLOATS_PER_INSTANCE } from "~/render/overlay/frame";
import { placesOf } from "~/render/overlay/ships";
import { SHAPE, SIGN } from "~/render/sprites";
import { stageWindow } from "~/render/view";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readObjective } from "~/ui/hudState";
import { lineFor } from "~/ui/lines";
import {
  ARENA,
  CENTER_PAD,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type LightCycle,
  type MiniBossSpec,
  STAGES,
  setGridBounds,
  type World,
} from "~/world";
import { BREATH_GENS } from "~/world/breath";
import { aimOf, entryOf, lapOf, SWIM, THROW, takeRow } from "~/world/dagon";
import { nearestEnemy, rollAsteroid, spawnBullet } from "~/world/factory";
import { isUnder, TIDE_GENS } from "~/world/mini-boss";
import { tick } from "~/world/tick";
import { hitRadius, SEEN } from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const [, trench] = STAGES;
const beat = (trench.flips ?? []).map((f) => ({ ...f, at: 0 }));
const mini = beat[0].mini as MiniBossSpec;
const none = { items: [], nextId: 1 };

const ticks = (w: World, n: number, steps = 1): World => {
  let out = w;
  for (let i = 0; i < n; i++) out = tick(out, steps, out.age * 16);
  return out;
};
const until = (w: World, there: (w: World) => boolean): World => {
  let out = w;
  for (let i = 0; !there(out); i++) {
    if (i > 5000) throw new Error("it never came");
    out = ticks(out, 1);
  }
  return out;
};
const patch = (
  w: World,
  id: number | null | undefined,
  over: Partial<LightCycle>,
): World => ({
  ...w,
  ships: {
    ...w.ships,
    items: w.ships.items.map((s) => (s.id === id ? { ...s, ...over } : s)),
  },
});
const body = (w: World) =>
  w.ships.items.find((s) => s.id === w.boss?.shipId) as LightCycle;
const pilot = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId) as LightCycle;
const people = (w: World) => w.ships.items.filter((s) => s.skin === mini.brood);
const pathOf = (w: World) => w.boss && body(w).stagePath?.kind;

/** The halfway fight of stage 2 on its own, with `wing` ships of the ambush. */
const flown = (over: Partial<MiniBossSpec> = {}, wing = false): World => {
  const flips = beat.map((f) => ({
    ...f,
    mini: { ...mini, ...over },
    ...(wing ? {} : { spawns: [] }),
  }));
  const bare = { entries: [], bones: [], structures: [], breath: -1000 };
  const stage = { ...trench, ...bare, flips };
  const run = buildRunConfig("fighter", "normal", "stage", stage);
  const w = until(
    initArcadeWorld(7 as Seed, run),
    (w) => w.flip?.phase === "fight",
  );
  return { ...w, asteroids: none, pickups: none };
};
/** One shot of the pilot, on the middle of him. */
const shotAt = (w: World, damage: number): World => {
  const { x, y } = body(w);
  const shot = {
    ...spawnBullet(1, pilot(w), x, y),
    ...{ x, y, vx: 0, vy: -1, damage },
  };
  return ticks({ ...w, bullets: { items: [shot], nextId: 2 } }, 1);
};
/** The first gen of his first form, or of his second. */
const inForm = (form: 0 | 1): World => {
  const up = until(flown(), (w) => pathOf(w) === "cling");
  return form ? until(spare(up, 0.45), (w) => pathOf(w) === "swim") : up;
};

test("he comes up when the wing is beaten, and nothing hurts him on his way", () => {
  const wing = flown({}, true);
  expect(ticks(wing, 5).boss).toBeNull();
  const ids = wing.flip?.ids ?? [];
  const items = wing.ships.items.filter((s) => !ids.includes(s.id));
  const w = ticks({ ...wing, ships: { ...wing.ships, items } }, 2);
  expect(w.boss?.mini?.name).toBe("FATHER DAGON");
  expect(w.run?.offer).toBeNull(); // the card waits for him
  expect(isUnder(body(w))).toBe(true);
  expect(nearestEnemy(pilot(w), w.ships.items, new Set())).toBeNull();
  const under = patch(w, w.controlledShipId, {
    x: body(w).x,
    y: body(w).y,
    invulnTime: 0,
  });
  const later = ticks(under, 20);
  expect(pilot(later).hp).toBe(pilot(under).hp);
  expect(body(shotAt(later, 999)).hp).toBe(mini.hp);
  expect(pathOf(ticks(w, TIDE_GENS + 2))).toBe("cling");
});

test("no blow skips his second form, and he does not go while he changes", () => {
  const w = shotAt(inForm(0), 999);
  expect(body(w).hp).toBe(mini.hp / 2);
  const late = { ...w, boss: w.boss && { ...w.boss, since: mini.stay } };
  const changing = ticks(late, 5);
  expect(body(changing).moult).toBeDefined();
  expect(pathOf(changing)).not.toBe("sink");
  const w2 = shotAt(
    until(w, (w) => pathOf(w) === "swim"),
    999,
  );
  expect(w2.boss?.dying).toBeDefined();
});

test("the card of the fight comes after him, and then the memo", () => {
  const [rock] = rollAsteroid(3 as Seed, 1);
  const w = spare(inForm(1), 0.001);
  const strewn = {
    ...w,
    asteroids: { items: [{ ...rock, x: 60 }], nextId: 2 },
  };
  const dying = until(strewn, (w) => w.boss?.dying !== undefined);
  expect(people(dying)).toHaveLength(0);
  expect(dying.asteroids.items).not.toHaveLength(0); // more would come at once
  expect(dying.run?.offer).toBeNull();
  // The wing is long gone, so the panel does not count it.
  expect(readObjective(dying)?.note).not.toContain("0 left");
  const paid = until(dying, (w) => w.boss === null);
  const card = ticks(paid, 1);
  expect(card.winner).toBeNull();
  expect(card.run?.offer).toHaveLength(3);
  const on = { ...card, run: card.run && { ...card.run, offer: null } };
  // The beat stands at 1,190 in the stage, and here at 0.
  const place = (trench.flips?.[0].at ?? 0) + 30;
  expect(lineFor({ ...on, scrollY: -place })).toBe("trench-memo-6");
  expect(lineFor({ ...dying, scrollY: -place })).toBeNull();
});

test("he speaks once, as he changes, and not again as he goes down", () => {
  let w = spare(
    until(flown({ stay: 900 }), (w) => pathOf(w) === "cling"),
    0.45,
  );
  const said: unknown[] = [null];
  while (w.boss) {
    w = spare(ticks(w, 5));
    const line = lineFor(w);
    if (w.boss && line !== said.at(-1)) said.push(line);
  }
  expect(said).toEqual([null, "trench-dagon", null]);
});

test("he leaves after his time, and the card is still paid", () => {
  const last = until(flown({ stay: 260 }), (w) => w.boss?.since === 259);
  expect(people(last)).toHaveLength(1);
  const w = until(last, (w) => pathOf(w) === "sink");
  const { hp } = body(w);
  expect(hp).toBeGreaterThan(0);
  expect(body(shotAt(w, 999)).hp).toBe(hp);
  const gone = ticks(w, TIDE_GENS + 2);
  expect(gone.boss).toBeNull();
  expect(people(gone)).toHaveLength(0);
  expect(gone.flip?.phase).toBe("resume");
  expect(gone.run?.offer).toHaveLength(3);
});

test("he goes down whole at both edges, and nobody comes in after him", () => {
  const edge = until(inForm(1), (w) => (lapOf(w)?.gens ?? 0) > SWIM.lap / 2);
  const falls = [{ x: 240, y: body(edge).y, left: 5, holds: true }];
  const alone = edge.ships.items.filter((s) => s.skin !== mini.brood);
  const late: World = {
    ...edge,
    ships: { ...edge.ships, items: alone },
    boss: edge.boss && { ...edge.boss, since: mini.stay, falls },
  };
  const down = ticks(late, 10);
  expect(pathOf(down)).toBe("sink");
  expect(seen(down)).toMatchObject({ bodies: [0, 2], rows: 0 });
  expect(people(down)).toHaveLength(0);
});

test("the ice falls where the water carries the pilot, and never unseen", () => {
  const w = inForm(0);
  const aside = patch(w, w.controlledShipId, { x: 60 });
  const thrown = until(aside, (w) => (w.boss?.falls?.length ?? 0) > 0);
  const [mark] = thrown.boss?.falls ?? [];
  const from = pilot(thrown);
  // Nobody steers, so only the water moves the pilot.
  const at = pilot(ticks(thrown, THROW.air - 2));
  expect(Math.abs(at.x - from.x)).toBeGreaterThan(20);
  expect(Math.hypot(at.x - mark.x, at.y - mark.y)).toBeLessThan(6);
  const top = { x: 240, y: ARENA.y0 };
  for (let k = 0; k < 6; k++)
    for (let i = 0; i < THROW.blocks; i++)
      expect(aimOf(w, top, k, i).y - THROW.reach).toBeGreaterThanOrEqual(
        ARENA.y0 + ARENA.h * SEEN,
      );
});

test("the ice hurts in its mark, when it is down, and nowhere else", () => {
  const w = inForm(0);
  const under = (aside: number, left: number): number => {
    const { x, y } = { x: 120, y: ARENA.y0 + 200 };
    const posed = patch(w, w.controlledShipId, {
      ...{ x: x + aside, y, vx: 0, vy: 0, invulnTime: 0, shield: 0 },
    });
    const falls = [{ x, y, left }];
    const out = ticks({ ...posed, boss: w.boss && { ...w.boss, falls } }, 2);
    return pilot(posed).hp - pilot(out).hp;
  };
  expect(under(0, 1)).toBeGreaterThan(0);
  expect(under(0, 9)).toBe(0);
  expect(under(THROW.reach + hitRadius(pilot(w)) + 4, 1)).toBe(0);
});

test("he shows his row before he goes, and a lap brings him home", () => {
  const shown = until(inForm(1), (w) => lapOf(w) !== null);
  const lap = lapOf(shown);
  if (!lap) throw new Error("no row");
  expect(lap.gens).toBeLessThanOrEqual(SWIM.set - SWIM.out + 1);
  expect(Math.abs(lap.y - pilot(shown).y)).toBeLessThan(3);
  const gone = until(shown, (w) => (lapOf(w)?.gens ?? 0) >= SWIM.lap / 2);
  // He is on the edge now, the far one from where he comes in.
  const out = entryOf(lap) === ARENA.x0 ? ARENA.x0 + ARENA.w : ARENA.x0;
  const off = Math.abs(body(gone).x - out);
  expect(Math.min(off, ARENA.w - off)).toBeLessThan(12);
  expect(Math.abs(body(gone).y - lap.y)).toBeLessThan(6);
  const over = (x: number) => placesOf({ ...body(gone), x });
  expect(over(ARENA.x0 + 2)).toEqual([0, ARENA.w]);
  expect(over(ARENA.x0 + ARENA.w - 2)).toEqual([0, -ARENA.w]);
  expect(people(ticks(gone, 2))).toHaveLength(2);
  const home = until(gone, (w) => lapOf(w) === null);
  expect(Math.abs(body(home).x - (ARENA.x0 + ARENA.w / 2))).toBeLessThan(14);
  expect(placesOf(body(home))).toEqual([0]);
});

test("he comes in at the back of the pilot, and in sight", () => {
  const w = inForm(1);
  const { x } = body(w);
  const top = ARENA.y0;
  expect(entryOf(takeRow(w, { x, y: 60 }, { x: x + 40, y: top }))).toBe(
    ARENA.x0 + ARENA.w,
  );
  const row = takeRow(w, { x, y: 60 }, { x: x - 40, y: top });
  expect(entryOf(row)).toBe(ARENA.x0);
  expect(row.y - SWIM.reach).toBeGreaterThanOrEqual(top + ARENA.h * SEEN);
});

/** What the screen shows of him: his bodies, his ice, and his signs. */
const seen = (world: World) => {
  const look = { cellPx: 1, now: 500, world, showHp: false, detail: 1 };
  const f = createOverlay().build(look);
  const signs = Array.from({ length: f.count }, (_, i) =>
    f.instances.subarray(
      i * FLOATS_PER_INSTANCE,
      (i + 1) * FLOATS_PER_INSTANCE,
    ),
  ).flatMap(([, , , , , shape, layer]) =>
    shape === SHAPE.sign ? [Math.floor(layer)] : [],
  );
  const count = (sign: number) => signs.filter((s) => s === sign).length;
  return {
    bodies: f.ships.counts.dagon,
    ice: f.aloft,
    marks: count(SIGN.shadow),
    rows: count(SIGN.row),
  };
};

test("the screen shows his marks, his row, and his body at both edges", () => {
  const up = inForm(0);
  expect(seen(up)).toMatchObject({ ice: 0, marks: 0, rows: 0 });
  const thrown = until(up, (w) => w.boss?.falls?.length === THROW.blocks);
  expect(seen(thrown)).toMatchObject({ ice: 3, marks: 3, rows: 0 });
  const swims = inForm(1);
  expect(seen(swims)).toMatchObject({ ice: 0, rows: 0 });
  const shown = until(swims, (w) => (lapOf(w)?.gens ?? -99) > -20);
  expect(seen(shown).rows).toBe(1);
  const edge = until(shown, (w) => (lapOf(w)?.gens ?? 0) >= SWIM.lap / 2);
  expect(seen(edge)).toMatchObject({ bodies: [0, 2], rows: 1 });
  const dead = shotAt(spare(edge, 0.001), 999);
  expect(dead.boss?.dying).toBeDefined();
  expect(seen(dead)).toMatchObject({ rows: 0 });
});

test("a shot at one edge hits the part of him that is there", () => {
  const w = until(
    spare(inForm(1), 0.45),
    (w) => (lapOf(w)?.gens ?? 0) >= SWIM.lap / 2,
  );
  const s = body(w);
  const far = s.x < ARENA.x0 + ARENA.w / 2 ? -8 : 8; // over the edge from him
  const x = s.x < ARENA.x0 + ARENA.w / 2 ? ARENA.x0 + ARENA.w + far : far;
  const shot = {
    ...spawnBullet(1, pilot(w), s.x, s.y),
    ...{ x, y: s.y, vx: 0, vy: -1, bounces: 0 },
  };
  const hit = ticks({ ...w, bullets: { items: [shot], nextId: 2 } }, 1);
  expect(body(hit).hp).toBeLessThan(s.hp);
});

test("his people come with him, and there are never many", () => {
  let most = 0;
  let w = inForm(0);
  for (let i = 0; i < 3 * BREATH_GENS; i++) {
    w = spare(ticks(w, 1), i > 400 ? 0.45 : 1);
    most = Math.max(most, people(w).length);
  }
  expect(most).toBe(SWIM.most);
});

test("in a tall window he stands lower, where shots reach him", () => {
  const wide = body(inForm(0)).y - ARENA.y0;
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, stageWindow(390, 844));
  expect(body(inForm(0)).y - ARENA.y0).toBeGreaterThan(wide + 40);
});

test("rocks and pads do not touch him", () => {
  const w = inForm(0);
  const { x, y } = body(w);
  const [rock] = rollAsteroid(3 as Seed, 1);
  const asteroids = { items: [{ ...rock, x, y, size: 12 }], nextId: 2 };
  const out = ticks({ ...w, asteroids }, 3);
  expect(body(out).hp).toBe(mini.hp);
  expect(Math.abs(body(out).x - x)).toBeLessThan(1);
  const { x: px, y: py } = CENTER_PAD;
  const on = patch(w, w.boss?.shipId, { x: px, y: py + 4, hitCooldown: 0 });
  expect(body(ticks(on, 1)).hp).toBe(mini.hp);
});
