// Offline SFX baker: synthesises the marquee combat hits (the loud, rare ones)
// into src/assets/audio/sfx/*.ogg. Pure procedural DSP → 16-bit WAV → ffmpeg
// (libopus). Committed + portable: `bun run scripts/gen-audio.ts` regenerates
// them anywhere ffmpeg is on PATH. The dense/cheap sounds (muzzle, impact) stay
// synthesised live in the runtime; only these are baked for extra body.
//
// Name voices to bake only those: `bun run gen-audio cry-elder`. The noise is
// random, so baking all of them changes every file.
//
// Music loops are NOT baked here — they're trimmed from external source tracks;
// see README (Audio) for that one-off recipe.
import { $ } from "bun";

const SR = 48000;
const OUT = "src/assets/audio/sfx";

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
  // Filtered noise burst: one-pole lowpass on white noise, exp-decayed.
  noise(dur: number, gain: number, cutoff: number) {
    const n = Math.min(this.buf.length, Math.ceil(dur * SR));
    const a = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      lp += a * (Math.random() * 2 - 1 - lp);
      this.buf[i] += lp * (1 - i / n) ** 2 * gain;
    }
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

// The marquee voices. Each returns a rendered Clip.
const VOICES: Record<string, () => Clip> = {
  explosion() {
    const c = new Clip(0.7);
    c.tone(170, 42, 0.5, 0.55);
    c.noise(0.45, 1.1, 1200);
    c.tail(0.06, 0.28);
    return c;
  },
  detonation() {
    const c = new Clip(0.9);
    c.tone(120, 32, 0.75, 0.6);
    c.noise(0.6, 1.4, 800);
    c.tail(0.08, 0.34);
    return c;
  },
  emp() {
    const c = new Clip(0.5);
    c.tone(1100, 120, 0.32, 0.28, "square");
    c.noise(0.28, 0.14, 2600);
    c.tail(0.04, 0.3);
    return c;
  },
  shield() {
    const c = new Clip(0.6);
    c.tone(680, 700, 0.3, 0.18);
    c.tone(1020, 1050, 0.24, 0.12);
    c.tone(1530, 1560, 0.18, 0.07);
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

// Peak-normalise to -1 dBFS, then quantise to a 16-bit PCM mono WAV buffer.
const toWav = (f32: Float32Array): Uint8Array => {
  let peak = 0;
  for (const s of f32) peak = Math.max(peak, Math.abs(s));
  const g = peak > 0 ? 0.89 / peak : 1;
  const bytes = new Uint8Array(44 + f32.length * 2);
  const dv = new DataView(bytes.buffer);
  const tag = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i));
  };
  tag(0, "RIFF");
  dv.setUint32(4, 36 + f32.length * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, SR, true);
  dv.setUint32(28, SR * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  tag(36, "data");
  dv.setUint32(40, f32.length * 2, true);
  for (let i = 0; i < f32.length; i++)
    dv.setInt16(
      44 + i * 2,
      Math.max(-1, Math.min(1, f32[i] * g)) * 32767,
      true,
    );
  return bytes;
};

await $`mkdir -p ${OUT}`;
const asked = process.argv.slice(2);
for (const [name, make] of Object.entries(VOICES)) {
  if (asked.length && !asked.includes(name)) continue;
  const wav = `${OUT}/${name}.wav`;
  await Bun.write(wav, toWav(make().buf));
  await $`ffmpeg -y -v error -i ${wav} -c:a libopus -b:a 96k ${OUT}/${name}.ogg`;
  await $`rm ${wav}`;
  console.log("baked ->", `${OUT}/${name}.ogg`);
}
