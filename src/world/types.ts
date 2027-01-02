// Data model for the pure entity world (Elm architecture): entity shapes, the
// immutable World/Msg types, and the fixed field furniture. No logic lives here
// — builders and the sim step import from this module.

import type { Entity, EntityList } from "~/engine/entities";
import type { Seed } from "~/engine/rng";
import type { HullTier } from "~/hull/catalog";
import type { FortBody } from "~/hull/forts";
import type { Gear } from "~/hull/gear";
import type { HorrorId } from "~/hull/horrors";
import type { Arm, ShotTraits } from "~/world/arsenal";
import type { AugmentId, AugmentStacks } from "~/world/augments";
import type { PathId } from "~/world/paths";

export const DEFAULT_GRID_W = 480;
export const DEFAULT_GRID_H = 270;

/**
 * The playfield the sim wraps and culls against: origin, extent, and which
 * axes are toroidal. A derived cache of the World, never edited in place by
 * anything but `syncField` (see world/field.ts) — read it anywhere, write it
 * nowhere. All-range mode is the origin at 0,0 with both axes wrapping, which
 * is every mode today.
 */
export interface Field {
  x0: number;
  y0: number;
  w: number;
  h: number;
  wrapX: boolean;
  wrapY: boolean;
  /** Cells of the width on screen: all of them, but for a tall stage window. */
  seen: number;
}

export const ARENA: Field = globalThis.ARENA ?? {
  x0: 0,
  y0: 0,
  w: DEFAULT_GRID_W,
  h: DEFAULT_GRID_H,
  wrapX: true,
  wrapY: true,
  seen: DEFAULT_GRID_W,
};
globalThis.ARENA = ARENA;
export const MAX_LEVEL = 5;

export type Rgb = readonly [number, number, number];
export type Team = { readonly name: string; readonly rgb: Rgb };

// Up to four teams — one per edge base. A match may activate fewer (2–4) via
// MatchConfig; the first `config.teams` entries here are the ones in play.
export const TEAMS: readonly Team[] = [
  { name: "cyan", rgb: [0.0, 0.78, 1.0] },
  { name: "orange", rgb: [1.0, 0.58, 0.15] },
  { name: "emerald", rgb: [0.05, 0.92, 0.45] },
  { name: "pink", rgb: [0.92, 0.16, 0.62] },
];
export const MAX_TEAMS = TEAMS.length;
export const teamByName = new Map(TEAMS.map((t) => [t.name, t]));

// Match setup produced by the pre-game screen (or DEFAULT_CONFIG in factory).
// Carried on the World so the pure sim reads match length/format without a
// module const. `teams` activates the first N of TEAMS.
export interface MatchConfig {
  readonly teams: number; // active teams (2..MAX_TEAMS)
  readonly initialShips: number; // ships on the field at kickoff
  readonly reinforceRate: number; // reinforcement spawns per window
  readonly tempo: number; // sim generations per second
  readonly reinforceGens: number; // length of the reinforcement window
  // "standard" last-team-wins, "endless" never decides, "arcade" pilot-first
  // wave survival, "scroll" the shmup stage (#27). Only "standard" decides a
  // winner; the last two are piloted runs and carry `run` (see RunConfig).
  readonly format: "standard" | "endless" | "arcade" | "scroll";
  readonly run?: RunConfig; // present iff a human flies: arcade | scroll
}

// --- Arcade mode: fly one ship, survive escalating waves, chase a score. ------
// The player role is Pilot in v1; the union is here so Commander/Hybrid slot in
// later without reshaping MatchConfig (see docs/arcade-mode-plan.md).
export type PlayerRole = "pilot" | "commander" | "hybrid";
export type ArcadeDifficulty = "easy" | "normal" | "hard" | "endless";

export type VictoryRule =
  | { readonly kind: "none" } // arcade score attack (v1)
  | { readonly kind: "lastTeam" } // autobattle standard
  | { readonly kind: "scoreTarget"; readonly points: number }; // future Commander

export type DefeatRule =
  | { readonly kind: "lives"; readonly count: number } // arcade pilot (v1)
  | { readonly kind: "baseDestroyed" }; // future Commander

// How each wave escalates: `spawn(wave)` yields the enemy count + level cap.
export interface WaveConfig {
  readonly intermissionMinGens: number; // breather between waves (~3s × tempo)
  readonly spawn: (wave: number) => { count: number; maxLevel: number };
}

// Setup for a piloted run — arcade and scroll both take one. `waves` is the
// arcade wave director; a scroll stage draws its enemies from a formation
// script instead, so it leaves this unset.
export interface RunConfig {
  readonly playerRole: PlayerRole;
  readonly difficulty: ArcadeDifficulty; // tier: sets lives + wave curve
  readonly playerTeam: string; // "cyan"
  readonly playerArchetype: Archetype;
  readonly victory: VictoryRule;
  readonly defeat: DefeatRule;
  readonly enemyTeams: readonly string[]; // ["orange", "emerald"]
  readonly waves?: WaveConfig; // arcade only
  readonly daily?: number; // arcade only: the day whose waves these are
  readonly stage?: StageScript; // scroll only: the authored formation script
  /** Skip the opening cruise (e.g. on a retry) while preserving stage identity. */
  readonly skipCruise?: boolean;
}

// --- Authored stages (#30) ---------------------------------------------------
// A scroll stage is a list of formations placed along the stage by distance.
// The whole script is data: no code runs to decide what shows up, which is the
// point — a stage is memorisable because it is the same every run, and it is
// editable because the interesting part is a literal, not a spawner.

/** Shape a formation holds as it enters, laid out around its centre point. */
export type FormationShape = "line" | "vee" | "column" | "echelon";

/**
 * How a ship's bolts leave the barrel. "aimed" is what every ship in Ganymede
 * has always done — track the nearest enemy and fire at it. Stage emitters
 * author readable shmup bullet patterns:
 * - "spread": fixed 5-way down-stage fan that holds a lane
 * - "aimed-fan": 3-way fan aimed at the pilot (forces streaming/tap-dodging)
 * - "ring": rotating 10-way radial flower (heavy weaving anchor)
 * - "burst": 3-round rapid aimed sniper volley
 * - "sweep": oscillating twin stream sweeping across the corridor
 * - "spiral": fast rotating 4-arm pinwheel stream
 * - "cross": alternating + and × 4-way grid bursts
 * - "shotgun": dense 7-way aimed buckshot salvo
 */
