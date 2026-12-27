import { describe, expect, test } from "bun:test";
import { createPacer } from "~/engine/loop";
import { createGovernor } from "~/render/quality-governor";

/** How many of a screen's frames get drawn in one second. */
const drawn = (hz: number, interval: number): number => {
  const due = createPacer();
  return Array.from({ length: hz }, (_, i) =>
    // A screen's frames come a little early and a little late.
    due((i * 1000) / hz + (i % 2), interval),
  ).filter(Boolean).length;
};

describe("frame limit", () => {
  test.each([
    [60, 0, 60],
    [120, 0, 120],
    [60, 60, 60],
    [120, 60, 60],
    [144, 60, 60],
    [60, 30, 30],
    [90, 30, 30],
    [120, 30, 30],
  ])("on a %d Hz screen a limit of %d draws %d", (hz, limit, frames) => {
    expect(drawn(hz, limit && 1000 / limit)).toBe(frames);
  });

  test("the governor does not read a limit as a slow machine", () => {
    const paced = 1000 / 30;
    const verdicts = (ms: number): Set<string> => {
      const g = createGovernor();
      return new Set(
        Array.from({ length: 200 }, () => g.sample(ms, false, paced)),
      );
    };
    expect(verdicts(paced)).toEqual(new Set(["hold"]));
    // It does not keep to the limit: 20 frames a second.
    expect(verdicts(50)).toContain("down");
  });
});
