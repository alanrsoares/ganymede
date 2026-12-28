// The Hound of Tindalos, the mini-boss of the halfway fight in stage 3: smoke in
// a corner comes first, then it goes along its line and into another angle, and
// after its change it is a pack of three with one bar.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { spare } from "~/gallery/autopilot";
import { createOverlay } from "~/render/overlay";
import { FLOATS_PER_INSTANCE } from "~/render/overlay/frame";
import { SHAPE, SIGN } from "~/render/sprites";
import { stageWindow } from "~/render/view";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { clipOf, lineFor } from "~/ui/lines";
import {
  ARCHETYPES,
  ARENA,
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  type HoundRun,
  initArcadeWorld,
  type LightCycle,
  type MiniBossSpec,
  STAGES,
  setGridBounds,
  type World,
} from "~/world";
import { nearestEnemy, spawnBullet } from "~/world/factory";
import { cornersOf, LINE, offLine, PACE, runsOf } from "~/world/hound";
import { isUnder, TIDE_GENS } from "~/world/mini-boss";
import { tick } from "~/world/tick";
import { SEEN } from "~/world/tuning";
import { secondsOf } from "../scripts/lib/speakers";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const [, , stageThree] = STAGES;
const beat = (stageThree.flips ?? []).map((f) => ({ ...f, at: 0 }));
const mini = beat[0].mini as MiniBossSpec;
const none = { items: [], nextId: 1 };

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
const pack = (w: World) => w.ships.items.filter((s) => s.skin === "hound");
const body = (w: World) =>
  pack(w).find((s) => s.id === w.boss?.shipId) as LightCycle;
const pilot = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId) as LightCycle;
const ageOf = (w: World): number => body(w).stagePath?.age ?? 0;
/** The lines of a wave, without the three ways that the first one splits. */
const wave = (w: World): readonly HoundRun[] =>
  (w.boss?.runs ?? []).filter((r) => r.out > r.smoke);

/** The halfway fight of stage 3 with the Hound alone. */
const flown = (over: Partial<MiniBossSpec> = {}): World => {
  const flips = beat.map((f) => ({
    ...f,
    mini: { ...mini, ...over },
    spawns: [],
  }));
  const bare = { entries: [], structures: [], breath: undefined };
  const stage = { ...stageThree, ...bare, flips };
  const run = buildRunConfig("fighter", "normal", "stage", stage);
  const w = until(initArcadeWorld(7 as Seed, run), (w) => Boolean(w.boss));
  return { ...w, asteroids: none, pickups: none };
};
const shotAt = (w: World, { x, y }: LightCycle, damage: number): World => {
  const shot = {
    ...spawnBullet(1, pilot(w), x, y),
    ...{ x, y, vx: 0, vy: -1, damage },
  };
  return ticks({ ...w, bullets: { items: [shot], nextId: 2 } }, 1);
};
const isOut = (i: number) => (w: World) =>
  pack(w).some((s) => s.id === wave(w)[i]?.ship && !isUnder(s));
/** The first gen of the smoke in its first form, or in its second. */
const smoking = (form: 0 | 1): World => {
  const w = flown();
  return until(
    form ? spare(w, 0.45) : w,
    (w) => body(w).form === form && wave(w).length > 0,
  );
};

/** What the screen shows of it: its bodies, its lines and its smoking angles. */
const seen = (world: World, still = false, detail = 1) => {
  const look = { cellPx: 1, now: 500, world, showHp: false, detail };
  const f = createOverlay(still).build(look);
  const signs = Array.from({ length: f.count }, (_, i) =>
    f.instances.subarray(
      i * FLOATS_PER_INSTANCE,
      (i + 1) * FLOATS_PER_INSTANCE,
    ),
  ).flatMap(([, , , , , shape, layer]) =>
    shape === SHAPE.sign ? [layer] : [],
  );
  const of = (sign: number) => signs.filter((s) => Math.floor(s) === sign);
  return {
    bodies: f.ships.counts.hound?.reduce((a, b) => a + b, 0) ?? 0,
    lines: of(SIGN.scent).length,
    angles: of(SIGN.angle).length,
    plain: of(SIGN.scent + SIGN.plain).length,
    held: of(SIGN.scent).filter((s) => s % 1 >= 0.5).length,
  };
};

