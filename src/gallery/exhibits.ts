// Every asset of the game as a small posed world. The gallery hands these to the
// game's own overlay and renderer, so an exhibit cannot differ from play.

import type { HullTier } from "~/hull/catalog";
import { GREAT_HORRORS, HORROR_IDS, LESSER_LORDS } from "~/hull/horrors";
import { type Passage, passageWorld } from "~/render/passage";
import { STAGE_ZERO } from "~/story/zero";
import { CREATURES as CODEX } from "~/ui/creatures";
import {
  ARCHETYPES,
  BOLT_SPIT,
  BURST_ARC,
  BURST_COUNTER,
  BURST_DETONATION,
  BURST_EMP,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_ROCK,
  BURST_SHIELD,
  BURST_SIGN,
  type Burst,
  BYAKHEE,
  CENTER_PAD,
  DARK_YOUNG,
  DEFAULT_GRID_H,
  HEAL_PADS,
  initArcadeWorld,
  initWorld,
  type LightCycle,
  MAX_WEAPON,
  NO_KEYS,
  PATHS,
  type PickupKind,
  PORTALS,
  pathsOf,
  SHOGGOTH,
  STAGES,
  type StageBossSpec,
  type StageScript,
  type StageStructure,
  setOrbitPhase,
  TEAM_BASES,
  update,
  type World,
} from "~/world";
import { beltStep, drift } from "~/world/belts";
import { RITE_ENTRY_GENS, RITE_GENS, RITE_LIGHTS } from "~/world/calls";
import { fallen, lapOf, SWIM } from "~/world/dagon";
import { dockSpot } from "~/world/dock";
import { syncField } from "~/world/field";
import { GAZE } from "~/world/gaze";
import { growGear } from "~/world/gear";
import { spawnShip } from "~/world/init";
import { thrownBy, windUp } from "~/world/migo";
import { songOf } from "~/world/piper";
import { SCROLL_FIELD_W, SCROLL_RATE } from "~/world/scroll";
import { formMarks, stageStep } from "~/world/stage";
import { PULSAR_SPIN, STRUCTURE_REACH } from "~/world/structures";
import { tick } from "~/world/tick";
import {
  BASE_MAX_HP,
  BREAK_RADIUS,
  burstLife,
  CENTER_PAD_PHASE_GENS,
  CENTER_PAD_PHASES,
  DEFAULT_CONFIG,
  MOULT_GENS,
  SHIELD_FLASH,
} from "~/world/tuning";
import type { DockId } from "~/world/types";
import { spare, weave } from "./autopilot";

export interface Pose {
  /** The exhibit's own slider, 0..1. */
  readonly dial: number;
  readonly now: number;
  /** The last hit still burns. */
  readonly hit: boolean;
}

export interface Exhibit {
  readonly id: string;
  readonly group: string;
  readonly name: string;
  /** Cells across the shorter side of the view. 0 fills it with the backdrop. */
  readonly span: number;
  /** What the slider does; absent, there is nothing to vary. */
  readonly dial?: { readonly label: string; readonly steps: number };
  /** A ship or creature, whose shield can flare. */
  readonly hittable?: true;
  /** The world to draw, and the cell in the middle of the view. */
  pose(p: Pose): { world: World; x: number; y: number; passage?: Passage };
}

const TEAM = TEAM_BASES[0];
const ARCADE_RUN = {
  playerRole: "pilot",
  difficulty: "normal",
  playerTeam: TEAM.name,
  playerArchetype: "fighter",
  victory: { kind: "none" },
  defeat: { kind: "lives", count: 3 },
  enemyTeams: [TEAM_BASES[1].name],
} as const;

const none = { items: [], nextId: 1 };
const clear = (w: World): World => ({
  ...w,
  ships: none,
  asteroids: none,
  pickups: none,
});

// A scroll run without a stage: open space and no arena furniture.
export const VOID = clear(
  initArcadeWorld(1, { ...DEFAULT_CONFIG, format: "scroll", run: ARCADE_RUN }),
);
const RING = clear(initWorld(1));

const at0 = (world: World) => ({ world, x: 0, y: 0 });
const only = <T>(item: T) => ({ items: [item], nextId: 2 });
const title = (s: string) => s[0].toUpperCase() + s.slice(1);
/** Which of `steps` stops a dial is on. */
const stop = (dial: number, steps: number) => Math.round(dial * (steps - 1));