export type Emitter =
  | "aimed"
  | "spread"
  | "aimed-fan"
  | "ring"
  | "burst"
  | "sweep"
  | "spiral"
  | "cross"
  | "curtain"
  | "vortex"
  | "shotgun"
  | CourtRite;

/** The attacks of the last boss. They keep their own clock (court.ts). */
export type CourtRite = "rank" | "flail" | "doors" | "teeth" | "ruin";

/**
 * Choreographed corridor flight program for an authored stage formation.
 * Active only while flying the scrolling corridor (outside an all-range flip),
 * so the flip into boids dogfighting lands as a distinct mechanical gear change.
 */
export type StagePathKind =
  | "straight"
  | "sine"
  | "swoop-left"
  | "swoop-right"
  | "hover"
  | "pincer"
  | "strafe"
  | "dive"
  | "hunt" // a night-gaunt on the pilot's side (hunter.ts)
  | "moored" // fixed to the floor: part of a base (forts.ts)
  // Boss behaviours (boss-motion.ts).
  | "prowl"
  | "stalk"
  | "lunge"
  | "orbit"
  | "moult"
  // A mini-boss (mini-boss.ts), and Father Dagon (dagon.ts).
  | "rise"
  | "sink"
  | "cling"
  | "swim"
  | "pounce" // out of a corner and into another one: the Hound (hound.ts)
  | "play" // the Piper and its dancers (piper.ts)
  | "dance"
  | "pick" // the Mi-Go on its wreck, and with a piece of it (migo.ts)
  | "carry";

/** Per-ship corridor flight state carried while on an authored stage path. */
export interface StagePathState {
  readonly kind: StagePathKind;
  readonly age: number; // gens flown since entering the stage
  readonly anchorX: number; // ship's initial x (reference for side/peel)
  readonly holdY?: number; // window-relative y offset to hold at ("hover")
  readonly holdGens?: number; // gens to hold before peeling off ("hover")
  readonly open?: number; // how far it is out of its corner, 0..1 ("pounce")
  readonly slot?: number; // its place in the round ("dance")
}

/** One formation, and where along the stage it arrives. */
export interface StageEntry {
  // Cells of stage travelled when this formation enters, measured from the
  // stage start. The script is read in this order, so entries are sorted by it.
  readonly at: number;
  readonly x: number; // formation centre, in stage x (0..SCROLL_FIELD_W)
  readonly shape: FormationShape;
  readonly count: number; // ships in the formation
  readonly hull: Archetype;
  readonly level: number;
  readonly emitter?: Emitter; // default "aimed"
  readonly path?: StagePathKind; // corridor choreography; unset = boids AI
  readonly holdY?: number; // window-relative hold depth for path: "hover"
  readonly holdGens?: number; // hold duration in gens for path: "hover"
  readonly team?: string; // default: the run's first enemy team
  // Reward for wiping the whole formation: a power-up left where the last of
  // them died. Authored, not rolled — this is the shmup's "shoot the right big
  // thing and it drops something", so which formation pays out is level design.
  // A formation that escapes down-stage drops nothing.
  readonly drop?: PickupKind;
  /** An enemy base stands here: the entry itself is its core. */
  readonly fort?: FortSpec;
  /** A mini-boss comes here, in place of ships. The window waits for it. */
  readonly mini?: MiniBossSpec;
  /** What comes through these ships, unless they die in time (calls.ts). */
  readonly calls?: Called;
}

/** A great creature that a caller brings. It takes the caller's place. */
export interface Called {
  readonly name: string;
  readonly skin: HorrorId;
  readonly emitter: Emitter;
  readonly path: StagePathKind;
  readonly hp: number;
  /** Hit radius in cells. */
  readonly radius: number;
}

/** One gun of a base, placed from its core; +dy is toward the pilot. */
export interface FortGun {
  readonly dx: number;
  readonly dy: number;
  readonly hull: Archetype;
  readonly level: number;
  readonly emitter: Emitter;
}

export interface FortSpec {
  readonly name: string;
  readonly body: FortBody;
  readonly hp: number;
  /** Hit radius of the core, in cells. */
  readonly radius: number;
  readonly guns: readonly FortGun[];
}

/**
 * A formation stripped of when it shows up: the shape itself. The corridor
 * places one by distance (StageEntry), the flip beat places one in the window
 * (FlipSpawn), and both build it the same way.
 */
export type FormationSpec = Omit<StageEntry, "at" | "drop" | "fort" | "mini">;

/**
 * A formation's unclaimed reward, tracked until the last of its ships is gone.
 * `x`/`y` trail the survivors, so the drop lands where the fight ended rather
 * than where the formation entered.
 */
export interface StageDrop {
  /** Empty for a core that got away: the next plain formation takes it up. */
  readonly ids: readonly number[];
  readonly kind: PickupKind;
  readonly x: number;
  readonly y: number;
  /** The base this pays for, by name. */
  readonly fort?: string;
}

// --- The all-range flip (#31) ------------------------------------------------
// Mid-stage the scroll stops and the corridor closes into the toroidal arena:
// act two is the game Ganymede has always been, one stage-length up the y axis.
// The beat is authored like everything else on a stage — it happens at a
// distance, with a hand-placed ambush, and it ends when the ambush is wiped.

/**
 * One formation waiting in the flip's arena. Unlike a StageEntry it is placed
 * in the window rather than ahead of it: the arena is 480x270 and the ambush is
 * already inside it when the scroll stops, so both coordinates are offsets from
 * the window's top-left corner.
 */
export type FlipSpawn = FormationSpec & {
  readonly y: number; // 0..DEFAULT_GRID_H, down from the window's top edge
};

/** An authored flip beat: where it opens, what is waiting, and its time cap. */
export interface StageFlip {
  readonly at: number; // cells of stage travelled when the scroll halts
  readonly banner: string; // the line the beat announces itself with
  readonly spawns: readonly FlipSpawn[];
  // Failsafe only. The beat ends when the ambush is wiped — that is the deal
  // the pilot is playing to. The cap exists so one drone stuck orbiting a rock
  // can't hang the run forever; it should be generous enough never to fire in
  // a fight that is going normally.
  readonly maxGens: number;
  /** Offer a 3-choice augment when the pilot wipes this beat's ambush. */
  readonly offer?: boolean;
  /** A beaten ship of it goes dark and drifts, and does not burst (adrift.ts). */
  readonly goesDark?: boolean;
  readonly looks?: readonly StageLook[];
  /** What comes when the ambush is wiped. The beat ends when it is gone. */
  readonly mini?: MiniBossSpec;
}

