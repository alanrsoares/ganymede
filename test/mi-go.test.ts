// The Mi-Go, the mini-boss of stage 1: the dead ship that it picks apart stops
// every shot, it gets smaller with each throw, and the last piece is a shield.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { spare } from "~/gallery/autopilot";
import { deadHull, migoTell } from "~/render/overlay/migo";
import { DARK } from "~/render/overlay/ships";
import { NO_MEMORY, remember } from "~/runtime/marks";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { lineFor } from "~/ui/lines";
import {
  type Bullet,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type LightCycle,
  type MiniBossSpec,
  STAGES,
  setGridBounds,
  type World,
} from "~/world";
import { bonesOn, stops } from "~/world/bones";
import {
  BUDS,
  DEAD,
  deadShipOf,
  SHIELD,
  sideAt,
  TELL_GENS,
  thrownBy,
  VOLLEYS,
  windUp,
} from "~/world/migo";
import { TIDE_GENS } from "~/world/mini-boss";
import { stageTravelled } from "~/world/stage";
import { tick } from "~/world/tick";
import { SEEN } from "~/world/tuning";
import { ARENA, type DeadShip, DRONE_KIND } from "~/world/types";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const TEMPO = 52; // gens a second
const stageOne = STAGES[0];
const entry = stageOne.entries.find((e) => e.mini);
const mini = entry?.mini as MiniBossSpec;