const oneShip = (team: string, p: Pose, extra: Partial<LightCycle>): World => {
  const w = spawnShip(VOID, 0, 0, team, { angle: Math.PI, ...extra });
  const [ship] = w.ships.items;
  return {
    ...w,
    // Nobody flies a horror, so it does not wear the pilot's marker.
    controlledShipId: extra.skin ? null : w.controlledShipId,
    ships: only({
      ...ship,
      hp: ship.maxHp,
      shield: ship.maxShield,
      hitFlash: p.hit ? SHIELD_FLASH : 0,
    }),
  };
};

const SHIPS: readonly Exhibit[] = ARCHETYPES.map((archetype) => ({
  id: archetype,
  group: "Ships",
  name: title(archetype),
  span: 26,
  hittable: true,
  dial: { label: "Rank", steps: 5 },
  pose: (p) =>
    at0(oneShip(TEAM.name, p, { archetype, level: 1 + stop(p.dial, 5) })),
}));

/** A hull with no path yet, then the two paths it can take. */
const ARMS = ARCHETYPES.flatMap((archetype) =>
  [undefined, ...pathsOf(archetype)].map((path) => ({
    arm: path ?? archetype,
    archetype,
    path,
    name: path ? PATHS[path].label : title(archetype),
  })),
);

/** The rank that a campaign has reached at each level of the gun. */
const RANK_AT = [2, 3, 4, 4, 5];
const POWER_UPS = [
  "boostTime",
  "overchargeTime",
  "invulnTime",
  "forceFieldTime",
] as const;

const GROWN: readonly Exhibit[] = ARMS.map(
  ({ arm, archetype, path, name }) => ({
    id: `pilot-${arm}`,
    group: "Pilot",
    name,
    span: 34,
    hittable: true,
    dial: { label: "Gun 1 to 5, then a power-up", steps: 9 },
    pose: (p) => {
      const step = stop(p.dial, 9);
      const weapon = Math.min(MAX_WEAPON, step + 1);
      const power = POWER_UPS[step - MAX_WEAPON];
      const world = oneShip(TEAM.name, p, {
        archetype,
        level: RANK_AT[weapon - 1],
        ...(power && { [power]: 200 }),
      });
      const [ship] = world.ships.items;
      const gear = growGear(ship, { weapon, path }, 1);
      return at0({ ...world, ships: only({ ...ship, gear }) });
    },
  }),
);

const VOLLEY_GENS = 90; // one loop of a gun that fires at nothing

const flyGun = (arm: (typeof ARMS)[number], weapon: number): World[] => {
  const { archetype, path } = arm;
  const run = { ...ARCADE_RUN, playerArchetype: archetype };
  let w = clear(initArcadeWorld(1, { ...VOID.config, run }));
  w = spawnShip(w, 240, w.scrollY + 230, TEAM.name, {
    archetype,
    angle: Math.PI,
    level: RANK_AT[weapon - 1],
  });
  w = {
    ...w,
    controlledShipId: w.ships.items[0].id,
    controlKeys: { ...NO_KEYS, space: true },
    run: w.run && { ...w.run, weapon, path },
  };
  const flown = Array.from({ length: VOLLEY_GENS * 2 }, (_, i) => {
    w = { ...tick(w, 1, i * 16), asteroids: none, pickups: none };
    return w;
  });
  syncField(VOID);
  return flown.slice(VOLLEY_GENS);
};

const GUNS: readonly Exhibit[] = ARMS.map((arm) => {
  const flown: World[][] = [];
  return {
    id: `gun-${arm.arm}`,
    group: "Pilot's guns",
    name: arm.name,
    span: 220,
    dial: { label: "Level", steps: MAX_WEAPON },
    pose: (p) => {
      const level = 1 + stop(p.dial, MAX_WEAPON);
      flown[level] ??= flyGun(arm, level);
      const i = Math.floor(Math.max(0, p.now) / 16) % VOLLEY_GENS;
      const world = flown[level][i];
      // The flashes are timed by the clock of the flight.
      const late = p.now - (VOLLEY_GENS + i) * 16;
      const bursts = world.bursts.items.map((b) => ({
        ...b,
        start: b.start + late,
      }));
      return {
        world: { ...world, bursts: { ...world.bursts, items: bursts } },
        x: 240,
        y: world.scrollY + 150,
      };
    },
  };
});