/** One bullet-pattern phase of an authored stage boss. */
export interface BossPhase {
  readonly emitter: Emitter;
  /** What it fires on the breath out, if it breathes with the water. */
  readonly out?: Emitter;
  /** Phase activates once (hp + shield) / maxHp drops to or below this fraction. */
  readonly hpFraction: number;
  /** Optional movement pattern override for this phase (default "hover"). */
  readonly path?: StagePathKind;
  /** Optional escort wing summoned when this phase activates. */
  readonly escort?: FormationSpec;
  /** Bones that drift down past the fight, over and over. `at` is how many cells
   * they have drifted when the lowest edge of this one comes on screen. */
  readonly bones?: readonly StageBone[];
  readonly looks?: readonly StageLook[];
}

/** Authored multi-phase boss at the end of a scroll stage. */
export interface StageBossSpec {
  readonly name: string;
  /** What each of its three bodies is called. */
  readonly forms?: readonly [string, string, string];
  /** What it is, once its first change has shown it. `name` is the callsign. */
  readonly trueName?: string;
  readonly hull: Archetype;
  readonly level: number;
  readonly skin?: HorrorId;
  /** Hit radius in cells (default: the rank's own). */
  readonly radius?: number;
  readonly hp: number;
  readonly shield: number;
  readonly holdY: number;
  readonly phases: readonly BossPhase[];
  readonly team?: string;
}

/** A boss of two forms that does not stand at the end of its stage. */
export interface MiniBossSpec extends StageBossSpec {
  /** Gens that it stays. Nobody has to beat it: then it goes, and the run goes
   * on. */
  readonly stay: number;
  /** Its people. They go when it goes. */
  readonly brood: HorrorId;
}

/** Live stage-boss encounter state on the World (null outside a boss fight). */
export interface StageBossState {
  readonly shipId: number;
  readonly name: string;
  readonly phase: number;
  readonly maxHp: number;
  /** The boss as last seen alive, so its death can play out on its body. */
  readonly body: LightCycle;
  /** Gens since the killing blow; unset while it lives. */
  readonly dying?: number;
  /** Where the next stone of its ruin falls (court.ts). */
  readonly mark?: { readonly x: number; readonly y: number };
  /** A mini-boss brings its own script: the stage has that of its last boss. */
  readonly mini?: MiniBossSpec;
  /** Gens since a mini-boss came. */
  readonly since?: number;
  /** The ice that Father Dagon threw, and the row that he swims (dagon.ts). */
  readonly falls?: readonly IceFall[];
  readonly row?: SwimRow;
  /** The lines of the Hound that are up now (hound.ts). */
  readonly runs?: readonly HoundRun[];
  /** What the Mi-Go had in its claws when it last held something (migo.ts). */
  readonly dead?: DeadShip | null;
}

/** The dead ship that the Mi-Go picks apart, or what is left of it. */
export interface DeadShip {
  readonly x: number;
  readonly y: number;
  /** Half of its length, in cells. */
  readonly size: number;
  /** The way from it to the Mi-Go: radians clockwise from +x. */
  readonly up: number;
}

/** A block of ice on its way down. */
export interface IceFall {
  readonly x: number;
  readonly y: number;
  /** Gens until it lands. */
  readonly left: number;
  /** One of his people is in it. */
  readonly holds?: boolean;
}

/** One line of a Hound, from corner to corner. */
export interface HoundRun {
  readonly ship: number;
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
  /** Gens of its form at which it smokes, comes out, and is gone. */
  readonly smoke: number;
  readonly out: number;
  readonly home: number;
}

/** The row that he swims in one breath of the water. */
export interface SwimRow {
  /** Gens of the world at which he goes, and where he comes from. */
  readonly out: number;
  readonly from: number;
  readonly y: number;
  readonly way: -1 | 1;
}

/** The place a stage flies through, drawn behind the play plane. */
export type Scenery = "boneyard" | "trench" | "womb" | "court";

/** Something on the floor of a stage that belongs to nobody (structures.ts). */
export interface StageStructure {
  /** Cells of stage travelled when its edge comes on screen. */
  readonly at: number;
  readonly x: number;
  readonly kind: "star" | "gate" | "pulsar";
}

/** An arc of bone on the play plane, which stops every shot (bones.ts). */
export interface StageBone {
  /** Cells of stage travelled when the middle of its circle comes on screen. */
  readonly at: number;
  readonly x: number;
  readonly r: number;
  /** Angles of its thick end and of its tip, clockwise from +x. */
  readonly root: number;
  readonly tip: number;
}

/** A belt of rock across the aisle (belts.ts). */
export interface StageBelt {
  /** Cells of stage travelled when its lower edge comes on screen. */
  readonly at: number;
  /** The middle of each way through. */
  readonly ways: readonly number[];
  /** Radius of its rocks, and how many rows of them there are. */
  readonly size: number;
  readonly rows: number;
  /** Its two ends move with the ice, so the breath shuts the ways. */
  readonly breathes?: boolean;
}

/** The obelisks on one side fill with light, then send rows of shots across
 * their half of the aisle (court.ts). */
export interface ColumnVolley {
  /** When they start to fill: cells of stage flown, or gens on a landing. */
  readonly at: number;
  readonly side: "left" | "right";
  /** Gens that they fill, and then gens that they fire. */
  readonly fill: number;
  readonly fire: number;
}

/** When the eye in the wall looks for the pilot (gaze.ts). */
export interface StageLook {
  /** Cells of stage flown, or gens of a landing, a fight or a boss phase. */
  readonly at: number;
  /** Gens that its light takes to narrow. Then it burns. */
  readonly warn: number;
}

/** A look that is on now. */
export interface Look {
  /** Where the pilot was when it began. */
  readonly x: number;
  /** Gens since then. */
  readonly t: number;
  readonly warn: number;
}

/** A place where the window stops, with the field still a corridor. */
export interface StageLanding {
  /** Cells of stage flown when it starts to brake. */
  readonly at: number;
  /** Gens until it moves again. */
  readonly gens: number;
  readonly orders: readonly ColumnVolley[];
  readonly looks?: readonly StageLook[];
}