test("smoke in a corner is first, and nothing is there to see or to hit", () => {
  const w = smoking(0);
  expect(w.boss?.mini?.name).toBe("HOUND OF TINDALOS");
  const [{ from, smoke, out }] = wave(w);
  expect(cornersOf()).toContainEqual(from);
  expect(out - smoke).toBeGreaterThan(70); // well over a second
  expect(seen(w)).toMatchObject({ bodies: 0, lines: 1, angles: 2 });
  expect(nearestEnemy(pilot(w), w.ships.items, new Set())).toBeNull();
  const late = ticks(w, out - smoke - 2);
  expect(isUnder(body(late))).toBe(true);
  expect(body(shotAt(late, body(late), 999)).hp).toBe(mini.hp);
  const loose = until(late, isOut(0));
  expect(seen(loose).bodies).toBeGreaterThan(0);
  expect(body(shotAt(loose, body(loose), 3)).hp).toBeLessThan(mini.hp);
});

test("it hits a pilot who stays on its line, and not one who leaves it", () => {
  const w = smoking(0);
  const [run] = wave(w);
  const { x, y } = pilot(w);
  expect(offLine(run, { x, y }).off).toBeLessThan(LINE / 2);
  const [ux, uy] = [run.to.x - run.from.x, run.to.y - run.from.y];
  const long = Math.hypot(ux, uy);
  const lost = (aside: number): number => {
    const at = { x: x + (uy / long) * aside, y: y - (ux / long) * aside };
    const from = patch(w, w.controlledShipId, { ...at, vx: 0, vy: 0 });
    const bare = patch(from, w.controlledShipId, { invulnTime: 0, shield: 0 });
    const over = until(bare, (w) => ageOf(w) >= run.home);
    return pilot(bare).hp - pilot(over).hp;
  };
  expect(lost(0)).toBeGreaterThan(0);
  expect(lost(LINE + 4)).toBe(0);
  expect(lost(-LINE - 4)).toBe(0);
});

test("as it changes no smoke shows, and the pilot has time to speak", () => {
  const torn = ticks(
    until(spare(smoking(0), 0.45), (w) => body(w).moult !== undefined),
    1,
  );
  expect(seen(torn)).toMatchObject({ lines: 0, angles: 0 });
  let quiet = 0;
  const said = new Set<string | null>();
  let w = torn;
  for (; wave(w).length === 0; quiet++) {
    w = spare(ticks(w, 1), 0.45);
    said.add(lineFor(w));
    // They part from the place of the change, and they do no harm as they do.
    if (pack(w).length > 1 && wave(w).length === 0)
      expect(pack(w).every(isUnder)).toBe(true);
  }
  expect([...said]).toEqual(["core-hound"]);
  const clips = ARCHETYPES.map((hull) => clipOf("core-hound", hull));
  for (const clip of clips)
    expect(quiet / 52, clip).toBeGreaterThan(
      secondsOf(`src/assets/audio/voice/${clip}.ogg`),
    );
  expect(pack(w)).toHaveLength(3);
});

test("the smoke of the pack tells the order, and the eye looks with it", () => {
  const w = smoking(1);
  const lines = wave(w);
  expect(new Set(lines.map((r) => r.from)).size).toBe(3);
  expect(new Set(lines.map((r) => r.ship)).size).toBe(3);
  const [a, b, c] = lines.map((r) => r.out);
  expect([b - a, c - b]).toEqual([PACE[1].beat, PACE[1].beat]);
  expect(ticks(w, 2).looks ?? []).toHaveLength(1);
  expect(seen(w)).toMatchObject({ bodies: 0, lines: 3, held: 0 });
  expect(seen(w, true)).toMatchObject({ held: 3, plain: 0 });
  expect(seen(w, false, 0.3)).toMatchObject({ lines: 0, plain: 3 });
  const both = until(spare(w, 0.45), isOut(1));
  expect(
    isUnder(pack(both).find((s) => s.id === lines[2].ship) ?? pilot(w)),
  ).toBe(true);
});

