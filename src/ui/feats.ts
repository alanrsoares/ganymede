// Feats: goals that outlive a run. Each is one test on the live world, so a new
// one is a single entry here. Kept between sessions like the high scores.

import { type Kv, kv } from "~/drydock/env";
import type { World } from "~/world";
import { augmentTier } from "~/world/augments";
import { STAGES } from "~/world/stages";
import { chainMultiplier } from "~/world/tuning";
import { MAX_LEVEL } from "~/world/types";

export interface Feat {
  readonly id: string;
  readonly name: string;
  readonly note: string;
  /** The name gives the story away, so the codex holds it until it is earned. */
  readonly secret?: boolean;
  readonly done: (world: World) => boolean;
}

const maxMult = (w: World): number => chainMultiplier(w.run?.maxChain ?? 0);

/** Waves cleared so far: the director already counts the next one. */
const wavesCleared = (w: World): number => (w.run?.waves?.wave ?? 1) - 1;

const livesLost = (w: World): number => {
  const defeat = w.config.run?.defeat;
  return defeat?.kind === "lives" ? defeat.count - (w.run?.lives ?? 0) : 0;
};

const clearedStage = (w: World, n: number): boolean =>
  w.winner !== null &&
  w.winner === w.config.run?.playerTeam &&
  w.config.run.stage === STAGES[n - 1];

export const FEATS: readonly Feat[] = [
  {
    id: "offering",
    name: "First offering",
    note: "Kill something.",
    done: (w) => (w.run?.kills ?? 0) >= 1,
  },
  {
    id: "waking",
    name: "It wakes",
    note: "Reach a ×3 chain.",
    done: (w) => maxMult(w) >= 3,
  },
  {
    id: "unbound",
    name: "Unbound",
    note: "Reach a ×5 chain.",
    done: (w) => maxMult(w) >= 5,
  },
  {
    id: "wrong-angles",
    name: "Wrong angles",
    note: "Graze 25 shots in one run.",
    done: (w) => (w.run?.grazes ?? 0) >= 25,
  },
  {
    id: "between-spaces",
    name: "The spaces between",
    note: "Graze 100 shots in one run.",
    done: (w) => (w.run?.grazes ?? 0) >= 100,
  },
  {
    id: "undrowned",
    name: "Undrowned",
    note: "Clear 3 waves without losing a life.",
    done: (w) => wavesCleared(w) >= 3 && livesLost(w) === 0,
  },
  {
    id: "long-night",
    name: "Long night",
    note: "Clear wave 5.",
    done: (w) => wavesCleared(w) >= 5,
  },
  {
    id: "strange-aeons",
    name: "Strange aeons",
    note: "Clear wave 10.",
    done: (w) => wavesCleared(w) >= 10,
  },
  {
    id: "full-grown",
    name: "Full grown",
    note: "Reach the last rank.",
    done: (w) => (w.run?.playerLevel ?? 0) >= MAX_LEVEL,
  },
  {
    id: "overgrown",
    name: "Overgrown",
    note: "Hold 6 growths in one run.",
    done: (w) => augmentTier(w.run?.augments ?? {}) >= 6,
  },
  {
    id: "callsign",
    name: "Callsign retired",
    note: `Clear ${STAGES[0].name}.`,
    done: (w) => clearedStage(w, 1),
  },
  {
    id: "lullaby",
    name: "Lullaby",
    note: `Clear ${STAGES[1].name}.`,
    done: (w) => clearedStage(w, 2),
  },
  {
    id: "last-lock",
    name: "The last lock",
    note: `Clear ${STAGES[2].name}.`,
    secret: true,
    done: (w) => clearedStage(w, 3),
  },
  {
    id: "radio-silence",
    name: "Radio silence",
    note: `Clear ${STAGES[3].name}.`,
    done: (w) => clearedStage(w, 4),
  },
];

/** What the codex calls a feat, earned or not. */
export const featName = (feat: Feat, earned: boolean): string =>
  feat.secret && !earned ? "No record" : feat.name;

const KEY = "ganymede.feats.v1";

/** Ids earned so far. A corrupt value reads as none. */
export const earnedFeats = (storage: Kv = kv): ReadonlySet<string> => {
  try {
    const raw: unknown = JSON.parse(storage.getItem(KEY) ?? "[]");
    return new Set(
      Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : [],
    );
  } catch {
    return new Set();
  }
};

/** Watches the run; `check` returns the feats it has just earned. */
export const createFeatLog = (storage: Kv = kv) => {
  const earned = new Set(earnedFeats(storage));
  return {
    check(world: World): readonly Feat[] {
      if (!world.run) return [];
      const fresh = FEATS.filter((f) => !earned.has(f.id) && f.done(world));
      if (fresh.length === 0) return fresh;
      for (const f of fresh) earned.add(f.id);
      try {
        storage.setItem(KEY, JSON.stringify([...earned]));
      } catch {
        // Private mode or a full disk: the feat still shows, for this session.
      }
      return fresh;
    },
  };
};