/** A whole stage: entries in ascending `at` order. */
export interface StageScript {
  readonly name: string;
  readonly scenery?: Scenery;
  /** One line of story about the place, shown in the lobby stage picker. */
  readonly subtitle?: string;
  /** Distance (cells) past which clearing all remaining enemies wins the stage. */
  readonly length?: number;
  /** Empty approach cells before cell 0, for a calm opening cruise. */
  readonly cruise?: number;
  /** Mid-stage calm stretch `[from, to)` in cells where music hushes. */
  readonly quiet?: readonly [number, number];
  readonly entries: readonly StageEntry[];
  readonly structures?: readonly StageStructure[];
  readonly bones?: readonly StageBone[];
  readonly belts?: readonly StageBelt[];
  // Flip beats, also in ascending `at` order. A stage with none never leaves
  // the corridor.
  readonly flips?: readonly StageFlip[];
  readonly columns?: readonly ColumnVolley[];
  readonly looks?: readonly StageLook[];
  readonly landing?: StageLanding;
  /** Cells flown when the water starts to breathe (breath.ts). A landing in such
   * a stage is its Door. */
  readonly breath?: number;
  /** Cells travelled when a pilot without a path is asked for one (paths.ts). */
  readonly choice?: number;
  /** What a run that starts on this stage has already grown. */
  readonly kit?: { readonly weapon: number; readonly rank: number };
  // Optional multi-phase boss that enters when the corridor reaches `length`.
  readonly boss?: StageBossSpec;
}

/**
 * Which part of the beat is playing. The topology swap is instant — it is six
 * numbers on ARENA — but a cut straight from full scroll into a torus reads as
 * the game losing its place rather than changing gear (#32). So the corridor
 * eases to a stop first and eases back up afterwards, and only the middle
 * phase is the arena:
 *
 *   halt   — scroll decelerating, still a corridor, banner up, ambush unplanted
 *   fight  — scroll stopped, both axes wrapping, furniture back, ambush flying
 *   resume — scroll accelerating, a corridor again, nothing left to wait on
 */
export type FlipPhase = "halt" | "fight" | "resume";

/**
 * The flip beat while it is up. Non-null is the whole signal that the corridor
 * is not running at rate; `phase` says how much of the arena is up with it —
 * the field wraps and the furniture comes back for "fight" only (see field.ts).
 */
export interface FlipState {
  readonly phase: FlipPhase;
  readonly gens: number; // generations since the current phase began
  readonly maxGens: number; // failsafe cap, copied from the script
  readonly banner: string;
  // The ambush, carried from the script so it can be planted when the halt
  // lands rather than while the window is still sliding under it.
  readonly spawns: readonly FlipSpawn[];
  // Ships the beat is waiting on. The beat closes when none of them are left
  // alive — tracked by id rather than by counting hostiles so a stray survivor
  // from the corridor can't hold act two open.
  readonly ids: readonly number[];
  readonly offer?: boolean;
  readonly goesDark?: boolean;
  /** Still to come. */
  readonly mini?: MiniBossSpec;
}

// The arcade wave director (null outside arcade). Everything here is about
// escalation — which is why it is separate: a scroll stage places its enemies
// by hand, and with this null the adaptive handicap goes neutral by default
// (see withArcadeHandicap in tick/context.ts).
export interface WaveState {
  readonly wave: number;
  readonly waveRemaining: number; // enemies currently alive on the field
  // Enemies rolled for this wave but not yet spawned — held back when the field
  // is at MAX_ENEMY_SHIPS, then trickled in as enemies die (see advanceWave).
  readonly pending: number;
  readonly waveMaxLevel: number; // level cap for this wave's (trickled) spawns
  readonly phase: "fight" | "intermission";
  readonly intermissionGens: number; // gens elapsed in the current intermission
  // Adaptive half of the moving handicap: nudged up on death, down on a clean
  // wave clear (see arcadeHandicap). `woundedWave` tracks whether the pilot has
  // died since the current wave began (so a clean clear can ease difficulty).
  readonly adapt: number;
  readonly woundedWave: boolean;
}

export type OfferId = AugmentId | PathId;

// Live piloted-run state on the World (null in autobattle) — non-null means a
// human is flying, which is the question the sim actually asks at its branch
// sites. A run ends when `over` latches: lives exhausted, or a stage cleared,
// which also sets `winner` to the player team. Otherwise `winner` stays null.
export interface RunState {
  readonly lives: number;
  readonly kills: number; // enemies destroyed this run (run stat)
  readonly forts?: number; // enemy bases broken this run
  readonly gate?: number; // `at` of the last elder gate flown through
  // Scroll-stage Break Special gauge (0..100). Starts full on a scroll stage
  // and refills on enemy kills; triggers screen-wide bullet cancel + shockwave.
  readonly breakCharge?: number;
  // Kill chain & grace timer (Blue Revolver–style score multiplier).
  readonly chain?: number;
  readonly chainTimer?: number;
  readonly maxChain?: number;
  readonly grazes?: number; // enemy bolts that passed close by (tick/graze.ts)
  readonly startAge: number; // world.age when the run began (for elapsed time)
  readonly over: boolean; // latched once lives hit 0 → game over
  // Last-known pilot rank, stashed while alive so a respawn keeps it (dying
  // shouldn't wipe progress); the dead ship is gone by the time we respawn.
  readonly playerLevel: number;
  // The three below belong to a stage run, and outlive a ship as the rank does.
  readonly playerXp?: number; // toward the next rank
  readonly weapon?: number; // 1..5, one more for each core taken
  readonly path?: PathId;
  // Per-run augment stack: permanent, compounding pilot upgrades that survive
  // death (see src/world/augments.ts). `offer` holds the 3 ids rolled at a wave
  // clear, or the two paths of the hull (see src/world/paths.ts); while non-null the sim freezes and the pick dialog is up. null =
  // fighting. Picking one banks it into `augments` and clears the offer.
  readonly augments: AugmentStacks;
  readonly offer: readonly OfferId[] | null;
  // Gens until the escort wing (Wing augment) replaces a fallen drone.
  readonly wingCd: number;
  readonly waves: WaveState | null; // arcade wave director; null for scroll
}

// Ship class archetypes. Each is a distinct hull silhouette + stat path + weapon
// tree (see ARCHETYPE_MODS in factory): scout (fast/fragile), fighter (balanced
// gunner), heavy (tank + mines), interceptor (nimble + missiles).
export const ARCHETYPES = ["scout", "fighter", "heavy", "interceptor"] as const;
export type Archetype = (typeof ARCHETYPES)[number];

