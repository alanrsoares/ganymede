import { expect, test } from "bun:test";
import { scrub } from "../packages/ui/src/lib/scrub";

test("a drag moves one step a pixel, without float dust", () => {
  expect(scrub(0.1, 20, { step: 0.01 })).toBe(0.3);
  expect(scrub(0.1234, 0, { step: 0.01 })).toBe(0.12);
  expect(scrub(3, -2.4, { step: 1 })).toBe(1);
});

test("a drag stops at the ends", () => {
  const range = { step: 0.01, min: 0.02, max: 1 };
  expect(scrub(0.5, 900, range)).toBe(1);
  expect(scrub(0.5, -900, range)).toBe(0.02);
});
