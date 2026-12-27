// CONTROL's radio: it breaks the voice up, and never the same line two ways.
import { expect, test } from "bun:test";
import { onRadio, RATE } from "../scripts/lib/radio";
import { farFrom, heardAs } from "../scripts/lib/speakers";

/** Two words of 0.6 s with a pause of 0.6 s between them. */
const voice = Float32Array.from({ length: 1.8 * RATE }, (_, i) =>
  i % (1.2 * RATE) < 0.6 * RATE ? Math.sin(i / 20) : 0,
);
const loudness = (part: Float32Array) =>
  Math.sqrt(part.reduce((m, v) => m + v * v, 0) / part.length);

test("the same seed breaks a line in the same places", () => {
  expect(onRadio(voice, 5)).toEqual(onRadio(voice, 5));
  expect(onRadio(voice, 5)).not.toEqual(onRadio(voice, 6));
});

test("static fills the open channel, but the voice stays on top", () => {
  for (let seed = 0; seed < 20; seed++) {
    const out = onRadio(voice, seed);
    expect(out.every(Number.isFinite)).toBe(true);
    // A stutter adds time and nothing takes it away, so no word is cut off.
    expect(out.length).toBeGreaterThan(voice.length);
    const before = loudness(out.subarray(0.1 * RATE, 0.18 * RATE));
    expect(before).toBeGreaterThan(0.03);
    expect(before).toBeLessThan(loudness(out) * 0.8);
  }
});

test("a silent take is only static", () => {
  const out = onRadio(new Float32Array(RATE), 1);
  expect(out.every(Number.isFinite)).toBe(true);
});

test("the clip that is understood best is nearest to its line", () => {
  const off = (heard: string) =>
    farFrom(heardAs(heard), heardAs("You stopped. Shoot them."));
  expect(off("you stopped, shoot them")).toBe(0);
  expect(off("You stop. Shoot them.")).toBe(3);
  expect(off("Do your stuff. Shoot them.")).toBeGreaterThan(3);
  expect(off("")).toBe(19);
});