// How a hit is delivered — the defender's armor soaks each type differently:
// melee = physical contact (rams, force-field, rocks/shrapnel); pierce = ranged
// energy/ordnance (bolts, missiles, mines, EMP). See ARCHETYPE_MODS + armorFor.
export type DamageType = "melee" | "pierce";

/** A place that takes hold of the pilot's ship (dock.ts). */
export type DockId = "home" | "center" | "heal0" | "heal1";

export interface LightCycle extends Entity {
  readonly x: number;
  readonly y: number;
  readonly dx: number; // heading unit vector (normalized velocity)
  readonly dy: number;
  readonly vx: number; // velocity px/gen; carries collision momentum
  readonly vy: number;
  readonly color: Rgb;
  readonly colorName: string;
  readonly level: number; // 1 basic → 5 ace (MAX_LEVEL)
  readonly angle: number; // nose faces travel dir
  // Speed across the hull as a share of cruise, eased; + is toward the hull's
  // own +x wing. Drives the drawn bank only. Unset before the first step.
  readonly lean?: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly shield: number; // secondary HP layer; absorbs damage before hp
  readonly maxShield: number;
  readonly mines: number; // mine ammo (L3+); refilled at home base
  readonly maxMines: number;
  readonly beamActive: boolean;
  readonly beamX: number;
  readonly beamY: number;
  readonly beamTime: number;
  readonly hitCooldown: number; // i-frames after a dogfight pass (generations)
  readonly hitFlash: number; // gens left of the shield-impact flare (any damage)
  readonly archetype: Archetype; // class: silhouette + stat path + weapon tree
  readonly overchargeTime: number; // gens of halved fire cooldown left
  readonly invulnTime: number; // gens of cloak invulnerability left
  readonly forceFieldTime: number; // gens of push+melee force-field aura left
  readonly boostTime: number; // gens of speed boost left (speed power-up)
  readonly portalCooldown: number; // gens before this ship can portal again
  /** What has hold of it, and how firmly: 1 is a full hold. */
  readonly dock?: { readonly at: DockId; readonly hold: number };
  readonly fireCooldown: number; // gens before this ship can fire its next bolt
  readonly burstCount: number; // shots already fired in the current burst salvo
  readonly fuel: number; // remaining tank; 0 = no thrust, no weapons (drifts)
  readonly maxFuel: number; // tank capacity (archetype × level); refilled at home
  // Muster-pickup escort (arcade): a pint-sized scout wingman — scout hull at
  // reduced render size, short-reach bolts (MUSTER_DRONE_SIZE_MULT /
  // MUSTER_DRONE_RANGE_MULT). Unset on regular ships.
  readonly droneShip?: boolean;
  // Bolt pattern for an AI shooter (#30). Unset = "aimed", the duelling
  // behaviour every ship has always had; authored stage formations can carry
  // shmup emitters ("spread", "aimed-fan", "ring", "burst", "sweep") instead.
  // The pilot's own fan comes from augments, not from this.
  readonly emitter?: Emitter;
  // Choreographed corridor flight path for stage formations. Followed while in
  // the scrolling corridor; during an all-range flip fight the ship reverts to
  // normal boids dogfighting.
  readonly stagePath?: StagePathState;
  // Horror body worn on an authored stage; unset flies the class hull.
  readonly skin?: HorrorId;
  // How far a boss has mutated. Drives the body only.
  readonly form?: HullTier;
  // Gens since it began to change into `form`; unset once the body has settled.
  readonly moult?: number;
  /** Gens since it was beaten and went dark: only on a hull of `World.adrift`. */
  readonly dark?: number;
  // HP no hit can take it below: where its next form begins.
  readonly hpFloor?: number;
  // How far each upgrade has grown into the pilot's hull (world/gear.ts).
  readonly gear?: Gear;
  // Hit radius for a body larger than its rank (bosses); unset = shipRadius.
  readonly bodyRadius?: number;
  /** The core of a base: ids of the guns still holding its ward up. Empty once
   * it lies open; unset on every other ship. */
  readonly guards?: readonly number[];
  /** What the core of a base looks like. */
  readonly fort?: FortBody;
  /** It holds a rite open, and this is what comes at the end of it. */
  readonly calls?: Called;
  /** The name of a thing that somebody called here. */
  readonly called?: string;
  // Hits landed on each enemy base since the last level, keyed by base name.
  // Hit every alive enemy base `level` times → level up, then this resets.
  readonly baseHits: Readonly<Record<string, number>>;
  readonly xp: number; // combat XP toward the next level (earned breaking rocks)
}

/** The gun of the pilot that a bolt or a flash came from: the key to its look
 * (render/overlay/pilot-shots.ts). */
export interface ShotLook {
  readonly arm: Arm;
  readonly level: number;
  readonly special?: boolean;
}

// A weapon bolt fired by a ship at the nearest enemy. Straight-flying, team-
// tinted, spent on the first enemy-team ship it clips or when its life runs out.
export interface Bullet extends Entity {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly team: string; // shooter's team (won't hit its own team)
  readonly rgb: Rgb;
  readonly angle: number; // heading, for the tracer streak
  readonly damage: number;
  readonly life: number; // gens remaining
  readonly owner: number; // shooter ship id (credits base-raid hits back to it)
  readonly bounces: number; // ricochets left off asteroids (0 = spent on contact)
  readonly kind: number; // projectile skin (BOLT_*), chosen by shooter archetype
  readonly grazed?: boolean; // already paid the pilot for a near miss
  // Only on a bolt of the pilot in a stage (arsenal.ts). `curl` is signed here,
  // in radians per gen.
  readonly look?: ShotLook;
  readonly traits?: ShotTraits;
  readonly struck?: readonly number[]; // ships a piercing bolt went through
}

// Projectile skins, picked by shooter archetype so each class fires a visually
// distinct bolt: vulcan (orange gun round), plasma (green energy), proton (blue
// slug). The renderer maps these to their SpaceRage sprite clips.
export const BOLT_VULCAN = 0;
export const BOLT_PLASMA = 1;
export const BOLT_PROTON = 2;
// Living shots spat by stage horrors. One shape per attack, so a pilot reads
// the pattern off the shot itself. Order matches `foeShot` in overlay.wgsl.
export const BOLT_SPIT = 3;
export const BOLT_BARB = 4;
export const BOLT_SCALE = 5;
export const BOLT_LARVA = 6;
export const BOLT_SPORE = 7;
export const BOLT_HOOK = 8;
export const BOLT_SPLINTER = 9;
export const BOLT_TOOTH = 10;
export const BOLT_EYE = 11;
/** scout/fighter → vulcan, interceptor → plasma, heavy → proton. */
export const boltKindFor = (a: Archetype): number =>
  a === "interceptor" ? BOLT_PLASMA : a === "heavy" ? BOLT_PROTON : BOLT_VULCAN;

