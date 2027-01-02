// What the HUD says about the world, as plain values. The loop reads these each
// frame and writes only the ones that changed, so a still HUD costs no render.

import { isZero } from "~/story/zero";
import { rgbCss } from "~/ui/shipStats";
import {
  type Archetype,
  PATHS,
  type RunState,
  TEAMS,
  type World,
} from "~/world";
import { augmentTier } from "~/world/augments";
import { bonesOn } from "~/world/bones";
import { BREATH_GENS, breathIsNew, doorNears, doorOf } from "~/world/breath";
import { isWarded } from "~/world/forts";
import { isHunter } from "~/world/hunter";
import { bossSpec } from "~/world/mini-boss";
import { isCalm } from "~/world/scroll";
import { formMarks } from "~/world/stage";
import { isSpent, standing } from "~/world/structures";
import {
  BREAK_MAX_CHARGE,
  CHAIN_WINDOW_GENS,
  CHAIN_WINDOW_WAVE_GENS,
  chainMultiplier,
  NOVA_FUEL_COST,
} from "~/world/tuning";
import { ABILITIES, type AbilityState } from "./abilities";
import {
  isMemo,
  type LineId,
  lineFor,
  shown,
  type Told,
  wreckSays,
} from "./lines";

export interface CockpitHud {
  readonly archetype: Archetype;
  readonly color: string;
  readonly level: number;
  /** Level of the gun. Null where no cores fall. */
  readonly gun: number | null;
  /** Name of the path that the hull took, or "". */
  readonly path: string;
  /** Growths held past the last rank. */
  readonly mk: number;
  /** Null outside a run. */
  readonly lives: number | null;
  /** Percent of each reserve. A ship with no shield reads null. */
  readonly hull: number;
  readonly shield: number | null;
  readonly fuel: number;
  readonly mines: number;
  /** In the order of `ABILITIES`. */
  readonly abilities: readonly AbilityState[];
  readonly special: SpecialHud | null;
}

/** The R / Y blast: Break on a stage, Nova in the arena once it has grown. */
export interface SpecialHud {
  readonly name: "Break" | "Nova";
  readonly charge: number;
}

export interface RunHud {
  readonly score: number;
  readonly best: number;
  readonly chain: number;
  readonly mult: number;
  /** Percent of the chain window left. */
  readonly chainLeft: number;
}

export interface ObjectiveHud {
  readonly title: string;
  readonly note: string;
  /** Percent of the stage flown, where there is a length to fly. */
  readonly progress: number | null;
  /** What an autobattle started with, for its sliders. */
  readonly knobs?: BattleStart;
}

export interface BattleStart {
  /** Changes with each new match, also one with the same settings. */
  readonly match: number;
  readonly tempo: number;
  readonly reinforce: number;
}

export interface TeamHud {
  readonly name: string;
  readonly color: string;
  readonly ships: number;
  /** No ships, and no way to get more. */
  readonly out: boolean;
  readonly score: number;
}

export interface BossHudState {
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: number;
  readonly phases: number;
  /** Name of the body it wears, if its forms are named. */
  readonly form?: string;
  /** Shares of the bar at which it changes body. */
  readonly marks: readonly number[];
  /** Changing now, and past harm until it is done. */
  readonly moulting: boolean;
  /** What it says now. */
  readonly says: string;
}

// A sliver of hull must not read as none, so round up.
export const percent = (value: number, max: number): number =>
  max > 0 ? Math.min(100, Math.max(0, Math.ceil((value / max) * 100))) : 0;

const readSpecial = (world: World, fuel: number): SpecialHud | null => {
  const run = world.run;
  if (!run) return null;
  if (world.config.format === "scroll") {
    return {
      name: "Break",
      charge: percent(run.breakCharge ?? 0, BREAK_MAX_CHARGE),
    };
  }
  return run.augments.nova
    ? { name: "Nova", charge: percent(fuel, NOVA_FUEL_COST) }
    : null;
};