test("a wound of one of the pack is one of all, and any of them can fall", () => {
  const w = until(spare(smoking(1), 0.45), (w) =>
    pack(w).some((s) => s.id !== w.boss?.shipId && !isUnder(s)),
  );
  const other = (w: World) =>
    pack(w).find((s) => s.id !== w.boss?.shipId && !isUnder(s)) as LightCycle;
  const hurt = ticks(shotAt(w, other(w), 4), 1);
  expect(body(hurt).hp).toBeLessThan(body(w).hp);
  expect(other(hurt).hp).toBe(other(hurt).maxHp);
  const dead = ticks(shotAt(w, other(w), 999), 1);
  expect(dead.boss?.dying).toBeDefined();
  expect(pack(dead)).toHaveLength(0);
  // It falls where it was hit, and not where the first one hides.
  const at = other(w);
  const { x = 0, y = 0 } = dead.boss?.body ?? {};
  expect(Math.hypot(x - at.x, y - at.y)).toBeLessThan(15);
  expect(seen(dead).lines).toBe(0);
});

test("a corner is where the pilot can see it, and never next to the pilot", () => {
  const [left, , , low] = cornersOf();
  expect(low.y).toBeGreaterThan(ARENA.y0 + ARENA.h * 0.95);
  for (let k = 0; k < 4; k++)
    expect(runsOf(0, k, 0, { x: 40, y: 40 }, [1])[0].from).not.toEqual(left);
  const high = { x: 200, y: ARENA.y0 };
  const [run] = runsOf(0, 0, 0, high, [1]);
  const under = ARENA.y0 + ARENA.h * SEEN + LINE;
  expect(offLine(run, { x: high.x, y: under }).off).toBeLessThan(LINE);
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, stageWindow(390, 844));
  flown();
  // The thumbs hold the lowest quarter of a phone.
  for (const { y } of cornersOf())
    expect(y).toBeLessThan(ARENA.y0 + ARENA.h * 0.75);
});

test("its line ends at the edge, so it touches nothing across it", () => {
  const w = smoking(0);
  const [run] = wave(w);
  const x = ARENA.x0 + 3;
  const [from, to] = [
    { x, y: ARENA.y0 + 2 },
    { x, y: ARENA.y0 + 260 },
  ];
  const down = { ...run, from, to, out: ageOf(w), home: ageOf(w) + 50 };
  const posed = { ...w, boss: w.boss && { ...w.boss, runs: [down] } };
  const lost = (at: number): number => {
    const over = { x: at, y: ARENA.y0 + 140, vx: 0, vy: 0 };
    const bare = { ...over, invulnTime: 0, shield: 0 };
    const from = patch(posed, w.controlledShipId, bare);
    return pilot(from).hp - pilot(ticks(from, 52)).hp;
  };
  expect(lost(x + 6)).toBeGreaterThan(1);
  expect(lost(ARENA.x0 + ARENA.w - 3)).toBeLessThan(0.5);
});

test("it leaves after its time, out of sight, and the card is still paid", () => {
  const w = until(flown({ stay: 200 }), (w) => {
    const { kind } = body(w).stagePath ?? {};
    return kind === "sink";
  });
  expect(w.boss?.since).toBeLessThan(200 + 160);
  expect(seen(w).bodies).toBe(0);
  const gone = ticks(w, TIDE_GENS + 2);
  expect(gone.boss).toBeNull();
  expect(pack(gone)).toHaveLength(0);
  expect(gone.run?.offer).toHaveLength(3);
});

test("a slow screen gives the same waves", () => {
  const waves = (steps: number) => {
    let w = flown();
    const at = new Set<number>();
    while (ageOf(w) < 600) {
      w = ticks(w, 1, steps);
      for (const r of wave(w)) at.add(r.smoke);
    }
    return [...at];
  };
  const { first, every } = PACE[0];
  expect(waves(5)).toEqual(waves(1));
  expect(waves(5)).toEqual([0, 1, 2, 3].map((k) => first + k * every));
});
