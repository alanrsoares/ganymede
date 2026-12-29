// First flight only: one hint at a time, each gone once the pilot has done it.

import { type Kv, kv } from "~/drydock/env";
import { keyBinds, padBinds } from "~/runtime/bindings";
import { CORE_KIND, type World } from "~/world";
import { isCalm } from "~/world/scroll";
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
    doing: ({ controlKeys: k }) =>
      k.up || k.down || k.left || k.right || !!k.sx || !!k.sy,
    frames: 40,
  },
  {
    text: byHands(
      () => `Hold ${keyNames(keyBinds.val, "fire")} to fire`,
      "The ship fires while you hold the stick",
      (m) => `Hold ${bindName(m, padBinds.val, "fire")} to fire`,
    ),
    doing: ({ controlKeys: k }) => k.space,
    frames: 120, // a thumb on the stick fires at once, and the line must be read
  },
  {
    text: () =>
      "Kill quickly, one after another: the chain multiplies your score",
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

/** What only a stage has, taught on the first stage flown. */
const STAGE_STEPS: readonly Step[] = [
  {
    text: byHands(
      () =>
        `Hold ${keyNames(keyBinds.val, "focus")} to fly slow and fire tight`,
      "Hold Focus to fly slow and fire tight",
      (m) =>
        `Hold ${bindName(m, padBinds.val, "focus")} to fly slow and fire tight`,
    ),
    doing: ({ controlKeys: k }) => !!k.focus,
    frames: 30,
  },
  {
    text: byHands(
      () =>
        `When the sign is full, press ${keyNames(keyBinds.val, "special")}. It puts out every shot`,
      "When the sign is full, tap Break. It puts out every shot",
      (m) =>
        `When the sign is full, press ${bindName(m, padBinds.val, "special")}. It puts out every shot`,
    ),
    doing: null,
    frames: READ_FRAMES,
  },
  {
    text: byHands(
      () => "Stop firing, and the pickups come to you",
      "Let go of the stick, and the pickups come to you",
      () => "Stop firing, and the pickups come to you",
    ),
    doing: null,
    frames: READ_FRAMES,
  },
];

/** Comes with the first formation that carries a core, before any other hint. */
const CORE_STEPS: readonly Step[] = [
  {
    text: () => "Shoot down every green light. The core raises your gun",
    doing: null,
    frames: READ_FRAMES,
  },
];

const carriesCore = ({ stageDrops }: World): boolean =>
  stageDrops.some((d) => d.kind === CORE_KIND && d.ids.length > 0);

const KEY = "ganymede.coach.v1";
const STAGE_KEY = "ganymede.coach.stage.v1";
const CORE_KEY = "ganymede.coach.core.v1";

const isDone = (storage: Kv, key: string): boolean => {
  try {
    return storage.getItem(key) === "done";
  } catch {
    return true;
  }
};

const finish = (storage: Kv, key: string) => {
  try {
    storage.setItem(key, "done");
  } catch {
    // Private mode: the hints come back next session.
  }
};

/** One list of hints, gone for good once the pilot is through it. It waits for
 * its cue, and the cue may pass before the hint is read. */
const createTrack = (
  steps: readonly Step[],
  key: string,
  storage: Kv,
  cue: (w: World) => boolean = () => true,
) => {
  let cued = false;
  let step = isDone(storage, key) ? steps.length : 0;
  let held = 0;
  const watch = (now: Step, world: World) => {
    if (!now.doing || now.doing(world)) held += 1;
    if (held < now.frames) return;
    held = 0;
    step += 1;
    if (step === steps.length) finish(storage, key);
  };
  return (world: World, hands: Hands): string => {
    const now = steps[step];
    // A boss has lines of its own, and needs the eyes. Timed combat tips wait
    // out an empty cruise so they are not burned before the first enemy arrives.
    if (!now || !world.run || world.run.over || world.boss) return "";
    if (!now.doing && isCalm(world)) return "";
    cued ||= cue(world);
    if (!cued) return "";
    watch(now, world);
    return steps[step]?.text(hands) ?? "";
  };
};

/** Call once per live frame; returns the hint to show, or "". */
export const createCoach = (storage: Kv = kv) => {
  const basics = createTrack(STEPS, KEY, storage);
  const stage = createTrack(STAGE_STEPS, STAGE_KEY, storage);
  const core = createTrack(CORE_STEPS, CORE_KEY, storage, carriesCore);
  return (world: World, hands: Hands): string =>
    core(world, hands) ||
    basics(world, hands) ||
    (world.config.format === "scroll" ? stage(world, hands) : "");
};
