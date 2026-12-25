// Every arcade run is recorded, so a bug report can hold all of it: the world it
// began with, and each message the sim got after that. The sim is pure, so the
// same messages give the same run again.
//
// Only in the engine that recorded it, though. Math.sin differs in its last
// digit between Chrome and Safari, and a fight is soon another fight. See
// scripts/replay.ts.

import {
  type GridBounds,
  gridBounds,
  type Msg,
  setGridBounds,
  syncField,
  update,
} from "~/world";
import { packRun, type SavedRun, unpackRun } from "./savedRun";

/** A tick is its number of steps. The rest are messages, and the screen. */
type Entry =
  | number
  | Exclude<Msg, { kind: "tick" }>
  | { readonly kind: "grid"; readonly bounds: GridBounds };

export interface Recording {
  /** Which browser and screen, to choose the engine for a replay. */
  readonly agent: string;
  readonly start: string;
  readonly log: readonly Entry[];
  readonly end: string;
}

export interface Recorder {
  begin(run: SavedRun): void;
  stop(): void;
  note(msg: Msg): void;
  /** The run so far as text, or null when none is recorded. */
  recording(world: SavedRun["world"]): string | null;
}

export const createRecorder = (): Recorder => {
  let launched: SavedRun["launched"] | null = null;
  let start = "";
  let log: Entry[] = [];
  let bounds: GridBounds | null = null;
  return {
    begin(run) {
      launched = run.launched;
      start = packRun(run);
      log = [];
      bounds = null;
    },
    stop() {
      launched = null;
      log = [];
    },
    note(msg) {
      if (!launched) return;
      if (bounds !== gridBounds()) {
        bounds = gridBounds();
        log.push({ kind: "grid", bounds });
      }
      log.push(msg.kind === "tick" ? msg.steps : msg);
    },
    recording(world) {
      if (!launched) return null;
      const agent = globalThis.navigator?.userAgent ?? "";
      const end = packRun({ world, launched });
      return JSON.stringify({ agent, start, log, end } satisfies Recording);
    },
  };
};

export interface Played extends SavedRun {
  readonly ticks: number;
  /** The run ended in the same world as the one recorded. */
  readonly same: boolean;
}

/** Fly a recorded run again, from its text. */
export const playBack = (text: string): Played => {
  const { start, log, end }: Recording = JSON.parse(text);
  const begun = unpackRun(start);
  if (!begun) throw new Error("the file has no run in it");
  let { world } = begun;
  let ticks = 0;
  for (const entry of log) {
    if (typeof entry === "number") {
      ticks += entry;
      // Only bursts read the clock. At its end each one is over at once.
      world = update({ kind: "tick", steps: entry, now: Infinity }, world);
    } else if (entry.kind === "grid") {
      const { w, h, window } = entry.bounds;
      setGridBounds(w, h, window);
      syncField(world);
    } else world = update(entry, world);
  }
  const { launched } = begun;
  return { world, launched, ticks, same: packRun({ world, launched }) === end };
};
