// The voices of the story: plays the clip of a line once, and holds the rest
// down while it speaks.
import { clipOf, clipsOf, ENDING, type LineId } from "~/ui/lines";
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

  /** Call each frame of a run. */
  const hear = ({ line, run }: Said) => {
    load(run);
    const now = ctx.currentTime;
    if (!line || now < freeAt) return;
    const clip = clipOf(line, run.playerArchetype);
    const buf = clips.get(clip);
    if (!buf || said.has(clip)) return;
    said.add(clip);
    freeAt = now + buf.duration;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(out);
    src.start(now);
    for (const { node, share } of ducks) {
      node.gain.setTargetAtTime(share, now, 0.08);
      node.gain.setTargetAtTime(1, freeAt, 0.4);
    }
  };
  return { hear };
};
