// The way down between two stages, in play: its clock, and the press that skips
// it. Its pictures are in render/passage.ts.

import { prefersReducedMotion } from "~/drydock/env";
import { PASSAGE_MS, type Passage } from "~/render/passage";
import { isOurs } from "~/ui/pressGate";
import type { World } from "~/world";
import type { LoopState } from "./frame";
import { settled } from "./savedRun";

export interface Crossing extends Passage {
  /** Opens the page over the last picture. */
  readonly then: (next: World) => void;
}

/** A press this early was still meant for the fight. */
const GRACE = 400 / PASSAGE_MS;

/** Go down from a stage that is won, then on to its page. */
export const startPassage = (
  state: LoopState,
  from: World,
  then: Crossing["then"],
  still = prefersReducedMotion(),
): void => {
  const to = settled(from);
  if (still) then(to);
  else state.passage = { from, to, t: 0, then };
};

const land = (state: LoopState, passage: Crossing): void => {
  state.passage = { ...passage, t: 1 };
  passage.then(passage.to);
};

/** True while it has the scene. The world stands still then, or the stage that
 * comes would not be the one of the last picture. */
export const stepPassage = (state: LoopState, dt: number): boolean => {
  const { passage } = state;
  if (!passage) return false;
  const t = passage.t + (dt * 1000) / PASSAGE_MS;
  if (t < 1) state.passage = { ...passage, t };
  else if (passage.t < 1) land(state, passage);
  return true;
};

/** True if this press ended it: then the press goes no further. */
export const skipPassage = (state: LoopState): boolean => {
  const { passage } = state;
  if (!passage || passage.t < GRACE || passage.t >= 1) return false;
  land(state, passage);
  return true;
};

/** Each press on the page, but not a key that is still held. Call it before the
 * game listens, because Escape is a press too. */
export const watchSkips = (skip: (e: Event) => boolean): void => {
  const hear = (e: Event) => {
    if (e.type === "keydown") {
      const key = e as KeyboardEvent;
      if (key.repeat || !isOurs(key)) return;
    }
    if (!skip(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener("keydown", hear, true);
  window.addEventListener("pointerdown", hear, true);
};
