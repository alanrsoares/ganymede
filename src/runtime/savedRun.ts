// The arcade run in progress, kept while the game is away. There is one slot:
// a pause fills it, and the end of the run empties it.

import { type Kv, kv } from "~/drydock/env";
import {
  type ArcadeDifficulty,
  type MatchConfig,
  NO_KEYS,
  nextStage,
  STAGES,
  type StageScript,
  syncField,
  update,
  type World,
} from "~/world";
import { ARCADE_TIERS } from "~/world/tuning";
import type { Memory } from "./marks";

const KEY = "ganymede.run.v1";

/** A save fits only the sim that wrote it: another one can need other data. */
const SIM = typeof __SIM__ === "string" ? __SIM__ : "dev";

export interface SavedRun {
  readonly world: World;
  /** What the lobby launched, for a restart. */
  readonly launched: MatchConfig;
  /** Missing in a save from before the marks, and at the end of a recording. */
  readonly memory?: Memory;
}

export interface PackedRun extends SavedRun {
  /** The sim that wrote it: the git hash of src/world, or "dev". */
  readonly sim: string;
}

// A stage script and a tier's wave rule are saved by name. The game compares
// stages by identity, and a rule is a function, so a copy would not do.
const TIERS = Object.keys(ARCADE_TIERS) as ArcadeDifficulty[];
const toName = (key: string, value: unknown): unknown => {
  if (key === "stage") return (value as StageScript).name;
  if (key === "spawn")
    return TIERS.find((t) => ARCADE_TIERS[t].spawn === value);
  return value;
};
const fromName = (key: string, value: unknown): unknown => {
  if (key === "stage") return STAGES.find((s) => s.name === value);
  if (key === "spawn") return ARCADE_TIERS[value as ArcadeDifficulty].spawn;
  return value;
};

// A full or closed storage costs the save, not the game.
const put = (store: Kv, text: string): void => {
  try {
    store.setItem(KEY, text);
  } catch {}
};

/** A cleared stage is kept as the start of the next one. */
export const settled = (world: World): World => {
  if (!nextStage(world)) return world;
  const next = update({ kind: "nextStage" }, world);
  syncField(world); // the live world still draws the cleared stage
  return next;
};

export const packRun = ({ world, launched, memory }: SavedRun): string => {
  const kept: PackedRun = {
    sim: SIM,
    launched,
    memory,
    world: {
      ...world,
      // Bursts are timed by the page's clock, which starts again. Nobody holds
      // the keys any more either.
      bursts: { ...world.bursts, items: [] },
      controlKeys: NO_KEYS,
    },
  };
  return JSON.stringify(kept, toName);
};

export const unpackRun = (text: string): PackedRun | null =>
  JSON.parse(text || "null", fromName);

export const saveRun = (saved: SavedRun, store: Kv = kv): void => {
  const world = settled(saved.world);
  if (!world.run || world.run.over) return;
  put(store, packRun({ ...saved, world }));
};

/** The kept run, or null for none, a broken one, or one of another build. */
export const loadRun = (store: Kv = kv): SavedRun | null => {
  try {
    const saved = unpackRun(store.getItem(KEY) ?? "");
    return saved?.sim === SIM ? saved : null;
  } catch {
    return null;
  }
};

/** True if a version with this sim leaves the kept run as it is. */
export const fitsRun = (sim: string, store: Kv = kv): boolean =>
  sim === SIM || loadRun(store) === null;

export const clearRun = (store: Kv = kv): void => put(store, "");
