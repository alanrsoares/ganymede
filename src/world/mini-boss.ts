// What the mini-bosses share (docs/stages.md). Each is a boss of two forms that
// stands in the middle of a stage: it brings its own script, so the code of the
// last boss moves it, hurts it and draws it. It comes up from below, and it goes
// back there if nobody beats it in its time.

import { clamp01 } from "~/engine/physics";
import type { LightCycle, StageBossSpec, World } from "./types";

/** Gens that one takes to come up, and to go down. */
export const TIDE_GENS = 96;

/** The script of the boss that is here now, or that waits at the end. */
export const bossSpec = ({
  boss,
  config,
}: Pick<World, "boss" | "config">): StageBossSpec | undefined =>
  boss?.mini ?? config.run?.stage?.boss;

/** What stands and lies about in the halfway fight is not for it: it moves over
 * the rocks, the pads and the portals. */
export const isMini = ({ boss }: World, s: LightCycle): boolean =>
  Boolean(boss?.mini) && boss?.shipId === s.id;

type Pathed = Pick<LightCycle, "stagePath">;

/** On its way up or down. It touches nothing, and nothing hurts it. */
export const isUnder = ({ stagePath }: Pathed): boolean =>
  stagePath?.kind === "rise" || stagePath?.kind === "sink";

/** How far up it is, 0..1. */
export const risen = (s: Pathed): number => {
  if (!s.stagePath || !isUnder(s)) return 1;
  const t = clamp01(s.stagePath.age / TIDE_GENS);
  return s.stagePath.kind === "rise" ? t : 1 - t;
};
