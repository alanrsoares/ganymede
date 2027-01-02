// What just happened to the pilot, read by comparing the world of the last
// frame with this one. The sim stays silent about feedback: sound, pops, slow
// motion, callouts and feats all come from this one list (see juice.ts).

import type { HurtPart } from "~/runtime/audio";
import { readBossHud } from "~/ui/hudState";
import { feedsOf } from "~/world/dock";
import { isHunter } from "~/world/hunter";
import { within } from "~/world/math";
import type { PathId } from "~/world/paths";
import { songOf, soundsAt } from "~/world/piper";
import {
  BREAK_MAX_CHARGE,
  centerPadPhase,
  chainMultiplier,
  FORT_CLEAR_BONUS,
  LOW_HULL,
  NOVA_FUEL_COST,
  PICKUP_RADIUS,
  shipRadius,
  waveClearScore,
} from "~/world/tuning";
import {
  CORE_KIND,
  type LightCycle,
  type RunState,
  type World,
} from "~/world/types";

export type Cue =
  | { readonly kind: "kill"; readonly chain: number }
  | {
      readonly kind: "points";
      readonly x: number;
      readonly y: number;
      readonly points: number;
      readonly mult: number;
    }
  | { readonly kind: "graze" }
  | { readonly kind: "tier"; readonly mult: number }
  | { readonly kind: "chainLost"; readonly chain: number }
  | { readonly kind: "fort"; readonly points: number }
  | { readonly kind: "gate" }
  /** A beat of the Piper: which of its notes, the wrong ones after the right. */
  | { readonly kind: "flute"; readonly note: number }
  /** The stage stops for its halfway fight. */
  | { readonly kind: "halt"; readonly name: string }
  | { readonly kind: "called" | "ally"; readonly name: string }
  | { readonly kind: "wave"; readonly wave: number; readonly points: number }
  | { readonly kind: "rank"; readonly level: number }
  /** A core raised the gun. */
  | { readonly kind: "weapon"; readonly level: number }
  /** The pilot chose what its hull becomes. */
  | { readonly kind: "path"; readonly path: PathId }
  | {
      readonly kind: "pickup";
      readonly pickup: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly kind: "hurt"; readonly part: HurtPart }
  | { readonly kind: "lowHull" | "ready" }
  /** A dock has closed on the pilot, or has no more to give. */
  | { readonly kind: "docked" | "fed" }
  | { readonly kind: "life" }
  | { readonly kind: "best" }
  | {
      readonly kind: "boss";
      readonly when: "arrive" | "change";
      readonly name: string;
      /** The body it changes into. */
      readonly form?: string;
    }
  | { readonly kind: "boss"; readonly when: "death" };

export const pilotOf = (world: World): LightCycle | undefined =>
  world.ships.items.find((s) => s.id === world.controlledShipId);

export const runScoreOf = (world: World): number =>
  world.score[world.config.run?.playerTeam ?? ""] ?? 0;

/** A core that raises the gun has one cue, its own, and not a pickup's too. */
export const gunGrew = (prev: World, next: World): boolean =>
  (next.run?.weapon ?? 1) > (prev.run?.weapon ?? 1);

// A bubble is pulled in and taken between two frames, so look a little wider
// than the reach that takes it.
const TAKE_SLACK = 12;

const pickupCues = (prev: World, next: World): Cue[] => {
  const pilot = pilotOf(next);
  if (!pilot) return [];
  const left = new Set(next.pickups.items.map((p) => p.id));
  const reach = shipRadius(pilot.level) + PICKUP_RADIUS + TAKE_SLACK;
  return prev.pickups.items
    .filter((p) => !left.has(p.id) && within(p.x, p.y, pilot.x, pilot.y, reach))
    .filter((p) => p.kind !== CORE_KIND || !gunGrew(prev, next))
    .map((p) => ({ kind: "pickup", pickup: p.kind, x: p.x, y: p.y }));
};

const calledCues = (prev: World, next: World): Cue[] => {
  const were = new Set(prev.ships.items.map((s) => s.called && s.id));
  return next.ships.items.flatMap((s): Cue[] =>
    s.called && !were.has(s.id)
      ? [{ kind: isHunter(s) ? "ally" : "called", name: s.called }]
      : [],
  );
};

const isLow = (s: LightCycle): boolean => s.hp * 100 <= s.maxHp * LOW_HULL;

// Only damage takes from these two, so less of either is a hit. A respawn is
// another ship, and has lost nothing.
const hurtCues = (prev: World, next: World): Cue[] => {
  const [was, is] = [pilotOf(prev), pilotOf(next)];
  if (!was || is?.id !== was.id) return [];
  const cues: Cue[] = [];
  if (is.hp < was.hp) cues.push({ kind: "hurt", part: "hull" });
  else if (is.shield < was.shield) cues.push({ kind: "hurt", part: "shield" });
  if (isLow(is) && !isLow(was)) cues.push({ kind: "lowHull" });
  return cues;
};

const dockCues = (prev: World, next: World): Cue[] => {
  const [was, is] = [pilotOf(prev), pilotOf(next)];
  if (!was || is?.id !== was.id || is.dock?.hold !== 1) return [];
  const cues: Cue[] = was.dock?.hold === 1 ? [] : [{ kind: "docked" }];
  // The center pad goes on to its next gift, and that is not the end of one.
  const same = was.dock?.at === is.dock.at && !padTurned(prev, next);
  if (same && feedsOf(prev, was).length > 0 && feedsOf(next, is).length === 0)
    cues.push({ kind: "fed" });
  return cues;
};

const padTurned = (prev: World, next: World): boolean =>
  centerPadPhase(prev.age) !== centerPadPhase(next.age);