// FX blast kinds. Explosion = ship/rock death; detonation = mine proton flash;
// muzzle = gun fire flash at the nose; impact = bolt hitting a target;
// emp = the AoE shockwave ring expanding from an EMP pickup's caster.
export const BURST_EXPLOSION = 0;
export const BURST_DETONATION = 1;
export const BURST_MUZZLE = 2;
export const BURST_IMPACT = 3;
export const BURST_EMP = 4;
export const BURST_SHIELD = 5; // base shield deflection: expanding ring + flash
export const BURST_ARC = 6; // chain-lightning bolt drawn from (x,y)→(x2,y2)
export const BURST_COUNTER = 7; // super-effective hit: bright spark on a counter-web pierce hit
export const BURST_SIGN = 8; // the elder sign Break casts, as wide as its blast
export const BURST_RITE = 9; // the seal of a caller flares: the rite ended, one way or the other
export const BURST_ROCK = 10; // a rock falls to dust and does no harm (belts.ts)

export interface Burst extends Entity {
  readonly x: number;
  readonly y: number;
  readonly start: number; // performance.now() at spawn
  readonly variant: number; // which explosion clip (BURST_EXPLOSION only)
  readonly kind: number; // BURST_* — selects the clip + look
  readonly rgb?: Rgb; // team tint for muzzle/impact (others ignore it)
  readonly rot?: number; // orientation for directional FX (muzzle flash)
  readonly x2?: number; // far endpoint for arc bursts (BURST_ARC)
  readonly y2?: number;
  // Radius (cells) of the living body that burst: draws ichor, not fire.
  readonly gore?: number;
  // What the player's team banked for this kill, for the number that pops there.
  readonly points?: number;
  /** Set on a muzzle flash or a hit of the pilot's gun in a stage. */
  readonly look?: ShotLook;
  /** Cells the blast reaches, where its kind does not say. */
  readonly reach?: number;
}

// A proximity mine dropped by an L3+ ship. Stationary; arms after a delay, then
// detonates on the first enemy-team ship that enters its radius.
export interface Mine extends Entity {
  readonly x: number;
  readonly y: number;
  readonly team: string; // dropper's team (won't trigger on its own team)
  readonly rgb: Rgb;
  readonly arm: number; // gens until armed
  readonly life: number; // gens remaining
  readonly spin: number;
  readonly spinRate: number;
}

// A seeking missile: an L4+ heavy munition that homes on a locked enemy ship,
// easing its heading toward the target each gen. Slower than a bolt but it
// chases; detonates on contact for heavy damage, or expires when its life runs
// out (or its target dies and it flies straight).
export interface Missile extends Entity {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly team: string;
  readonly rgb: Rgb;
  readonly angle: number; // heading, for render + steering
  readonly targetId: number; // locked ship id (0 = lost lock, fly straight)
  readonly damage: number;
  readonly life: number;
  readonly owner: number; // shooter ship id (credits base-raid hits back to it)
  readonly blast?: number; // if set, contact detonates as AoE within this cell radius
}

// A rock drifting through space. Heavy hazard: ships bounce off and take chip
// damage. `curl` bends its velocity each gen for a lazy swirl; `spinRate`
// tumbles the sprite; `variant` picks its texture.
export interface Asteroid extends Entity {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly spin: number; // current sprite rotation (rad)
  readonly spinRate: number; // rad per gen
  readonly curl: number; // velocity turn per gen (the swirl)
  readonly size: number; // half-extent in grid cells
  readonly variant: number; // which asteroid texture (0..ASTEROID_VARIANTS-1)
  readonly portalCooldown: number; // gens before it can portal again
  readonly hp: number; // integrity; 0 shatters into shrapnel
  readonly maxHp: number;
  /** Set on a rock of a belt (belts.ts): where it stands when the ways are open,
   * and which way it moves to shut them. */
  readonly moored?: { readonly x: number; readonly slide: number };
}

// Shrapnel fragment flung out when an asteroid shatters. Light + short-lived;
// clips a ship on contact, then dies. `life` counts down in generations.
export interface Projectile extends Entity {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly spin: number;
  readonly spinRate: number;
  readonly life: number;
  readonly variant: number;
}

// Power-up bubble kinds: 0 heal, 1 shield, 2 speed, 3 overcharge (rapid fire),
// 4 EMP burst (AoE), 5 rank-up (instant level), 6 cloak (invulnerability),
// 7 force field (push + melee aura that builds on the shield orb),
// 8 fuel cell — carrier-only harvest that refills the carrier and pumps nearby
// allies; the anti-stall valve that keeps a starving field from grinding out.
// ARCADE-ONLY extras (rolled only via ARCADE_PICKUP_KINDS, autobattle unchanged):
// 9 muster — reinforces the collector's team with a pair of AI allies.
// 10 drones — a short-lived escort of orbiting drones that auto-fire at enemies.
// 11 xp orb — ejected when bullets strike the center pad; grants combat XP.
// STAGE-ONLY: 12 sigil — left by a broken base; calls a night-gaunt (hunter.ts).
// STAGE-ONLY: 13 core — raises the pilot's weapon by one level (arsenal.ts).
export type PickupKind =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13;

// Names for the kinds a stage script hands out (#30) that didn't already have
// one (MUSTER_KIND/DRONE_KIND are below). The rest are still rolled by number;
// these exist so a formation's reward reads as a design choice in the stage
// literal instead of a magic index.
export const HEAL_KIND: PickupKind = 0;
export const SHIELD_KIND: PickupKind = 1;
export const OVERCHARGE_KIND: PickupKind = 3;
export const PICKUP_KINDS = 9; // autobattle roll bound (kinds 0..8)
export const ARCADE_PICKUP_KINDS = 11; // arcade roll bound (adds 9 muster, 10 drones)
export const MUSTER_KIND = 9;
export const DRONE_KIND = 10;
export const XP_ORB_KIND: PickupKind = 11;
export const SIGIL_KIND: PickupKind = 12;
export const CORE_KIND: PickupKind = 13;
export const MAX_WEAPON = 5;

