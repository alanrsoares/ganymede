// The best runs of each board, for the codex. Boards do not compare: stages,
// the arena and the daily run pay on different scales.

import { dayOf } from "./arcade-lobby";
import { DIFFICULTIES } from "./flightPlan";
import {
  type Board,
  type HighScore,
  loadScores,
  type ScoreTable,
} from "./highscores";
import { CLASS_TINT } from "./shipStats";

const cap = (word: string) => word[0].toUpperCase() + word.slice(1);

interface Shown {
  readonly name: string;
  readonly place: "stage" | "wave";
  readonly runs: readonly HighScore[];
}

/** The boards with a run on them. Of the daily ones only that of today, as
 * nobody can fly another. */
export const boardsIn = (table: ScoreTable, today: number): Shown[] => {
  const all: [Board, string, Shown["place"]][] = [
    ...DIFFICULTIES.stage.map((d): [Board, string, "stage"] => [
      `stage-${d}`,
      `Stages · ${cap(d)}`,
      "stage",
    ]),
    ...DIFFICULTIES.arena.map((d): [Board, string, "wave"] => [
      d,
      `Arena · ${cap(d)}`,
      "wave",
    ]),
    [`daily-${today}`, "Daily · Today", "wave"],
  ];
  return all.flatMap(([board, name, place]) => {
    const runs = table[board] ?? [];
    return runs.length > 0 ? [{ name, place, runs }] : [];
  });
};

const RunRow = ({ run, place }: { run: HighScore } & Pick<Shown, "place">) => (
  <li className="flex flex-wrap items-baseline gap-x-3 text-xs text-muted-foreground tabular-nums">
    <span className="min-w-16 text-right text-sm font-bold text-foreground">
      {run.score.toLocaleString()}
    </span>
    <span style={{ color: CLASS_TINT[run.archetype] }}>
      {cap(run.archetype)}
    </span>
    <span className="ml-auto whitespace-nowrap">
      {place} {run.wave} · {run.kills} {run.kills === 1 ? "kill" : "kills"}
    </span>
  </li>
);

export const BestRuns = () => {
  const boards = boardsIn(loadScores(), dayOf(new Date()));
  if (boards.length === 0)
    return <p className="text-sm text-muted-foreground">No record.</p>;
  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      {boards.map(({ name, place, runs }) => (
        <section key={name} className="flex flex-col gap-2">
          <h3 className="text-sm font-bold">{name}</h3>
          <ol className="flex flex-col gap-1.5">
            {runs.map((run) => (
              <RunRow key={`${run.at}-${run.score}`} run={run} place={place} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
};
