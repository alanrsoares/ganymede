import { expect, test } from "bun:test";
import {
  type Mat3,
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
