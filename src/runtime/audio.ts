// Audio edge: the game's sound, driven entirely off the pure sim. Every combat
// event the sim already emits as a `Burst` becomes a baked sound (crowd.ts), and
// rewards.ts asks for the rest. The soundtrack underneath is in music.ts.
//
// The mix has an order: danger to the pilot, then the voices, then the great events,
// then the crowd of shots, hits and kills, which gives way to all of them.
//
// Everything hangs off one AudioContext, suspended until the first user gesture
// (autoplay policy). The mixer UI drives per-bus levels + mute (also `M`); every
// choice persists to localStorage.

import type { Burst, World } from "~/world";
import {
  admit,
  BATTLE,
  type BattleSound,
  type Heard,
  type Noise,
  panOf,
  VOICES,
  voiceOf,
} from "./crowd";
import { type Deed, readDeeds } from "./deeds";
import { createMusic, fetchDecode, type Scene } from "./music";
import { createVoice, type Said } from "./voice";

const MUTE_KEY = "ganymede.muted";
const SFX_DIR = "assets/audio/sfx";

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
  /** Play a reward or menu sound. `chain` picks the note of a kill
   * or of the flute. */
  chime(id: ChimeId, chain?: number): void;
  /** A boss cries out. It is slower and deeper as it dies. */
  cry(boss: CryId, when: CryMoment): void;
  /** The pilot is hit, on the shield or through it. */
  hurt(part: HurtPart): void;
  /** The gun or the whole hull of the pilot grows. */
  grow(part: GrowPart): void;
  /** The line that is up, each frame of a run. It is spoken once. */
  say(said: Said): void;
  /** Say a clip over whoever speaks, as often as it is asked for. */
  recall(clip: string): void;
  /** End what is being said. */
  hush(): void;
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
  /** Danger: the crowd gives way to it for this many seconds. */
  readonly over?: number;
}

export const CHIMES = {
  kill: { notes: [], gap: 0, dur: 0.22, gain: 0.3, type: "triangle" },
  graze: { notes: [43], gap: 0, dur: 0.06, gain: 0.16, type: "triangle" },
  tier: {
    notes: [12, 19, 24],
    gap: 0.06,
    dur: 0.35,
    gain: 0.13,
    type: "square",
  },
  chainLost: { notes: [10, 3], gap: 0.1, dur: 0.3, gain: 0.11, type: "sine" },
  wave: {
    notes: [0, 7, 12, 15, 19, 24],
    gap: 0.075,
    dur: 0.6,
    gain: 0.16,
    type: "triangle",
  },
  rank: {
    notes: [12, 15, 19, 24],
    gap: 0.055,
    dur: 0.45,
    gain: 0.14,
    type: "triangle",
  },
  pickup: { notes: [19, 24], gap: 0.05, dur: 0.18, gain: 0.13, type: "sine" },
  // A base falls: hammer blows, then the way up.
  fort: {
    notes: [0, 0, 7, 12, 19],
    gap: 0.11,
    dur: 0.5,
    gain: 0.2,
    type: "sawtooth",
  },
  // An elder gate mends: slow, and higher than anything that hurts.
  gate: {
    notes: [12, 15, 22, 27],
    gap: 0.15,
    dur: 1,
    gain: 0.16,
    type: "sine",
  },
  // The Piper plays one of these on each beat: three that agree, and then, on a
  // broken flute, the three of the scale that never come to rest.
  flute: {
    notes: [12, 15, 19, 14, 20, 17],
    gap: 0,
    dur: 0.42,
    gain: 0.12,
    type: "sine",
  },
  // Something else has answered: the one interval of the scale with no rest in it.
  called: {
    notes: [-10, -4, -10, -4],
    gap: 0.2,
    dur: 0.8,
    gain: 0.45,
    over: 1.2,
    type: "sawtooth",
  },
  // The night-gaunt answers the pilot, from below.
  ally: {
    notes: [-5, 0, 3, 10, 12],
    gap: 0.09,
    dur: 0.7,
    gain: 0.16,
    type: "triangle",
  },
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
    gain: 0.32,
    over: 0.7,
    type: "square",
  },
  life: {
    notes: [0, -5, -12],
    gap: 0.15,
    dur: 0.7,
    gain: 0.5,
    over: 1.2,
    type: "sawtooth",
  },
  best: {
    notes: [12, 15, 19, 24, 27, 31],
    gap: 0.08,
    dur: 0.7,
    gain: 0.15,
    type: "triangle",
  },
  // A dock closes on the hull: low, and at rest. Then it has no more to give.
  docked: {
    notes: [-12, -5],
    gap: 0.07,
    dur: 0.4,
    gain: 0.3,
    type: "triangle",
  },
  fed: { notes: [12, 19, 27], gap: 0.08, dur: 0.45, gain: 0.11, type: "sine" },
  feat: { notes: [7, 12, 19], gap: 0.12, dur: 0.8, gain: 0.12, type: "sine" },
  focus: { notes: [31], gap: 0, dur: 0.04, gain: 0.08, type: "sine" },
  confirm: {
    notes: [7, 12],
    gap: 0.04,
    dur: 0.1,
    gain: 0.12,
    type: "triangle",
  },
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

