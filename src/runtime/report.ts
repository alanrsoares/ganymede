// What the results screen says about a finished run.
import { bestScore, recordScore, runScore } from "~/ui/highscores";
import { stageRank, type World } from "~/world";
import { chainMultiplier } from "~/world/tuning";

export interface RunReport {
  readonly title: string;
  readonly story: string;
  readonly score: number;
  /** The best score before this run. */
  readonly best: number;
  readonly newBest: boolean;
  readonly grade: string | null;
  readonly rows: readonly (readonly [label: string, value: string])[];
}

const reached = (world: World): readonly [string, string] => {
  const waves = world.run?.waves;
  return waves
    ? ["Wave", String(waves.wave)]
    : ["Stage", world.config.run?.stage?.name ?? ""];
};

const rowsFor = (world: World): RunReport["rows"] => {
  const run = world.run;
  const chain = run?.maxChain ?? 0;
  return [
    reached(world),
    ["Ships destroyed", String(run?.kills ?? 0)],
    ["Longest chain", `${chain} (×${chainMultiplier(chain)})`],
    ["Grazes", String(run?.grazes ?? 0)],
  ];
};

/** Bank the finished run and describe it. */
export const closeRun = (world: World): RunReport => {
  const won = world.winner !== null;
  // Read before the run is banked, or it would be its own rival.
  const best = bestScore(world);
  const result = runScore(world);
  if (result) recordScore(result.board, result.entry);
  const score = world.score[world.config.run?.playerTeam ?? ""] ?? 0;
  return {
    title: won ? "The last lock is broken" : "The dark has you",
    story: won
      ? "They kept the light asleep, and you were told to break them. The voice has what it wanted. Ganymede wakes."
      : "It keeps what falls. It will let you try again.",
    score,
    best,
    newBest: score > best,
    grade: won ? stageRank(world) : null,
    rows: rowsFor(world),
  };
};
