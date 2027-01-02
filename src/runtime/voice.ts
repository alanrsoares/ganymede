// The voices of the story: plays the clip of a line once, and any clip that is
// asked for by name as often as it is. It holds the rest down while it speaks.
import {
  clipOf,
  clipsOf,
  cutsIn,
  ENDING,
  isReply,
  type LineId,
} from "~/ui/lines";
import type { RunConfig } from "~/world";
import { fetchDecode } from "./music";

const DIR = "assets/audio/voice";

/** What gives way to the voice, and the share of it that is left. */
export interface Duck {
  readonly node: GainNode;
  readonly share: number;
}

/** The line that is up, and the run that hears it. */
export interface Said {
  readonly line: LineId | null;
  readonly run: RunConfig;
}

/** Holds the rest down from now on, and lets go of it then. */
const giveWay = (ducks: readonly Duck[], now: number, then: number) => {
  for (const { node, share } of ducks) {
    // Those of a voice that was cut off would let the music back too soon.
    node.gain.cancelScheduledValues(now);
    if (then > now) node.gain.setTargetAtTime(share, now, 0.08);
    node.gain.setTargetAtTime(1, then, 0.4);
  }
};

const fetchClip = (ctx: AudioContext, clip: string) =>
  fetchDecode(ctx, `${DIR}/${clip}.ogg`);

/** One mouth for all of them: who speaks now, over all that gives way. */
const createMouth = (
  ctx: AudioContext,
  out: GainNode,
  ducks: readonly Duck[],
) => {
  let freeAt = 0;
  let speaks: { gain: GainNode; yields: boolean } | null = null;
  return {
    isFree: () => ctx.currentTime >= freeAt,
    /** May a line of the stage cut off who speaks? */
    yields: () => !!speaks?.yields,
    speak: (buf: AudioBuffer, yields: boolean) => {
      const now = ctx.currentTime;
      freeAt = now + buf.duration;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.connect(gain).connect(out);
      src.start(now);
      speaks = { gain, yields };
      giveWay(ducks, now, freeAt);
    },
    stop: () => {
      const now = ctx.currentTime;
      if (speaks && now < freeAt) {
        speaks.gain.gain.setTargetAtTime(0, now, 0.05);
        giveWay(ducks, now, now);
        freeAt = now;
      }
      speaks = null;
    },
  };
};

export const createVoice = (
  ctx: AudioContext,
  out: GainNode,
  ducks: readonly Duck[],
) => {
  // Those of one stage and one pilot. All of them, decoded, are 60 MB.
  let clips = new Map<string, AudioBuffer | null>();
  let flown: RunConfig | undefined;
  // A retry drops into the same fight again, and its lines were just heard.
  const said = new Set<string>();
  const mouth = createMouth(ctx, out, ducks);
  /** The clip that was asked for and still loads. */
  let due: symbol | null = null;

  const fetchFor = (clip: string) =>
    fetchClip(ctx, clip).then(
      (b) => clips.has(clip) && clips.set(clip, b),
      () => {}, // the HUD still shows the line
    );

  /** A run from its start says all again, and the end is told to each run. */
  const forget = ({ skipCruise, playerArchetype }: RunConfig) => {
    if (!skipCruise) said.clear();
    for (const id of ENDING) said.delete(clipOf(id, playerArchetype));
  };

  const load = (run: RunConfig) => {
    if (run === flown) return;
    flown = run;
    forget(run);
    const held = clips;
    clips = new Map(clipsOf(run).map((c) => [c, held.get(c) ?? null]));
    for (const [clip, buf] of clips) if (!buf) fetchFor(clip);
  };

  /** Ends what is said now, and what was to come. */
  const stop = () => {
    due = null;
    mouth.stop();
  };

  /** No line of the stage waits for the end of a reply or of a recalled clip. */
  const cutOff = () => {
    if (due || mouth.yields()) stop();
  };

  /** Says a clip over whoever speaks, also one of another stage or pilot. */
  const recall = async (clip: string) => {
    stop();
    const mine = Symbol(clip);
    due = mine;
    // Without the clip the screen still shows the words.
    const held = clips.get(clip);
    const buf = held ?? (await fetchClip(ctx, clip).catch(() => null));
    if (due !== mine) return;
    due = null;
    if (buf) mouth.speak(buf, true);
  };

  /** Says a line once, as soon as the mouth is free for it. */
  const say = (clip: string, reply: boolean, cuts: boolean) => {
    const buf = clips.get(clip);
    if (!buf || said.has(clip)) return;
    // An answer breaks into a line of the stage, but not into another answer.
    if (cuts || (reply && !mouth.yields())) mouth.stop();
    if (!mouth.isFree()) return;
    said.add(clip);
    mouth.speak(buf, reply);
  };

  /** Call each frame of a run. */
  const hear = ({ line, run }: Said) => {
    load(run);
    if (!line) return;
    const reply = isReply(line);
    if (!reply) cutOff();
    say(clipOf(line, run.playerArchetype), reply, cutsIn(line));
  };
  return { hear, recall, stop };
};