const CREATURES: readonly Exhibit[] = HORROR_IDS.map((skin) => {
  const lesser = LESSER_LORDS.includes(skin);
  const great = lesser || GREAT_HORRORS.includes(skin);
  const forms = lesser ? 2 : 3;
  return {
    id: skin,
    group: great ? "Great horrors" : "Creatures",
    // The codex gives the four bosses only their callsigns.
    name: great && !lesser ? title(skin) : CODEX[skin].name,
    span: great ? 210 : 30,
    hittable: true,
    ...(great ? { dial: { label: "Form", steps: forms } } : {}),
    pose: (p) =>
      at0(
        oneShip(skin === "nightgaunt" ? TEAM.name : TEAM_BASES[1].name, p, {
          skin,
          angle: 0,
          // It flies the other way, on the side of the pilot.
          ...(skin === "nightgaunt"
            ? {
                angle: Math.PI,
                stagePath: { kind: "hunt", age: 0, anchorX: 0 },
              }
            : {}),
          ...(great
            ? { bodyRadius: 24, form: stop(p.dial, forms) as HullTier }
            : {}),
        }),
      ),
  };
});

/** Arena furniture stands on the ring, so the view goes to it. */
const structure = (
  name: string,
  span: number,
  spot: () => { readonly x: number; readonly y: number },
  world: (p: Pose) => World = () => RING,
  dial?: Exhibit["dial"],
): Exhibit => ({
  id: name.toLowerCase().replaceAll(" ", "-"),
  group: "Structures",
  name,
  span,
  ...(dial ? { dial } : {}),
  pose: (p) => {
    // The ring turns with age, so read a spot only after it is set.
    const w = world(p);
    setOrbitPhase(w.age);
    const { x, y } = spot();
    return { world: w, x, y };
  },
});

/** A worn ship in a dock, which closes on it. */
const docked = (name: string, at: DockId, age = RING.age): Exhibit =>
  structure(
    name,
    62,
    () => dockSpot(at, { colorName: TEAM.name }) ?? CENTER_PAD,
    (p) => {
      setOrbitPhase(age);
      const spot = dockSpot(at, { colorName: TEAM.name }) ?? CENTER_PAD;
      // The star is solid, so a ship lies beside it.
      const y = spot.y + (at === "center" ? CENTER_PAD.r * 0.72 : 0);
      const w = spawnShip({ ...RING, age }, spot.x, y, TEAM.name, {
        angle: Math.PI,
        level: 3,
      });
      const [ship] = w.ships.items;
      const worn = { hp: ship.maxHp / 2, fuel: ship.maxFuel / 2, shield: 0 };
      const dock = p.dial > 0 ? { at, hold: p.dial } : undefined;
      return {
        ...w,
        controlledShipId: ship.id,
        ships: only({ ...ship, ...worn, dock }),
      };
    },
    { label: "Hold", steps: 11 },
  );

const STRUCTURES: readonly Exhibit[] = [
  docked("Docked at base", "home"),
  docked("Docked at star", "center"),
  docked("Docked at heal pad", "heal0"),
  structure(
    "Team base",
    62,
    () => TEAM_BASES[0],
    (p) => ({
      ...RING,
      baseHp: { ...RING.baseHp, [TEAM.name]: BASE_MAX_HP * (1 - p.dial) },
    }),
    { label: "Damage", steps: 21 },
  ),
  structure(
    "Center pad",
    56,
    () => CENTER_PAD,
    (p) => ({
      ...RING,
      age: Math.floor(
        p.dial * (CENTER_PAD_PHASES.length * CENTER_PAD_PHASE_GENS - 1),
      ),
    }),
    { label: "Clock", steps: 61 },
  ),
  structure("Heal pad", 48, () => HEAL_PADS[0]),
  structure("Portal", 56, () => PORTALS[0]),
];

/** Every authored enemy base, warded with its guns, then open and wearing down. */
const FORTS: readonly Exhibit[] = STAGES.flatMap((s) => s.entries)
  .filter((e) => e.fort)
  .map((e) => ({
    id: `base-${e.at}-${e.fort?.guns.length}-${e.fort?.radius}`,
    group: "Enemy bases",
    name: e.fort?.name ?? "",
    span: 170,
    dial: { label: "Damage", steps: 21 },
    pose: (p) => {
      const stage = { name: "", entries: [{ ...e, at: 0 }] };
      const w = stageStep(
        { ...VOID, config: { ...VOID.config, run: { ...ARCADE_RUN, stage } } },
        1,
        0,
      );
      const core = w.ships.items[w.ships.items.length - 1];
      const open = p.dial > 0;
      const ships = open
        ? only({ ...core, guards: [], hp: core.maxHp * (1.02 - p.dial) })
        : w.ships;
      // Nobody flies here, or the first gun would wear the pilot's reticle.
      const world = { ...w, bursts: none, ships, controlledShipId: null };
      return { world, x: core.x, y: core.y };
    },
  }));

