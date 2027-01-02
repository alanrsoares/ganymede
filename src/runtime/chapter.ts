import { chapterOn, chapterRun } from "~/story/relay";
import {
  initArcadeWorld,
  type StageScript,
  syncField,
  type World,
} from "~/world";
import { memoryOf } from "./marks";
import type { SavedRun } from "./savedRun";

/** The chapter on this stage at its start, to keep while `live` still shows the
 * cleared one. */
export const chapterStart = (stage: StageScript, live: World): SavedRun => {
  const chapter = chapterOn(stage);
  const launched = chapterRun(chapter);
  const world = initArcadeWorld(Date.now(), launched);
  syncField(live);
  return { world, launched, memory: memoryOf(chapter) };
};