const ticks = (w: World, n: number, steps = 1): World => {
  let out = w;
  for (let i = 0; i < n; i++) out = tick(out, steps, out.age * 16);
  return out;
};
const until = (w: World, there: (w: World) => boolean, steps = 1): World => {
  let out = w;
  for (let i = 0; !there(out); i++) {
    if (i > 5000) throw new Error("it never came");
    out = ticks(out, 1, steps);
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
const pilot = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId) as LightCycle;
const body = (w: World) =>
  w.ships.items.find((s) => s.id === w.boss?.shipId) as LightCycle;
const buds = (w: World) => w.ships.items.filter((s) => s.skin === mini.brood);
const dead = (w: World) => deadShipOf(w) as DeadShip;
const kind = (w: World) => body(w)?.stagePath?.kind;
const age = (w: World) => body(w).stagePath?.age ?? 0;
const theirs = (w: World) =>
  w.bullets.items.filter((b) => b.owner === w.boss?.shipId);

/** The aisle with the Mi-Go alone, and one formation after it. */
const flown = (over: Partial<MiniBossSpec> = {}): World => {
  const after = { ...stageOne.entries[0], at: 60, drop: undefined };
  const entries = [{ ...entry, at: 0, mini: { ...mini, ...over } }, after];
  const bare = { bones: [], belts: [], structures: [], flips: [] };
  const run = buildRunConfig("fighter", "normal", "stage", {
    ...stageOne,
    ...bare,
    entries,
  } as typeof stageOne);
  return until(initArcadeWorld(7 as Seed, run), (w) => Boolean(w.boss));
};
const picking = () => until(flown(), (w) => kind(w) === "pick");
const carrying = () =>
  until(spare(picking(), 0.45), (w) => kind(w) === "carry");

/** A shot of the pilot that goes straight up at `x`, from under the dead ship. */
const shotAt = (w: World, x: number): World => {
  const shot: Bullet = {
    ...({} as Bullet),
    id: 90000,
    x,
    y: dead(w).y + 40,
    vx: 0,
    vy: -5,
    team: pilot(w).colorName,
    rgb: pilot(w).color,
    damage: 1,
    owner: pilot(w).id,
    angle: 0,
    life: 60,
    bounces: 0,
    kind: 0,
  };
  return { ...w, bullets: { ...w.bullets, items: [shot] } };
};

test("the dead ship stops a shot from each side, and beside it is open", () => {
  const w = picking();
  const { x, y, size } = dead(w);
  const bones = bonesOn(w);
  // The whole way of a shot across it, a step at a time.
  const meets = (at: number, vy: number) =>
    [-3, -2, -1, 0, 1, 2, 3].some((n) =>
      bones.some((b) => stops(b, { x: at, y: y + n * vy, vx: 0, vy }, 1)),
    );
  expect(size).toBe(DEAD.whole);
  for (const off of [-0.85, 0, 0.85]) {
    expect(meets(x + off * size, -5)).toBe(true);
    expect(meets(x + off * size, 5)).toBe(true);
  }
  expect(meets(x + size * 1.2, -5)).toBe(false);
  expect(meets(x - size * 1.2, -5)).toBe(false);
});

test("a shot at the Mi-Go hurts it from beside the wreck, not through it", () => {
  const w = until(picking(), (w) => age(w) === 60);
  const lost = (x: number) => {
    const next = ticks(shotAt(w, x), 30);
    return body(w).hp - body(next).hp;
  };
  expect(lost(body(w).x + 4)).toBeGreaterThan(0);
  expect(lost(dead(w).x)).toBe(0);
});

test("it hangs clear of the wreck on one side, and then on the other", () => {
  let w = picking();
  const sides = new Set<number>();
  for (let i = 0; i < 520; i++) {
    w = ticks(patch(w, w.controlledShipId, { invulnTime: 900 }), 1);
    if (Math.abs(body(w).x - dead(w).x) > DEAD.aside - 4)
      sides.add(Math.sign(body(w).x - dead(w).x));
  }
  expect(sides).toEqual(new Set([-1, 1]));
  expect(sideAt(VOLLEYS[0].first + 5)).toBe(sideAt(0));
});

test("each throw takes a piece of the wreck, and it never gets larger", () => {
  let w = picking();
  let last = dead(w).size;
  for (let i = 0; i < 700; i++) {
    w = ticks(patch(w, w.controlledShipId, { invulnTime: 900 }), 1);
    expect(dead(w).size).toBeLessThanOrEqual(last);
    last = dead(w).size;
  }
  expect(last).toBeLessThan(DEAD.whole - 6);
  expect(last).toBeGreaterThanOrEqual(DEAD.bare);
});

test("it holds up each piece before it throws, and it throws where you look", () => {
  for (const [form, { first, every }] of VOLLEYS.entries()) {
    expect(first - TELL_GENS).toBeGreaterThan(TEMPO / 2);
    expect(windUp(form, first - TELL_GENS)).toBe(0);
    expect(windUp(form, first - 1)).toBeGreaterThan(0.9);
    expect(windUp(form, first + every - 1)).toBeGreaterThan(0.9);
    expect(thrownBy(form, first - 1)).toBe(0);
    expect(thrownBy(form, first)).toBe(1);
  }
  for (const h of [DEFAULT_GRID_H, 400]) {
    setGridBounds(h > 300 ? 210 : DEFAULT_GRID_W, h);
    const w = picking();
    const from = body(w).y - ARENA.y0;
    expect(from).toBeGreaterThan(ARENA.h * SEEN);
  }
});

test("a throw is a fan at the pilot, and the wreck stops what goes into it", () => {
  const before = until(picking(), (w) => age(w) === VOLLEYS[0].first - 1);
  const at = body(before);
  const [ax, ay] = [dead(before).x - at.x, dead(before).y - at.y];
  // The pilot stands in the shadow of the wreck, and then out of it.
  const thrown = (x: number, y: number) => {
    const w = patch(before, before.controlledShipId, { x, y, vx: 0, vy: 0 });
    return ticks(w, 1);
  };
  const hid = thrown(at.x + ax * 2.4, at.y + ay * 2.4);
  expect(theirs(hid)).toHaveLength(VOLLEYS[0].shots);
  const reach = (w: World) =>
    theirs(ticks(w, 60)).filter((b) => b.y > dead(w).y + 12).length;
  expect(reach(hid)).toBeLessThan(VOLLEYS[0].shots);
  const open = thrown(at.x + 60, at.y + 170);
  expect(reach(open)).toBe(VOLLEYS[0].shots);
});

test("the last piece is a shield that swings, and it covers it only at times", () => {
  let w = carrying();
  expect(dead(w).size).toBe(SHIELD.size);
  let covered = 0;
  for (let i = 0; i < SHIELD.every; i++) {
    w = ticks(patch(w, w.controlledShipId, { invulnTime: 900 }), 1);
    const far = Math.hypot(dead(w).x - body(w).x, dead(w).y - body(w).y);
    expect(far).toBeCloseTo(SHIELD.far, 0);
    if (Math.abs(dead(w).x - body(w).x) < SHIELD.size / 2) covered += 1;
  }
  expect(covered / SHIELD.every).toBeGreaterThan(0.1);
  expect(covered / SHIELD.every).toBeLessThan(0.5);
});

/** How often a pilot who stands at one place for 500 gens is hit there. */
const hitsAt = (start: World, x: number, y: number): number => {
  const stand = { x, y, vx: 0, vy: 0, hp: 9, maxHp: 9, invulnTime: 0 };
  let w = start;
  let hits = 0;
  for (let i = 0; i < 500; i++) {
    w = ticks(patch(w, w.controlledShipId, { ...stand, shield: 0 }), 1);
    if (pilot(w).hp < 9) hits += 1;
  }
  return hits;
};

test("who stays in the open is hit in each form, and the wreck is cover", () => {
  const y = ARENA.y0 + ARENA.h * 0.8;
  const mid = ARENA.x0 + ARENA.w / 2;
  expect(hitsAt(picking(), mid + 60, y)).toBeGreaterThan(0);
  expect(hitsAt(carrying(), mid + 60, y)).toBeGreaterThan(0);
  const w = picking();
  expect(hitsAt(w, dead(w).x, y)).toBe(0);
});

test("its small ones come on both sides, and never more than two", () => {
  let w = until(picking(), (w) => buds(w).length > 0);
  expect(buds(w)).toHaveLength(BUDS.most);
  const [a, b] = buds(w).map((s) => s.x - ARENA.x0 - ARENA.w / 2);
  expect(a * b).toBeLessThan(0);
  for (let i = 0; i < 420; i++) {
    w = ticks(patch(w, w.controlledShipId, { invulnTime: 900 }), 1);
    expect(buds(w).length).toBeLessThanOrEqual(BUDS.most);
  }
});

test("the wreck moves without a jump from the first gen to the last", () => {
  let w = flown({ stay: 620 });
  let last = dead(w);
  while (w.boss) {
    w = ticks(patch(w, w.controlledShipId, { invulnTime: 900 }), 1);
    const next = deadShipOf(w);
    if (!next) break;
    // It falls away fast at the end.
    const most = kind(w) === "sink" ? 9 : 6;
    expect(Math.hypot(next.x - last.x, next.y - last.y)).toBeLessThan(most);
    last = next;
  }
  expect(last.y).toBeGreaterThan(ARENA.y0 + ARENA.h);
  const torn = until(spare(picking(), 0.45), (w) => !!body(w).moult);
  let was = dead(torn);
  until(torn, (w) => {
    const is = dead(w);
    expect(Math.hypot(is.x - was.x, is.y - was.y)).toBeLessThan(6);
    was = is;
    return kind(w) === "carry" && age(w) > 30;
  });
});

test("the picture has it as a dark hull of the pilot's own kind", () => {
  const w = ticks(picking(), 60);
  const hull = deadHull(w) as LightCycle;
  expect(hull.archetype).toBe("fighter");
  expect(hull.skin).toBeUndefined();
  expect(hull.color).toEqual(DARK);
  expect([hull.x, hull.y]).toEqual([dead(w).x, dead(w).y]);
  expect(migoTell(w)?.hold).toBeGreaterThan(0);
  expect(deadHull({ ...w, boss: null })).toBeNull();
});

test("to wait below the wreck is not to wait behind the bones", () => {
  let w = picking();
  let memory = NO_MEMORY;
  for (let i = 0; i < 200; i++) {
    const { x, y } = { x: dead(w).x, y: dead(w).y + 60 };
    const stand = { x, y, vx: 0, vy: 0, invulnTime: 900 };
    const next = ticks(patch(w, w.controlledShipId, stand), 1);
    memory = remember(memory, w, next);
    w = next;
  }
  expect(memory.marks).toEqual({});
});

test("the voice speaks as it comes", () => {
  expect(lineFor(flown())).toBe("approach-mi-go");
});

test("the window waits, and it pays what the wave before it did", () => {
  const w = carrying();
  const at = stageTravelled(w);
  expect(stageTravelled(ticks(w, 100))).toBe(at);
  const over = until(
    patch(spare(w, 0.002), w.controlledShipId, {
      x: body(w).x + 40,
      y: body(w).y + 90,
      invulnTime: 900,
    }),
    (w) => w.pickups.items.some((p) => p.kind === DRONE_KIND),
  );
  expect(over.stageDrops).toHaveLength(0);
});

test("it leaves after its time, and its small ones too", () => {
  const w = until(flown({ stay: 260 }), (w) => kind(w) === "sink");
  const gone = until(ticks(w, TIDE_GENS), (w) => !w.boss);
  expect(buds(gone)).toHaveLength(0);
  expect(deadShipOf(gone)).toBeNull();
  expect(bonesOn(gone)).toHaveLength(0);
});

test("a slow screen misses no throw", () => {
  const shots = (steps: number): number => {
    let w = picking();
    let n = 0;
    while (age(w) < 300) {
      const seen = new Set(w.bullets.items.map((b) => b.id));
      w = ticks(patch(w, w.controlledShipId, { invulnTime: 900 }), 1, steps);
      n += theirs(w).filter((b) => !seen.has(b.id)).length;
    }
    return n;
  };
  expect(shots(5)).toBe(shots(1));
});
