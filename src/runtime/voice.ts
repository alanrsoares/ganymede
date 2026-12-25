// CONTROL's voice: plays the clip of an order once, and holds the rest down while
// it speaks.
import type { Order, OrderId } from "~/ui/orders";
import { ORDERS } from "~/ui/orders";
import { fetchDecode } from "./music";

const DIR = "assets/audio/voice";

/** What gives way to the voice, and the share of it that is left. */
export interface Duck {
  readonly node: GainNode;
  readonly share: number;
}

export const createVoice = (
  ctx: AudioContext,
  out: GainNode,
  ducks: readonly Duck[],
) => {
  const clips = new Map<OrderId, AudioBuffer>();
  // A retry flies the same stage again, so a line is said once a visit.
  const said = new Set<OrderId>();
  let freeAt = 0;

  for (const id of Object.keys(ORDERS) as OrderId[])
    fetchDecode(ctx, `${DIR}/${id}.ogg`).then(
      (b) => clips.set(id, b),
      () => {}, // the HUD still shows the line
    );

  /** Call each frame with the order that is up. */
  const hear = (order: Order | null) => {
    const id = order?.id;
    const now = ctx.currentTime;
    if (!id || said.has(id) || now < freeAt) return;
    const buf = clips.get(id);
    if (!buf) return;
    said.add(id);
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
