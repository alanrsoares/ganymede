import { expect, test } from "bun:test";
import { pullStick, STICK_REACH } from "~/ui/mobileControls";

test("the stick is quiet in the middle, and slow when half pulled", () => {
  expect(pullStick(0, 0)).toEqual({ knob: [0, 0], sx: 0, sy: 0 });
  expect(pullStick(3, -3)).toMatchObject({ sx: 0, sy: 0 });
  const half = pullStick(-STICK_REACH / 2, 0);
  expect(half.sx).toBeGreaterThan(-0.6);
  expect(half.sx).toBeLessThan(-0.35);
  expect(half.sy).toBe(0);
});

test("a thumb past the rim flies at full speed, and the knob stays in", () => {
  expect(pullStick(0, -STICK_REACH)).toMatchObject({ sx: 0, sy: -1 });
  const { knob, sx, sy } = pullStick(300, 400);
  expect(Math.hypot(...knob)).toBeCloseTo(STICK_REACH);
  expect(Math.hypot(sx, sy)).toBeCloseTo(1, 1);
  expect(sy / sx).toBeCloseTo(4 / 3, 1);
});
