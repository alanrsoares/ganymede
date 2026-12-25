// What the results screen says about a finished run.
import { bestScore, recordScore, runScore } from "~/ui/highscores";
import { percent } from "~/ui/hudState";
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

/** The last words of the story. */
export const ENDING = [
  "The three were locks.",
  "You broke them because a voice told you to.",
  "The voice is gone. Ganymede is not.",
] as const;

const reached = (world: World): readonly [string, string] => {
  const waves = world.run?.waves;
  return waves
    ? ["Wave", String(waves.wave)]
    : ["Stage", world.config.run?.stage?.name ?? ""];
};

/** How far into the stage a lost run came. */
const gotTo = (world: World): RunReport["rows"] => {
  const length = world.config.run?.stage?.length;
  if (!length || world.winner) return [];
  const { boss } = world;
  const body = boss && world.ships.items.find((s) => s.id === boss.shipId);
  return [
    [
      "Got to",
      body
        ? `The boss, ${percent(body.hp + body.shield, boss.maxHp)}% left`
        : `${percent(-world.scrollY, length)}% of the stage`,
    ],
  ];
};

const rowsFor = (world: World): RunReport["rows"] => {
  const run = world.run;
  const chain = run?.maxChain ?? 0;
  return [
    reached(world),
    ...gotTo(world),
    ["Kills", String(run?.kills ?? 0)],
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
    title: won ? "It is awake" : "The dark has you",
    story: won
      ? ENDING.join(" ")
      : "It keeps what falls. It will let you try again.",
    score,
    best,
    // A first run beats nobody, and a run with no kill is not one to boast of.
    newBest: best > 0 && score > best && (world.run?.kills ?? 0) > 0,
    grade: won ? stageRank(world) : null,
    rows: rowsFor(world),
  };
};