/** Bosses with a cry of their own, by skin: `sfx/cry-<skin>.ogg`. */
export const CRIES = ["seraph", "dreamer", "elder", "chaos"] as const;
export type CryId = (typeof CRIES)[number];
/** How fast the one clip plays at each moment of the fight. */
const CRY_RATE = { arrive: 0.9, change: 1.12, death: 0.68 };
export type CryMoment = keyof typeof CRY_RATE;
/** The elder is all depth, which a small speaker does not have. */
const CRY_GAIN: Record<CryId, number> = {
  seraph: 0.8,
  dreamer: 0.8,
  elder: 1.1,
  chaos: 0.8,
};

export type HurtPart = "shield" | "hull";
/** `sfx/hurt-<part>.ogg`, and how loud. */
const HURT_GAIN: Record<HurtPart, number> = { shield: 0.9, hull: 1.25 };

/** What a core or a path does to the pilot. The break in the clip falls where the
 * crown opens (`growth` in overlay.wgsl). */
export type GrowPart = "gun" | "form";
/** `sfx/grow-<part>.ogg`: how loud, and how long the crowd gives way. */
export const GROW: Record<GrowPart, { gain: number; over: number }> = {
  gun: { gain: 0.42, over: 1.1 },
  form: { gain: 0.45, over: 1.8 },
};

/** How loud, and for how many seconds the crowd gives way. */
export const DEEDS: Record<Deed, { gain: number; over: number }> = {
  missile: { gain: 0.22, over: 0.2 },
  mine: { gain: 0.5, over: 0.2 },
  boost: { gain: 0.17, over: 0.3 },
  shield: { gain: 0.27, over: 0.3 },
  cloak: { gain: 0.3, over: 0.3 },
  field: { gain: 0.17, over: 0.3 },
  nova: { gain: 0.42, over: 0.7 },
  prize: { gain: 0.35, over: 0.2 },
  "boss-breaks": { gain: 0.55, over: 2 },
  "boss-bursts": { gain: 0.9, over: 2 },
};

/** Every baked clip, by file name in `sfx/`. */
type Clips = Map<string, AudioBuffer>;
const CLIPS = new Set([
  ...Object.values(BATTLE).flatMap((s) => s.takes),
  ...Object.keys(DEEDS),
  ...CRIES.map((id) => `cry-${id}`),
  ...Object.keys(HURT_GAIN).map((part) => `hurt-${part}`),
  ...Object.keys(GROW).map((part) => `grow-${part}`),
  ...Object.values(VOICES).flatMap((v) => v.takes),
]);

