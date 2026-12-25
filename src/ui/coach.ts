// First flight only: one hint at a time, each gone once the pilot has done it.

import { type Kv, kv } from "~/drydock/env";
import { keyBinds, padBinds } from "~/runtime/bindings";
import type { World } from "~/world";
import {
  bindName,
  FUEL_ABILITIES,
  type InputMode,
  keyNames,
  steerKeys,
} from "./padPrompts";

/** What the player holds. */
export type Hands = InputMode | "touch";

interface Step {
  readonly text: (hands: Hands) => string;
  /** Frames the pilot must do it for, or null for a hint that is only read. */
  readonly doing: ((w: World) => boolean) | null;
  readonly frames: number;
}

const byHands =
  (
    keys: () => string,
    touch: string,
    pad: (mode: Exclude<Hands, "touch" | "keys">) => string,
  ) =>
  (hands: Hands): string =>
    hands === "keys" ? keys() : hands === "touch" ? touch : pad(hands);

const READ_FRAMES = 420;

const STEPS: readonly Step[] = [
  {
    text: byHands(
      () => `Steer with ${steerKeys(keyBinds.val)}`,
      "Steer with the left stick",
      () => "Steer with the left stick",
    ),
    doing: ({ controlKeys: k }) => k.up || k.down || k.left || k.right,
    frames: 40,
  },
  {
    text: byHands(
      () => `Hold ${keyNames(keyBinds.val, "fire")} to fire`,
      "Hold Fire to shoot",
      (m) => `Hold ${bindName(m, padBinds.val, "fire")} to fire`,
    ),
    doing: ({ controlKeys: k }) => k.space,
    frames: 30,
  },
  {
    text: () =>
      "Destroy ships quickly, one after another: the chain multiplies your score",
    doing: null,
    frames: READ_FRAMES,
  },
  {
    text: () => "Let a shot pass close to your hull: a graze gives fuel",
    doing: null,
    frames: READ_FRAMES,
  },
  {
    text: byHands(
      () =>
        `Keys ${keyNames(keyBinds.val, ...FUEL_ABILITIES)} spend fuel on abilities`,
      "The icon buttons spend fuel on abilities",
      (m) =>
        `${bindName(m, padBinds.val, "boost")} boosts. Hold ${bindName(m, padBinds.val, "alt")} for more abilities`,
    ),
    doing: null,
    frames: READ_FRAMES,
  },
];

const KEY = "ganymede.coach.v1";

const isDone = (storage: Kv): boolean => {
  try {
    return storage.getItem(KEY) === "done";
  } catch {
    return true;
  }
};

const finish = (storage: Kv) => {
  try {
    storage.setItem(KEY, "done");
  } catch {
    // Private mode: the hints come back next session.
  }
};

/** Call once per live frame; returns the hint to show, or "". */
export const createCoach = (storage: Kv = kv) => {
  let step = isDone(storage) ? STEPS.length : 0;
  let held = 0;
  const watch = (now: Step, world: World) => {
    if (!now.doing || now.doing(world)) held += 1;
    if (held < now.frames) return;
    held = 0;
    step += 1;
    if (step === STEPS.length) finish(storage);
  };
  return (world: World, hands: Hands): string => {
    const now = STEPS[step];
    // A boss has lines of its own, and needs the eyes.
    if (!now || !world.run || world.run.over || world.boss) return "";
    watch(now, world);
    return STEPS[step]?.text(hands) ?? "";
  };
};