const HALF_TURN = Math.PI / PULSAR_SPIN;
const CELLS_PER_MS = (SCROLL_RATE * 60) / 1000;

const cosmic = (
  id: string,
  name: string,
  kind: StageStructure["kind"],
  dial?: Exhibit["dial"],
): Exhibit => ({
  id,
  group: "Cosmic structures",
  name,
  span: STRUCTURE_REACH[kind] * 2,
  ...(dial ? { dial } : {}),
  pose: (p) => {
    // Its middle is on row 0. The scroll turns a pulsar, so that one moves on
    // through half a turn and the view goes with it.
    const y = kind === "pulsar" ? (p.now * CELLS_PER_MS) % HALF_TURN : 0;
    const at = -STRUCTURE_REACH[kind] - y;
    const stage = { name: "", entries: [], structures: [{ at, x: 0, kind }] };
    const config = { ...VOID.config, run: { ...ARCADE_RUN, stage } };
    const { run } = initArcadeWorld(1, config);
    const spent = p.dial > 0.5 && run ? { ...run, gate: at } : run;
    return { world: { ...VOID, config, run: spent }, x: 0, y };
  },
});

const RIB: Exhibit = {
  id: "rib",
  group: "Cosmic structures",
  name: "Rib",
  span: 130,
  pose: () => {
    const bones = [
      { at: -65, x: 0, r: 90, root: Math.PI * 1.22, tip: Math.PI * 1.75 },
    ];
    const stage = { name: "", entries: [], bones };
    const config = { ...VOID.config, run: { ...ARCADE_RUN, stage } };
    return { world: { ...VOID, config }, x: 0, y: 0 };
  },
};

/** Wide, at its narrowest, and as it burns. */
const LOOK: Exhibit = {
  id: "look",
  group: "Cosmic structures",
  name: "Look of the eye",
  span: 160,
  dial: { label: "Wide, narrow, burning", steps: 3 },
  pose: (p) => {
    const t = [12, 59, 60][stop(p.dial, 3)];
    return { world: { ...VOID, looks: [{ x: 0, t, warn: 60 }] }, x: 0, y: 0 };
  },
};

const COSMIC: readonly Exhibit[] = [
  RIB,
  LOOK,
  cosmic("dead-star", "Dead star", "star"),
  cosmic("pulsar", "Pulsar", "pulsar"),
  cosmic("elder-gate", "Elder gate", "gate", { label: "Used", steps: 2 }),
];

const CALLED = [SHOGGOTH, DARK_YOUNG, BYAKHEE];

const SUMMONS: readonly Exhibit[] = [
  {
    id: "rite",
    group: "Summons",
    name: "Rite",
    span: 116,
    dial: { label: "Lights", steps: RITE_LIGHTS + 1 },
    pose: (p) => {
      const age = RITE_ENTRY_GENS + p.dial * (RITE_GENS - RITE_ENTRY_GENS);
      return at0(
        oneShip(TEAM_BASES[1].name, p, {
          skin: "cantor",
          angle: 0,
          level: 3,
          calls: SHOGGOTH,
          stagePath: { kind: "hover", age, anchorX: 0 },
        }),
      );
    },
  },
  {
    id: "called",
    group: "Summons",
    name: "What comes",
    span: 116,
    dial: { label: "Creature", steps: CALLED.length },
    pose: (p) => {
      const it = CALLED[stop(p.dial, CALLED.length)];
      return at0(
        oneShip(TEAM_BASES[1].name, p, {
          skin: it.skin,
          angle: 0,
          level: 3,
          bodyRadius: it.radius,
        }),
      );
    },
  },
];

const PICKUP_NAMES = [
  "Heal",
  "Shield",
  "Speed",
  "Overcharge",
  "Seeker",
  "Rank up",
  "Cloak",
  "Force field",
  "Fuel",
  "Two escorts",
  "Satellites",
  "XP orb",
  "Sigil",
  "Core",
];
const PICKUPS: readonly Exhibit[] = PICKUP_NAMES.map((name, kind) => ({
  id: `pickup-${kind}`,
  group: "Pickups",
  name,
  span: 22,
  pose: () =>
    at0({
      ...VOID,
      pickups: only({
        id: 1,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        kind: kind as PickupKind,
        bob: 0,
      }),
    }),
}));

