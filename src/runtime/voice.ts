// The voices of the story: plays the clip of a line once, and holds the rest
// down while it speaks.
import { clipOf, clipsOf, ENDING, isReply, type LineId } from "~/ui/lines";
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

export const createVoice = (
  ctx: AudioContext,
  out: GainNode,
  ducks: readonly Duck[],
) => {
  // Those of one stage and one pilot. All of them, decoded, are 60 MB.
  let clips = new Map<string, AudioBuffer | null>();
  let flown: RunConfig | undefined;
  // A retry flies the same stage again, so a line is said once a visit.
  const said = new Set<string>();
  let freeAt = 0;
  let speaks: { line: LineId; gain: GainNode } | null = null;

  const load = (run: RunConfig) => {
    if (run === flown) return;
    flown = run;
    for (const id of ENDING) said.delete(clipOf(id, run.playerArchetype));
    const held = clips;
    clips = new Map(clipsOf(run).map((c) => [c, held.get(c) ?? null]));
    for (const [clip, buf] of clips)
      if (!buf)
        fetchDecode(ctx, `${DIR}/${clip}.ogg`).then(
          (b) => clips.has(clip) && clips.set(clip, b),
          () => {}, // the HUD still shows the line
        );
  };

  const speak = (line: LineId, buf: AudioBuffer, now: number) => {
    freeAt = now + buf.duration;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buf;
    src.connect(gain).connect(out);
    src.start(now);
    speaks = { line, gain };
    for (const { node, share } of ducks) {
      // Those of a reply that ended early would let the music back too soon.
      node.gain.cancelScheduledValues(now);
      node.gain.setTargetAtTime(share, now, 0.08);
      node.gain.setTargetAtTime(1, freeAt, 0.4);
    }
  };

  /** No line of the stage waits for the end of a reply. */
  const hush = (now: number) => {
    if (!speaks || !isReply(speaks.line)) return;
    speaks.gain.gain.setTargetAtTime(0, now, 0.05);
    speaks = null;
    freeAt = Math.min(freeAt, now);
  };

  /** Call each frame of a run. */
  const hear = ({ line, run }: Said) => {
    load(run);
    const now = ctx.currentTime;
    if (!line) return;
    if (!isReply(line)) hush(now);
    if (now < freeAt) return;
    const clip = clipOf(line, run.playerArchetype);
    const buf = clips.get(clip);
    if (!buf || said.has(clip)) return;
    said.add(clip);
    speak(line, buf, now);
  };
  return { hear };
};
