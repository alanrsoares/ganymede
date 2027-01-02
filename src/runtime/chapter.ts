import { CHAPTERS, chapterOn, chapterRun } from "~/story/relay";
import {
  initArcadeWorld,
  type MatchConfig,
  SCROLL_RATE,
  type StageScript,
  syncField,
  type World,
} from "~/world";
import { BREATH_GENS } from "~/world/breath";
import { memoryOf } from "./marks";
import type { SavedRun } from "./savedRun";

/** Cells of the cruise that a chapter leaves out. Whole breaths, so that the
 * water of stage 2 keeps its time. */
const LEFT_OUT = 4 * BREATH_GENS * SCROLL_RATE;

/** A chapter begins nearer to its first enemy than a run of the stage mode. Its
 * config keeps the stage of the roster, which the game knows by identity. */
export const chapterWorld = (launched: MatchConfig): World => {
  const { run } = launched;
  const { stage } = run ?? {};
  if (!run || !stage?.cruise) return initArcadeWorld(Date.now(), launched);
  const near = { ...stage, cruise: stage.cruise - LEFT_OUT };
  const config = { ...launched, run: { ...run, stage: near } };
  return { ...initArcadeWorld(Date.now(), config), config: launched };
};

/** Must the page before this chapter come first, to ask for a path? Its cruise
 * begins past the place where the stage asks, so a card would open at once. */
export const asksPath = (chapter: number): boolean =>
  CHAPTERS[chapter]?.stage.choice !== undefined;

/** The chapter of a kept run that waits at its start for a path, or null. */
export const chapterToAsk = ({ world, memory }: SavedRun): number | null => {
  const chapter = chapterOn(world.config.run?.stage);
  const has = memory?.path || world.run?.path;
  return memory?.story && asksPath(chapter) && !has ? chapter : null;
};

/** The chapter on this stage at its start, to keep while `live` still shows the
 * cleared one. */
export const chapterStart = (stage: StageScript, live: World): SavedRun => {
  const chapter = chapterOn(stage);
  const launched = chapterRun(chapter);
  const world = chapterWorld(launched);
  syncField(live);
  return { world, launched, memory: memoryOf(chapter) };
};
