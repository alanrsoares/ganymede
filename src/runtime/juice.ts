// The conductor: takes the cues of a frame (rewards.ts) and plays each one on
// every channel it has. One place, so a kill can not chime without its points.

import {
  type Audio,
  type ChimeId,
  CRIES,
  type CryMoment,
  type HurtPart,
} from "~/runtime/audio";
import type { LoopState } from "~/runtime/frame";
import {
  type Cue,
  createNovaWatch,
  pilotOf,
  readCues,
} from "~/runtime/rewards";
import type { Callout } from "~/ui/events";
import { createFeatLog, type Feat } from "~/ui/feats";
import type { Pops } from "~/ui/pops";
import { createMetLog } from "~/ui/progress";
import { MAX_WEAPON, PATHS, type PathId, type World } from "~/world";
import { bossSpec } from "~/world/mini-boss";

/** How long the world hangs in slow motion before the growth offer opens. */
export const WAVE_BEAT_MS = 900;
const DEATH_BEAT_MS = 520;

// A chain is something waking up, and each step of the multiplier says so.
const TIER_WORDS: Record<number, string> = {
  2: "Stirring",
  3: "Waking",
  4: "Ravenous",
  5: "Unbound",
};

// By pickup kind (world/types.ts). An XP orb is too common to name.
const PICKUP_WORDS: readonly string[] = [
  "Repair",
  "Shield",
  "Boost",
  "Overcharge",
  "Seeker",
  "Rank up",
  "Cloak: untouchable",
  "Force field",
  "Fuel",
  "Two escorts",
  "Satellites",
  "",
  "",
  "Core",
];

type CalloutSpec = Omit<Callout, "id">;

const GATE_CALLOUT: CalloutSpec = {
  text: "Elder gate",
  note: "Shield mended",
  tone: "gold",
  weight: 4,
};

const gunCallout = (level: number): CalloutSpec => ({
  text: level === MAX_WEAPON ? "Fully grown" : "You are growing",
  note: `Gun level ${level}`,
  tone: "gold",
  weight: 3,
});

const formCallout = (path: PathId): CalloutSpec => ({
  text: PATHS[path].label,
  note: "Your hull changes",
  tone: "gold",
  weight: 5,
});

/** The big line for a cue, if it earns one. A higher `weight` wins the slot. */
export const calloutFor = (cue: Cue): CalloutSpec | null => {
  switch (cue.kind) {
    case "wave":
      return {
        text: `Wave ${cue.wave} clear`,
        note: `+${cue.points.toLocaleString()}`,
        tone: "gold",
        weight: 4,
      };
    case "fort":
      return {
        text: "Base broken",
        note: `+${cue.points.toLocaleString()}`,
        tone: "gold",
        weight: 4,
      };
    case "gate":
      return GATE_CALLOUT;
    case "weapon":
      return gunCallout(cue.level);
    case "path":
      return formCallout(cue.path);
    case "halt":
      return {
        text: cue.name,
        note: "Shoot them all down",
        tone: "blood",
        weight: 5,
      };
    case "called":
      return { text: "It answers", note: cue.name, tone: "blood", weight: 5 };
    case "ally":
      return {
        text: cue.name,
        note: "It hunts beside you",
        tone: "cyan",
        weight: 5,
      };
    case "boss":
      return cue.when === "death"
        ? null
        : { text: cue.name, note: cue.form ?? "", tone: "blood", weight: 5 };
    case "best":
      return { text: "New best", note: "", tone: "gold", weight: 3 };
    case "tier":
      return {
        text: `×${cue.mult}`,
        note: TIER_WORDS[cue.mult] ?? "",
        tone: "mint",
        weight: 2,
      };
    case "rank":
      return { text: `Rank ${cue.level}`, note: "", tone: "cyan", weight: 2 };
    default:
      return null;
  }
};

export const CHIME_FOR: Partial<Record<Cue["kind"], ChimeId>> = {
  kill: "kill",
  graze: "graze",
  tier: "tier",
  chainLost: "chainLost",
  wave: "wave",
  fort: "fort",
  gate: "gate",
  flute: "flute",
  called: "called",
  ally: "ally",
  rank: "rank",
  pickup: "pickup",
  ready: "ready",
  lowHull: "lowHull",
  docked: "docked",
  fed: "fed",
  life: "life",
  best: "best",
};

