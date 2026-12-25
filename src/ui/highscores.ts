// Arcade high scores — the only run state that outlives the tab. One table per
// run shape and difficulty (their scores aren't comparable), best `TABLE_SIZE` runs each, ranked by points then wave.
//
// Storage is a `Kv` seam like the drydock store's: `bun test` has no
// `localStorage`, and a corrupt / foreign value must never break the lobby, so
// every read re-validates and falls back to an empty table.

import type { ArcadeDifficulty, Archetype, RunConfig, World } from "~/world";
import { ARCHETYPES, nextStage, STAGES } from "~/world";

export interface HighScore {
  readonly score: number; // points banked by the player team (SCORE_KILL each)
  readonly wave: number; // wave reached; on a stage board, stage number reached
  readonly kills: number;
  readonly archetype: Archetype;
  readonly at: number; // epoch ms — display only
}

/** The slice of `localStorage` this module needs (see drydock/env.ts). */
export interface Kv {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

const memoryKv = (): Kv => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
};

export const defaultKv: Kv =
  typeof localStorage === "undefined" ? memoryKv() : localStorage;

// Versioned: a future entry shape ships under `.v2` and simply starts empty
// rather than having to migrate anyone's board.
const KEY = "ganymede.arcade.scores.v1";

/** Runs kept per board. */
export const TABLE_SIZE = 5;

/** Arena runs key on the bare difficulty, which is what v1 already stored. */
export type Board =
  | ArcadeDifficulty
  | `stage-${ArcadeDifficulty}`
  | `daily-${number}`;

export type ScoreTable = Partial<Record<Board, HighScore[]>>;

const isArchetype = (v: unknown): v is Archetype =>
  ARCHETYPES.includes(v as Archetype);

const num = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

const parseEntry = (v: unknown): HighScore | null => {
  if (typeof v !== "object" || v === null) return null;
  const e = v as Record<string, unknown>;
  return num(e.score) &&
    num(e.wave) &&
    num(e.kills) &&
    num(e.at) &&
    isArchetype(e.archetype)
    ? {
        score: e.score,
        wave: e.wave,
        kills: e.kills,
        at: e.at,
        archetype: e.archetype,
      }
    : null;
};

// Higher points win; a tie goes to the deeper wave, then the older run (so a
// matching score doesn't demote the record it tied).
const better = (a: HighScore, b: HighScore): number =>
  b.score - a.score || b.wave - a.wave || a.at - b.at;

const parseTable = (raw: string | null): ScoreTable => {
  if (raw === null) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return {};
    const out: ScoreTable = {};
    for (const [key, list] of Object.entries(data)) {
      if (!Array.isArray(list)) continue;
      const entries = list.flatMap((e) => parseEntry(e) ?? []);
      if (entries.length > 0) {
        out[key as Board] = entries.sort(better).slice(0, TABLE_SIZE);
      }
    }
    return out;
  } catch {
    return {};
  }
};

export const loadScores = (kv: Kv = defaultKv): ScoreTable =>
  parseTable(kv.getItem(KEY));

const isDaily = (board: Board): boolean => board.startsWith("daily-");

/** The stored runs for one board, best first. */
export const topScores = (
  board: Board,
  kv: Kv = defaultKv,
): readonly HighScore[] => loadScores(kv)[board] ?? [];

/**
 * Bank a finished run. Returns its 0-based rank in the board's table, or
 * `null` when it didn't make the cut (nothing is written in that case).
 */
export const recordScore = (
  board: Board,
  entry: HighScore,
  kv: Kv = defaultKv,
): number | null => {
  const table = loadScores(kv);
  const next = [...(table[board] ?? []), entry].sort(better);
  const rank = next.indexOf(entry);
  if (rank >= TABLE_SIZE) return null;
  // Nobody can fly a past day again, so its board goes when a new one opens.
  if (isDaily(board))
    for (const old of Object.keys(table) as Board[])
      if (isDaily(old)) delete table[old];
  table[board] = next.slice(0, TABLE_SIZE);
  try {
    kv.setItem(KEY, JSON.stringify(table));
  } catch {
    // Private-mode / quota failure: the run still ranked, it just won't persist.
  }
  return rank;
};

/** Arena runs and stage runs pay on different scales, so each has its own board. */
export const boardOf = ({ daily, waves, difficulty }: RunConfig): Board => {
  if (daily !== undefined) return `daily-${daily}`;
  return waves ? difficulty : `stage-${difficulty}`;
};

/** The score to beat on this world's board; 0 when nobody has flown it. */
export const bestScore = (world: World, kv: Kv = defaultKv): number => {
  const run = world.config.run;
  return run ? (topScores(boardOf(run), kv)[0]?.score ?? 0) : 0;
};

/**
 * The finished run as a table entry. Every run banks its points onto the player
 * team's scoreboard already, so the score is just that team's total. `null`
 * while the run is live, which includes a cleared stage with another after it,
 * and for a scroll run that is not on a roster stage.
 */
export const runScore = (
  world: World,
  now: number = Date.now(),
): { board: Board; entry: HighScore } | null => {
  const run = world.run;
  const config = world.config.run;
  if (!run?.over || !config || nextStage(world)) return null;
  const wave =
    run.waves?.wave ?? (config.stage ? STAGES.indexOf(config.stage) + 1 : 0);
  if (wave === 0) return null;
  return {
    board: boardOf(config),
    entry: {
      score: world.score[config.playerTeam] ?? 0,
      wave,
      kills: run.kills,
      archetype: config.playerArchetype,
      at: now,
    },
  };
};