const BOLT_NAMES = [
  "Vulcan",
  "Plasma",
  "Proton",
  "Spit",
  "Barb",
  "Scale",
  "Larva",
  "Spore",
  "Hook",
  "Splinter",
  "Tooth",
  "Eye",
];
const SHOTS: readonly Exhibit[] = BOLT_NAMES.map((name, kind) => ({
  id: `bolt-${kind}`,
  group: "Shots",
  name,
  span: 24,
  pose: () =>
    at0({
      ...VOID,
      bullets: only({
        id: 1,
        x: 0,
        y: 0,
        vx: 0,
        vy: -1,
        // The living shots are the enemy's: on the pilot's team they would
        // draw as plain bolts.
        team: TEAM_BASES[kind < BOLT_SPIT ? 0 : 1].name,
        rgb: TEAM.rgb,
        angle: Math.PI,
        damage: 1,
        life: 100,
        owner: 0,
        bounces: 0,
        kind,
      }),
    }),
}));

const HAZARDS: readonly Exhibit[] = [
  {
    id: "mine",
    group: "Hazards",
    name: "Mine",
    span: 24,
    dial: { label: "Armed", steps: 2 },
    pose: (p) =>
      at0({
        ...VOID,
        mines: only({
          id: 1,
          x: 0,
          y: 0,
          team: TEAM.name,
          rgb: TEAM.rgb,
          arm: p.dial > 0.5 ? 0 : 60,
          life: 600,
          spin: 0,
          spinRate: 0,
        }),
      }),
  },
  {
    id: "missile",
    group: "Hazards",
    name: "Missile",
    span: 26,
    pose: () =>
      at0({
        ...VOID,
        missiles: only({
          id: 1,
          x: 0,
          y: 0,
          vx: 0,
          vy: -1,
          team: TEAM.name,
          rgb: TEAM.rgb,
          angle: Math.PI,
          targetId: 0,
          damage: 1,
          life: 90,
          owner: 0,
        }),
      }),
  },
  {
    id: "asteroid",
    group: "Hazards",
    name: "Asteroid",
    span: 40,
    dial: { label: "Variant", steps: 4 },
    pose: (p) =>
      at0({
        ...VOID,
        asteroids: only({
          id: 1 + stop(p.dial, 4),
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          spin: p.now * 0.0004,
          spinRate: 0,
          curl: 0,
          size: 9,
          variant: stop(p.dial, 4),
          portalCooldown: 0,
          hp: 1,
          maxHp: 1,
        }),
      }),
  },
];

/** The belt of each stage as it goes down the window, from where it is all in
 * sight: the breath shuts one, and the eye looks at one. */
const BELTS: readonly Exhibit[] = STAGES.flatMap(
  ({ belts = [], breath, length, looks = [], scenery }) =>
    belts.map((belt): Exhibit => {
      const stage = {
        ...{ name: "", entries: [], belts: [belt] },
        ...{ breath, length, scenery },
      };
      const config = { ...VOID.config, run: { ...ARCADE_RUN, stage } };
      const at = (scrollY: number): World => ({ ...VOID, config, scrollY });
      const next = looks.find((l) => l.at > belt.at);
      return {
        id: `belt-${scenery}`,
        group: "Hazards",
        name: `Belt, ${scenery}`,
        span: DEFAULT_GRID_H,
        dial: { label: "Cells flown", steps: 31 },
        pose: (p) => {
          const deep = 20 + 186 * p.dial;
          const { asteroids } = beltStep(at(1 - belt.at), at(-belt.at));
          const there = at(-belt.at - deep);
          const items = asteroids.items.map((r) => ({
            ...r,
            x: drift(r, there, 0),
            y: r.y - there.scrollY,
          }));
          const t = next ? (belt.at + deep - next.at) / SCROLL_RATE : 0;
          const lit = next && t > 0 && t < next.warn + GAZE.burn;
          return {
            world: {
              ...at(0),
              asteroids: { ...asteroids, items },
              ...(lit ? { looks: [{ x: 170, t, warn: next.warn }] } : {}),
            },
            x: 240,
            y: DEFAULT_GRID_H / 2,
          };
        },
      };
    }),
);

