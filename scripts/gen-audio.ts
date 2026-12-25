// Offline SFX baker: synthesises every effect into src/assets/audio/sfx/*.ogg.
// Pure procedural DSP → 16-bit WAV → ffmpeg (libopus). Committed + portable:
// `bun run scripts/gen-audio.ts` regenerates them anywhere ffmpeg is on PATH.
//
// Name voices to bake only those: `bun run gen-audio cry-elder`. Each voice has
// its own noise, the same each time. Clips from before that change when baked.
// `bun run scripts/loudness.ts` says what a change did to the mix.
//
// Music loops are NOT baked here — they're trimmed from external source tracks;
// see README (Audio) for that one-off recipe.
import { $ } from "bun";
import { nextFloat } from "~/engine/rng";
import { SR, toWav } from "./lib/wav";

const OUT = "src/assets/audio/sfx";

let seed = 0;
/** 0..1, from the seed that the voice being baked got from its name. */
const roll = (): number => {
  const [value, next] = nextFloat(seed);
  seed = next;
  return value;
};

// A mono render buffer with tiny DSP helpers layered onto it.
class Clip {
  buf: Float32Array;
  constructor(seconds: number) {
    this.buf = new Float32Array(Math.ceil(seconds * SR));
  }
  // Additive oscillator with exponential decay from `gain` to silence.
  tone(f0: number, f1: number, dur: number, gain: number, type = "sine") {
    const n = Math.min(this.buf.length, Math.ceil(dur * SR));
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const f = f0 * (f1 / f0) ** t;
      phase += (2 * Math.PI * f) / SR;
      const env = (1 - t) ** 2.2;
      this.buf[i] += osc(type, phase) * env * gain;
    }
  }
  // Filtered noise burst: one-pole lowpass on white noise, exp-decayed. It can
  // start late, slide its cutoff `to` another, take a share of its length to
  // `rise`, and break into `grains` a second, as wet things do when they tear.
  noise(
    dur: number,
    gain: number,
    cutoff: number,
    { at = 0, to = cutoff, rise = 0, grains = 0 } = {},
  ) {
    const from = Math.floor(at * SR);
    const n = Math.min(this.buf.length - from, Math.ceil(dur * SR));
    const grain = grains ? Math.ceil(SR / grains) : n;
    let [lp, now, next] = [0, 1, grains ? roll() : 1];
    for (let i = 0; i < n; i++) {
      const t = i / n;
      if (grains && i % grain === 0) [now, next] = [next, roll() ** 3];
      const a = 1 - Math.exp((-2 * Math.PI * cutoff * (to / cutoff) ** t) / SR);
      lp += a * (roll() * 2 - 1 - lp);
      const env = t < rise ? t / rise : ((1 - t) / (1 - rise)) ** 2;
      const wet = now + ((next - now) * (i % grain)) / grain;
      this.buf[from + i] += lp * env * wet * gain;
    }
  }
  // Something hard is struck: each partial is [Hz, seconds to fade, gain].
  strike(at: number, partials: readonly (readonly [number, number, number])[]) {
    const from = Math.floor(at * SR);
    for (const [hz, fade, gain] of partials) {
      const n = Math.min(this.buf.length - from, Math.ceil(fade * 6 * SR));
      for (let i = 0; i < n; i++) {
        const s = i / SR;
        const env = Math.min(1, s / 0.001) * Math.exp(-s / fade);
        this.buf[from + i] += Math.sin(2 * Math.PI * hz * s) * env * gain;
      }
    }
  }
  // Bone or shell breaks: a dry knock with no true note, larger as `hz` falls.
  crack(at: number, hz: number, gain: number) {
    const size = 420 / hz;
    this.noise(0.03 * size, gain * 1.6, hz * 5, { at });
    this.strike(
      at,
      [1, 1.63, 2.41, 3.67].map((ratio, i) => [
        hz * ratio * (0.92 + roll() * 0.16),
        (0.035 * size) / (1 + i * 0.6),
        gain / (1 + i * 0.5),
      ]),
    );
  }
  // Something with a throat: a glide through `path` (Hz), a wavering pitch, and a
  // flutter `rasp` times a second that roughens it.
  throat(
    path: readonly number[],
    gain: number,
    { type = "saw", waver = 0, rasp = 0 } = {},
  ) {
    const n = this.buf.length;
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const s = i / SR;
      const at = t * (path.length - 1);
      const k = Math.min(path.length - 2, Math.floor(at));
      const f = path[k] * (path[k + 1] / path[k]) ** (at - k);
      phase +=
        (2 * Math.PI * f * (1 + waver * Math.sin(2 * Math.PI * 5.5 * s))) / SR;
      const flutter = rasp
        ? 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * rasp * s))
        : 1;
      const env = Math.min(1, t / 0.08) * (1 - t) ** 1.3;
      // An open mouth darkens as it closes.
      lp += (0.05 + 0.2 * (1 - t)) * (osc(type, phase) - lp);
      this.buf[i] += lp * env * flutter * gain;
    }
  }
  // Push it into a soft ceiling. The overtones carry the weight to a speaker too
  // small for the weight itself.
  drive(amount: number) {
    const peak = this.buf.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    for (let i = 0; i < this.buf.length; i++)
      this.buf[i] = Math.tanh((this.buf[i] * amount) / (peak || 1));
  }
  // Cheap feedback-delay tail so hits ring out instead of clicking off.
  tail(delayS: number, feedback: number) {
    const d = Math.floor(delayS * SR);
    for (let i = d; i < this.buf.length; i++)
      this.buf[i] += this.buf[i - d] * feedback;
  }
}

