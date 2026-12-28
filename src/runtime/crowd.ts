// The sounds of the battle: what each burst sounds like, and which of them give
// way when a screen of them comes at once.
import {
  ARENA,
  BURST_ARC,
  BURST_COUNTER,
  BURST_DETONATION,
  BURST_EMP,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_RITE,
  BURST_ROCK,
  BURST_SHIELD,
  BURST_SIGN,
  type Burst,
} from "~/world";
import type { Arm } from "~/world/arsenal";
import { within } from "~/world/math";

export interface Noise {
  /** `sfx/<take>.ogg`, used in turn, so that no two alike meet. */
  readonly takes: readonly string[];
  readonly gain: number;
  /** How many of it may sound at one time. */
  readonly most: number;
  /** A great event: the rest gives way to it for this many seconds. */
  readonly over?: number;
}

const takes = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);

// The great events first. A big fight fills up from the top, so the shots and
// pings give way, and never the Break that caused them.
export const BATTLE = {
  sign: { takes: ["sign"], gain: 0.65, most: 1, over: 0.9 },
  rite: { takes: ["rite"], gain: 0.55, most: 1, over: 0.9 },
  detonation: { takes: ["detonation"], gain: 0.6, most: 2 },
  kill: { takes: takes("kill", 4), gain: 0.4, most: 4 },
  // One salvo is one shot, however many barrels flash.
  gun: { takes: takes("gun", 3), gain: 0.18, most: 1 },
  emp: { takes: ["emp"], gain: 0.4, most: 2 },
  counter: { takes: ["counter"], gain: 0.4, most: 2 },
  impact: { takes: takes("impact", 4), gain: 0.3, most: 3 },
  arc: { takes: ["arc"], gain: 0.35, most: 2 },
  ward: { takes: ["ward"], gain: 0.25, most: 2 },
  spit: { takes: takes("spit", 3), gain: 0.11, most: 2 },
} satisfies Record<string, Noise>;
export type BattleSound = keyof typeof BATTLE;
const PER_FRAME = 8;
const RANKED = Object.keys(BATTLE) as BattleSound[];

const BY_KIND: Record<number, BattleSound> = {
  [BURST_SIGN]: "sign",
  [BURST_RITE]: "rite",
  [BURST_DETONATION]: "detonation",
  [BURST_EXPLOSION]: "kill",
  [BURST_ROCK]: "kill",
  [BURST_EMP]: "emp",
  [BURST_COUNTER]: "counter",
  [BURST_IMPACT]: "impact",
  [BURST_ARC]: "arc",
  [BURST_SHIELD]: "ward",
};

/** Cells from the pilot to the flash of the pilot's own gun, at most. */
const OWN_FLASH = 14;
type At = { readonly x: number; readonly y: number };

export const soundOf = (b: Burst, pilot: At | undefined): BattleSound => {
  if (b.kind !== BURST_MUZZLE) return BY_KIND[b.kind];
  if (b.look) return "gun";
  return pilot && within(b.x, b.y, pilot.x, pilot.y, OWN_FLASH)
    ? "gun"
    : "spit";
};

const USUAL_GORE = 6;
const limit = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/** A larger body bursts deeper and louder. */
export const heft = (gore = USUAL_GORE) => ({
  rate: limit((gore / USUAL_GORE) ** -0.3, 0.62, 1.12),
  gain: limit((gore / USUAL_GORE) ** 0.45, 0.8, 1.8),
});

/** The voice of each gun of the pilot: `sfx/gun-<arm>-<take>.ogg`. */
const voice = (arm: Arm, gain: number) => ({
  takes: takes(`gun-${arm}`, 2),
  gain,
});
// Measured, so that a held trigger is as loud with each of them.
export const VOICES = {
  scout: voice("scout", 0.11),
  maw: voice("maw", 0.15),
  shoal: voice("shoal", 0.26),
  fighter: voice("fighter", 0.21),
  cage: voice("cage", 0.18),
  storm: voice("storm", 0.16),
  heavy: voice("heavy", 0.2),
  furnace: voice("furnace", 0.15),
  reef: voice("reef", 0.155),
  interceptor: voice("interceptor", 0.21),
  needle: voice("needle", 0.2),
  sickles: voice("sickles", 0.2),
} satisfies Record<Arm, Pick<Noise, "takes" | "gain">>;

/** What to play for a burst: which clips, how loud and how fast. A gun of the
 * pilot gets deeper and louder as it grows. */
export const voiceOf = (sound: BattleSound, { look, gore }: Burst) => {
  const { takes: usual, gain } = BATTLE[sound];
  if (look && sound === "gun") {
    const own = VOICES[look.arm];
    const grown = (look.level - 1) / 4 + (look.special ? 0.5 : 0);
    return {
      takes: own.takes,
      gain: own.gain * (0.85 + 0.3 * grown),
      rate: 1.12 - 0.24 * grown,
    };
  }
  // A shell of the pilot bursts each second, so it is no mine.
  const shell = look && sound === "detonation" ? 0.4 : 1;
  const body = heft(gore);
  return {
    takes: usual,
    gain: gain * body.gain * shell,
    rate: body.rate / Math.sqrt(shell),
  };
};

/** How far to a side a sound may go. Further, and one speaker loses it. */
export const WIDEST = 0.55;

/** Where in the seen window `x` is, from left to right. A phone shows a part of
 * the field, which goes with the pilot (see panTo in frame.ts). */
export const panOf = (x: number, pilot: At | undefined): number => {
  const { x0, w, seen } = ARENA;
  const share = pilot ? limit((pilot.x - x0) / w, 0, 1) : 0.5;
  const middle = x0 + (w - seen) * share + seen / 2;
  return limit((x - middle) / (seen / 2), -1, 1) * WIDEST;
};

export interface Heard {
  readonly sound: BattleSound;
  readonly burst: Burst;
  /** How many of it sound already. */
  readonly among: number;
}

/** The largest body first, and the great shot of a gun before its salvo. */
const weightOf = ({ gore = 0, look }: Burst): number =>
  look?.special ? 1 : gore;

/** Which of these new bursts sound. `playing` counts what still does. */
export const admit = (
  fresh: readonly Burst[],
  pilot: At | undefined,
  playing: (sound: BattleSound) => number,
): Heard[] => {
  const of = new Map<BattleSound, Burst[]>();
  for (const b of fresh) {
    const sound = soundOf(b, pilot);
    of.set(sound, [...(of.get(sound) ?? []), b]);
  }
  return RANKED.flatMap((sound) => {
    const before = playing(sound);
    return (of.get(sound) ?? [])
      .sort((a, b) => weightOf(b) - weightOf(a))
      .slice(0, Math.max(0, BATTLE[sound].most - before))
      .map((burst, i) => ({ sound, burst, among: before + i }));
  }).slice(0, PER_FRAME);
};