const REST = 350; // ms of empty space between two plays of a blast
const blast = (
  name: string,
  kind: number,
  span: number,
  extra: Partial<Burst> = {},
): Exhibit => ({
  id: `blast-${name.toLowerCase().replaceAll(" ", "-")}`,
  group: "Blasts",
  name,
  span,
  pose: ({ now }) => {
    const life = burstLife({ kind, ...extra }) + REST;
    const play = Math.floor(now / life);
    return at0({
      ...VOID,
      bursts: only({
        id: 1 + play,
        x: 0,
        y: 0,
        start: play * life,
        variant: play % 3,
        kind,
        rgb: TEAM.rgb,
        ...extra,
      }),
    });
  },
});

const BLASTS: readonly Exhibit[] = [
  blast("Explosion", BURST_EXPLOSION, 40),
  blast("Ichor", BURST_EXPLOSION, 50, { gore: 6 }),
  blast("Detonation", BURST_DETONATION, 50),
  blast("Rock", BURST_ROCK, 50, { reach: 22 }),
  blast("Muzzle", BURST_MUZZLE, 20),
  blast("Impact", BURST_IMPACT, 20),
  blast("Counter", BURST_COUNTER, 26),
  // What the pilot's guns throw out; `Impact` is the fourth.
  ...(["scout", "maw", "needle"] as const).map((arm) =>
    blast(`Hit ${arm}`, BURST_IMPACT, 26, {
      look: { arm, level: 3, special: false },
    }),
  ),
  blast("EMP", BURST_EMP, 120),
  blast("Shield", BURST_SHIELD, 60),
  blast("Arc", BURST_ARC, 50, { x: -16, x2: 16, y2: 0 }),
  blast("Elder sign", BURST_SIGN, BREAK_RADIUS * 2.1, { rgb: [1, 0.8, 0.3] }),
];

const PLACES: readonly Exhibit[] = STAGES.map((stage) => ({
  id: `place-${stage.scenery}`,
  group: "Places",
  name: title(stage.scenery ?? "space"),
  span: 0,
  dial: { label: "Depth", steps: 101 },
  pose: (p) => {
    const bare = { ...stage, structures: [] };
    const world: World = {
      ...VOID,
      config: { ...VOID.config, run: { ...ARCADE_RUN, stage: bare } },
      scrollY: -p.dial * (stage.length ?? 0),
    };
    return { world, x: 0, y: world.scrollY };
  },
}));

/** Chapter 0, from its first ice to its door. */
const FIRST: Exhibit = {
  id: "place-first",
  group: "Places",
  name: "First light",
  span: 0,
  dial: { label: "Depth", steps: 101 },
  pose: (p) => {
    const world: World = {
      ...VOID,
      config: { ...VOID.config, run: { ...ARCADE_RUN, stage: STAGE_ZERO } },
      scrollY: -p.dial * (STAGE_ZERO.landing?.at ?? 0),
      landed: p.dial === 1 ? 1000 : undefined,
    };
    const [x, y] = [SCROLL_FIELD_W / 2, world.scrollY + DEFAULT_GRID_H / 2];
    return { world, x, y };
  },
};

const HEADINGS = 8;

/** The pilot's hull over the city of stage 2, turned once round. A floor that
 * leans must hold for each heading, not only for the way up the stage. */
const HEADING: Exhibit = {
  id: "heading",
  group: "Places",
  name: "Heading",
  span: 44,
  dial: { label: "Turn", steps: HEADINGS },
  pose: (p) => {
    const turn = (stop(p.dial, HEADINGS) / HEADINGS) * 2 * Math.PI;
    const at = { archetype: "fighter" as const, level: 4 };
    const w = oneShip(TEAM.name, p, { ...at, angle: Math.PI - turn });
    const stage = {
      ...STAGES[1],
      cruise: undefined,
      structures: [],
      bones: [],
    };
    const [ship] = w.ships.items;
    const gear = growGear(ship, { weapon: 3, path: "maw" }, 1);
    const scrollY = -1700;
    const [x, y] = [240, scrollY + 200];
    const world: World = {
      ...w,
      config: { ...VOID.config, run: { ...ARCADE_RUN, stage } },
      scrollY,
      ships: only({ ...ship, x, y, vx: 0, vy: 0, gear }),
    };
    return { world, x, y };
  },
};

const FIGHT_GENS = 420; // the boss is down at its hold, past any change of body

/** A stage's boss fight as it is played: the pilot low in the window, the boss
 * at its hold in one of its three bodies. The sim flies it there. */
