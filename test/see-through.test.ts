import { expect, test } from "bun:test";
import { isBehind } from "~/ui/seeThrough";

test("an instrument clears for the ship under it, and for no other", () => {
  const cockpit = { left: 300, right: 980, top: 730, bottom: 788 };
  expect(isBehind({ x: 640, y: 760 }, cockpit)).toBe(true);
  expect(isBehind({ x: 640, y: 700 }, cockpit)).toBe(true); // its shield touches
  expect(isBehind({ x: 640, y: 600 }, cockpit)).toBe(false);
  expect(isBehind({ x: 120, y: 760 }, cockpit)).toBe(false);
  expect(isBehind(null, cockpit)).toBe(false);
});
