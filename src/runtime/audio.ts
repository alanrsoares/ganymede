// Audio edge: the game's sound, driven entirely off the pure sim. Every combat
// event the sim already emits as a `Burst` becomes a sound — the loud, rare
// hits (explosion, EMP, …) play pre-baked OGG samples for body; the dense cheap
// ones (muzzle, impact) are synthesised live so a firefight never thrashes the
// sample voices. The soundtrack underneath is in music.ts.
//
// Everything hangs off one AudioContext, suspended until the first user gesture
// (autoplay policy). The mixer UI drives per-bus levels + mute (also `M`); every
// choice persists to localStorage.

import type { Order } from "~/ui/orders";
import {
  BURST_ARC,
  BURST_COUNTER,
  BURST_DETONATION,
  BURST_EMP,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_RITE,
  BURST_SHIELD,
  BURST_SIGN,
  type World,
} from "~/world";
import { createMusic, fetchDecode, type Scene } from "./music";
import { createVoice } from "./voice";

const MUTE_KEY = "ganymede.muted";
const SFX_DIR = "assets/audio/sfx";
// The great events first. A big fight fills a frame from the top, so the shots
// and pings give way, and never the Break that caused them.
const RANKED = [
  BURST_SIGN,
  BURST_RITE,
  BURST_DETONATION,
  BURST_EXPLOSION,
  BURST_EMP,
  BURST_COUNTER,
  BURST_ARC,
  BURST_SHIELD,
  BURST_IMPACT,
  BURST_MUZZLE,
];
const PER_KIND = 2;
const PER_FRAME = 8;

/** Which of the bursts of one frame sound, by kind. */
export const audible = (kinds: readonly number[]): number[] =>
  RANKED.flatMap((kind) =>
    kinds.filter((k) => k === kind).slice(0, PER_KIND),
  ).slice(0, PER_FRAME);

export type Bus = "master" | "music" | "sfx" | "voice";

// User-facing 0..1 fader per bus. `master` doubles as the pre-limiter ceiling;
// music sits under SFX by default.
export interface Levels {
  master: number;
  music: number;
  sfx: number;
  voice: number;
}
const DEFAULT_LEVELS: Levels = { master: 0.6, music: 0.42, sfx: 1, voice: 0.8 };
const LEVEL_KEY = (b: Bus) => `ganymede.vol.${b}`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const loadLevels = (): Levels => {
  const read = (b: Bus): number => {
    const raw = localStorage.getItem(LEVEL_KEY(b));
    if (raw === null) return DEFAULT_LEVELS[b];
    const v = Number(raw);
    return Number.isFinite(v) ? clamp01(v) : DEFAULT_LEVELS[b];
  };
  return {
    master: read("master"),
    music: read("music"),
    sfx: read("sfx"),
    voice: read("voice"),
  };
};

export interface Audio {
  resume(): void;
  /** Stop or restart the sound with the app. Does nothing before `resume`. */
  sleep(on: boolean): void;
  frame(world: World, now: number): void;
  setScene(scene: Scene): void;
  toggleMute(): void;
  setLevel(bus: Bus, v: number): void;
  getLevels(): Levels & { muted: boolean };
  skip(): void;
  /** Play a reward or menu sound. `chain` picks the note of a kill. */
  chime(id: ChimeId, chain?: number): void;
  /** A boss cries out. It is slower and deeper as it dies. */
  cry(boss: CryId, when: CryMoment): void;
  /** The pilot is hit, on the shield or through it. */
  hurt(part: HurtPart): void;
  /** The order on the radio now, each frame. It is spoken once. */
  order(order: Order | null): void;
}

// Rewards and menus speak in one minor scale, in semitones above A3, so any two
// of them that sound together still agree.
interface Chime {
  readonly notes: readonly number[];
  /** Seconds from one note to the next. */
  readonly gap: number;
  readonly dur: number;
  readonly gain: number;
  readonly type: OscillatorType;
}

