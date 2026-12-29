// The soundtrack: which track belongs to which moment, and the player that
// crossfades from one to the next.
//
// A decoded track is large (about 23 MB for each minute), so the player holds
// the one it plays and loads the next one shortly before it is due.
import { sceneOf } from "~/render/scenery";
import type { World } from "~/world";
import { isCalm } from "~/world/scroll";

const DIR = "assets/audio/music";

/** The tracks of each scene, `<name>.ogg`. A scene with more takes them in turn. */
export const TRACKS = {
  menu: ["menu-1"],
  arcade: ["arcade-1", "arcade-2", "arcade-3"],
  "stage-1": ["stage-1"],
  "stage-2": ["stage-2"],
  "stage-3": ["stage-3"],
  "stage-4": ["stage-4"],
  battle: ["battle-1", "battle-2"],
  boss: ["boss-1", "boss-2"],
  final: ["final-1"],
  victory: ["victory-1"],
  over: ["over-1"],
  hush: [],
} satisfies Record<string, readonly string[]>;
export type Scene = keyof typeof TRACKS;

/** Pieces that end, where every other scene loops. */
const ONCE: ReadonlySet<Scene> = new Set(["victory", "over"]);

/** By scenery id: 0 is open space, where the waves come. */
const PLACES: readonly Scene[] = [
  "arcade",
  "stage-1",
  "stage-2",
  "stage-3",
  "stage-4",
];
const LAST_PLACE = PLACES.length - 1;

const sceneOfRun = (world: World): Scene => {
  if (world.flip) return "battle"; // act two is the all-range game
  if (isCalm(world)) return "hush";
  const place = sceneOf(world).id;
  if (!world.boss) return PLACES[place];
  if (world.boss.dying !== undefined) return "hush";
  return place === LAST_PLACE ? "final" : "boss";
};

/** The scene for this moment. `on` is what the player looks at. */
export const sceneFor = (
  world: World,
  on: "menu" | "match" | "results",
): Scene => {
  if (on === "menu") return "menu";
  if (!world.run) return "battle";
  if (world.run.over) return world.winner ? "victory" : "over";
  return sceneOfRun(world);
};

export const fetchDecode = async (
  ctx: AudioContext,
  url: string,
): Promise<AudioBuffer> => {
  const res = await fetch(url);
  return ctx.decodeAudioData(await res.arrayBuffer());
};

interface Fade {
  readonly in: number;
  readonly out: number;
}
const SEAM: Fade = { in: 2.5, out: 2.5 }; // one track into the next
const CUT: Fade = { in: 0.3, out: 1.4 }; // a new scene opens on its first bar
const LOAD_AHEAD = 20; // seconds before the seam to load the next track
const LOOKAHEAD = 0.4; // schedule a start this far ahead of the playhead
const RETRY = 5; // seconds to wait after a track that did not load

// Equal-power fade curves (cos/sin): summed across a crossfade they hold power
// constant, so two decorrelated tracks meet with no dip, unlike a linear ramp.
const CURVE_STEPS = 64;
const EQ_IN = new Float32Array(CURVE_STEPS);
const EQ_OUT = new Float32Array(CURVE_STEPS);
for (let i = 0; i < CURVE_STEPS; i++) {
  const t = (i / (CURVE_STEPS - 1)) * (Math.PI / 2);
  EQ_IN[i] = Math.sin(t);
  EQ_OUT[i] = Math.cos(t);
}

interface Voice {
  readonly track: string;
  readonly buf: AudioBuffer;
  readonly src: AudioBufferSourceNode;
  readonly fall: GainNode;
  readonly endsAt: number;
}

interface Next {
  readonly scene: Scene;
  readonly track: string;
  readonly fade: Fade;
  at: number;
  buf?: AudioBuffer;
  retryAt?: number;
}

// The fades in and out have a gain each, so a track that must leave while it
// still comes in does not jump.
const startVoice = (
  ctx: AudioContext,
  out: GainNode,
  track: string,
  buf: AudioBuffer,
  at: number,
  rise: number,
): Voice => {
  const src = ctx.createBufferSource();
  const up = ctx.createGain();
  const fall = ctx.createGain();
  src.buffer = buf;
  src.connect(up).connect(fall).connect(out);
  up.gain.setValueCurveAtTime(EQ_IN, at, rise);
  src.start(at);
  return { track, buf, src, fall, endsAt: at + buf.duration };
};

const fadeOut = (v: Voice, at: number, seconds: number) => {
  v.fall.gain.setValueCurveAtTime(EQ_OUT, at, seconds);
  v.src.stop(at + seconds + 0.1);
};

export const createMusic = (ctx: AudioContext, out: GainNode) => {
  const turns: Partial<Record<Scene, number>> = {};
  let scene: Scene | null = null;
  let voice: Voice | null = null;
  let next: Next | null = null;

  const lineUp = (s: Scene, at: number, fade: Fade) => {
    const tracks: readonly string[] = TRACKS[s];
    if (!tracks.length) return;
    const turn = turns[s] ?? 0;
    turns[s] = turn + 1;
    const track = tracks[turn % tracks.length];
    const n: Next = { scene: s, track, at, fade };
    next = n;
    if (voice?.track === track) {
      n.buf = voice.buf;
      return;
    }
    fetchDecode(ctx, `${DIR}/${track}.ogg`).then(
      (buf) => {
        n.buf = buf;
      },
      () => {
        n.retryAt = ctx.currentTime + RETRY;
      },
    );
  };

  // The old track plays on until the new one has loaded, or a boss would begin
  // in silence.
  const setScene = (s: Scene) => {
    if (scene === s) return;
    scene = s;
    next = null;
    lineUp(s, 0, CUT);
    if (next || !voice) return;
    fadeOut(voice, ctx.currentTime, CUT.out);
    voice = null;
  };

  const begin = (n: Next, buf: AudioBuffer, now: number) => {
    const at = Math.max(n.at, now + 0.03);
    if (voice) fadeOut(voice, at, n.fade.out);
    voice = startVoice(ctx, out, n.track, buf, at, n.fade.in);
    next = null;
  };

  const waitFor = (n: Next, now: number) => {
    if (n.buf && now + LOOKAHEAD >= n.at) begin(n, n.buf, now);
    else if (n.retryAt && now >= n.retryAt) lineUp(n.scene, n.at, n.fade);
  };

  const pump = () => {
    const now = ctx.currentTime;
    if (next) return waitFor(next, now);
    if (!scene || !voice || ONCE.has(scene)) return;
    const seam = voice.endsAt - SEAM.out;
    if (now + LOAD_AHEAD >= seam) lineUp(scene, seam, SEAM);
  };

  // Jump to the next track now (button / hotkey), crossfaded and not cut.
  const skip = () => {
    if (next) next.at = 0;
    else if (scene) lineUp(scene, 0, SEAM);
  };

  return { setScene, pump, skip };
};
