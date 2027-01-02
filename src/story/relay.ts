// The story mode: chapter 0, then one pilot for each stage. Each opens a lock,
// stays there, and the next one takes the recorder from the ship.
//
// A chapter is a fresh run, and that it belongs to the story is in the memory of
// the run (src/runtime/marks.ts). So it lives outside src/world, since a change
// there would make every saved run unreadable.

import { type Kv, kv } from "~/drydock/env";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { flyable, keptPlan } from "~/ui/flightPlan";
import type { LineId } from "~/ui/lines";
import { type Archetype, STAGES, type StageScript } from "~/world";

export interface Chapter {
  readonly hull: Archetype;
  readonly stage: StageScript;
  /** What the recorder says when this pilot takes it. The first has a new one. */
  readonly recorder: LineId | null;
}

/** In the order of STAGES. */
export const CHAPTERS: readonly Chapter[] = [
  { hull: "fighter", stage: STAGES[0], recorder: null },
  { hull: "heavy", stage: STAGES[1], recorder: "approach-memo-1" },
  {
    hull: "interceptor",
    stage: STAGES[2],
    recorder: "relay-heavy-recorder",
  },
  {
    hull: "scout",
    stage: STAGES[3],
    recorder: "relay-interceptor-recorder",
  },
];

/** The chapter on this stage. By name, since a loaded run has a copy. */
export const chapterOn = (stage?: Pick<StageScript, "name">): number =>
  CHAPTERS.findIndex((c) => c.stage.name === stage?.name);

/** The run of a chapter, as hard as the last stage run of the lobby. */
export const chapterRun = (chapter: number) => {
  const { hull, stage } = CHAPTERS[chapter];
  const { difficulty } = flyable({ ...keptPlan(), shape: "stage" });
  return buildRunConfig(hull, difficulty, "stage", stage);
};

const KEY = "ganymede.relay.v1";

/** The last chapter that is open, 0 for the Fighter's. */
export const reached = (storage: Kv = kv): number => {
  const kept = Number(storage.getItem(KEY));
  return Number.isInteger(kept) && kept > 0 && kept < CHAPTERS.length
    ? kept
    : 0;
};

/** A full or closed storage forgets it, and that is all. */
export const reach = (chapter: number, storage: Kv = kv): void => {
  if (chapter <= reached(storage) || chapter >= CHAPTERS.length) return;
  try {
    storage.setItem(KEY, String(chapter));
  } catch {}
};
