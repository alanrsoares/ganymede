// The pictures on the sheet of `design.ts`, and the paper that they stand on.

import type { Mask, Still } from "./lens";
import { blitRgba, downsampleRgba, encodePng } from "./png";

type Rgba = readonly [number, number, number, number];
const NOTHING: Rgba = [0, 0, 0, 0];
const PLACE: Rgba = [12, 12, 20, 255]; // a dark stage
const PAPER: Rgba = [40, 42, 52, 255];

const painted = (side: number, paint: (i: number) => Rgba): Still => {
  const rgba = new Uint8Array(side * side * 4);
  for (let i = 0; i < side * side; i++) rgba.set(paint(i), i * 4);
  return { rgba, side };
};

/** The same picture at another size, with hard pixels. */
export const sized = ({ rgba, side }: Still, to: number): Still =>
  painted(to, (i) => {
    const x = Math.floor(((i % to) * side) / to);
    const y = Math.floor((Math.floor(i / to) * side) / to);
    const [r, g, b, a] = rgba.subarray((y * side + x) * 4);
    return [r, g, b, a];
  });

/** What is left of a picture `across` pixels wide. */
export const squinted = ({ rgba, side }: Still, across: number): Still => ({
  rgba: downsampleRgba(rgba, side * 4, across, across, side / across),
  side: across,
});

export const grey = ({ rgba, side }: Still): Still =>
  painted(side, (i) => {
    const [r, g, b, a] = rgba.subarray(i * 4);
    const v = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return [v, v, v, a];
  });

/** The outline that came in green, and the one that went in red. */
export const change = (now: Mask, before: Mask, side: number): Still =>
  painted(side, (i) => {
    if (now[i]) return before[i] ? [92, 98, 110, 255] : [70, 210, 110, 255];
    return before[i] ? [220, 60, 60, 255] : NOTHING;
  });

/** Each part in a colour of its own. */
export const parts = (map: Int16Array, side: number): Still =>
  painted(side, (i) => {
    const wave = (k: number) => 140 + 110 * Math.sin(map[i] * 2.4 + k * 2.1);
    return map[i] < 0 ? NOTHING : [wave(0), wave(1), wave(2), 255];
  });

export const paper = (w: number, h: number) => {
  const sheet = new Uint8Array(w * h * 4).map((_, i) => PAPER[i % 4]);
  return {
    /** Paste a picture on a dark stage, its corner at (x, y). */
    paste: ({ rgba, side }: Still, x: number, y: number): void => {
      const place = painted(side, () => PLACE).rgba;
      blitRgba(sheet, w, h, place, side, side, x, y);
      blitRgba(sheet, w, h, rgba, side, side, x, y);
    },
    png: () => encodePng(sheet, w, h),
  };
};
