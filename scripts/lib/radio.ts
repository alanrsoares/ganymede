// A bad radio link, put on a clean voice: static and crackle while the channel
// is open, a squelch at each end, and a signal that breaks up. The same seed
// breaks it in the same places.

import { nextFloat, type Seed } from "~/engine/rng";

export const RATE = 48000; // samples a second

const LEAD = 0.2; // s of open channel before the voice
const TAIL = 0.34; // s after it
const HISS = 0.24; // against a voice that peaks at 1
const CRACKLES = 30; // a second
const WHINE = 0.03; // a carrier that is slightly off
/** One break in this many seconds of speech. */
const BREAK_EVERY = 0.42;

const at = (s: number): number => Math.round(s * RATE);

const dice = (seed: Seed) => {
  let now = seed;
  /** Evenly between `lo` and `hi`. */
  return (lo: number, hi: number): number => {
    const [roll, next] = nextFloat(now);
    now = next;
    return lo + roll * (hi - lo);
  };
};
type Dice = ReturnType<typeof dice>;

/** What is left of the signal, and how loud the static is over it. */
interface Signal {
  readonly voice: number[];
  readonly loss: number[];
}

type Damage = (part: Float32Array, roll: Dice) => Signal;
interface Break {
  readonly damage: Damage;
  /** It strikes where a word is this loud, as a share of its loudest. */
  readonly on: number;
}

const flat = (n: number, v: number): number[] => new Array(n).fill(v);

/** A slice repeats like a stuck record. It adds time, so no word is lost. */
const stutter: Damage = (part, roll) => {
  const slice = part.slice(0, at(roll(0.045, 0.075)));
  const again = Array.from({ length: Math.round(roll(2, 3)) }, () => [
    ...slice,
  ]).flat();
  const voice = [...again, ...part];
  return { voice, loss: flat(voice.length, 0.15) };
};

/** The signal is gone for a moment, and static fills the hole. */
const dropout: Damage = (part, roll) => {
  const hole = at(roll(0.035, 0.06));
  return {
    voice: Array.from(part, (v, i) => (i < hole ? 0 : v)),
    loss: Array.from(part, (_, i) => (i < hole ? 1 : 0)),
  };
};

/** Too few bits get through: the voice turns to steps. */
const crush: Damage = (part, roll) => {
  const bad = at(roll(0.09, 0.16));
  const step = Math.round(roll(16, 26));
  return {
    voice: Array.from(part, (v, i) =>
      i < bad ? Math.round(part[i - (i % step)] * 4) / 4 : v,
    ),
    loss: Array.from(part, (_, i) => (i < bad ? 0.35 : 0)),
  };
};

const BREAKS: readonly Break[] = [
  { damage: stutter, on: 0.35 }, // the start of a word
  { damage: dropout, on: 0.9 },
  { damage: crush, on: 0.8 },
];

const HOP = at(0.01);
/** Quieter than this is a pause, and nobody hears a pause break up. */
const PAUSE = 0.12;

/** The first place in `from`..`to` that is `on` times as loud as the loudest
 * there, or -1 when nobody speaks. */
const strike = (
  voice: Float32Array,
  from: number,
  to: number,
  on: number,
): number => {
  const loud: number[] = [];
  for (let i = from; i < to; i += HOP) {
    const part = voice.subarray(i, i + HOP * 2);
    loud.push(Math.sqrt(part.reduce((m, v) => m + v * v, 0) / part.length));
  }
  const most = Math.max(...loud);
  return most < PAUSE ? -1 : from + HOP * loud.findIndex((l) => l >= most * on);
};

/** Break the voice up about once in each `BREAK_EVERY`, on a word. */
const breakUp = (voice: Float32Array, roll: Dice): Signal => {
  const count = Math.max(3, Math.round(voice.length / at(BREAK_EVERY)));
  const size = Math.floor(voice.length / count);
  const first = Math.floor(roll(0, BREAKS.length));
  const hits = Array.from({ length: count }, (_, i) => {
    const { damage, on } = BREAKS[(first + i) % BREAKS.length];
    return { damage, from: strike(voice, i * size, (i + 1) * size, on) };
  }).filter((h) => h.from >= 0);
  const intact = voice.slice(0, hits[0]?.from ?? voice.length);
  const parts = [
    { voice: [...intact], loss: flat(intact.length, 0) },
    ...hits.map(({ damage, from }, i) =>
      damage(voice.slice(from, hits[i + 1]?.from ?? voice.length), roll),
    ),
  ];
  return {
    voice: parts.flatMap((p) => p.voice),
    loss: parts.flatMap((p) => p.loss),
  };
};

/** Loudness of the squelch: a burst as the channel opens, and a longer one as
 * it shuts. */
const squelch = (i: number, length: number): number => {
  const opened = i / at(0.07);
  const shuts = (i - (length - at(0.2))) / at(0.17);
  return (
    (opened < 1 ? 1 - opened : 0) +
    (shuts > 0 && shuts < 1 ? 1.3 * (1 - shuts) ** 0.6 : 0)
  );
};

/** `voice` as it comes over the link; both are mono at `RATE`. */
export const onRadio = (
  voice: Float32Array,
  seed: Seed,
): Float32Array<ArrayBuffer> => {
  const roll = dice(seed);
  const peak = voice.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
  const heard = breakUp(
    voice.map((v) => Math.tanh((v / peak) * 2.6)),
    roll,
  );
  const out = new Float32Array(at(LEAD) + heard.voice.length + at(TAIL));
  let crackle = 0;
  let fade = 1;
  let aim = 1;
  for (let i = 0; i < out.length; i++) {
    const n = i - at(LEAD);
    if (i % at(0.09) === 0) aim = roll(0.5, 1.7); // the static comes and goes
    fade += (aim - fade) * 0.0006;
    if (roll(0, RATE) < CRACKLES) crackle = roll(0.5, 1.2);
    crackle *= 0.985;
    const open = squelch(i, out.length);
    const shut = i > out.length - at(0.03) ? 0 : 1;
    const noise =
      HISS * fade + 0.4 * (heard.loss[n] ?? 0) + 0.55 * open + crackle;
    const whine =
      WHINE * Math.sin(((2 * Math.PI * i) / RATE) * (1720 + 60 * fade));
    out[i] = shut * ((heard.voice[n] ?? 0) + noise * roll(-1, 1) + whine);
  }
  return out;
};
