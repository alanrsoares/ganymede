// What the mini-bosses share (docs/stages.md). Each is a boss of two forms that
// stands in the middle of a stage: it brings its own script, so the code of the
// last boss moves it, hurts it and draws it. It comes up from below, and it goes
// back there if nobody beats it in its time. The Hound does neither: a corner is
// its door.

import { clamp01 } from "~/engine/physics";
import {
  ARENA,
  type LightCycle,
  type StageBossSpec,
  type World,
} from "./types";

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
  boss?.mini?.skin !== undefined && boss.mini.skin === s.skin;

type Pathed = Pick<LightCycle, "stagePath">;

/** On its way up or down, or not all out of a corner. It touches nothing, and
 * nothing hurts it. */
export const isUnder = ({ stagePath }: Pathed): boolean =>
  stagePath?.kind === "rise" ||
  stagePath?.kind === "sink" ||
  openOf(stagePath) < 1;

/** The edges of the fight are one, but the line of a Hound ends there: it does not
 * touch what is just over the edge. */
export const isOverEdge = (a: LightCycle, b: LightCycle): boolean =>
  [a, b].some((s) => s.stagePath?.kind === "pounce") &&
  Math.hypot(a.x - b.x, a.y - b.y) > ARENA.w / 2;

/** How far a Hound is out of its corner, 0..1. */
export const openOf = (path: LightCycle["stagePath"]): number =>
  path?.kind === "pounce" ? (path.open ?? 1) : 1;

/** How far up it is, 0..1. */
export const risen = (s: Pathed): number => {
  if (!s.stagePath || !isUnder(s)) return 1;
  if (s.stagePath.kind === "pounce") return openOf(s.stagePath) > 0 ? 1 : 0;
  const t = clamp01(s.stagePath.age / TIDE_GENS);
  return s.stagePath.kind === "rise" ? t : 1 - t;
};
