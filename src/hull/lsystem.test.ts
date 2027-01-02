import { expect, test } from "bun:test";
import { type Axis, grown, rewrite } from "./lsystem";

const count = ({ twigs }: Axis): number =>
  1 + twigs.reduce((n, t) => n + count(t.axis), 0);

test("every letter is rewritten at once", () => {
  expect(rewrite("A", { A: "AB", B: "A" }, 4)).toBe("ABAABABA");
});

test("brackets become branches, and the line goes on after them", () => {
  const axis = grown("F[+F-F]F-F", {}, 0);
  expect(axis).toEqual({
    lean: 0,
    steps: 3,
    turn: -1,
    twigs: [{ at: 1 / 3, axis: { lean: 1, steps: 2, turn: -1, twigs: [] } }],
  });
});

test("a bud that never grew is no branch", () => {
  const rules = { X: "F[+X]F[-X]X" };
  expect([1, 2, 3].map((n) => count(grown("X", rules, n)))).toEqual([1, 3, 9]);
});
