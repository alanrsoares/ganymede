// The elder sign as a brush pulls it, on a 2D canvas: hot where the brush is,
// embers behind it. Then its flame catches, and the light runs out through the
// arms and takes the sign with it. As `floorFire` in overlay.wgsl burns it.

import { clamp01, lerp } from "~/engine/physics";
import { SIGN_STROKES } from "~/render/elder-sign";

type Point = readonly [x: number, y: number];

/** One pull of the brush: down the middle of a stroke, which clips it. */
interface Pull {
  readonly stroke: number;
  /** Covers the stroke at its widest. */
  readonly width: number;
  /** Its first and last moment, in ms. */
  readonly from: number;
  readonly to: number;
  readonly line: readonly Point[];
}

const pull = (
  stroke: number,
  width: number,
  [from, to]: readonly [number, number],
  ...line: Point[]
): Pull => ({ stroke, width, from, to, line });

/** The flame at the middle has caught. */
export const FLAME_MS = 2200;

// biome-ignore format: one row for each pull.
export const PULLS: readonly Pull[] = [
  pull(8, 200, [0, 520], [-450, 0], [-560, -200], [-690, -390], [-790, -530], [-620, -390], [-440, -290], [-160, -205], [60, -165], [150, -153]),
  pull(8, 210, [330, 760], [-235, -275], [-170, -370], [-90, -480], [-20, -440], [100, -330], [240, -170], [350, 0]),
  pull(1, 120, [700, 1100], [345, -140], [600, -135], [940, -200], [780, -145], [600, -65], [400, 44], [200, 162], [0, 310]),
  pull(1, 290, [1000, 1330], [-325, 90], [-180, 210], [0, 335], [180, 460], [400, 570], [560, 640], [700, 690]),
  // Not as wide, or it lights the arm above it again.
  pull(1, 120, [1330, 1500], [700, 690], [620, 480], [540, 280], [450, 110]),
  pull(0, 210, [1400, 1820], [-305, -190], [-380, 0], [-420, 200], [-450, 420], [-460, 620], [-460, 850], [-380, 740], [-260, 590], [-100, 400]),
  pull(9, 110, [1560, 1680], [-512, -235], [-425, -130]),
  pull(2, 110, [1640, 1760], [435, 320], [548, 470]),
  pull(3, 110, [1700, 1820], [285, 360], [472, 465]),
  pull(4, 70, [1760, 1840], [-275, 308], [-286, 382]),
  pull(6, 110, [1780, 1980], [-70, -53], [-180, -15], [-260, 35], [-200, 75], [-75, 82]),
  pull(7, 110, [1860, 2060], [55, -78], [170, -75], [245, -35], [190, 20], [62, 78]),
  pull(5, 190, [2020, FLAME_MS], [10, 118], [20, 20], [-10, -60], [-55, -142]),
];

const PIECES = 32;

/** `PIECES + 1` points at even steps along a line. */
const evenly = (line: readonly Point[]): readonly Point[] => {
  const ends = [0];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    ends.push(ends[i - 1] + Math.hypot(bx - ax, by - ay));
  }
  return Array.from({ length: PIECES + 1 }, (_, n): Point => {
    const at = (n / PIECES) * ends[ends.length - 1];
    const i = Math.max(
      1,
      ends.findIndex((end) => end >= at),
    );
    const k = (at - ends[i - 1]) / (ends[i] - ends[i - 1]);
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    return [lerp(ax, bx, k), lerp(ay, by, k)];
  });
};

type Colour = readonly [r: number, g: number, b: number];
const EMBER: Colour = [150, 62, 20];
const AMBER: Colour = [255, 184, 77];
const HOT: Colour = [255, 243, 214];
const mixed = (a: Colour, b: Colour, k: number): Colour => [
  lerp(a[0], b[0], k),
  lerp(a[1], b[1], k),
  lerp(a[2], b[2], k),
];

/** 0 is an ember, 1 is white. */
const glow = (heat: number): string => {
  const [r, g, b] =
    heat < 0.5
      ? mixed(EMBER, AMBER, heat * 2)
      : mixed(AMBER, HOT, heat * 2 - 1);
  return `rgb(${r} ${g} ${b})`;
};

const COOL_MS = 420;
/** The light takes this long to run one radius out from the flame. */
const RUN_MS = 450;
/** The light, and the dark behind it, in thousandths of the radius. */
const LIGHT = 330;
const EDGE = 420;

/** Draws the sign as it is `ms` after the first touch of the brush, in units of
 * a thousandth of its radius round the origin. */
export const createSignPainter = (ctx: CanvasRenderingContext2D) => {
  const strokes = SIGN_STROKES.map((d) => new Path2D(d));
  const pulls = PULLS.map((p) => ({ ...p, points: evenly(p.line) }));
  ctx.lineCap = "round";

  const paint = (
    { stroke, width, from, to, points }: (typeof pulls)[number],
    ms: number,
  ) => {
    ctx.save();
    ctx.clip(strokes[stroke]);
    ctx.lineWidth = width;
    for (let i = 1; i < points.length; i++) {
      const drawnAt = lerp(from, to, i / PIECES);
      if (drawnAt > ms) continue;
      ctx.strokeStyle = glow(Math.exp((drawnAt - ms) / COOL_MS));
      ctx.beginPath();
      ctx.moveTo(...points[i - 1]);
      ctx.lineTo(...points[i]);
      ctx.stroke();
    }
    ctx.restore();
  };

  /** Over what is there, from the middle out to `reach`. */
  const wash = (
    how: GlobalCompositeOperation,
    reach: number,
    stops: readonly (readonly [at: number, colour: string])[],
  ) => {
    if (reach <= 0) return;
    const light = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
    for (const [at, colour] of stops)
      light.addColorStop(clamp01(at / reach), colour);
    ctx.save();
    ctx.globalCompositeOperation = how;
    ctx.fillStyle = light;
    ctx.fillRect(-1000, -1000, 2000, 2000);
    ctx.restore();
  };

  return (ms: number) => {
    ctx.clearRect(-1000, -1000, 2000, 2000);
    for (const p of pulls) if (p.from < ms) paint(p, ms);
    const front = ((ms - FLAME_MS) / RUN_MS) * 1000;
    wash("source-atop", front, [
      [front - LIGHT, "rgb(255 184 77 / 0)"],
      [front - LIGHT * 0.65, "rgb(255 184 77 / 0.9)"],
      [front - LIGHT * 0.4, "rgb(255 243 214)"],
      [front - LIGHT * 0.2, "rgb(255 184 77 / 0.9)"],
      [front, "rgb(255 184 77 / 0)"],
    ]);
    // It has burnt out behind the light.
    const burnt = front - LIGHT;
    wash("destination-out", burnt, [
      [burnt - EDGE, "rgb(0 0 0)"],
      [burnt, "rgb(0 0 0 / 0)"],
    ]);
  };
};
