// How loud a sound is, and where in the spectrum it sits. No clip is played.

const SR = 48000;
type Biquad = readonly [
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number,
];

const run = (x: Float32Array, [b0, b1, b2, a1, a2]: Biquad): Float32Array => {
  const y = new Float32Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const out = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x[i], y1, out];
    y[i] = out;
  }
  return y;
};

/** Two of a kind in a row fall 24 dB an octave past `hz`. */
const cut = (x: Float32Array, hz: number, side: "low" | "high") => {
  const w = (2 * Math.PI * hz) / SR;
  const alpha = Math.sin(w) / Math.SQRT2;
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  const b1 = side === "low" ? 1 - c : -1 - c;
  const b0 = Math.abs(b1) / 2;
  const q: Biquad = [
    b0 / a0,
    b1 / a0,
    b0 / a0,
    (-2 * c) / a0,
    (1 - alpha) / a0,
  ];
  return run(run(x, q), q);
};

// BS.1770: how an ear weighs the spectrum, at 48 kHz.
const SHELF: Biquad = [
  1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241,
  0.73248077421585,
];
const RUMBLE: Biquad = [1, -2, 1, -1.99004745483398, 0.99007225036621];

const db = (power: number) => 10 * Math.log10(Math.max(power, 1e-12));

/** The power of each window of `seconds`, one every 10 ms. */
const powers = (channels: readonly Float32Array[], seconds: number) => {
  const size = Math.round(seconds * SR);
  const hop = SR / 100;
  const out: number[] = [];
  const n = channels[0].length;
  for (let from = 0; from + size <= n; from += hop) {
    let sum = 0;
    for (const c of channels)
      for (let i = from; i < from + size; i++) sum += c[i] * c[i];
    out.push(sum / size);
  }
  return out;
};

const loudest = (channels: readonly Float32Array[], seconds = 0.4) =>
  db(powers(channels, seconds).reduce((a, b) => Math.max(a, b), 0));

const average = (all: readonly number[]) =>
  all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
/** BS.1770 again: what is 10 dB under the average is a silence. */
const overall = (channels: readonly Float32Array[]) => {
  const heard = powers(channels, 0.4).filter((p) => db(p) > -70);
  const gate = average(heard) / 10;
  return db(average(heard.filter((p) => p > gate)));
};

const weighed = (channels: readonly Float32Array[]) =>
  channels.map((c) => run(run(c, SHELF), RUMBLE));

/** Edges of the bands, in Hz: weight, body, throat, bite. The rest is air. */
const EDGES = [120, 300, 1000, 4000];

const inBand = (x: Float32Array, i: number) => {
  const above = i > 0 ? cut(x, EDGES[i - 1], "high") : x;
  return i < EDGES.length ? cut(above, EDGES[i], "low") : above;
};

export interface Reading {
  /** The loudest 400 ms, in LUFS. */
  readonly full: number;
  /** The whole of it, without its silences, in LUFS. */
  readonly mean: number;
  /** The loudest 400 ms on a speaker that has nothing below 300 Hz. */
  readonly small: number;
  /** The highest sample, in dBFS. */
  readonly peak: number;
  /** Seconds from the first to the last 50 ms above -45 LUFS. */
  readonly length: number;
  /** The loudest 400 ms of each band, in dBFS. */
  readonly bands: readonly number[];
  /** Right over left, in dB. */
  readonly side: number;
}

export const read = (left: Float32Array, right: Float32Array): Reading => {
  const both = [left, right];
  const heard = powers(weighed(both), 0.05).map((p) => db(p) - 0.691 > -45);
  let peak = 0;
  for (const c of both) for (const s of c) peak = Math.max(peak, Math.abs(s));
  return {
    full: loudest(weighed(both)) - 0.691,
    mean: overall(weighed(both)) - 0.691,
    small: loudest(weighed(both.map((c) => cut(c, 300, "high")))) - 0.691,
    peak: 20 * Math.log10(Math.max(peak, 1e-6)),
    length: Math.max(0, (heard.lastIndexOf(true) - heard.indexOf(true)) / 100),
    bands: [0, 1, 2, 3, 4].map((i) => loudest(both.map((c) => inBand(c, i)))),
    side: loudest([right]) - loudest([left]),
  };
};