// Long enough to see a sign light, a seal open or a hull grow.
const SIGN_BEAT_MS = 420;
const SIGN_CUES: readonly Cue["kind"][] = [
  ...(["fort", "gate", "called", "ally"] as const),
  ...(["weapon", "path"] as const),
];

const slow = (state: LoopState, now: number, ms: number, rate: number) => {
  state.slowUntil = now + ms;
  state.slowRate = rate;
};

const bend = (state: LoopState, cue: Cue, now: number) => {
  if (cue.kind === "wave") {
    slow(state, now, WAVE_BEAT_MS, 0.35);
    state.offerAt = now + WAVE_BEAT_MS;
  }
  if (SIGN_CUES.includes(cue.kind)) slow(state, now, SIGN_BEAT_MS, 0.35);
  if (cue.kind === "life") slow(state, now, DEATH_BEAT_MS, 0.25);
};

const popFor = (pops: Pops, cue: Cue, world: World) => {
  if (cue.kind === "points") {
    pops.show(cue.x, cue.y, `+${cue.points}`, `pop-${cue.mult}`);
  } else if (cue.kind === "pickup" && PICKUP_WORDS[cue.pickup]) {
    pops.show(cue.x, cue.y, PICKUP_WORDS[cue.pickup], "pop-word");
  } else if (cue.kind === "graze") {
    const p = pilotOf(world);
    if (p) pops.show(p.x, p.y, "graze", "pop-graze");
  }
};

const cryFor = (audio: Pick<Audio, "cry">, when: CryMoment, world: World) => {
  const skin = bossSpec(world)?.skin;
  const boss = CRIES.find((id) => id === skin);
  if (boss) audio.cry(boss, when);
};

const noteOf = (cue: Cue): number => {
  if (cue.kind === "flute") return cue.note;
  return cue.kind === "kill" ? cue.chain : 1;
};

const soundFor = (
  audio: Pick<Audio, "chime" | "cry" | "grow">,
  cue: Cue,
  world: World,
) => {
  const chime = CHIME_FOR[cue.kind];
  if (chime) audio.chime(chime, noteOf(cue));
  if (cue.kind === "boss") cryFor(audio, cue.when, world);
  if (cue.kind === "weapon") audio.grow("gun");
  if (cue.kind === "path") audio.grow("form");
};

/** A beam hits on every step, and must not sound on every step. */
const HURT_GAP_MS = 140;

const createHurt = (audio: Pick<Audio, "hurt">) => {
  let last = Number.NEGATIVE_INFINITY;
  return (part: HurtPart, now: number) => {
    if (now - last < HURT_GAP_MS) return;
    last = now;
    audio.hurt(part);
  };
};

export interface JuiceDeps {
  readonly audio: Pick<Audio, "chime" | "cry" | "hurt" | "grow">;
  readonly pops: Pops;
  readonly state: LoopState;
  readonly announce: (callout: CalloutSpec) => void;
  readonly onFeat: (feat: Feat) => void;
}

export interface Juice {
  /** Play what changed since the last frame. */
  frame(world: World, now: number, best: number): void;
  /** Feats earned since this run began. */
  feats(): readonly Feat[];
}

export const createJuice = (deps: JuiceDeps): Juice => {
  const log = createFeatLog();
  const meets = createMetLog();
  let prev: World | null = null;
  let earned: Feat[] = [];
  const hurt = createHurt(deps.audio);
  const novaCues = createNovaWatch();

  const play = (cue: Cue, world: World, now: number) => {
    soundFor(deps.audio, cue, world);
    if (cue.kind === "hurt") hurt(cue.part, now);
    popFor(deps.pops, cue, world);
    bend(deps.state, cue, now);
    const callout = calloutFor(cue);
    if (callout) deps.announce(callout);
  };

  return {
    frame(world, now, best) {
      const last = prev;
      prev = world;
      if (!last || last === world) return;
      // A fresh run, but not the next stage of the same one.
      if (world.age < last.age && !world.run?.kills) earned = [];
      const cues = [...readCues(last, world, best), ...novaCues(last, world)];
      for (const cue of cues) play(cue, world, now);
      meets(world);
      for (const feat of log.check(world)) {
        earned.push(feat);
        deps.audio.chime("feat");
        deps.onFeat(feat);
      }
    },
    feats: () => earned,
  };
};
