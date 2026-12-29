import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  STAGE_ONE,
  setGridBounds,
  syncField,
  type World,
} from "~/world";
import { BONE_HALF, type Bone, bonesOn, stops } from "~/world/bones";
import { tick } from "~/world/tick";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

// Its middle is straight above the centre, so it lies across a shot that falls.
const RIB: Bone = {
  x: 0,
  y: 0,
  r: 100,
  root: Math.PI * 1.2,
  tip: Math.PI * 1.8,
};
const falling = (x: number, y: number, vy = 3) => ({ x, y, vx: 0, vy });

test("a bone stops a shot from either side, and only where it lies", () => {
  expect(stops(RIB, falling(0, -100), 1)).toBe(true);
  expect(stops(RIB, falling(0, -100, -3), 1)).toBe(true);
  expect(stops(RIB, falling(0, -100 - BONE_HALF - 1), 1)).toBe(false);
  expect(stops(RIB, falling(0, 0), 1)).toBe(false);
  expect(stops(RIB, falling(0, 100), 1)).toBe(false); // the far side of the circle
  expect(stops(RIB, falling(-99, -10), 1)).toBe(false); // past the thick end
});

test("a fast shot does not step over a bone", () => {
  expect(stops(RIB, falling(0, -80, 40), 1)).toBe(true);
  expect(stops(RIB, falling(0, -80, 10), 4)).toBe(true);
  expect(stops(RIB, falling(0, -60, 10), 1)).toBe(false);
});

test("a bone is thick at its root and thin at its tip, whichever way it runs", () => {
  const at = (bone: Bone, angle: number) => {
    const out = 100 + BONE_HALF * 0.7;
    return stops(
      bone,
      { x: Math.cos(angle) * out, y: Math.sin(angle) * out, vx: 0, vy: 0 },
      1,
    );
  };
  expect(at(RIB, Math.PI * 1.22)).toBe(true);
  expect(at(RIB, Math.PI * 1.78)).toBe(false);
  const mirrored = { ...RIB, root: RIB.tip, tip: RIB.root };
  expect(at(mirrored, Math.PI * 1.78)).toBe(true);
  expect(at(mirrored, Math.PI * 1.22)).toBe(false);
});

const PHONE = { w: 210, h: 400 };
const start = (stage = STAGE_ONE, window?: { w: number; h: number }) => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, window);
  const run = buildRunConfig("heavy", "normal", "stage", stage);
  const w = initArcadeWorld(7 as Seed, run);
  syncField(w);
  return w;
};
const pilot = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId);

/** Life lost by a pilot who holds one place while the Ribcage goes by, and does
 * not shoot. */
const lostAt = (x: number, window?: { w: number; h: number }): number => {
  const heart = STAGE_ONE.entries.filter((e) => e.fort?.name === "Ossuary");
  const only = { ...STAGE_ONE, entries: heart, flips: [], structures: [] };
  let w = start({ ...only, choice: undefined, cruise: undefined }, window);
  const deep = (window?.h ?? DEFAULT_GRID_H) * 0.78;
  w = { ...w, scrollY: -1580 };
  let lost = 0;
  while (w.scrollY > -2080 && lost === 0) {
    const items = w.ships.items.map((s) =>
      s.id === w.controlledShipId
        ? { ...s, invulnTime: 0, fireCooldown: 9, x, y: w.scrollY + deep }
        : s,
    );
    const life = (v: World) => (pilot(v)?.hp ?? 0) + (pilot(v)?.shield ?? 0);
    const held = { ...w, ships: { ...w.ships, items } };
    w = tick(held, 1, 0);
    lost = life(held) - life(w);
  }
  return lost;
};

test.each([undefined, PHONE])(
  "a pilot behind the ribs is not hit in the Ribcage, one in the aisle is (%p)",
  (window) => {
    expect(lostAt(60, window)).toBe(0);
    expect(lostAt(420, window)).toBe(0);
    expect(lostAt(240, window)).toBeGreaterThan(0);
  },
);

test("ribs drift past the Seraph in its last form only", () => {
  const w = start({ ...STAGE_ONE, bones: [], cruise: undefined });
  const body = pilot(w);
  if (!body) throw new Error("no pilot");
  const at = (phase: number, age: number, moult?: number) =>
    bonesOn({
      ...w,
      boss: {
        shipId: -1,
        name: "",
        maxHp: 1,
        phase,
        body: {
          ...body,
          ...(moult === undefined ? {} : { moult }),
          stagePath: { kind: "lunge", age, anchorX: 240 },
        },
      } as World["boss"],
    });
  expect(at(1, 400)).toEqual([]);
  expect(at(2, 400, 3)).toEqual([]);
  expect(at(2, 0).map((b) => b.y)).toEqual([-62 - BONE_HALF]);
  expect(at(2, 400)[0]?.y).toBe(200 - 62 - BONE_HALF);
  expect(at(2, 402)[0]?.y).toBe(201 - 62 - BONE_HALF);
  // Both come back, and never appear in the middle of the screen.
  for (let age = 1; age < 3000; age++) {
    for (const bone of at(2, age)) {
      const before = at(2, age - 1).find((b) => b.x === bone.x);
      if (!before || before.y > bone.y) expect(bone.y).toBeLessThan(-bone.r);
    }
  }
});

test("no fleet has a base in a stage", () => {
  expect(Object.values(start().baseHp).every((hp) => hp === 0)).toBe(true);
});
