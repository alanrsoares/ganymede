import { expect, describe as suite, test } from "bun:test";
import {
  type Mat3,
  mulV,
  partAngles,
  shipAngles,
  shipMat,
  turntable,
} from "~/drydock/mat3";
import {
  describe,
  type Gesture,
  type Lens,
  type Placement,
  place,
  readGesture,
  typeKey,
} from "~/drydock/transform";
import { partRotMat } from "~/hull/bake";
import type { V3 } from "~/hull/catalog";

const close = (a: readonly number[], b: readonly number[]) => {
  expect(a.length).toBe(b.length);
  a.forEach((n, i) => {
    expect(n).toBeCloseTo(b[i], 5);
  });
};

/** Looking straight down +Z: hull X is screen right, hull Y is screen down. */
const lens: Lens = {
  mat: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  radius: 100,
  pivot: { x: 0, y: 0 },
};
const gesture = (g: Partial<Gesture>): Gesture => ({
  op: "move",
  lock: null,
  start: { x: 100, y: 0 },
  now: { x: 100, y: 0 },
  typed: "",
  snap: false,
  fine: false,
  ...g,
});
const at = (pos: V3): Placement => ({
  pos,
  rot: [0, 0, 0],
  scale: [1, 1, 1],
});
const run = (g: Partial<Gesture>, from = at([0, 0, 0]), pivot = from.pos) =>
  place(from, pivot, readGesture(gesture(g), lens));

suite("angles", () => {
  const views: [number, number][] = [
    [0.4, 0.9],
    [-2.2, 0.1],
    [3, 2.4],
    [1, Math.PI / 2],
    [0.3, 0],
  ];
  test("the shader can show every turntable view", () => {
    for (const [yaw, pitch] of views) {
      const m = turntable(yaw, pitch);
      const { heading, tilt, roll } = shipAngles(m);
      close(shipMat(heading, tilt, roll) as number[], m as number[]);
    }
  });
  test("a part's angles survive the trip through a matrix", () => {
    for (const rot of [
      [0.2, -0.7, 1.9],
      [0, Math.PI / 2, 0.4],
      [-3, 0.1, 0],
    ] as V3[]) {
      const m = partRotMat(rot) as Mat3;
      close(partRotMat(partAngles(m)), m as number[]);
    }
  });
});

suite("move", () => {
  test("follows the pointer in the view plane", () => {
    close(run({ now: { x: 130, y: 20 } }).pos, [0.3, 0.2, 0]);
  });
  test("an axis lock drops the other directions", () => {
    const lock = { axis: 1, plane: false } as const;
    close(run({ lock, now: { x: 130, y: 20 } }).pos, [0, 0.2, 0]);
  });
  test("a plane lock drops only its own axis", () => {
    const lock = { axis: 2, plane: true } as const;
    close(run({ lock, now: { x: 130, y: 20 } }).pos, [0.3, 0.2, 0]);
  });
  test("a typed number beats the pointer, and goes along X by default", () => {
    close(run({ typed: "-.5", now: { x: 900, y: 900 } }).pos, [-0.5, 0, 0]);
  });
  test("snaps to steps, and stops at the edge of the build space", () => {
    close(run({ snap: true, now: { x: 113, y: 0 } }).pos, [0.15, 0, 0]);
    close(run({ now: { x: 9000, y: 0 } }).pos, [1.6, 0, 0]);
  });
});

suite("rotate", () => {
  test("a quarter sweep is a quarter turn about the view", () => {
    const { rot } = run({ op: "rotate", now: { x: 0, y: 100 } });
    close(mulV(partRotMat(rot), [1, 0, 0]), [0, 1, 0]);
  });
  test("several parts swing about the shared pivot", () => {
    const out = run(
      { op: "rotate", typed: "90", lock: { axis: 2, plane: false } },
      at([0.5, 0, 0]),
      [0, 0, 0],
    );
    close(out.pos, [0, 0.5, 0]);
  });
});

suite("scale", () => {
  test("twice as far from the pivot is twice the size", () => {
    close(run({ op: "scale", now: { x: 200, y: 0 } }).scale, [2, 2, 2]);
  });
  test("an axis lock scales that axis only, a plane lock the other two", () => {
    const typed = "2";
    const axis = 0;
    close(
      run({ op: "scale", typed, lock: { axis, plane: false } }).scale,
      [2, 1, 1],
    );
    close(
      run({ op: "scale", typed, lock: { axis, plane: true } }).scale,
      [1, 2, 2],
    );
  });
});

suite("typed numbers", () => {
  test("build up, flip sign and take back", () => {
    const type = (keys: string[]) =>
      keys.reduce((typed, key) => typeKey(typed, key) ?? typed, "");
    expect(type(["1", ".", "5", "-"])).toBe("-1.5");
    expect(type(["1", "-", "-", "2", "Backspace"])).toBe("1");
    expect(typeKey("", "q")).toBeNull();
    expect(typeKey("", "Backspace")).toBeNull();
  });
  test("show in the readout with the lock", () => {
    const g = gesture({ typed: "2", lock: { axis: 0, plane: false } });
    expect(describe(g, readGesture(g, lens))).toBe(
      "Move X 2.000 along hull X  [2]",
    );
  });
});