const osc = (type: string, phase: number): number => {
  switch (type) {
    case "square":
      return Math.sin(phase) >= 0 ? 1 : -1;
    case "saw":
      return 1 - ((((phase / Math.PI) % 2) + 2) % 2);
    case "triangle":
      return Math.asin(Math.sin(phase)) * (2 / Math.PI);
  }
  return Math.sin(phase);
};

/** The same thing `count` times, a little apart: `<name>-1` and on. */
const takes = (
  name: string,
  count: number,
  make: (pitch: number) => Clip,
): Record<string, () => Clip> =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `${name}-${i + 1}`,
      () => make(0.9 + (0.2 * i) / (count - 1)),
    ]),
  );

// The voices. Each returns a rendered Clip.
const VOICES: Record<string, () => Clip> = {
  // The pilot's gun: a dull thump with a short breath, never a click.
  ...takes("gun", 3, (pitch) => {
    const c = new Clip(0.2);
    c.tone(230 * pitch, 90 * pitch, 0.15, 0.55);
    c.tone(640 * pitch, 330 * pitch, 0.11, 0.6, "triangle");
    c.noise(0.07, 1.4, 1500);
    c.drive(2);
    return c;
  }),
  // A foe spits: lower, slower to start and wet.
  ...takes("spit", 3, (pitch) => {
    const c = new Clip(0.26);
    c.throat([150 * pitch, 330 * pitch, 120 * pitch], 0.7, { rasp: 34 });
    c.noise(0.2, 0.9, 700, { rise: 0.15, grains: 60 });
    return c;
  }),
  // A shot lands in shell: a knock with meat behind it.
  ...takes("impact", 4, (pitch) => {
    const c = new Clip(0.22);
    c.tone(230 * pitch, 100 * pitch, 0.14, 0.45);
    c.crack(0, 430 * pitch, 0.7);
    c.noise(0.14, 1.6, 1300, { at: 0.012, grains: 90 });
    c.drive(2.5);
    return c;
  }),
  // A living thing bursts: it breaks, it tears, and it has time for half a cry.
  ...takes("kill", 4, (pitch) => {
    const c = new Clip(0.85);
    c.tone(135 * pitch, 40 * pitch, 0.42, 0.6);
    c.crack(0, 330 * pitch, 0.7);
    c.crack(0.05 + roll() * 0.03, 510 * pitch, 0.5);
    c.crack(0.12 + roll() * 0.05, 270 * pitch, 0.6);
    c.noise(0.5, 2.6, 1500, { to: 500, grains: 40 });
    c.throat([430 * pitch, 610 * pitch, 240 * pitch, 110 * pitch], 0.5, {
      rasp: 31,
      waver: 0.03,
    });
    c.drive(2.5);
    c.tail(0.07, 0.3);
    return c;
  }),
  // A mine or a warhead: one blow, and what it threw comes down.
  detonation() {
    const c = new Clip(1.1);
    c.tone(120, 34, 0.75, 0.6);
    c.noise(0.6, 2, 900, { to: 250 });
    for (let k = 0; k < 7; k++)
      c.crack(
        0.06 + k * 0.07 + roll() * 0.05,
        240 + roll() * 400,
        0.5 - k / 16,
      );
    c.drive(1.8);
    c.tail(0.08, 0.34);
    return c;
  },
  // The elder sign: a great bell in A minor, with a shock under the stroke.
  sign() {
    const c = new Clip(2);
    c.strike(0, [
      [110, 0.55, 0.5],
      [220, 0.5, 0.5],
      [221.5, 0.5, 0.35],
      [261.6, 0.42, 0.45],
      [329.6, 0.34, 0.35],
      [440, 0.36, 0.4],
      [523.3, 0.22, 0.25],
      [659.3, 0.24, 0.3],
      [880, 0.16, 0.2],
      [1318.5, 0.09, 0.15],
    ]);
    c.tone(100, 38, 0.5, 0.9);
    c.noise(0.6, 0.9, 3200, { to: 300 });
    c.drive(1.6);
    c.tail(0.13, 0.35);
    return c;
  },
  // The seal of a caller: many low mouths swell, and a door shuts on them.
  rite() {
    const c = new Clip(1.9);
    c.throat([55, 64, 60, 44], 0.7, { rasp: 9, waver: 0.02 });
    c.throat([78, 90, 85, 62], 0.6, { rasp: 7, waver: 0.03 });
    c.throat([165, 196, 175, 131], 0.35, { rasp: 13, waver: 0.03 });
    c.noise(1.3, 1.6, 240, { rise: 0.7 });
    c.crack(1.2, 90, 0.9);
    c.drive(2);
    return c;
  },
  // A great body gives way under its death cry, faster and faster (2.7 s, to
  // BOSS_BURST_GENS).
  "boss-breaks"() {
    const c = new Clip(2.8);
    for (let at = 0, gap = 0.44; at < 2.6; at += gap, gap *= 0.84) {
      c.crack(at, 90 + roll() * 130, 0.7 + at * 0.15);
      c.crack(at + 0.03 + roll() * 0.04, 260 + roll() * 300, 0.4);
      gap = Math.max(gap, 0.07);
    }
    c.throat([62, 55, 71, 80, 49], 0.4, { rasp: 15, waver: 0.03 });
    c.noise(2.7, 1.2, 500, { rise: 0.95, grains: 14 });
    c.drive(2.2);
    return c;
  },
  // Then it bursts: all of its weight at once, and a long fall of pieces.
  "boss-bursts"() {
    const c = new Clip(4.6);
    c.tone(88, 30, 2.4, 1);
    c.tone(190, 48, 0.8, 0.7);
    for (let k = 0; k < 6; k++) c.crack(k * 0.045, 120 + roll() * 240, 0.9);
    c.noise(0.7, 4, 2600, { to: 350 });
    c.noise(4.4, 2.4, 240, { to: 80 });
    for (let k = 0; k < 30; k++) {
      const t = (k + roll()) / 30;
      c.crack(0.35 + t ** 1.5 * 3, 150 + roll() * 420, 0.4 * (1 - t) + 0.04);
    }
    c.drive(3);
    c.tail(0.12, 0.3);
    return c;
  },
  emp() {
    const c = new Clip(0.5);
    c.tone(1100, 120, 0.32, 0.28, "square");
    c.noise(0.28, 0.14, 2600);
    c.tail(0.04, 0.3);
    return c;
  },
  // A base or an elder ward turns a shot away.
  ward() {
    const c = new Clip(0.6);
    c.tone(680, 700, 0.3, 0.18);
    c.tone(1020, 1050, 0.24, 0.12);
    c.tone(1530, 1560, 0.18, 0.07);
    return c;
  },
  // What the pilot does, one shape each. A missile runs off, up and away.
  missile() {
    const c = new Clip(0.75);
    c.crack(0, 260, 0.5);
    c.tone(110, 330, 0.5, 0.45, "saw");
    c.noise(0.7, 2.4, 500, { to: 2800, rise: 0.2 });
    c.drive(1.6);
    return c;
  },
  // A mine drops, locks and is armed: three knocks, each smaller.
  mine() {
    const c = new Clip(0.6);
    c.crack(0, 170, 0.9);
    c.strike(0.15, [
      [310, 0.05, 0.6],
      [742, 0.04, 0.45],
      [1190, 0.03, 0.3],
    ]);
    c.strike(0.33, [[1318.5, 0.05, 0.35]]);
    return c;
  },
  // The engine opens.
  boost() {
    const c = new Clip(0.9);
    c.throat([82, 165, 330, 440], 0.8, { rasp: 40 });
    c.noise(0.8, 1.4, 400, { to: 2400, rise: 0.35 });
    c.drive(1.8);
    return c;
  },
  // Glass that grows, where a hit on it falls.
  shield() {
    const c = new Clip(0.9);
    c.throat([329.6, 440, 659.3], 0.4, { type: "triangle" });
    c.throat([440, 523.3, 880], 0.3, { type: "triangle", waver: 0.008 });
    c.strike(0.3, [
      [880, 0.13, 0.3],
      [1318.5, 0.09, 0.2],
    ]);
    c.tail(0.06, 0.3);
    return c;
  },
  // A breath drawn in, and nobody is there.
  cloak() {
    const c = new Clip(0.9);
    c.noise(0.85, 2.6, 2600, { to: 180, rise: 0.55 });
    c.throat([523.3, 440, 329.6, 165], 0.35, { type: "sine", waver: 0.05 });
    return c;
  },
  // A hum with a pulse, wide and low.
  field() {
    const c = new Clip(1.1);
    c.throat([110, 124, 110], 0.8, { rasp: 11 });
    c.throat([165, 175, 165], 0.6, { rasp: 11 });
    c.noise(1, 0.8, 500, { rise: 0.3, grains: 22 });
    c.drive(2);
    return c;
  },
  // A wall of light goes out from the pilot, whether it meets anything or not.
  nova() {
    const c = new Clip(1.3);
    c.crack(0, 150, 1);
    c.tone(190, 38, 0.7, 0.9);
    c.noise(0.95, 3.4, 3400, { to: 220, rise: 0.06 });
    c.drive(2.2);
    c.tail(0.09, 0.32);
    return c;
  },
  // Something worth the detour: a broken chord of A minor.
  prize() {
    const c = new Clip(0.9);
    for (const [at, hz] of [
      [0, 440],
      [0.07, 523.3],
      [0.14, 659.3],
      [0.21, 880],
    ])
      c.strike(at, [
        [hz, 0.1 + at / 2, 0.5],
        [hz * 2, 0.06, 0.18],
      ]);
    c.tail(0.1, 0.3);
    return c;
  },
  arc() {
    const c = new Clip(0.35);
    c.noise(0.14, 0.2, 3200);
    c.tone(2400, 1600, 0.12, 0.08, "square");
    c.tail(0.03, 0.35);
    return c;
  },
  // The shield takes it: glass, struck and falling.
  "hurt-shield"() {
    const c = new Clip(0.35);
    c.tone(2300, 900, 0.16, 0.3, "square");
    c.tone(3100, 1700, 0.12, 0.2);
    c.noise(0.05, 0.5, 6000);
    c.tail(0.035, 0.35);
    return c;
  },
  // The hull takes it: a plate buckles, close to the ear.
  "hurt-hull"() {
    const c = new Clip(0.45);
    c.tone(520, 170, 0.24, 0.45, "saw");
    c.tone(910, 760, 0.3, 0.22, "triangle");
    c.tone(1490, 1330, 0.2, 0.14);
    c.noise(0.12, 0.7, 2600);
    c.tail(0.045, 0.3);
    return c;
  },
  // A choir of glass, falling.
  "cry-seraph"() {
    const c = new Clip(1.3);
    for (const [ratio, gain] of [
      [1, 0.4],
      [1.19, 0.3],
      [1.51, 0.25],
      [2.02, 0.15],
    ])
      c.throat([620 * ratio, 880 * ratio, 410 * ratio], gain, {
        type: "triangle",
        waver: 0.018,
      });
    c.noise(0.5, 0.2, 840);
    c.tail(0.09, 0.4);
    return c;
  },
  // A whale under the ice.
  "cry-dreamer"() {
    const c = new Clip(1.5);
    c.throat([95, 190, 130, 70], 0.7, { waver: 0.03 });
    c.throat([143, 283, 197, 104], 0.35, { type: "triangle", waver: 0.04 });
    c.tail(0.13, 0.45);
    return c;
  },
  // Dry and slow, more a door than a mouth.
  "cry-elder"() {
    const c = new Clip(1.4);
    c.throat([78, 62, 88, 48], 0.8, { rasp: 26 });
    c.throat([233, 187, 262, 140], 0.3, { type: "square", rasp: 13 });
    c.noise(1.2, 0.35, 243);
    c.tail(0.07, 0.35);
    return c;
  },
  // Three masks howl, never quite together.
  "cry-chaos"() {
    const c = new Clip(1.5);
    c.throat([180, 520, 610, 210], 0.5, { waver: 0.03, rasp: 17 });
    c.throat([127, 370, 455, 139], 0.5, { waver: 0.02, rasp: 11 });
    c.throat([90, 246, 322, 71], 0.5, { waver: 0.04 });
    c.tail(0.11, 0.42);
    return c;
  },
  counter() {
    const c = new Clip(0.3);
    c.tone(760, 1520, 0.16, 0.22, "triangle");
    c.tone(1520, 3040, 0.1, 0.08);
    return c;
  },
};

/** As loud as it goes, 1 dB under full, and closed at its end: no click. */
const normal = (buf: Float32Array): Float32Array => {
  const peak = buf.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
  const close = 0.03 * SR;
  return buf.map(
    (s, i) =>
      ((s * 0.89) / (peak || 1)) * Math.min(1, (buf.length - 1 - i) / close),
  );
};

await $`mkdir -p ${OUT}`;
const asked = process.argv.slice(2);
for (const [name, make] of Object.entries(VOICES)) {
  if (asked.length && !asked.includes(name)) continue;
  seed = Bun.hash.crc32(name);
  const wav = `${OUT}/${name}.wav`;
  await Bun.write(wav, toWav([normal(make().buf)]));
  await $`ffmpeg -y -v error -i ${wav} -fflags +bitexact -c:a libopus -b:a 96k ${OUT}/${name}.ogg`;
  await $`rm ${wav}`;
  console.log("baked ->", `${OUT}/${name}.ogg`);
}
