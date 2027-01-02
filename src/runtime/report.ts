// What the results screen says about a finished run.
import type { Gear } from "~/hull/gear";
import { CHAPTERS, chapterOn } from "~/story/relay";
import { bestScore, recordScore, runScore } from "~/ui/highscores";
import { percent } from "~/ui/hudState";
import { endingOf, type LineId, lastOf, lineFor, type Told } from "~/ui/lines";
import {
  type Archetype,
  nextStage,
  type PathId,
  pathsOf,
  STAGES,
  type StageScript,
  stageRank,
  type World,
} from "~/world";
import { chainMultiplier } from "~/world/tuning";
import {
  gearOf,
  keepFlight,
  type LastFlight,
  lastFlightOf,
} from "./lastFlight";
import { type Memory, NO_MEMORY, remembered } from "./marks";

export interface WhatIsLeft {
  readonly flight: LastFlight;
  readonly gear: Gear;
  /** Where the pilot fell, and how far that was. Empty after a win. */
  readonly fell: readonly string[];
  /** What the pilot did, by the marks of the run. */
  readonly remembers: readonly string[];
  /** The order that ends the story. */
  readonly lastWord: LineId;
  /** The memos that the wreck may say. Empty after a win and in the story mode,
   * which leave none. */
  readonly memos: readonly LineId[];
  /** Set when the pilot fell in a later stage than the run began in. */
  readonly goOn?: { readonly from: StageScript; readonly start: StageScript };
  readonly tally: string;
}

export interface RunReport {
  readonly title: string;
  readonly story: string;
  readonly score: number;
  /** The best score before this run. */
  readonly best: number;
  readonly newBest: boolean;
  readonly grade: string | null;
  readonly rows: readonly (readonly [label: string, value: string])[];
  /** A chapter of the story has no score to beat. */
  readonly isChapter: boolean;
  /** Set for a stage run, which shows the pilot in place of the rows. */
  readonly left?: WhatIsLeft;
}

/** A cleared stage with another one after it. */
export interface ClearedStage {
  readonly next: StageScript;
  /** The bosses are locks: how many of them are open now. */
  readonly locks: number;
  /** The last words over the cleared stage. */
  readonly said: LineId | null;
  /** The paths of the hull, if the next stage asks for one. Else none. */
  readonly paths: readonly PathId[];
  readonly grade: string;
  readonly score: number;
  /** In the story: who stays here, and who goes down next. */
  readonly relay?: { readonly stays: Archetype; readonly next: Archetype };
}

const scoreOf = ({ score, config }: World): number =>
  score[config.run?.playerTeam ?? ""] ?? 0;

const pathsAhead = (
  { config, run }: World,
  next: StageScript,
): readonly PathId[] =>
  config.run && next.choice !== undefined && !run?.path
    ? pathsOf(config.run.playerArchetype)
    : [];

/** The page before a chapter. It has no grade and no score to show. */
export const handOver = (
  chapter: number,
  said: LineId | null = null,
): ClearedStage & Required<Pick<ClearedStage, "relay">> => {
  const { hull, stage } = CHAPTERS[chapter];
  return {
    next: stage,
    locks: chapter,
    said,
    // Another pilot goes down, so the page asks that one.
    paths: stage.choice === undefined ? [] : pathsOf(hull),
    grade: "",
    score: 0,
    relay: { stays: CHAPTERS[chapter - 1].hull, next: hull },
  };
};

/** Null when the run is lost, or has no stage left. */
export const clearedStage = (
  world: World,
  told?: Told,
): ClearedStage | null => {
  const next = nextStage(world);
  if (!next) return null;
  if (told?.story)
    return handOver(chapterOn(next), lastOf(world.config.run?.stage, told));
  return {
    next,
    locks: STAGES.indexOf(next),
    said: lineFor(world, told),
    paths: pathsAhead(world, next),
    grade: stageRank(world),
    score: scoreOf(world),
  };
};

/** A stage in the middle of a sentence. */
export const placeOf = ({ name }: StageScript): string =>
  name === "Ganymede Core" ? name : `the ${name.replace(/^The /, "")}`;

/** Where in the stage a lost run ended. */
const fellIn = (world: World, stage: StageScript): readonly string[] => {
  if (world.winner) return [];
  const { boss } = world;
  const body = boss && world.ships.items.find((s) => s.id === boss.shipId);
  const far = body
    ? `The boss had ${percent(body.hp + body.shield, boss.maxHp)}% left.`
    : stage.length && `${percent(-world.scrollY, stage.length)}% of the stage.`;
  return [`fell in ${placeOf(stage)}.`, ...(far ? [far] : [])];
};

const count = (n: number, one: string): string =>
  `${n} ${one}${n === 1 ? "" : "s"}`;

const leftOf = (
  world: World,
  start: StageScript | undefined,
  { marks, memos, story }: Memory,
): WhatIsLeft | undefined => {
  const flight = lastFlightOf(world, memos.at(-1));
  if (!flight) return undefined;
  const { stage: from, won } = flight;
  const { kills = 0, maxChain = 0, grazes = 0 } = world.run ?? {};
  const later = start && STAGES.indexOf(from) > STAGES.indexOf(start);
  return {
    flight,
    gear: gearOf(flight),
    fell: fellIn(world, from),
    remembers: remembered(marks),
    lastWord: endingOf(story).slice(-1)[0],
    memos: won || story ? [] : memos,
    goOn: later && !won ? { from, start } : undefined,
    tally: [
      count(kills, "kill"),
      `chain ${maxChain}`,
      count(grazes, "graze"),
    ].join(" · "),
  };
};

const rowsFor = (world: World): RunReport["rows"] => {
  const run = world.run;
  const chain = run?.maxChain ?? 0;
  return [
    ["Wave", String(run?.waves?.wave ?? 0)],
    ["Kills", String(run?.kills ?? 0)],
    ["Longest chain", `${chain} (×${chainMultiplier(chain)})`],
    ["Grazes", String(run?.grazes ?? 0)],
  ];
};

const storyOf = (won: boolean, onStage: boolean): string => {
  if (won)
    return "The three locks are broken, and it is awake. You hold it shut.";
  return onStage
    ? "It keeps what falls. CONTROL has another pilot."
    : "It keeps what falls. It will let you try again.";
};

/** Bank the finished run and describe it. `start` is the stage it began in. */
export const closeRun = (
  world: World,
  start?: StageScript,
  memory = NO_MEMORY,
): RunReport => {
  const won = world.winner !== null;
  const left = leftOf(world, start, memory);
  // Read before the run is banked, or it would be its own rival.
  const best = bestScore(world);
  const result = runScore(world);
  if (result) recordScore(result.board, result.entry);
  // The pilots of the story are not the one that the next stage run finds.
  if (left && !memory.story) keepFlight(left.flight);
  const score = scoreOf(world);
  return {
    title: won ? "Number four stays" : "The dark has you",
    story: storyOf(won, left !== undefined && !memory.story),
    score,
    best,
    // A first run beats nobody, and a run with no kill is not one to boast of.
    newBest: best > 0 && score > best && (world.run?.kills ?? 0) > 0,
    grade: won && !memory.story ? stageRank(world) : null,
    rows: rowsFor(world),
    isChapter: memory.story,
    left,
  };
};
