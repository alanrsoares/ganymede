import { expect, test } from "bun:test";
import {
  type Mat3,
  mulV,
  onFloor,
  rockAngles,
  rockMat,
  shipAngles,
  shipMat,
} from "~/drydock/mat3";

const same = (a: Mat3, b: Mat3) =>
  a.forEach((n, i) => {
    expect(n).toBeCloseTo(b[i], 5);
  });

test("angles read back from a rotation build the same rotation", () => {
  for (const [a, b, c] of [
    [0.4, -1.1, 2.7],
    [-2.9, 0.3, -0.8],
    [3, 1.4, 0.1],
  ]) {
    const rock = rockMat(a, b, c);
    const { rx, ry, rz } = rockAngles(rock);
    same(rockMat(rx, ry, rz), rock);
    const ship = shipMat(a, b, c);
    const { heading, tilt, roll } = shipAngles(ship);
    same(shipMat(heading, tilt, roll), ship);
  }
});

test("a hull on a floor still points where it shoots", () => {
  for (let turn = 0; turn < 8; turn++) {
    const heading = (turn * Math.PI) / 4 - 3;
    const p = onFloor(0.9, heading, 0, 0.3);
    const m = shipMat(p.heading, p.tilt, p.roll);
    const [x, y, z] = mulV(m, [0, 1, 0]);
    expect(Math.sin(Math.atan2(-x, y) - heading)).toBeCloseTo(0, 6);
    // Up the screen is away from the viewer.
    expect(z).toBeCloseTo(y * Math.tan(0.9), 6);
  }
});