export const readCockpit = (world: World): CockpitHud | null => {
  const s = world.ships.items.find((x) => x.id === world.controlledShipId);
  if (!s || world.run?.over) return null;
  const path = world.run?.path;
  return {
    archetype: s.archetype,
    color: rgbCss(s.color),
    level: s.level,
    gun: world.run?.weapon ?? null,
    path: path ? PATHS[path].label : "",
    mk: augmentTier(world.run?.augments ?? {}),
    lives: world.run?.lives ?? null,
    hull: percent(s.hp, s.maxHp),
    shield: s.maxShield > 0 ? percent(s.shield, s.maxShield) : null,
    fuel: percent(s.fuel, s.maxFuel),
    mines: s.mines,
    abilities: ABILITIES.map((a) => a.state(s)),
    special: readSpecial(world, s.fuel),
  };
};

const chainWindow = (run: RunState): number =>
  run.waves ? CHAIN_WINDOW_WAVE_GENS : CHAIN_WINDOW_GENS;

export const readRunHud = (world: World, best: number): RunHud | null => {
  const run = world.run;
  if (!run || run.over || isZero(world)) return null;
  const chain = run.chain ?? 0;
  return {
    score: world.score[world.config.run?.playerTeam ?? ""] ?? 0,
    best,
    chain,
    mult: chainMultiplier(chain),
    chainLeft: chain > 0 ? percent(run.chainTimer ?? 0, chainWindow(run)) : 0,
  };
};

const waveObjective = (run: RunState): ObjectiveHud | null => {
  const w = run.waves;
  if (!w) return null;
  const left = w.waveRemaining + w.pending;
  return {
    title: `Wave ${w.wave}`,
    note: left > 0 ? `${left} left` : "Something comes",
    progress: null,
  };
};

/** What to do about the base on screen, if there is one. */
const fortNote = (world: World): string => {
  const core = world.ships.items.find((s) => s.guards && s.y > world.scrollY);
  const name = world.stageDrops.find((d) => core && d.ids.includes(core.id));
  if (!core || !name?.fort) return "";
  return isWarded(core)
    ? `${name.fort}: break the guns`
    : `${name.fort}: the core lies open`;
};

const riteNote = (world: World): string => {
  const { items } = world.ships;
  if (items.some((s) => s.calls))
    return "Cantor: kill it before the last light";
  const it = items.find((s) => s.called && !isHunter(s));
  return it ? `${it.called}: it came through` : "";
};

const STRUCTURE_NOTES = {
  star: "Dead star: it bends every shot",
  gate: "Elder gate: fly through it",
  pulsar: "Pulsar: keep out of its beams",
} as const;

/** The light comes fast, so its note is there before the door opens. The dark
 * lane matters on the breath out. */
const doorNote = (world: World): string => {
  const { t } = doorOf(world) ?? { t: doorNears(world) ? 0 : null };
  if (t === null) return "";
  return t < BREATH_GENS / 2
    ? "The Door: keep out of its light"
    : "The Door: stand in the dark lane";
};

/** At the Blink the note stays between two looks. The boss needs no lesson. */
const gazeNote = ({ looks, landed, config, boss }: World): string => {
  const { landing } = config.run?.stage ?? {};
  const stares = landing?.looks && (landed ?? landing.gens) < landing.gens;
  return (looks && !boss) || stares
    ? "The eye looks: get out of its light"
    : "";
};

const structureNote = (world: World): string => {
  const door = doorNote(world);
  if (door) return door;
  const near = standing(world).find((s) => !isSpent(world, s));
  if (near) return STRUCTURE_NOTES[near.kind];
  if (bonesOn(world).length > 0) return "Bones: they stop every shot";
  return breathIsNew(world) ? "The water breathes: the ice turns first" : "";
};

/** The halfway fight ends with the last of its own ships. */
const fightNote = ({ flip, ships }: World): string => {
  if (flip?.phase !== "fight") return "";
  const left = ships.items.filter((s) => flip.ids.includes(s.id)).length;
  return left > 0 ? `${flip.banner.toLowerCase()}: ${left} left` : "";
};