const isReady = (run: RunState): boolean =>
  (run.breakCharge ?? 0) >= BREAK_MAX_CHARGE;

/** How far the fuel must fall before a new call: thrust and grazes move it to
 * and fro over the cost of a Nova many times in a minute. */
const NOVA_SPENT = NOVA_FUEL_COST * 0.8;

/** A blast can end just under the cost, so there a big drop counts as well. */
const isSpent = (was: LightCycle | undefined, is: LightCycle): boolean => {
  const blast = was?.id === is.id && was.fuel - is.fuel > NOVA_SPENT;
  return is.fuel < (blast ? NOVA_FUEL_COST : NOVA_SPENT);
};

/** The Break fills once for each use, but Nova is paid from the tank, so its
 * call needs a memory between the frames. */
export const createNovaWatch = () => {
  let spent: number | null = null; // the ship that could not pay for one
  return (prev: World, next: World): Cue[] => {
    const pilot = pilotOf(next);
    if (!next.run?.augments.nova || !pilot || next.age < prev.age) {
      spent = null;
      return [];
    }
    if (isSpent(pilotOf(prev), pilot)) spent = pilot.id;
    if (spent !== pilot.id || pilot.fuel < NOVA_FUEL_COST) return [];
    spent = null;
    return [{ kind: "ready" }];
  };
};

const chainCues = (a: RunState, b: RunState): Cue[] => {
  const [was, is] = [a.chain ?? 0, b.chain ?? 0];
  const cues: Cue[] = [];
  if (b.kills > a.kills) cues.push({ kind: "kill", chain: is });
  if (chainMultiplier(is) > chainMultiplier(was)) {
    cues.push({ kind: "tier", mult: chainMultiplier(is) });
  }
  if (is === 0 && chainMultiplier(was) > 1) {
    cues.push({ kind: "chainLost", chain: was });
  }
  if ((b.grazes ?? 0) > (a.grazes ?? 0)) cues.push({ kind: "graze" });
  return cues;
};

const weaponCues = ({ weapon: was = 1 }: RunState, b: RunState): Cue[] =>
  b.weapon && b.weapon > was ? [{ kind: "weapon", level: b.weapon }] : [];

const pathCues = (a: RunState, { path }: RunState): Cue[] =>
  path && !a.path ? [{ kind: "path", path }] : [];

const runCues = (a: RunState, b: RunState): Cue[] => {
  const cues: Cue[] = [];
  if (a.waves && b.waves && b.waves.wave > a.waves.wave) {
    const { wave, woundedWave } = a.waves;
    const points = waveClearScore(wave, !woundedWave);
    cues.push({ kind: "wave", wave, points });
  }
  if ((b.forts ?? 0) > (a.forts ?? 0))
    cues.push({ kind: "fort", points: FORT_CLEAR_BONUS });
  if (b.gate !== a.gate) cues.push({ kind: "gate" });
  if (isReady(b) && !isReady(a)) cues.push({ kind: "ready" });
  cues.push(...weaponCues(a, b), ...pathCues(a, b));
  if (b.lives < a.lives) cues.push({ kind: "life" });
  else if (b.playerLevel > a.playerLevel) {
    cues.push({ kind: "rank", level: b.playerLevel });
  }
  return cues;
};

const haltCues = (prev: World, next: World): Cue[] =>
  next.flip && !prev.flip ? [{ kind: "halt", name: next.flip.banner }] : [];

const isMoulting = (world: World): boolean =>
  world.ships.items.some(
    (s) => s.id === world.boss?.shipId && s.moult !== undefined,
  );

const bossCues = (prev: World, next: World): Cue[] => {
  if (!next.boss) return [];
  if (next.boss.dying !== undefined)
    return prev.boss?.dying === undefined
      ? [{ kind: "boss", when: "death" }]
      : [];
  const when = !prev.boss
    ? "arrive"
    : isMoulting(next) && !isMoulting(prev)
      ? "change"
      : null;
  const hud = when && readBossHud(next); // the bar and the callout name one thing
  return hud ? [{ kind: "boss", when, name: hud.name, form: hud.form }] : [];
};

const fluteCues = (prev: World, next: World): Cue[] => {
  const [was, is] = [songOf(prev), songOf(next)];
  if (!was || !is || is.form !== was.form || is.next <= was.next) return [];
  return [
    { kind: "flute", note: is.form * 3 + soundsAt(is.form, is.next - 1) },
  ];
};

const pointCues = (prev: World, next: World, run: RunState): Cue[] =>
  next.bursts.items.flatMap((b) =>
    b.points && b.id >= prev.bursts.nextId
      ? [
          {
            kind: "points" as const,
            x: b.x,
            y: b.y,
            points: b.points,
            mult: chainMultiplier(run.chain ?? 0),
          },
        ]
      : [],
  );

/** The cues between two frames of one run. A new run starts silent. */
export const readCues = (prev: World, next: World, best: number): Cue[] => {
  const [a, b] = [prev.run, next.run];
  if (!a || !b || a.over || prev === next) return [];
  // A new run, or the next stage of this one, rewinds the clock.
  if (next.age < prev.age) return [];
  const passed =
    best > 0 && runScoreOf(prev) <= best && runScoreOf(next) > best;
  return [
    ...pointCues(prev, next, b),
    ...chainCues(a, b),
    ...runCues(a, b),
    ...hurtCues(prev, next),
    ...dockCues(prev, next),
    ...pickupCues(prev, next),
    ...calledCues(prev, next),
    ...haltCues(prev, next),
    ...bossCues(prev, next),
    ...fluteCues(prev, next),
    ...(passed ? [{ kind: "best" } as const] : []),
  ];
};