// A short-lived escort drone orbiting its owner ship and auto-firing at the
// nearest enemy in range. Purely offensive/cosmetic — it never collides; its
// bolts go through the normal bullet pipeline. Dies when its life runs out or
// its owner is gone.
export interface Drone extends Entity {
  readonly x: number;
  readonly y: number;
  readonly ownerId: number; // ship it orbits (bolts credit this owner)
  readonly team: string; // owner's team — won't target its own side
  readonly rgb: Rgb; // owner's colour, for render + bolt tint
  readonly phase: number; // current orbit angle (radians)
  readonly slot: number; // 0..count-1, spaces drones evenly around the ring
  readonly life: number; // gens remaining
  readonly fireCooldown: number; // gens until the next bolt
}
export interface Pickup extends Entity {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly kind: PickupKind;
  readonly bob: number; // phase for the render bob/spin
  readonly life?: number; // gens remaining for temporary pickups (e.g. XP orbs)
}

// Fixed field furniture (deterministic, so it lives outside the mutable World).
export interface Pad {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}
// The arena is one live orbit around the centre "star" (CENTER_PAD). Every piece
// of field furniture sits on a single ring of radius `orbitRadius()`, spaced 45°
// apart, so all eight bodies — 4 bases + 2 portals + 2 heal pads — are the same
// distance from the star and from their neighbours (a harmonic ring). The whole
// ring rotates rigidly about the star as the match ages, so the layout stays
// perfectly symmetric (fair) while slowly turning. The radius is capped by the
// shorter (vertical) half-axis so the N/S bodies stay clear of the edge;
// ORBIT_MARGIN leaves room for their pad radius.
const ORBIT_MARGIN = 22;
// Angular velocity of the ring, radians per generation. ~0.0016 → one full
// revolution every ~3930 gens (~90s at 44 gen/s): a slow, majestic drift.
const ORBIT_OMEGA = 0.0016;
// Organic micro-drift: tiny multi-frequency perturbations layered over the
// perfect ring so it breathes and wanders like a real orbit instead of turning
// like a rigid dial. Each body gets its own phase offset (from its angle), so
// they drift independently; amplitudes are a few px, so the ring still reads as
// harmonic and near-symmetric. Frequencies are deliberately incommensurate with
// ORBIT_OMEGA so the wander never visibly repeats.
const DRIFT_RADIUS = 0.02; // fraction of r: per-body radial breathing (~±2px)
const DRIFT_ANGLE = 0.018; // rad: per-body tangential wobble (~±2px at the rim)
const DRIFT_CENTER = 3; // px: slow wander of the whole ring's centre
const OMEGA_RADIUS = 0.0007;
const OMEGA_ANGLE = 0.0009;
const OMEGA_CENTER = 0.00041;
const orbitRadius = () =>
  Math.round(Math.min(ARENA.w, ARENA.h) / 2 - ORBIT_MARGIN);
// Live ring rotation, driven off the world's age. Set once per tick (and per
// render) via setOrbitPhase so every furniture read within a frame is coherent;
// derived purely from `age`, so the sim stays deterministic. Mirrors the ARENA
// global convention — furniture is fixed data that the frame parameterises.
// `t` keeps the raw age so the micro-drift can run at its own frequencies.
export const ORBIT: { phase: number; t: number } = { phase: 0, t: 0 };
export const setOrbitPhase = (age: number) => {
  ORBIT.phase = age * ORBIT_OMEGA;
  ORBIT.t = age;
};
// A point on the star's orbit ring at `deg` clockwise from north (screen up),
// carrying the live rotation plus the organic micro-drift. Kept as sub-pixel
// floats: the ring turns only ~0.18px/gen at the rim, so rounding to whole
// world-pixels would make bodies hold still then hop a full pixel (≈4px on
// screen) — visibly jumpy. The overlay scales these by the cell size, so floats
// render as smooth motion.
const orbitPoint = (deg: number): { x: number; y: number } => {
  const base = (deg * Math.PI) / 180;
  const t = ORBIT.t;
  // Tangential wobble + radial breathing, offset per body by its slot angle.
  const a =
    base + ORBIT.phase + DRIFT_ANGLE * Math.sin(t * OMEGA_ANGLE + base * 2);
  const r =
    orbitRadius() * (1 + DRIFT_RADIUS * Math.sin(t * OMEGA_RADIUS + base * 3));
  // The whole ring's centre bobs slowly on its own little epicycle near the star.
  // Measured from the field origin, not from zero: the all-range field starts at
  // 0,0 so nothing moves there, but the flip beat's arena sits a stage-length up
  // the y axis, and the ring has to be centred in *that* window (#31).
  const cx = ARENA.x0 + ARENA.w / 2 + DRIFT_CENTER * Math.sin(t * OMEGA_CENTER);
  const cy =
    ARENA.y0 + ARENA.h / 2 + DRIFT_CENTER * Math.cos(t * OMEGA_CENTER * 1.3);
  return {
    x: cx + r * Math.sin(a),
    y: cy - r * Math.cos(a),
  };
};
// A Pad locked to one ring slot (`deg` from north) with contact radius `r`.
const orbitPad = (deg: number, r: number): Pad => ({
  get x() {
    return orbitPoint(deg).x;
  },
  get y() {
    return orbitPoint(deg).y;
  },
  r,
});

// Contested heal pads at the ring's N and S poles (the star's vertical axis) —
// one per hemisphere, symmetric so no team is favoured.
export const HEAL_PADS: readonly [Pad, Pad] = [
  orbitPad(0, 18),
  orbitPad(180, 18),
];

// Neutral centre pad — the "star" every body orbits: heals/buffs any ship over
// it, and is the level-up finish line (a ship that has raided every enemy base
// promotes when it crosses here). Equidistant from all eight ring bodies.
export const CENTER_PAD: Pad = {
  get x() {
    return Math.round(ARENA.x0 + ARENA.w / 2);
  },
  get y() {
    return Math.round(ARENA.y0 + ARENA.h / 2);
  },
  r: 20,
};

// Two linked gates at the ring's E and W poles — a ship entering one exits the
// other keeping its momentum. Diametrically opposite and equidistant from the
// two bases flanking each, so no team gets a private portal.
export const PORTALS: readonly [Pad, Pad] = [
  orbitPad(270, 11),
  orbitPad(90, 11),
];

