import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { shadesOf } from "~/render/overlay/gaze";
import { stageWindow } from "~/render/view";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARCHETYPES,
  ARENA,
  type Archetype,
  type Asteroid,
  BURST_ROCK,
  type Bullet,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_THREE,
  STAGE_TWO,
  STAGES,
  type StageScript,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { beltStep, WAY } from "~/world/belts";
import { iceShuts } from "~/world/breath";
import { GAZE, shaded } from "~/world/gaze";
import { SCROLL_FIELD_W, SCROLL_RATE } from "~/world/scroll";
import { tick } from "~/world/tick";
import { hitRadius } from "~/world/tuning";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const DESK = stageWindow(1280, 800);
const PHONE = { w: 210, h: 400 };
/** The tallest window that a phone gets. */
const TALL = stageWindow(390, 900);
const WINDOWS = [DESK, PHONE, TALL];
const WITH_BELT = [STAGE_ONE, STAGE_TWO, STAGE_THREE];

const beltOf = ({ belts = [] }: StageScript) => {
  if (!belts[0]) throw new Error("no belt");
  return belts[0];
};

/** The stage with nothing in it but its belts, and its breath. */
const bare = (stage: StageScript): StageScript => ({
  ...stage,
  entries: [],
  flips: [],
  structures: [],
  bones: [],
  choice: undefined,
  cruise: undefined,
  looks: undefined,
  landing: undefined,
  boss: undefined,
});

/** A pilot here, `ahead` cells before the belt comes on. `deep` is its line, as
 * a share of the window. */
const start = (
  stage: StageScript,
  {
    window = DESK,
    hull = "heavy" as Archetype,
    seed = 7,
    x = 240,
    deep = 0.78,
    ahead = 2,
  },
): World => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const run = buildRunConfig(hull, "normal", "stage", stage);
  const w = initArcadeWorld(seed as Seed, run);
  const scrollY = ahead - beltOf(stage).at;
  const items = w.ships.items.map((s) => ({
    ...{ ...s, x, y: scrollY + window.h * deep },
    ...{ shield: 0, maxShield: 0 },
  }));
  const age = -scrollY / SCROLL_RATE;
  const at = { ...w, age, scrollY, ships: { ...w.ships, items } };
  syncField(at);
  return at;
};
const pilotOf = (w: World) => {
  const pilot = w.ships.items.find((s) => s.id === w.controlledShipId);
  if (!pilot) throw new Error("no pilot");
  return pilot;
};
/** The pilot steers, does not shoot if not told to, and no shield of time
 * helps. */
const fly = (w: World, sx = 0, steps = 1, sy = 0, space = false): World => {
  const items = w.ships.items.map((s) => ({ ...s, invulnTime: 0 }));
  const controlKeys = { ...w.controlKeys, space, sx, sy };
  return tick({ ...w, controlKeys, ships: { ...w.ships, items } }, steps, 0);
};
const beltRocks = (w: World): readonly Asteroid[] =>
  w.asteroids.items.filter((r) => r.moored);

/** The left edge of what a phone shows, which slides with the pilot (`pan` in
 * runtime/frame.ts). */
const phoneLeft = (x: number): number =>
  (SCROLL_FIELD_W - PHONE.w) * (x / SCROLL_FIELD_W);
/** Gens that a person needs to see a belt and turn. */
const REACTS = 52;

type Turn = readonly [sx: number, sy: number];

/** The open places of the belt as it lies now, from left to right. */
const waysOf = (w: World): readonly (readonly [number, number])[] => {
  const rocks = beltRocks(w)
    .map(({ x, size }) => [x - size, x + size] as const)
    .toSorted((a, b) => a[0] - b[0]);
  const ways: [number, number][] = [];
  let end = 0;
  for (const [left, right] of [...rocks, [SCROLL_FIELD_W, 0] as const]) {
    if (left - end > 4) ways.push([end, left]);
    end = Math.max(end, right);
  }
  return ways;
};

/** To the nearest way that this pilot can see, first to one that is wide. The
 * pilot flies up through it, but waits below one that is narrow or that shuts. */