const CHIMES = {
  kill: { notes: [], gap: 0, dur: 0.22, gain: 0.09, type: "triangle" },
  graze: { notes: [43], gap: 0, dur: 0.06, gain: 0.035, type: "triangle" },
  tier: {
    notes: [12, 19, 24],
    gap: 0.06,
    dur: 0.35,
    gain: 0.1,
    type: "square",
  },
  chainLost: { notes: [10, 3], gap: 0.1, dur: 0.3, gain: 0.05, type: "sine" },
  wave: {
    notes: [0, 7, 12, 15, 19, 24],
    gap: 0.075,
    dur: 0.6,
    gain: 0.1,
    type: "triangle",
  },
  rank: {
    notes: [12, 15, 19, 24],
    gap: 0.055,
    dur: 0.45,
    gain: 0.09,
    type: "triangle",
  },
  pickup: { notes: [19, 24], gap: 0.05, dur: 0.18, gain: 0.07, type: "sine" },
  // One note called up through three octaves.
  ready: {
    notes: [7, 19, 31],
    gap: 0.1,
    dur: 0.6,
    gain: 0.2,
    type: "triangle",
  },
  // Two notes too close to rest, back and forth.
  lowHull: {
    notes: [15, 14, 15, 14],
    gap: 0.13,
    dur: 0.2,
    gain: 0.25,
    type: "square",
  },
  life: {
    notes: [0, -5, -12],
    gap: 0.15,
    dur: 0.7,
    gain: 0.08,
    type: "sawtooth",
  },
  best: {
    notes: [12, 15, 19, 24, 27, 31],
    gap: 0.08,
    dur: 0.7,
    gain: 0.09,
    type: "triangle",
  },
  feat: { notes: [7, 12, 19], gap: 0.12, dur: 0.8, gain: 0.08, type: "sine" },
  focus: { notes: [31], gap: 0, dur: 0.04, gain: 0.02, type: "sine" },
  confirm: { notes: [19, 26], gap: 0.03, dur: 0.1, gain: 0.04, type: "sine" },
} satisfies Record<string, Chime>;

export type ChimeId = keyof typeof CHIMES;

const PENTATONIC = [0, 3, 5, 7, 10];
const TOP_STEP = 14;

/** Each kill of a chain sounds one step higher, up to three octaves. */
export const chainNote = (chain: number): number => {
  const step = Math.min(TOP_STEP, Math.max(0, chain - 1));
  return (
    12 +
    PENTATONIC[step % PENTATONIC.length] +
    12 * Math.floor(step / PENTATONIC.length)
  );
};

// Which burst kinds play a baked sample, and its relative mix level.
const SAMPLE: Record<number, { file: string; gain: number }> = {
  [BURST_EXPLOSION]: { file: "explosion", gain: 0.9 },
  [BURST_DETONATION]: { file: "detonation", gain: 1 },
  [BURST_EMP]: { file: "emp", gain: 0.75 },
  [BURST_SHIELD]: { file: "shield", gain: 0.6 },
  [BURST_ARC]: { file: "arc", gain: 0.6 },
  [BURST_COUNTER]: { file: "counter", gain: 0.6 },
  [BURST_SIGN]: { file: "detonation", gain: 0.9 },
  [BURST_RITE]: { file: "detonation", gain: 0.8 },
};

/** Bosses with a cry of their own, by skin: `sfx/cry-<skin>.ogg`. */
export const CRIES = ["seraph", "dreamer", "elder", "chaos"] as const;
export type CryId = (typeof CRIES)[number];
/** How fast the one clip plays at each moment of the fight. */
const CRY_RATE = { arrive: 0.9, change: 1.12, death: 0.68 };
export type CryMoment = keyof typeof CRY_RATE;
const CRY_GAIN = 0.8;

export type HurtPart = "shield" | "hull";
/** `sfx/hurt-<part>.ogg`, and how loud. */
const HURT_GAIN: Record<HurtPart, number> = { shield: 0.75, hull: 1 };

/** Every baked clip, by file name in `sfx/`. */
type Clips = Map<string, AudioBuffer>;
const CLIPS = new Set([
  ...Object.values(SAMPLE).map((s) => s.file),
  ...CRIES.map((id) => `cry-${id}`),
  ...Object.keys(HURT_GAIN).map((part) => `hurt-${part}`),
]);

interface Kit {
  ctx: AudioContext;
  bus: GainNode;
}

// A one-shot filtered noise burst — the live-synth body for muzzle/impact and
// the fallback for a marquee hit whose sample hasn't finished loading.
const noiseHit = (
  k: Kit,
  dur: number,
  gain: number,
  cutoff: number,
  type: BiquadFilterType,
) => {
  const t = k.ctx.currentTime;
  const n = Math.floor(dur * k.ctx.sampleRate);
  const buf = k.ctx.createBuffer(1, n, k.ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = k.ctx.createBufferSource();
  const bq = k.ctx.createBiquadFilter();
  const g = k.ctx.createGain();
  src.buffer = buf;
  bq.type = type;
  bq.frequency.value = cutoff * (0.9 + Math.random() * 0.2);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bq).connect(g).connect(k.bus);
  src.start(t);
};