// Each team's home dock — a color-tinted platform ships spawn/respawn onto.
export interface Base {
  readonly name: string;
  readonly rgb: Rgb;
  readonly x: number;
  readonly y: number;
}
// Four home docks on the ring's diagonal slots (45° between the pole pads/gates),
// each the same radius from the star as every other body. Ordered so the first
// two teams (2-player games) take the NW–SE main diagonal — maximum separation.
const BASE_ANGLE = [315, 135, 45, 225]; // cyan NW, orange SE, emerald NE, pink SW
export const TEAM_BASES: readonly Base[] = TEAMS.map((t, i) => ({
  name: t.name,
  rgb: t.rgb,
  get x() {
    return orbitPoint(BASE_ANGLE[i]).x;
  },
  get y() {
    return orbitPoint(BASE_ANGLE[i]).y;
  },
}));
export const baseByName = new Map(TEAM_BASES.map((b) => [b.name, b]));

/**
 * How the pilot's stick maps to motion (#29).
 *
 * "inertial" is what Ganymede has always flown: the stick is thrust, speed is
 * regulated back toward cruise, and the ship carries momentum through a turn
 * and never comes to a stop. "direct" is the classic vertical shmup: the stick
 * *is* velocity — full speed on press, dead stop on release, no drift.
 *
 * This lives on the World rather than in MatchConfig because the question it
 * exists to answer is a feel comparison: flipping it mid-flight puts both
 * models under the same thumb in the same stage, which is the only way the
 * difference is legible.
 */
export type ControlModel = "inertial" | "direct";

export interface RallyBeacon {
  readonly team: string;
  readonly x: number;
  readonly y: number;
  readonly ttl: number; // gens remaining
}

/** A patrol whose beaten ships go dark and drift (adrift.ts). */
export interface Adrift {
  /** All its ships, as the fight began. */
  readonly ids: readonly number[];
  /** Those that are dark now. */
  readonly hulls: readonly LightCycle[];
}

export interface World {
  readonly ships: EntityList<LightCycle>;
  readonly bursts: EntityList<Burst>;
  readonly asteroids: EntityList<Asteroid>;
  readonly pickups: EntityList<Pickup>;
  readonly projectiles: EntityList<Projectile>;
  readonly mines: EntityList<Mine>;
  readonly bullets: EntityList<Bullet>;
  readonly missiles: EntityList<Missile>;
  readonly drones: EntityList<Drone>; // short-lived orbiting escort drones
  readonly seed: Seed;
  readonly score: Readonly<Record<string, number>>; // points per team name
  readonly baseHp: Readonly<Record<string, number>>; // per-team base integrity
  readonly centerPadHits?: number; // bullet hits banked toward the next XP orb
  readonly rally: RallyBeacon | null; // short-lived player command beacon
  readonly age: number; // generations elapsed; drives deterministic wander
  readonly winner: string | null; // team name once the match is decided (else null)
  readonly config: MatchConfig; // match setup (team count, length, format)
  readonly run: RunState | null; // piloted-run state (null in autobattle)
  // Scroll stage position: where the camera window's top edge sits along the
  // stage, in cells. 0 outside a scroll run.
  readonly scrollY: number;
  // The all-range flip beat (#31), non-null while it is up: the scroll holds
  // here and the field closes into a torus. One field rather than a halted flag
  // beside it, so "is the scroll stopped" and "why" can never disagree.
  readonly flip: FlipState | null;
  // How many flip beats the stage has already played: the index of the next one
  // still to open. Same cursor discipline as `stageCursor`.
  readonly flipCursor: number;
  /** Unset once the last ship of it has left the window. */
  readonly adrift?: Adrift;
  /** Gens since the window began to brake for the landing of the stage. Unset
   * before it, and held at the end once the window is back up to rate. */
  readonly landed?: number;
  /** The looks of the eye that are on now (gaze.ts). */
  readonly looks?: readonly Look[];
  // How far into the stage script the run has read: the index of the next
  // formation still to enter (#30). A cursor rather than a filter over `at`, so
  // a stage never re-spawns a formation it has already flown past.
  readonly stageCursor: number;
  // Formation rewards still owed (#30): one per authored `drop` whose formation
  // is still flying. Empty outside a scripted stage.
  readonly stageDrops: readonly StageDrop[];
  // Live stage-boss encounter (scroll stages with `stage.boss`). Non-null halts
  // the scroll until the boss is destroyed.
  readonly boss?: StageBossState | null;
  readonly controlModel: ControlModel;
  readonly controlledShipId: number | null;
  // Enemy the piloted ship's fire hard-locks onto (arcade/manual). Auto-acquired
  // and auto-advanced by the tick; cycled by the player. null = free aim.
  readonly lockedTargetId: number | null;
  readonly controlKeys: {
    readonly up: boolean;
    readonly down: boolean;
    readonly left: boolean;
    readonly right: boolean;
    readonly space: boolean;
    // Focus mode (Shift / LB): slows movement for precision dodging and
    // tightens corridor fire into a concentrated high-DPS stream.
    readonly focus?: boolean;
    // Optional continuous stick vector in [-1, 1] (clamped to unit disk in
    // motion.ts). When non-zero, overrides the 4 boolean directions so analog
    // gamepads get 360° heading and proportional speed/thrust.
    readonly sx?: number;
    readonly sy?: number;
    /** Where the right stick points the gun; unset = the gun aims by itself. */
    readonly ax?: number;
    readonly ay?: number;
  };
}

export type Msg =
  | { readonly kind: "tick"; readonly steps: number; readonly now: number }
  | { readonly kind: "launch"; readonly dir: "a" | "b" | "c" | "d" }
  | { readonly kind: "drop"; readonly x: number; readonly y: number }
  | { readonly kind: "rally"; readonly x: number; readonly y: number }
  | { readonly kind: "replenish" }
  | { readonly kind: "reset" }
  | { readonly kind: "control"; readonly shipId: number | null }
  | {
      readonly kind: "controlKeys";
      readonly up: boolean;
      readonly down: boolean;
      readonly left: boolean;
      readonly right: boolean;
      readonly space: boolean;
      readonly focus?: boolean;
      readonly sx?: number;
      readonly sy?: number;
      /** Where the right stick points the gun; unset = the gun aims by itself. */
      readonly ax?: number;
      readonly ay?: number;
    }
  | { readonly kind: "controlModel"; readonly model: ControlModel }
  | { readonly kind: "action"; readonly actionId: number }
  | { readonly kind: "cycleTarget"; readonly dir: 1 | -1 }
  | { readonly kind: "arcadeSkipIntermission" }
  | { readonly kind: "nextStage" }
  | { readonly kind: "pickAugment"; readonly id: OfferId };

export type { Mutable } from "~/engine/entities";