const turnsTo = (w: World): Turn => {
  const pilot = pilotOf(w);
  const r = hitRadius(pilot);
  const rocks = beltRocks(w);
  const low = Math.max(...rocks.map((k) => k.y + k.size));
  const high = Math.min(...rocks.map((k) => k.y - k.size));
  if (rocks.length === 0 || high > pilot.y + r) return [0, 0];
  const isWide = (wide: number) => wide > WAY / 2 + r;
  const view = phoneLeft(pilot.x);
  const [way] = waysOf(w)
    .filter(([left, right]) => right > view && left < view + PHONE.w)
    .map(([left, right]) => ({ x: (left + right) / 2, wide: right - left }))
    .map((at) => ({ ...at, far: Math.abs(at.x - pilot.x) }))
    .toSorted((a, b) => +isWide(b.wide) - +isWide(a.wide) || a.far - b.far);
  const inWay = way && way.far < way.wide / 2 - r - 2;
  const shuts = iceShuts(w, 1) > iceShuts(w);
  const goes = inWay && isWide(way.wide) && !shuts;
  const near = low + 12 > pilot.y - r;
  const sx = way ? Math.max(-1, Math.min(1, (way.x - pilot.x) / 4)) : 0;
  return [sx, goes ? -1 : near ? 1 : 0];
};

/** Until the belt has gone by. A hull mends itself, so count what it lost on
 * the way. */
const passes = (from: World, steer: (w: World) => Turn) => {
  let w = from;
  let lost = 0;
  const gens = (ARENA.h + 60) / SCROLL_RATE;
  for (let i = 0; i < gens; i++) {
    const [sx, sy] = i < REACTS ? [0, 0] : steer(w);
    const { hp } = pilotOf(w);
    w = fly(w, sx, 1, sy);
    lost += Math.max(0, hp - pilotOf(w).hp);
  }
  return { to: w, lost };
};

/** Each belt in each window. A flight is slow, so no test flies them all. */
const VIEWS = WITH_BELT.flatMap((stage) =>
  WINDOWS.map((window) => ({
    name: stage.name,
    high: window.h,
    stage,
    window,
  })),
);
const SEEDS = Array.from({ length: 24 }, (_, i) => i * 37 + 1);
test.each(VIEWS.flatMap((v) => ARCHETYPES.map((hull) => ({ ...v, hull }))))(
  "a $hull that holds fire finds a way in $name, $high high",
  ({ stage, window, hull }) => {
    for (const [i, seed] of SEEDS.entries()) {
      const x = 12 + ((SCROLL_FIELD_W - 24) * i) / (SEEDS.length - 1);
      const deep = ((i * 5) % SEEDS.length) / (SEEDS.length - 1);
      const from = start(bare(stage), { window, hull, seed, x, deep });
      const { to, lost } = passes(from, turnsTo);
      const at = `${seed} from ${x}, ${deep}`;
      const last = Math.min(...beltRocks(to).map((k) => k.y - k.size));
      expect(last, at).toBeGreaterThan(to.scrollY + ARENA.h); // it has gone by
      expect(lost, at).toBe(0);
    }
  },
);

test.each(VIEWS)(
  "a pilot at the top edge has time to leave in $name, $high high",
  ({ stage, window }) => {
    for (const deep of [0, 0.04, 0.08])
      for (let x = 12; x < SCROLL_FIELD_W; x += 48) {
        const from = start(bare(stage), { window, x, deep });
        expect(passes(from, turnsTo).lost, `${x}, ${deep}`).toBe(0);
      }
  },
);

test("a pilot who lets it come is hit once, and is held nowhere", () => {
  for (const stage of WITH_BELT)
    for (const x of [6, 60, 200, 440, 474]) {
      let on = start(bare(stage), { x, hull: "scout" });
      const none = { ...bare(stage), belts: [] };
      const config = buildRunConfig("scout", "normal", "stage", none);
      let free: World = { ...on, config };
      let hits = 0;
      for (let i = 0; i < (ARENA.h + 60) / SCROLL_RATE; i++) {
        const { hp } = pilotOf(on);
        [on, free] = [fly(on), fly(free)];
        if (pilotOf(on).hp < hp) hits += 1;
      }
      expect(hits, `${stage.name} ${x}`).toBe(1);
      // It is where it would be with no belt in the way.
      const [here, there] = [pilotOf(on), pilotOf(free)];
      expect([here.x, here.y]).toEqual([there.x, there.y]);
    }
});

