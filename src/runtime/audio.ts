// Audio edge: the game's sound, driven entirely off the pure sim. Every combat
// event the sim already emits as a `Burst` becomes a sound — the loud, rare
// hits (explosion, EMP, …) play pre-baked OGG samples for body; the dense cheap
// ones (muzzle, impact) are synthesised live so a firefight never thrashes the
// sample voices. Underneath, a soundtrack of four scenes crossfades between
// menu / battle / arcade / boss and seam-crossfades its own loop.
//
// Everything hangs off one AudioContext, suspended until the first user gesture
// (autoplay policy). The mixer UI drives per-bus levels + mute (also `M`); every
// choice persists to localStorage.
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

const MUTE_KEY = "ganymede.muted";
const SFX_DIR = "assets/audio/sfx";
const MUSIC_DIR = "assets/audio/music";
// Per-frame voice budgets: muzzle fire is dense, so cap it hard and let the
// louder, rarer events through — stops a big firefight melting into noise.
const MUZZLE_PER_FRAME = 2;
const OTHER_PER_FRAME = 6;

export type Scene = "menu" | "battle" | "arcade" | "boss";
export type Bus = "master" | "music" | "sfx";

// User-facing 0..1 fader per bus. `master` doubles as the pre-limiter ceiling;
// music sits under SFX by default.
export interface Levels {
  master: number;
  music: number;
  sfx: number;
}
const DEFAULT_LEVELS: Levels = { master: 0.6, music: 0.42, sfx: 1 };
const LEVEL_KEY = (b: Bus) => `ganymede.vol.${b}`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const loadLevels = (): Levels => {
  const read = (b: Bus): number => {
    const raw = localStorage.getItem(LEVEL_KEY(b));
    if (raw === null) return DEFAULT_LEVELS[b];
    const v = Number(raw);
    return Number.isFinite(v) ? clamp01(v) : DEFAULT_LEVELS[b];
  };
  return { master: read("master"), music: read("music"), sfx: read("sfx") };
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

const fetchDecode = async (
  ctx: AudioContext,
  url: string,
): Promise<AudioBuffer> => {
  const res = await fetch(url);
  return ctx.decodeAudioData(await res.arrayBuffer());
};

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
const playSample = (k: Kit, buf: AudioBuffer, gain: number) => {
  const src = k.ctx.createBufferSource();
  const g = k.ctx.createGain();
  src.buffer = buf;
  src.playbackRate.value = 0.8 + Math.random() * 0.08;
  g.gain.value = gain;
  src.connect(g).connect(k.bus);
  src.start(k.ctx.currentTime);
};

const SCENES: Scene[] = ["menu", "battle", "arcade", "boss"];
const SCENE_XFADE = 1.4; // seconds to crossfade between scenes
const LOOP_XFADE = 2.5; // seconds to crossfade one track into the next
const LOOKAHEAD = 0.4; // schedule the seam this far ahead of the playhead
// How many variations each scene ships (`<scene>-<n>.ogg`, n = 1..count). The
// runtime round-robins through them so a long stay in one scene keeps evolving.
const VARIATIONS: Record<Scene, number> = {
  menu: 1,
  battle: 3,
  arcade: 3,
  boss: 1,
};

// Equal-power fade curves (cos/sin): summed across a crossfade they hold power
// constant, so two decorrelated tracks meet with no dip — unlike a linear ramp.
const CURVE_STEPS = 64;
const EQ_IN = new Float32Array(CURVE_STEPS);
const EQ_OUT = new Float32Array(CURVE_STEPS);
for (let i = 0; i < CURVE_STEPS; i++) {
  const t = (i / (CURVE_STEPS - 1)) * (Math.PI / 2);
  EQ_IN[i] = Math.sin(t);
  EQ_OUT[i] = Math.cos(t);
}

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  startedAt: number;
  dur: number;
  seamPassed: boolean; // has the next voice already been scheduled off this one
}

// Start a buffer at `at` with an equal-power fade-in; it stops at its own end.
const startVoice = (
  ctx: AudioContext,
  buf: AudioBuffer,
  dest: GainNode,
  at: number,
  xf: number,
): Voice => {
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buf;
  src.connect(gain).connect(dest);
  gain.gain.setValueCurveAtTime(EQ_IN, at, xf);
  src.start(at);
  src.stop(at + buf.duration + 0.1);
  return { src, gain, startedAt: at, dur: buf.duration, seamPassed: false };
};

// Equal-power fade a voice out over `xf` from `at`, then stop it early.
const fadeOutVoice = (v: Voice, at: number, xf: number) => {
  v.gain.gain.cancelScheduledValues(at);
  v.gain.gain.setValueCurveAtTime(EQ_OUT, at, xf);
  v.src.stop(at + xf + 0.1);
};

// A scene's own gain (fed by the scene crossfade) with its variation buffers
// loading in the background.
const makeSceneGain = (ctx: AudioContext, out: GainNode): GainNode => {
  const g = ctx.createGain();
  g.gain.value = 0;
  g.connect(out);
  return g;
};

// Fetch a scene's variations on first use — most sessions never touch every
// scene, so eager-loading them all (~120s tracks) wastes bandwidth.
const createTracks = (ctx: AudioContext) => {
  const bufs: Record<Scene, AudioBuffer[]> = {
    menu: [],
    battle: [],
    arcade: [],
    boss: [],
  };
  const loaded = new Set<Scene>();
  const load = (s: Scene) => {
    if (loaded.has(s)) return;
    loaded.add(s);
    for (let i = 1; i <= VARIATIONS[s]; i++)
      void fetchDecode(ctx, `${MUSIC_DIR}/${s}-${i}.ogg`)
        .then((b) => bufs[s].push(b))
        .catch(() => {}); // tolerate a missing variation
  };
  return { bufs, load };
};

