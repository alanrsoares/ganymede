// CONTROL's voice: plays the clip of an order once, and holds the music down
// while it speaks.
import type { Order, OrderId } from "~/ui/orders";
import { ORDERS } from "~/ui/orders";
import { fetchDecode } from "./music";

const DIR = "assets/audio/voice";
const DUCKED = 0.45; // share of the music left under the voice

export const createVoice = (
  ctx: AudioContext,
  out: GainNode,
  duck: GainNode,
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
    duck.gain.setTargetAtTime(DUCKED, now, 0.08);
    duck.gain.setTargetAtTime(1, freeAt, 0.4);
  };
  return { hear };
};