const flyFight = (
  scenery: StageScript["scenery"],
  boss: StageBossSpec,
  form: number,
): World => {
  const stage = { name: "", scenery, length: 1, entries: [], boss };
  const config = { ...VOID.config, run: { ...ARCADE_RUN, stage } };
  let w: World = initArcadeWorld(1, config);
  const share = form ? formMarks(boss)[form - 1] - 0.01 : 1;
  for (let i = 0; i < FIGHT_GENS; i++) {
    const items = w.ships.items.map((s): LightCycle => {
      if (s.id === w.controlledShipId)
        return { ...s, x: 240, y: w.scrollY + 235, hp: s.maxHp };
      const hp = Math.min(s.hp, s.maxHp * share);
      return s.id === w.boss?.shipId && share < 1 ? { ...s, hp, shield: 0 } : s;
    });
    w = tick({ ...w, ships: { ...w.ships, items } }, 1, i * 16);
  }
  syncField(VOID);
  return { ...w, bursts: none };
};

const FIGHTS: readonly Exhibit[] = STAGES.flatMap((stage, i) => {
  const { boss, scenery } = stage;
  if (!boss) return [];
  const flown: World[] = [];
  return {
    id: `fight-${i + 1}`,
    group: "Boss fights",
    name: boss.trueName ?? boss.name,
    span: DEFAULT_GRID_H,
    dial: { label: "Form", steps: 3 },
    pose: (p) => {
      const form = stop(p.dial, 3);
      flown[form] ??= flyFight(scenery, boss, form);
      const world = flown[form];
      return { world, x: 240, y: world.scrollY + DEFAULT_GRID_H / 2 };
    },
  };
});

const HALFWAY_FROM = 18; // gens into the brake
const HALFWAY_GENS = 61;

/** The halfway fight of the first stage, from the middle of its brake. */
const flyHalfway = (): readonly World[] => {
  const [{ scenery, flips = [] }] = STAGES;
  const [beat] = flips.map((f) => ({ ...f, at: 0 }));
  const stage = { name: "", scenery, length: 1, entries: [], flips: [beat] };
  const config = { ...VOID.config, run: { ...ARCADE_RUN, stage } };
  let w: World = initArcadeWorld(1, config);
  const kept: World[] = [];
  for (let i = 0; i < HALFWAY_FROM + HALFWAY_GENS; i++) {
    w = tick(w, 1, i * 16);
    if (i >= HALFWAY_FROM) kept.push(w);
  }
  syncField(VOID);
  return kept;
};

let halfway: readonly World[] = [];
const HALFWAY: Exhibit = {
  id: "fight-halfway",
  group: "Boss fights",
  name: "The halfway fight",
  span: DEFAULT_GRID_H,
  dial: { label: "Time", steps: HALFWAY_GENS },
  pose: (p) => {
    if (halfway.length === 0) halfway = flyHalfway();
    const world = halfway[stop(p.dial, HALFWAY_GENS)];
    return { world, x: 240, y: world.scrollY + DEFAULT_GRID_H / 2 };
  },
};

const isThrown = ({ boss }: World): boolean =>
  boss?.falls?.length === 3 && fallen(boss.falls[0]) > 0.7;
const isTorn = ({ boss }: World): boolean =>
  (boss?.body.moult ?? 0) > MOULT_GENS / 2;
const isAcross = (w: World): boolean => (lapOf(w)?.gens ?? 0) > SWIM.lap * 0.42;

type Moment = (w: World) => boolean;

/** The fight with the mini-boss of a stage, at each of these moments. The first
 * is in its first form, and the others come after it has lost its first half. */
const flyMini = (
  { flips = [], ...stage }: StageScript,
  moments: readonly Moment[],
): readonly World[] => {
  const entries = stage.entries.flatMap((e) =>
    e.mini ? [{ ...e, at: 0 }] : [],
  );
  // One of the corridor needs no halfway fight to bring it.
  const beats = (entries.length > 0 ? [] : flips).map((f) => ({
    ...f,
    at: 0,
    spawns: [],
  }));
  const alone = {
    ...stage,
    cruise: undefined,
    entries,
    bones: [],
    flips: beats,
  };
  const config = { ...VOID.config, run: { ...ARCADE_RUN, stage: alone } };
  let w: World = initArcadeWorld(1, config);
  const kept = moments.map((here, form) => {
    while (!here(w)) w = weave(spare(w, form ? 0.4 : 1));
    return { ...w, bursts: none };
  });
  syncField(VOID);
  return kept;
};