// One plucked note: a sharp start and a soft tail, never a click.
const pluck = (k: Kit, semitone: number, at: number, c: Chime) => {
  const osc = k.ctx.createOscillator();
  const g = k.ctx.createGain();
  osc.type = c.type;
  osc.frequency.value = 220 * 2 ** (semitone / 12);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(c.gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + c.dur);
  osc.connect(g).connect(k.bus);
  osc.start(at);
  osc.stop(at + c.dur + 0.02);
};

const playChime = (k: Kit | undefined, id: ChimeId, chain: number) => {
  if (k?.ctx.state !== "running") return;
  const c: Chime = CHIMES[id];
  const notes = id === "kill" ? [chainNote(chain)] : c.notes;
  const t = k.ctx.currentTime;
  for (const [i, n] of notes.entries()) pluck(k, n, t + i * c.gap, c);
};

// Fire a baked sample one-shot. Pitched down (with jitter) so the marquee hits
// land heavy and doom-slow rather than tinny; the bus reverb does the rest.
const playSample = (
  k: Kit,
  buf: AudioBuffer,
  gain: number,
  rate = 0.8 + Math.random() * 0.08,
) => {
  const src = k.ctx.createBufferSource();
  const g = k.ctx.createGain();
  src.buffer = buf;
  src.playbackRate.value = rate;
  g.gain.value = gain;
  src.connect(g).connect(k.bus);
  src.start(k.ctx.currentTime);
};

// Play the right voice for one burst kind: live synth for the dense cheap hits,
// a baked sample (or a synth stand-in until it loads) for the marquee ones.
const voice = (k: Kit, kind: number, clips: Clips) => {
  if (kind === BURST_MUZZLE) return noiseHit(k, 0.05, 0.05, 1300, "highpass");
  if (kind === BURST_IMPACT) return noiseHit(k, 0.09, 0.09, 550, "bandpass");
  const s = SAMPLE[kind];
  if (!s) return;
  const buf = clips.get(s.file);
  if (buf) playSample(k, buf, s.gain);
  else noiseHit(k, 0.3, 0.3, 1000, "lowpass"); // sample still loading
};

// Diff the burst list against the last-sounded id and sound the fresh ones.
// Returns the new high-water id.
const soundBursts = (k: Kit, world: World, clips: Clips, cursor: number) => {
  const fresh = world.bursts.items.filter((b) => b.id > cursor);
  for (const kind of audible(fresh.map((b) => b.kind))) voice(k, kind, clips);
  return maxBurstId(world, cursor);
};

// Highest live burst id — fast-forwards the cursor while muted so unmuting
// doesn't dump a backlog of stale bursts.
const maxBurstId = (world: World, cursor: number) => {
  let m = cursor;
  for (const b of world.bursts.items) if (b.id > m) m = b.id;
  return m;
};

interface Engine {
  kit: Kit;
  master: GainNode;
  musicBus: GainNode;
  music: ReturnType<typeof createMusic>;
  clips: Clips;
  voiceBus: GainNode;
  voice: ReturnType<typeof createVoice>;
}

// Construct the whole graph on the first gesture (autoplay policy): sfxBus +
// musicBus → master → limiter → speakers, and kick off async asset loading.
// Synthetic impulse response: decaying noise, stereo-decorrelated. `decay`
// shapes the tail curve (higher = faster initial falloff, longer sparse tail).
const makeReverbIR = (
  ctx: AudioContext,
  seconds: number,
  decay: number,
): AudioBuffer => {
  const len = Math.floor(seconds * ctx.sampleRate);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++)
      d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
  }
  return ir;
};

// A dark, cavernous reverb send for the SFX bus — the "cosmic" space that makes
// hits bloom. Low-passed so the tail is doom-dark, not fizzy; wet level kept
// modest so dense muzzle fire doesn't wash out.
const buildSfxSend = (ctx: AudioContext, master: GainNode): GainNode => {
  const send = ctx.createGain();
  const reverb = ctx.createConvolver();
  reverb.buffer = makeReverbIR(ctx, 3.4, 2.2);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1700;
  const wet = ctx.createGain();
  wet.gain.value = 0.27;
  send.connect(reverb).connect(lp).connect(wet).connect(master);
  return send;
};

