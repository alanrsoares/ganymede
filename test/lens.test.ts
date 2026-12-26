import { expect, test } from "bun:test";
import {
  focusOf,
  huesOf,
  likeness,
  litEdge,
  maskOf,
  type Still,
  solidity,
} from "../scripts/lib/lens";

const SIDE = 48;
type Rgb = readonly [number, number, number];

const draw = (
  paint: (x: number, y: number) => Rgb | null | undefined | false,
): Still => {
  const rgba = new Uint8Array(SIDE * SIDE * 4);
  for (let i = 0; i < SIDE * SIDE; i++) {
    const rgb = paint(i % SIDE, Math.floor(i / SIDE));
    if (rgb) rgba.set([...rgb, 255], i * 4);
  }
  return { rgba, side: SIDE };
};
const near = (v: number, half: number) => Math.abs(v - 24) < half;
const GREY: Rgb = [90, 90, 90];

const block = draw((x, y) => near(x, 12) && near(y, 12) && GREY);
const cross = draw((x, y) => (near(x, 3) || near(y, 3)) && GREY);

test("a block fills its outline and a cross leaves air in it", () => {
  expect(solidity(maskOf(block), SIDE)).toBeCloseTo(1, 1);
  expect(solidity(maskOf(cross), SIDE)).toBeLessThan(0.5);
  expect(solidity(maskOf(draw(() => null)), SIDE)).toBe(0);
});

test("an outline is like itself and not like another one", () => {
  const [a, b] = [block, cross].map(maskOf);
  expect(likeness(a, a)).toBe(1);
  expect(likeness(a, b)).toBeLessThan(0.6);
});

test("a dark body is lost on a dark stage", () => {
  const dark = draw((x, y) => near(x, 12) && near(y, 12) && [9, 9, 12]);
  expect(litEdge(block, maskOf(block))).toBe(1);
  expect(litEdge(dark, maskOf(dark))).toBe(0);
});

test("the look goes to the odd colour, and two of them tie", () => {
  const at = (x: number, y: number, cx: number) =>
    Math.abs(x - cx) < 3 && Math.abs(y - 16) < 3;
  const one = draw((x, y) => (at(x, y, 12) ? [220, 20, 20] : GREY));
  const two = draw((x, y) =>
    at(x, y, 12) || at(x, y, 36) ? [220, 20, 20] : GREY,
  );
  const focus = focusOf(one);
  expect(focus.x).toBeCloseTo(12 / SIDE - 0.5, 1);
  expect(focus.y).toBeCloseTo(16 / SIDE - 0.5, 1);
  expect(focus.lead).toBeGreaterThan(2);
  expect(focusOf(two).lead).toBeCloseTo(1, 1);
});

test("the shares of the colours add up to the body", () => {
  const halves = draw((x) => (x < 24 ? [200, 20, 20] : [30, 40, 200]));
  const hues = huesOf(halves, maskOf(halves));
  expect(hues.red).toBeCloseTo(0.5, 2);
  expect(hues.blue).toBeCloseTo(0.5, 2);
  expect(Object.values(hues).reduce((a, b) => a + b)).toBeCloseTo(1, 5);
});