test("a phone shows a way through each belt, wherever the pilot is", () => {
  for (const stage of WITH_BELT) {
    const { ways } = beltOf(stage);
    for (let left = 0; left <= SCROLL_FIELD_W - PHONE.w; left++) {
      const seen = ways.map(
        (x) =>
          Math.min(x + WAY / 2, left + PHONE.w) - Math.max(x - WAY / 2, left),
      );
      expect(Math.max(...seen), `${stage.name} ${left}`).toBeGreaterThan(40);
    }
  }
});

test("the ways are of one size in each run, and no other place is open", () => {
  for (const stage of WITH_BELT)
    for (const seed of SEEDS) {
      const before = start(bare(stage), { seed, ahead: 0 });
      const rocks = beltRocks(beltStep({ ...before, scrollY: 9e9 }, before));
      const wall = rocks
        .map(({ x, size }) => [x - size, x + size])
        .toSorted((a, b) => a[0] - b[0]);
      let end = 0;
      const open: number[] = [];
      for (const [left, right] of wall) {
        if (left - end > 4) open.push(left - end);
        end = Math.max(end, right);
      }
      expect(open).toHaveLength(beltOf(stage).ways.length);
      expect(Math.min(...open)).toBeGreaterThanOrEqual(WAY);
      expect(Math.max(...open)).toBeLessThan(WAY + 6);
      expect(end).toBeGreaterThan(SCROLL_FIELD_W - 4);
    }
});

test("the breath shuts the wall of ice, and opens it again above the pilot", () => {
  for (const window of WINDOWS) {
    let w = start(bare(STAGE_TWO), { window, x: 150 });
    const open: number[] = [];
    while (beltRocks(w).length === 0) w = fly(w);
    const line = pilotOf(w).y - w.scrollY;
    while (Math.max(...beltRocks(w).map((r) => r.y)) - w.scrollY < line) {
      open.push(Math.max(0, ...waysOf(w).map(([left, right]) => right - left)));
      w = fly(w);
    }
    expect(open[0]).toBeGreaterThanOrEqual(WAY);
    // Shut from wall to wall: no hole beside the walls either.
    const shut = open.indexOf(0);
    expect(shut).toBeGreaterThan(0);
    expect(Math.max(...open.slice(shut))).toBeGreaterThan(WAY - 4);
  }
});

test("a belt lies and moves the same at each step", () => {
  const at = (steps: number): readonly number[][] => {
    let w = start(bare(STAGE_TWO), {});
    for (let i = 0; i < 420; i += steps) w = fly(w, 0, steps);
    return beltRocks(w).map(({ x, y }) => [x, y]);
  };
  const [one, three] = [at(1), at(3)];
  expect(one.length).toBeGreaterThan(30);
  three.forEach(([x, y], i) => {
    expect(x).toBeCloseTo(one[i][0], 6);
    expect(y).toBeCloseTo(one[i][1], 6);
  });
});

/** A shot at the first rock of the belt, from below. */
const shotAt = (w: World, owner: number, damage: number): Bullet =>
  ({
    ...{ id: 900, owner, damage, vx: 0, vy: -3, angle: Math.PI, life: 99 },
    ...{ x: beltRocks(w)[0].x, y: beltRocks(w)[0].y + 20, bounces: 1 },
    ...{ team: "x", rgb: [1, 1, 1] },
  }) as unknown as Bullet;

test("shots wear a rock of a belt, and it falls to dust that harms nobody", () => {
  let w = start(bare(STAGE_ONE), { ahead: 0.2 });
  w = fly(w);
  const all = beltRocks(w).length;
  const hit = (damage: number): World => {
    let v: World = {
      ...w,
      bullets: { items: [shotAt(w, 1, damage)], nextId: 901 },
    };
    for (let i = 0; i < 12; i++) v = fly(v);
    return v;
  };
  const worn = hit(1);
  expect(beltRocks(worn)).toHaveLength(all);
  expect(beltRocks(worn)[0].hp).toBe(beltRocks(w)[0].maxHp - 1);
  const down = hit(99);
  expect(beltRocks(down)).toHaveLength(all - 1);
  expect(down.projectiles.items).toEqual([]);
  expect(down.bursts.items.some((b) => b.kind === BURST_ROCK)).toBe(true);
});