const buildEngine = (levels: Levels, muted: boolean, scene: Scene): Engine => {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = muted ? 0 : levels.master;
  // Brick-wall peak limiter, NOT a broadband compressor. WebAudio's default
  // DynamicsCompressor (threshold -24dB, ratio 12) pumps continuously under
  // loudness-normalised music and ducks SFX transients on the shared bus,
  // colouring their tone. A high threshold + fast attack only tames true peaks,
  // so music and SFX pass through uncompressed.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.1;
  master.connect(limiter).connect(ctx.destination);
  const bus = ctx.createGain();
  bus.gain.value = levels.sfx;
  bus.connect(master); // dry
  bus.connect(buildSfxSend(ctx, master)); // wet — cosmic-doom reverb space
  const musicBus = ctx.createGain();
  musicBus.gain.value = levels.music;
  musicBus.connect(master);
  const clips: Clips = new Map();
  for (const file of CLIPS)
    void fetchDecode(ctx, `${SFX_DIR}/${file}.ogg`).then((b) =>
      clips.set(file, b),
    );
  // Its own gain, so the music can give way without moving its fader.
  const duck = ctx.createGain();
  duck.connect(musicBus);
  const music = createMusic(ctx, duck);
  const voiceBus = ctx.createGain();
  voiceBus.gain.value = levels.voice;
  voiceBus.connect(master);
  const voice = createVoice(ctx, voiceBus, duck);
  music.setScene(scene);
  return {
    kit: { ctx, bus },
    master,
    musicBus,
    music,
    clips,
    voiceBus,
    voice,
  };
};

const playClip = (
  eng: Engine | null,
  file: string,
  gain: number,
  rate?: number,
) => {
  const buf = eng?.clips.get(file);
  if (!eng || !buf || eng.kit.ctx.state !== "running") return;
  playSample(eng.kit, buf, gain, rate);
};

const speak = (eng: Engine | null, order: Order | null) => {
  if (eng?.kit.ctx.state === "running") eng.voice.hear(order);
};

const sleepAll = (eng: Engine | null, on: boolean) => {
  const ctx = eng?.kit.ctx;
  void (on ? ctx?.suspend() : ctx?.resume());
};

// The gain node behind each bus, once the graph exists.
const busNode = (eng: Engine | null, b: Bus): GainNode | undefined =>
  eng
    ? {
        master: eng.master,
        music: eng.musicBus,
        sfx: eng.kit.bus,
        voice: eng.voiceBus,
      }[b]
    : undefined;

// The imperative audio port. Holds mute + level + playback state; the graph is
// built lazily by `buildEngine` the first time `resume` runs under a gesture.
export const createAudio = (): Audio => {
  let muted = localStorage.getItem(MUTE_KEY) === "1";
  const levels = loadLevels();
  let eng: Engine | null = null;
  let cursor = 0;
  let prevAge = 0;
  let scene: Scene = "menu";

  // The value each bus should sit at now.
  const targetFor = (b: Bus) => (b === "master" && muted ? 0 : levels[b]);
  const apply = (b: Bus) => {
    const node = busNode(eng, b);
    if (node && eng)
      node.gain.setTargetAtTime(targetFor(b), eng.kit.ctx.currentTime, 0.04);
  };

  const setLevel = (b: Bus, v: number) => {
    levels[b] = clamp01(v);
    localStorage.setItem(LEVEL_KEY(b), String(levels[b]));
    apply(b);
  };
  const getLevels = () => ({ ...levels, muted });
  const toggleMute = () => {
    muted = !muted;
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    apply("master");
  };
  const resume = () => {
    eng ??= buildEngine(levels, muted, scene);
    void eng.kit.ctx.resume();
  };
  const setScene = (s: Scene) => {
    scene = s;
    eng?.music.setScene(s);
  };
  const frame = (world: World, _now: number) => {
    const e = eng;
    if (!e) return;
    if (e.kit.ctx.state !== "running") return;
    e.music.pump();
    if (world.age < prevAge) cursor = 0; // a match reset rewound the sim
    prevAge = world.age;
    cursor = muted
      ? maxBurstId(world, cursor)
      : soundBursts(e.kit, world, e.clips, cursor);
  };

  return {
    resume,
    sleep: (on) => sleepAll(eng, on),
    frame,
    setScene,
    toggleMute,
    setLevel,
    getLevels,
    skip: () => eng?.music.skip(),
    chime: (id, chain = 1) => playChime(eng?.kit, id, chain),
    cry: (boss, when) => playClip(eng, `cry-${boss}`, CRY_GAIN, CRY_RATE[when]),
    hurt: (part) => playClip(eng, `hurt-${part}`, HURT_GAIN[part]),
    order: (o) => speak(muted ? null : eng, o),
  };
};
