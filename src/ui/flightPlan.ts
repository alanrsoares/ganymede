// What the lobby has chosen: who goes down, and where to. It outlives the page,
// so the next run is one press away.

import { type Kv, kv } from "~/drydock/env";
import {
  ARCHETYPES,
  type ArcadeDifficulty,
  type Archetype,
  STAGE_ONE,
  STAGES,
  type StageScript,
} from "~/world";

/** Which shape of run the lobby launches. */
export type RunFormat = "arena" | "stage" | "daily";

export interface FlightPlan {
  readonly hull: Archetype;
  readonly shape: RunFormat;
  readonly stage: StageScript;
  readonly difficulty: ArcadeDifficulty;
}

// A stage run ends at the last boss, so it has no Endless tier.
export const DIFFICULTIES: Record<RunFormat, readonly ArcadeDifficulty[]> = {
  arena: ["easy", "normal", "hard", "endless"],
  stage: ["easy", "normal", "hard"],
  // One board a day, so one difficulty.
  daily: ["normal"],
};

const oneOf = <T>(all: readonly T[], value: unknown): T | undefined =>
  all.find((one) => one === value);

/** The plan with a difficulty that its shape of run has. */
export const flyable = (plan: FlightPlan): FlightPlan => ({
  ...plan,
  difficulty: oneOf(DIFFICULTIES[plan.shape], plan.difficulty) ?? "normal",
});

const KEY = "ganymede.flight-plan.v1";

/** A full or closed storage costs the memory of the lobby, and not the run. */
export const keepPlan = (plan: FlightPlan, storage: Kv = kv): void => {
  try {
    const kept = { ...plan, stage: plan.stage.name };
    storage.setItem(KEY, JSON.stringify(kept));
  } catch {}
};

const read = (storage: Kv): Partial<Record<keyof FlightPlan, unknown>> => {
  try {
    return JSON.parse(storage.getItem(KEY) ?? "null") ?? {};
  } catch {
    return {};
  }
};

/** The last plan. A part that does not read is as for a new player. */
export const keptPlan = (storage: Kv = kv): FlightPlan => {
  const { hull, shape, stage, difficulty } = read(storage);
  return flyable({
    hull: oneOf(ARCHETYPES, hull) ?? "fighter",
    shape: oneOf<RunFormat>(["stage", "arena", "daily"], shape) ?? "stage",
    stage: STAGES.find((s) => s.name === stage) ?? STAGE_ONE,
    difficulty: difficulty as ArcadeDifficulty, // flyable() reads it
  });
};