/** What somebody says now, as text. */
const lineNote = (world: World, told?: Told): string => {
  const line = lineFor(world, told) ?? (told && wreckSays(world, told));
  return line ? shown(line) : "";
};

/** Pilot monologue shown centered during an enemy-free calm cruise. In chapter 0
 * each line is. */
export const readCruise = (world: World, told?: Told): LineId | "" => {
  if (!isCalm(world) || world.run?.over) return "";
  const team = world.config.run?.playerTeam;
  if (world.ships.items.some((s) => s.colorName !== team)) return "";
  const line = lineFor(world, told);
  return line && (isMemo(line) || isZero(world)) ? line : "";
};

const stageObjective = (world: World, told?: Told): ObjectiveHud | null => {
  const stage = world.config.run?.stage;
  if (!stage || isZero(world)) return null;
  const flown = Math.max(0, -world.scrollY);
  return {
    title: stage.name,
    note:
      fightNote(world) ||
      gazeNote(world) ||
      (readCruise(world, told) ? "" : lineNote(world, told)) ||
      riteNote(world) ||
      fortNote(world) ||
      structureNote(world),
    progress: stage.length ? percent(flown, stage.length) : null,
  };
};

// The config object is new for each match and stays for its whole length.
const matches = new WeakMap<World["config"], number>();
let lastMatch = 0;

const battleStart = ({ config }: World): BattleStart => {
  const match = matches.get(config) ?? ++lastMatch;
  matches.set(config, match);
  return { match, tempo: config.tempo, reinforce: config.reinforceRate };
};

const battleNote = (world: World): string => {
  const { format, reinforceGens, tempo } = world.config;
  if (format === "endless") return "Endless";
  const left = Math.ceil((reinforceGens - world.age) / tempo);
  return left > 0 ? `Reinforcements stop in ${left} s` : "No reinforcements";
};

const battleObjective = (world: World): ObjectiveHud | null =>
  matchWinner(world)
    ? null
    : {
        title: "",
        note: battleNote(world),
        progress: null,
        knobs: battleStart(world),
      };

export const readObjective = (
  world: World,
  told?: Told,
): ObjectiveHud | null => {
  const run = world.run;
  if (!run) return battleObjective(world);
  if (run.over && !lineFor(world)) return null;
  return waveObjective(run) ?? stageObjective(world, told);
};

/** The sides of an autobattle. A run has one pilot, so it has no table. */
export const readTeams = (world: World): readonly TeamHud[] | null =>
  world.run
    ? null
    : TEAMS.slice(0, world.config.teams).map(({ name, rgb }) => {
        const ships = world.ships.items.filter((s) => s.colorName === name);
        const refills =
          world.age < world.config.reinforceGens && world.baseHp[name] > 0;
        return {
          name,
          color: rgbCss(rgb),
          ships: ships.length,
          out: ships.length === 0 && !refills,
          score: world.score[name] ?? 0,
        };
      });

/** The sim names a winner only when reinforcements stop. A fleet that is alone
 * before that has already won, so the match need not go on. */
export const matchWinner = (world: World): string | null => {
  const teams = readTeams(world);
  if (world.winner || !teams || world.config.format !== "standard")
    return world.winner;
  const left = teams.filter((t) => !t.out);
  return left.length > 1 ? null : (left[0]?.name ?? "draw");
};

export const readBossHud = (world: World, told?: Told): BossHudState | null => {
  const boss = world.boss;
  const spec = bossSpec(world);
  if (!boss || !spec || world.run?.over) return null;
  const ship = world.ships.items.find((s) => s.id === boss.shipId);
  if (!ship) return null;
  const form = ship.form ?? 0;
  const moulting = ship.moult !== undefined;
  return {
    name: form > 0 ? (spec.trueName ?? boss.name) : boss.name,
    hp: ship.hp + ship.shield,
    maxHp: boss.maxHp,
    phase: boss.phase,
    phases: spec.phases.length,
    // The first form's name says who it is, so the first change shows it.
    form: form > 0 ? spec.forms?.[form] : undefined,
    marks: formMarks(spec),
    moulting,
    says: lineNote(world, told),
  };
};