interface Kit {
  ctx: AudioContext;
  bus: GainNode;
  /** Shots, hits and kills go in here. It gives way to what matters more. */
  crowd: GainNode;
  /** The great events go in here. They give way to CONTROL only. */
  great: GainNode;
  hushedTo: number;
  clips: Clips;
  /** When each chime last began. */
  rung: Map<ChimeId, number>;
}

/** A Break pours its orbs into the pilot at once, and that is one chime. */
const SAME_CHIME = 0.04;

/** Hold the crowd down for so many seconds, or for longer if it is held. */
const hush = (k: Kit, seconds: number) => {
  const t = k.ctx.currentTime;
  k.hushedTo = Math.max(k.hushedTo, t + seconds);
  const { gain } = k.crowd;
  gain.cancelScheduledValues(t);
  gain.setTargetAtTime(0.45, t, 0.015);
  gain.setTargetAtTime(1, k.hushedTo, 0.2);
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
  if (!isRunning(k)) return;
  const t = k.ctx.currentTime;
  if (t - (k.rung.get(id) ?? -1) < SAME_CHIME) return;
  k.rung.set(id, t);
  const c: Chime = CHIMES[id];
  const one = { kill: chainNote(chain), flute: c.notes[chain] };
  const notes = id === "kill" || id === "flute" ? [one[id]] : c.notes;
  for (const [i, n] of notes.entries()) pluck(k, n, t + i * c.gap, c);
  if (c.over) hush(k, c.over);
};

interface Shot {
  readonly gain: number;
  readonly rate?: number;
  readonly pan?: number;
  readonly out?: AudioNode;
}

const playSample = (
  k: Kit,
  buf: AudioBuffer,
  { gain, rate = 1, pan = 0, out = k.bus }: Shot,
) => {
  const src = k.ctx.createBufferSource();
  const g = k.ctx.createGain();
  const side = k.ctx.createStereoPanner();
  src.buffer = buf;
  src.playbackRate.value = rate;
  // The panner takes 3 dB from each side of a sound in the middle.
  g.gain.value = gain * Math.SQRT2;
  side.pan.value = pan;
  src.connect(g).connect(side).connect(out);
  src.start();
};

const isRunning = (k: Kit | undefined): k is Kit => k?.ctx.state === "running";

/** A clip that the crowd gives way to, for so many seconds. */
const playClip = (
  k: Kit | undefined,
  file: string,
  shot: Shot,
  over: number,
) => {
  const buf = k?.clips.get(file);
  if (!buf || !isRunning(k)) return;
  playSample(k, buf, shot);
  hush(k, over);
};

/** The share of a clip that keeps its place. The rest is tail. */
const BUSY = 0.5;

const createCrowd = (k: Kit) => {
  let busy: { sound: BattleSound; until: number }[] = [];
  let turn = 0;
  const play = ({ sound, burst, among }: Heard, pan: number) => {
    const { over }: Noise = BATTLE[sound];
    const { takes, gain, rate: pitch } = voiceOf(sound, burst);
    const buf = k.clips.get(takes[turn++ % takes.length]);
    if (!buf) return;
    const rate = pitch * (0.96 + Math.random() * 0.08);
    playSample(k, buf, {
      gain: gain / Math.sqrt(1 + among),
      rate,
      pan,
      out: over ? k.great : k.crowd,
    });
    if (over) hush(k, over);
    const until = k.ctx.currentTime + (buf.duration * BUSY) / rate;
    busy.push({ sound, until });
  };
  return (fresh: readonly Burst[], pilot?: { x: number; y: number }) => {
    busy = busy.filter((b) => b.until > k.ctx.currentTime);
    const playing = (sound: BattleSound) =>
      busy.filter((b) => b.sound === sound).length;
    for (const heard of admit(fresh, pilot, playing))
      play(heard, panOf(heard.burst.x, pilot));
  };
};