test("a pilot who only shoots breaks a way through each belt", () => {
  for (const stage of WITH_BELT)
    for (const window of [DESK, PHONE])
      for (const hull of ARCHETYPES) {
        let w = start(bare(stage), { window, hull, x: 200 });
        const all = beltRocks(fly(w, 0, 6)).length;
        let lost = 0;
        for (let i = 0; i < (ARENA.h + 60) / SCROLL_RATE; i++) {
          const { hp } = pilotOf(w);
          w = fly(w, 0, 1, 0, true);
          lost += Math.max(0, hp - pilotOf(w).hp);
        }
        expect(lost, `${stage.name} ${hull} ${window.h}`).toBe(0);
        expect(beltRocks(w).length).toBeLessThan(all);
      }
});

/** The eye looks at two rocks, one over the other. The pilot stands under them,
 * or beside them. */
const underRock = (aside: number, steps: number) => {
  let w = start(bare(STAGE_THREE), {});
  while (beltRocks(w).length === 0) w = fly(w);
  for (let i = 0; i < 200; i++) w = fly(w);
  const rock = beltRocks(w)[2];
  const items = w.ships.items.map((s) => ({ ...s, x: rock.x + aside }));
  const look = { x: rock.x, t: 0, warn: 6 };
  const over = { ...rock, id: 0, y: rock.y - 40 };
  const two = { ...w.asteroids, items: [over, rock] };
  w = { ...w, looks: [look], asteroids: two, ships: { ...w.ships, items } };
  const before = pilotOf(w).hp;
  let least = before;
  const lit = (gens: number) => {
    for (let i = 0; i < gens; i += steps) {
      w = fly(w, 0, steps);
      least = Math.min(least, pilotOf(w).hp);
    }
  };
  lit(6 + GAZE.burn - 2 * steps);
  const during = beltRocks(w).length;
  lit(3 * steps + GAZE.fade);
  const after = beltRocks(w).map((r) => r.id === rock.id);
  return { during, after, lost: before - least };
};
test.each([1, 2])(
  "the eye burns one rock and not the pilot under it, %d gens a tick",
  (steps) => {
    expect(underRock(0, steps)).toEqual({
      during: 2,
      after: [true], // the lower one lay in the shadow of the first
      lost: 0,
    });
    // Beside the rock the light finds the pilot.
    expect(underRock(20, steps).lost).toBeGreaterThan(0.4);
  },
);

test("the shadow is drawn where the pilot is safe", () => {
  start(bare(STAGE_THREE), {});
  const y = (deep: number) => ARENA.y0 + deep;
  const rocks = [
    { x: 100, y: y(80), size: 15 },
    { x: 124, y: y(90), size: 12 },
    { x: 118, y: y(ARENA.h + 30), size: 15 }, // it has gone by
    { x: 90, y: y(-40), size: 15 }, // it is not in yet
  ];
  const look = { x: 110, t: 60, warn: 60 };
  const shades = shadesOf(look, rocks);
  for (let x = 110 - GAZE.half + 0.5; x < 110 + GAZE.half; x++)
    for (const deep of [70, 85, 100, 200])
      expect(
        shades.filter((s) => x > s.left && x < s.right && y(deep) > s.top)
          .length,
        `${x} ${deep}`,
      ).toBe(shaded(rocks, { x, y: y(deep) }) ? 1 : 0);
});

/** Is a cell clear of the belt, which is on a screen for this long? */
const isClear = (stage: StageScript, cell: number, long: number): boolean => {
  const { at } = beltOf(stage);
  return cell < at || cell > at + long;
};
test("a belt keeps clear of the beats of its stage", () => {
  expect(STAGE_FOUR.belts).toBeUndefined();
  expect(STAGES.flatMap((s) => s.belts ?? [])).toHaveLength(3);
  for (const stage of WITH_BELT) {
    const { flips = [], landing, entries } = stage;
    const { size, rows } = beltOf(stage);
    // 1730: what the pilot of stage 2 hears alone.
    const beats = [...flips.map((f) => f.at), landing?.at ?? 1730, 1730];
    const long = TALL.h + size * (1.5 * rows + 1);
    for (const at of beats)
      expect(isClear(stage, at, long), `${stage.name} ${at}`).toBe(true);
    // The singer comes when the belt is under its seal.
    const singers = entries.filter((e) => e.calls).map((e) => e.at);
    for (const at of singers)
      expect(isClear(stage, at, 180), `${stage.name} ${at}`).toBe(true);
  }
});