// The soundtrack: one persistent gain per scene (scene crossfade) feeding the
// music bus. Each scene round-robins its variations, crossfading (equal-power)
// at every loop seam — or on demand via `skip`.
export const createMusic = (ctx: AudioContext, out: GainNode) => {
  const gains = {} as Record<Scene, GainNode>;
  const { bufs, load } = createTracks(ctx);
  const idx = { menu: 0, battle: 0, arcade: 0, boss: 0 } as Record<
    Scene,
    number
  >;
  const voices = {} as Record<Scene, Voice | null>;
  let active: Scene | null = null;
  let waiting = false; // `active` is chosen, but the old scene still plays
  for (const s of SCENES) gains[s] = makeSceneGain(ctx, out);

  // Crossfade the active scene's current variation into the next one at `at`.
  const advance = (s: Scene, at: number) => {
    const list = bufs[s];
    if (!list.length) return;
    const xf = Math.min(LOOP_XFADE, list[0].duration / 2);
    const prev = voices[s];
    if (prev) fadeOutVoice(prev, at, xf);
    voices[s] = startVoice(ctx, list[idx[s]++ % list.length], gains[s], at, xf);
  };

  const setScene = (s: Scene) => {
    load(s); // fetch this scene's tracks the first time we enter it
    if (active === s) return;
    active = s;
    waiting = true;
  };

  // The old scene plays on until the new one has a track, or a boss would
  // begin in silence.
  const enter = (s: Scene) => {
    if (!bufs[s].length) return;
    waiting = false;
    const t = ctx.currentTime;
    for (const x of SCENES)
      gains[x].gain.setTargetAtTime(x === s ? 1 : 0, t, SCENE_XFADE / 3);
    // Each boss opens on the first bar, not where the last one left the track.
    if (s === "boss") advance(s, t + 0.05);
  };

  // Kick off the first voice, then schedule each seam crossfade a bit early.
  const play = (s: Scene) => {
    const now = ctx.currentTime;
    let v = voices[s];
    if (v && now >= v.startedAt + v.dur) v = voices[s] = null; // ran out while away
    if (!v) return advance(s, now + 0.05);
    const seam = v.startedAt + v.dur - Math.min(LOOP_XFADE, v.dur / 2);
    if (!v.seamPassed && now + LOOKAHEAD >= seam) {
      v.seamPassed = true;
      advance(s, Math.max(seam, now + 0.02));
    }
  };

  const pump = () => {
    if (active) (waiting ? enter : play)(active);
  };

  // Jump to the next variation now (button / hotkey), crossfaded not cut.
  const skip = () => {
    const s = active;
    if (!s) return;
    const v = voices[s];
    if (v) v.seamPassed = true;
    advance(s, ctx.currentTime + 0.03);
  };

  return { setScene, pump, skip };
};

// Play the right voice for one burst kind: live synth for the dense cheap hits,
// a baked sample (or a synth stand-in until it loads) for the marquee ones.
const voice = (k: Kit, kind: number, samples: Map<number, AudioBuffer>) => {
  if (kind === BURST_MUZZLE) return noiseHit(k, 0.05, 0.05, 1300, "highpass");
  if (kind === BURST_IMPACT) return noiseHit(k, 0.09, 0.09, 550, "bandpass");
  const s = SAMPLE[kind];
  if (!s) return;
  const buf = samples.get(kind);
  if (buf) playSample(k, buf, s.gain);
  else noiseHit(k, 0.3, 0.3, 1000, "lowpass"); // sample still loading
};

// Whether this burst has spent its per-frame budget (mutates the tally).
const overBudget = (kind: number, b: { muzzle: number; other: number }) =>
  kind === BURST_MUZZLE
    ? b.muzzle++ >= MUZZLE_PER_FRAME
    : b.other++ >= OTHER_PER_FRAME;

// Diff the burst list against the last-sounded id and fire one voice per fresh
// burst, within the per-frame budgets. Returns the new high-water id.
const soundBursts = (
  k: Kit,
  world: World,
  samples: Map<number, AudioBuffer>,
  cursor: number,
) => {
  const budget = { muzzle: 0, other: 0 };
  let maxId = cursor;
  for (const b of world.bursts.items) {
    if (b.id <= cursor) continue;
    if (b.id > maxId) maxId = b.id;
    if (!overBudget(b.kind, budget)) voice(k, b.kind, samples);
  }
  return maxId;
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
  samples: Map<number, AudioBuffer>;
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
  const samples = new Map<number, AudioBuffer>();
  for (const kind in SAMPLE)
    void fetchDecode(ctx, `${SFX_DIR}/${SAMPLE[kind].file}.ogg`).then((b) =>
      samples.set(Number(kind), b),
    );
  const music = createMusic(ctx, musicBus);
  music.setScene(scene);
  return { kit: { ctx, bus }, master, musicBus, music, samples };
};

// The gain node behind each bus, once the graph exists.
const busNode = (eng: Engine | null, b: Bus): GainNode | undefined =>
  b === "master" ? eng?.master : b === "music" ? eng?.musicBus : eng?.kit.bus;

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
  const sleep = (on: boolean) => {
    const ctx = eng?.kit.ctx;
    void (on ? ctx?.suspend() : ctx?.resume());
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
      : soundBursts(e.kit, world, e.samples, cursor);
  };

  return {
    resume,
    sleep,
    frame,
    setScene,
    toggleMute,
    setLevel,
    getLevels,
    skip: () => eng?.music.skip(),
    chime: (id, chain = 1) => playChime(eng?.kit, id, chain),
  };
};