const pilotOf = (world: World) =>
  world.ships.items.find((s) => s.id === world.controlledShipId);

/** Sounds what is new in the world since the last frame. */
const createBattle = (k: Kit) => {
  const crowd = createCrowd(k);
  let last: World | null = null;
  let cursor = 0; // the last burst that was heard
  return (world: World, silent: boolean) => {
    const prev = last ?? world;
    last = world;
    if (world.age < prev.age) cursor = 0; // a match reset rewound the sim
    const fresh = world.bursts.items.filter((b) => b.id > cursor);
    // Even in silence, or the bursts of a mute would all sound at its end.
    cursor = fresh.reduce((max, b) => Math.max(max, b.id), cursor);
    if (silent) return;
    for (const deed of readDeeds(prev, world))
      playClip(k, deed, { ...DEEDS[deed], out: k.great }, DEEDS[deed].over);
    crowd(fresh, pilotOf(world));
  };
};

interface Engine {
  kit: Kit;
  battle: ReturnType<typeof createBattle>;
  master: GainNode;
  musicBus: GainNode;
  music: ReturnType<typeof createMusic>;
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

const buildEffects = (ctx: AudioContext, master: GainNode) => {
  const bus = ctx.createGain();
  // One gain for the great events to hold the crowd down, and one for CONTROL.
  const crowd = ctx.createGain();
  const spoken = ctx.createGain();
  const great = ctx.createGain();
  crowd.connect(spoken).connect(bus);
  great.connect(bus);
  bus.connect(master); // dry
  bus.connect(buildSfxSend(ctx, master)); // wet — cosmic-doom reverb space
  return { bus, crowd, spoken, great };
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
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  master.connect(limiter).connect(ctx.destination);
  const { bus, crowd, spoken, great } = buildEffects(ctx, master);
  bus.gain.value = levels.sfx;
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
  const voice = createVoice(ctx, voiceBus, [
    { node: duck, share: 0.45 },
    { node: spoken, share: 0.6 },
    { node: great, share: 0.6 },
  ]);
  music.setScene(scene);
  const kit: Kit = {
    ctx,
    bus,
    crowd,
    great,
    hushedTo: 0,
    clips,
    rung: new Map(),
  };
  return {
    kit,
    battle: createBattle(kit),
    master,
    musicBus,
    music,
    voiceBus,
    voice,
  };
};

/** What rewards.ts asks for by name. */
const cuesOf = (
  engine: () => Engine | null,
): Pick<Audio, "chime" | "cry" | "hurt" | "grow"> => ({
  chime: (id, chain = 1) => playChime(engine()?.kit, id, chain),
  cry: (boss, when) => {
    const kit = engine()?.kit;
    const shot = { gain: CRY_GAIN[boss], rate: CRY_RATE[when] };
    playClip(kit, `cry-${boss}`, { ...shot, out: kit?.great }, 1.2);
  },
  hurt: (part) => {
    const shot = { gain: HURT_GAIN[part], rate: 0.8 + Math.random() * 0.08 };
    playClip(engine()?.kit, `hurt-${part}`, shot, 0.25);
  },
  grow: (part) => {
    const kit = engine()?.kit;
    const { gain, over } = GROW[part];
    playClip(kit, `grow-${part}`, { gain, out: kit?.great }, over);
  },
});

/** The voice, if it can be heard. */
const speakerOf = (eng: Engine | null) =>
  isRunning(eng?.kit) ? eng?.voice : undefined;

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
    if (!eng || !isRunning(eng.kit)) return;
    eng.music.pump();
    // The battle behind the menus is a picture.
    eng.battle(world, muted || scene === "menu");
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
    ...cuesOf(() => eng),
    say: (s) => speakerOf(muted ? null : eng)?.hear(s),
    recall: (clip) => void speakerOf(muted ? null : eng)?.recall(clip),
    hush: () => eng?.voice.stop(),
  };
};
