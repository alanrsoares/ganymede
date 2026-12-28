// view: the floor that the Piper plays on (world/piper.ts): the ring that sounds
// next fills with ink, and the light of the others is safe. Its body swells to
// the beat, so a pilot with no sound can count it.

import { SHAPE, SIGN } from "~/render/sprites";
import type { World } from "~/world";
import { RING, songOf, soundsAt } from "~/world/piper";
import type { Tell } from "./court";
import { wardSize } from "./field";
import type { PushFn } from "./push";

const REACH = RING.from + RING.wide * RING.most; // `songRings` has it too
const FADE = 20; // gens that a ring glows after its beat

export const drawPiper = (
  push: PushFn,
  cell: number,
  world: World,
  still: boolean,
): void => {
  const song = songOf(world);
  if (!song) return;
  const { from, form, next, come, since } = song;
  const size = wardSize(REACH, cell);
  push(
    (from.x + 0.5) * cell,
    (from.y + 0.5) * cell,
    size,
    size,
    0,
    SHAPE.sign,
    [
      soundsAt(form, next),
      next > 0 ? soundsAt(form, next - 1) : 0,
      Math.min(1, since / FADE),
      1,
    ],
    SIGN.song + 0.499 * come + (still ? 0.5 : 0),
  );
};

/** It fills up to the beat, and the note empties it. */
export const piperTell = (world: World): Partial<Tell> | null => {
  const song = songOf(world);
  if (!song) return null;
  const full = song.come * song.come;
  return {
    clench: -0.8,
    hold: 0.9 * full,
    heat: 0.35 * full,
  };
};