const miniFight = (
  id: string,
  name: string,
  stage: StageScript,
  moments: readonly Moment[],
): Exhibit => {
  let flown: readonly World[] = [];
  return {
    id,
    group: "Boss fights",
    name,
    span: DEFAULT_GRID_H,
    dial: { label: "Moment", steps: moments.length },
    pose: (p) => {
      if (flown.length === 0) flown = flyMini(stage, moments);
      const world = flown[stop(p.dial, moments.length)];
      return { world, x: 240, y: world.scrollY + DEFAULT_GRID_H / 2 };
    },
  };
};

/** His ice in the air, the change of his body, and the row that he swims, while
 * he goes out at one edge and in at the other. */
const DAGON = miniFight("fight-dagon", "Father Dagon", STAGES[1], [
  isThrown,
  isTorn,
  isAcross,
]);

/** How far the first of a wave of the Hound is on its way, 0..1. */
const strode = ({ boss }: World): number => {
  const age = boss?.body.stagePath?.age ?? 0;
  const run = boss?.runs?.find((r) => r.out > r.smoke);
  return run ? (age - run.out) / (run.home - run.out) : 0;
};
const isLoose: Moment = (w) => strode(w) > 0.3;
const isPack: Moment = (w) => w.boss?.body.form === 1 && strode(w) > 0.6;

/** One of it out of its corner, the change, and then three of it: the first and
 * the second are out, and the smoke of the last is still on its way. */
const HOUND = miniFight("fight-hound", "Hound of Tindalos", STAGES[2], [
  isLoose,
  isTorn,
  isPack,
]);

const isPlayed =
  (form: number): Moment =>
  (w) => {
    const song = songOf(w);
    return song?.form === form && song.next > 3 && song.come > 0.7;
  };

/** A ring that is about to sound, the change, and the broken flute. */
const PIPER = miniFight("fight-piper", "Piper of Azathoth", STAGES[3], [
  isPlayed(0),
  isTorn,
  isPlayed(1),
]);

/** With a piece up on the wreck, the change, and with its shield as it throws. */
const isPicked =
  (form: number, thrown: number): Moment =>
  ({ boss }) => {
    const { stagePath, moult, form: now = 0 } = boss?.body ?? {};
    const age = stagePath?.age ?? 0;
    return (
      (stagePath?.kind === "pick" || stagePath?.kind === "carry") &&
      moult === undefined &&
      now === form &&
      thrownBy(form, age) === thrown &&
      windUp(form, age) > 0.8
    );
  };
const MI_GO = miniFight("fight-mi-go", "Mi-Go", STAGES[0], [
  isPicked(0, 1),
  isTorn,
  isPicked(1, 1),
]);

/** The way down from each stage, with no more in it than the pilot has. */
const PASSAGES: readonly Exhibit[] = STAGES.slice(0, -1).map((stage, i) => ({
  id: `passage-${i + 1}`,
  group: "Passages",
  name: `From stage ${i + 1} to ${i + 2}`,
  span: DEFAULT_GRID_H,
  dial: { label: "Time", steps: 101 },
  pose: (p) => {
    const config = { ...VOID.config, run: { ...ARCADE_RUN, stage } };
    const start = initArcadeWorld(1, config);
    const scrollY = -(stage.length ?? 0);
    const flown = start.ships.items.map(
      (s): LightCycle => ({ ...s, x: 200, y: s.y + scrollY, invulnTime: 0 }),
    );
    const from: World = {
      ...start,
      scrollY,
      ships: { ...start.ships, items: flown },
      winner: TEAM.name,
      run: start.run && { ...start.run, over: true },
    };
    const passage = {
      from,
      to: update({ kind: "nextStage" }, from),
      t: p.dial,
    };
    const world = passageWorld(passage);
    return { world, passage, x: 240, y: world.scrollY + DEFAULT_GRID_H / 2 };
  },
}));

export const EXHIBITS: readonly Exhibit[] = [
  ...SHIPS,
  ...GROWN,
  ...GUNS,
  ...CREATURES.filter((e) => e.group === "Creatures"),
  ...CREATURES.filter((e) => e.group === "Great horrors"),
  ...STRUCTURES,
  ...FORTS,
  ...COSMIC,
  ...SUMMONS,
  ...FIGHTS,
  HALFWAY,
  DAGON,
  HOUND,
  PIPER,
  MI_GO,
  ...PICKUPS,
  ...SHOTS,
  ...HAZARDS,
  ...BELTS,
  ...BLASTS,
  FIRST,
  ...PLACES,
  ...PASSAGES,
  HEADING,
];
