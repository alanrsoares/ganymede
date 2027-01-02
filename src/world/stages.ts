// Hand-authored scroll stages (#30). Data, not a generator: the whole file is
// one literal per stage, so editing the stage is editing the thing the pilot
// actually flies rather than the rules that produce it.
//
// Distances are cells from the stage start (SCROLL_RATE cells per generation),
// and x runs 0..SCROLL_FIELD_W across the corridor. The pacing below is the
// standard shmup shape — read the formation, dodge it, then read two at once —
// and every number in it is a guess until it has been flown.

// Formation rewards: a wiped formation leaves its power-up where the last of it
// died. Which formations pay out — and with what — is level design, not a roll:
// the spread emitters are the ones worth stopping to clear, so they are the
// ones that pay. A core is worth a weapon level for the whole campaign, so it
// comes from a weak formation that nearly every pilot shoots down.
import { doorLanding } from "./breath";
import {
  BYAKHEE,
  base,
  DARK_YOUNG,
  ENEMY_AEGIS,
  ENEMY_BASTION,
  ENEMY_CALLER,
  ENEMY_CYCLONE,
  ENEMY_LANCER,
  ENEMY_LEECH,
  ENEMY_LOTUS,
  ENEMY_REAPER,
  ENEMY_SEER,
  ENEMY_VEIL,
  ENEMY_WASP,
  ENEMY_WEAVER,
  SHOGGOTH,
  wave,
} from "./enemies";
import { looksWith } from "./hound";
import {
  CORE_KIND,
  type ColumnVolley,
  DRONE_KIND,
  type FortSpec,
  HEAL_KIND,
  type MiniBossSpec,
  MUSTER_KIND,
  OVERCHARGE_KIND,
  SHIELD_KIND,
  SIGIL_KIND,
  type StageBone,
  type StageScript,
  type World,
} from "./types";

// Enemy bases. The guns name the danger: each wears the body of its emitter, so
// a base is a set of shots the pilot has met, fixed in one shape. Keep a base
// under 80 cells deep, and clear of a flip or the end of a stage by the depth of
// the window, or the scroll stops with it on screen (stage-forts.test.ts).

const BONE_PICKET: FortSpec = {
  name: "Bone Picket",
  body: "picket",
  hp: 12,
  radius: 13,
  guns: [
    { dx: -62, dy: 14, hull: "fighter", level: 2, emitter: "aimed-fan" },
    { dx: 62, dy: 14, hull: "fighter", level: 2, emitter: "aimed-fan" },
  ],
};

const OSSUARY: FortSpec = {
  name: "Ossuary",
  body: "ossuary",
  hp: 16,
  radius: 14,
  guns: [
    { dx: -70, dy: 0, hull: "fighter", level: 2, emitter: "spread" },
    { dx: 0, dy: 42, hull: "heavy", level: 2, emitter: "ring" },
    { dx: 70, dy: 0, hull: "fighter", level: 2, emitter: "spread" },
  ],
};

const COLD_HAND: FortSpec = {
  name: "The Cold Hand",
  body: "hand",
  hp: 16,
  radius: 14,
  guns: [
    { dx: -58, dy: 24, hull: "heavy", level: 2, emitter: "sweep" },
    { dx: 58, dy: 24, hull: "heavy", level: 2, emitter: "sweep" },
    { dx: 0, dy: -36, hull: "fighter", level: 3, emitter: "ring" },
  ],
};

const ANGLERLIGHT: FortSpec = {
  name: "Anglerlight",
  body: "angler",
  hp: 18,
  radius: 14,
  guns: [
    { dx: -78, dy: -10, hull: "fighter", level: 3, emitter: "aimed-fan" },
    { dx: 0, dy: 44, hull: "heavy", level: 2, emitter: "ring" },
    { dx: 78, dy: -10, hull: "fighter", level: 3, emitter: "aimed-fan" },
  ],
};

const BROOD_ALTAR: FortSpec = {
  name: "Brood Altar",
  body: "altar",
  hp: 15,
  radius: 15,
  guns: [
    { dx: -66, dy: 30, hull: "fighter", level: 2, emitter: "spread" },
    { dx: 66, dy: 30, hull: "fighter", level: 2, emitter: "spread" },
    { dx: 0, dy: -40, hull: "heavy", level: 2, emitter: "spiral" },
  ],
};

const UMBILICAL: FortSpec = {
  name: "The Umbilical",
  body: "cords",
  hp: 22,
  radius: 16,
  guns: [
    { dx: -92, dy: 0, hull: "fighter", level: 3, emitter: "curtain" },
    { dx: -44, dy: 38, hull: "heavy", level: 2, emitter: "cross" },
    { dx: 44, dy: 38, hull: "heavy", level: 2, emitter: "cross" },
    { dx: 92, dy: 0, hull: "fighter", level: 3, emitter: "aimed-fan" },
  ],
};

/** A pair of ribs that arch over the aisle, thick at the walls, with a gap of
 * `gap` cells between the tips. `at` is when the tips come on screen. */
const ribs = (at: number, r: number, gap: number): readonly StageBone[] => {
  const open = Math.asin(gap / 2 / r);
  const middle = { at: at - r, x: 240, r };
  return [
    { ...middle, root: Math.PI * 1.1, tip: Math.PI * 1.5 - open },
    { ...middle, root: Math.PI * 1.9, tip: Math.PI * 1.5 + open },
  ];
};

/** It picks a dead ship apart after the Ribcage, and it is the first mini-boss
 * that a pilot meets (migo.ts). It throws its shots itself. */
const MI_GO: MiniBossSpec = {
  name: "MI-GO",
  hull: "heavy",
  level: 3,
  skin: "migo",
  radius: 18,
  hp: 50,
  shield: 0,
  holdY: 66,
  stay: 2300,
  brood: "bud",
  phases: [
    { emitter: "aimed", hpFraction: 1, path: "pick" },
    { emitter: "aimed", hpFraction: 0.5, path: "carry" },
  ],
};

/**
 * Stage 1 ("Approach"): brisk Blue Revolver–paced vertical corridor (~90-110s)
 * with choreographed formations, distinct bullet emitters, and bullet-cancel
 * anchor kills, split by the mid-stage all-range flip and closed by the
 * multi-phase boss VALKYRIE-01.
 */
export const STAGE_ONE: StageScript = {
  name: "Approach",
  scenery: "boneyard",
  subtitle: "The first fleets died here. Their bones still drift.",
  cruise: 1240,
  length: 2290,
  entries: [
    // --- Act 1: Opening popcorn chains (fast, readable sweep targets) --------
    // The first column peels away and the second only grazes: a pilot who still
    // looks for the keys sees the threat well before it takes a life.
    {
      at: 30,
      x: 180,
      shape: "column",
      count: 5,
      hull: "scout",
      level: 1,
      path: "swoop-left",
    },
    {
      at: 110,
      x: 370,
      shape: "column",
      count: 2,
      hull: "scout",
      level: 1,
      path: "swoop-left",
    },
    {
      at: 200,
      x: 240,
      shape: "vee",
      count: 5,
      hull: "scout",
      level: 1,
      path: "sine",
    },
    {
      at: 290,
      x: 80,
      shape: "echelon",
      count: 3,
      hull: "fighter",
      level: 1,
      path: "pincer",
      emitter: "aimed-fan",
    },
    {
      at: 320,
      x: 400,
      shape: "echelon",
      count: 3,
      hull: "fighter",
      level: 1,
      path: "pincer",
      emitter: "aimed-fan",
    },

    // --- Act 1 Anchor: Hovering spread gunships between aimed bursts ---------
    // A Lancer spits at the place where the pilot stands. A small step is
    // enough, but a pilot who never steers pays a life.
    wave(380, 170, ENEMY_LANCER, { count: 1, level: 1 }),
    wave(380, 310, ENEMY_LANCER, { count: 1, level: 1 }),
    {
      at: 420,
      x: 240,
      shape: "line",
      count: 2,
      hull: "fighter",
      level: 2,
      path: "hover",
      holdY: 64,
      holdGens: 200,
      emitter: "spread",
      drop: OVERCHARGE_KIND,
    },
    // They wait until the belt is low: over it, its rocks stop their shots.
    wave(600, 170, ENEMY_LANCER, { count: 1, level: 1 }),
    wave(600, 310, ENEMY_LANCER, { count: 1, level: 1, drop: HEAL_KIND }),

    // --- Act 1 Escalation: Sweeping lanes + aimed sniper bursts --------------
    base(640, 240, BONE_PICKET, "burst", SIGIL_KIND),
    {
      at: 750,
      x: 240,
      shape: "vee",
      count: 4,
      hull: "scout",
      level: 2,
      path: "sine",
      emitter: "aimed-fan",
      drop: CORE_KIND,
    },
    {
      at: 840,
      x: 130,
      shape: "line",
      count: 2,
      hull: "interceptor",
      level: 2,
      path: "hover",
      holdY: 54,
      holdGens: 160,
      emitter: "burst",
    },
    {
      at: 870,
      x: 350,
      shape: "line",
      count: 2,
      hull: "interceptor",
      level: 2,
      path: "hover",
      holdY: 54,
      holdGens: 160,
      emitter: "burst",
    },

    // --- Act 1 Climax: Ring-emitting heavy anchor right into the flip --------
    {
      at: 998,
      x: 240,
      shape: "line",
      count: 1,
      hull: "heavy",
      level: 2,
      path: "hover",
      holdY: 62,
      holdGens: 210,
      emitter: "ring",
      drop: MUSTER_KIND,
    },
    {
      at: 1050,
      x: 80,
      shape: "column",
      count: 3,
      hull: "scout",
      level: 2,
      path: "swoop-right",
    },
    {
      at: 1110,
      x: 400,
      shape: "column",
      count: 3,
      hull: "scout",
      level: 2,
      path: "swoop-left",
    },

    // --- Act 3 (post-flip): High-energy overlapping choreography -------------
    {
      at: 1240,
      x: 100,
      shape: "column",
      count: 3,
      hull: "fighter",
      level: 1,
      path: "swoop-right",
      emitter: "aimed-fan",
    },
    {
      at: 1300,
      x: 380,
      shape: "column",
      count: 2,
      hull: "fighter",
      level: 2,
      path: "swoop-left",
      emitter: "aimed-fan",
      drop: HEAL_KIND,
    },
    {
      at: 1410,
      x: 150,
      shape: "line",
      count: 1,
      hull: "heavy",
      level: 3,
      path: "hover",
      holdY: 60,
      holdGens: 200,
      emitter: "ring",
    },
    {
      at: 1410,
      x: 330,
      shape: "line",
      count: 1,
      hull: "heavy",
      level: 3,
      path: "hover",
      holdY: 60,
      holdGens: 200,
      emitter: "ring",
      drop: OVERCHARGE_KIND,
    },
    {
      at: 1530,
      x: 240,
      shape: "vee",
      count: 5,
      hull: "fighter",
      level: 2,
      path: "sine",
      emitter: "spread",
    },
    base(1650, 240, OSSUARY, "aimed-fan", SHIELD_KIND),

    // --- Act 3 Finale: the Mi-Go on its wreck, then the last wave ------------
    // Two short columns, so that what comes next has the place to itself.
    {
      at: 1992,
      x: 70,
      shape: "column",
      count: 3,
      hull: "scout",
      level: 1,
      path: "pincer",
      emitter: "aimed-fan",
    },
    {
      at: 2020,
      x: 410,
      shape: "column",
      count: 3,
      hull: "scout",
      level: 1,
      path: "pincer",
      emitter: "aimed-fan",
    },
    // It has to wait until the last ribs are down by the pilot.
    {
      at: 2080,
      x: 240,
      shape: "line",
      count: 1,
      hull: "heavy",
      level: 3,
      path: "hover",
      mini: MI_GO,
      drop: DRONE_KIND,
    },
    {
      at: 2185,
      x: 240,
      shape: "line",
      count: 4,
      hull: "interceptor",
      level: 2,
      path: "sine",
      emitter: "burst",
    },
  ],
  // One rib to learn on, between the pilot and the first gunship. Then the
  // Ribcage: the chest of a dead leviathan, with the Ossuary where its heart was.
  // The pairs before its middle, at 1732, leave a clear shot at the guns on its
  // sides, 70 cells out.
  bones: [
    { at: 235, x: 85, r: 62, root: Math.PI * 1.2, tip: Math.PI * 1.75 },
    // The halfway fight is among these. The window stops at about 1207.
    { at: 1035, x: 140, r: 72, root: Math.PI * 1.1, tip: Math.PI * 1.7 },
    { at: 1010, x: 350, r: 72, root: Math.PI * 1.9, tip: Math.PI * 1.3 },
    ...ribs(1605, 160, 172),
    ...ribs(1670, 170, 172),
    ...ribs(1735, 170, 172),
    ...ribs(1805, 155, 90),
  ],
  // Three ways, so that the first belt only shows what one is.
  belts: [{ at: 457, ways: [90, 240, 390], size: 11, rows: 2 }],
  // The gate stands in the middle way of the belt. The star is between two ring
  // gunships: it eats their shots, so it is cover, but it pulls.
  structures: [
    { at: 430, x: 240, kind: "gate" },
    { at: 1420, x: 240, kind: "star" },
  ],
  // The flip beat (#31), sited at the stage's halfway mark: ambush enters in
  // the upper/mid arena so the pilot has space to react and flank rather than
  // taking instant contact damage at the bottom of the screen.
  flips: [
    {
      at: 1200,
      banner: "THE LOST PATROL",
      maxGens: 2640,
      offer: true,
      goesDark: true,
      spawns: [
        { x: 110, y: 45, shape: "line", count: 2, hull: "fighter", level: 2 },
        { x: 370, y: 45, shape: "line", count: 2, hull: "fighter", level: 2 },
        {
          x: 85,
          y: 115,
          shape: "echelon",
          count: 2,
          hull: "interceptor",
          level: 1,
        },
        {
          x: 395,
          y: 115,
          shape: "echelon",
          count: 2,
          hull: "interceptor",
          level: 1,
        },
      ],
    },
  ],
  boss: {
    name: "VALKYRIE-01",
    forms: ["Shrouded", "Lidless", "Burning"],
    trueName: "The Seraph",
    hull: "heavy",
    level: 5,
    skin: "seraph",
    radius: 24,
    hp: 80,
    shield: 24,
    holdY: 86,
    phases: [
      { emitter: "spread", hpFraction: 1.0, path: "prowl" },
      {
        emitter: "sweep",
        hpFraction: 0.66,
        path: "stalk",
        escort: {
          x: 240,
          shape: "line",
          count: 2,
          hull: "scout",
          level: 2,
          path: "pincer",
        },
      },
      {
        emitter: "curtain",
        hpFraction: 0.33,
        path: "lunge",
        // Two ribs to stand behind, one after the other.
        bones: [
          { at: 0, x: 170, r: 62, root: Math.PI * 1.2, tip: Math.PI * 1.75 },
          { at: 170, x: 310, r: 62, root: Math.PI * 1.8, tip: Math.PI * 1.25 },
        ],
      },
    ],
  },
};

/** He comes when the hollow wing is beaten (dagon.ts). He fires no shots, so his
 * phases have an emitter only by name. */
const FATHER_DAGON: MiniBossSpec = {
  name: "FATHER DAGON",
  hull: "heavy",
  level: 3,
  skin: "dagon",
  radius: 22,
  hp: 64,
  shield: 0,
  holdY: 74,
  stay: 3100,
  brood: "deepone",
  phases: [
    { emitter: "aimed", hpFraction: 1, path: "cling" },
    { emitter: "aimed", hpFraction: 0.5, path: "swim" },
  ],
};

/** It comes when the last squadron is beaten (hound.ts). It fires no shots. */
const HOUND: MiniBossSpec = {
  name: "HOUND OF TINDALOS",
  hull: "heavy",
  level: 3,
  skin: "hound",
  radius: 12,
  hp: 28,
  shield: 0,
  holdY: 104,
  stay: 2600,
  brood: "hound",
  phases: [
    {
      emitter: "aimed",
      hpFraction: 1,
      path: "pounce",
      looks: looksWith(0, 1, 2),
    },
    {
      emitter: "aimed",
      hpFraction: 0.5,
      path: "pounce",
      looks: looksWith(1, 0, 1),
    },
  ],
};

/** It plays in the aisle of the court (piper.ts). It fires no shots. */
const PIPER: MiniBossSpec = {
  name: "PIPER OF AZATHOTH",
  hull: "heavy",
  level: 3,
  skin: "piper",
  radius: 18,
  hp: 125,
  shield: 0,
  holdY: 72,
  stay: 3100,
  brood: "dancer",
  phases: [
    { emitter: "aimed", hpFraction: 1, path: "play" },
    { emitter: "aimed", hpFraction: 0.5, path: "play" },
  ],
};

/**
 * Stage 2 ("Orbital Trench"): escalates with crafted Bastion cross-fortresses,
 * Cyclone pinwheel mini-bosses, Lancer dive-snipers, and Reaper shotgun
 * flankers, culminating in the 4-phase boss HYPERION-02.
 */
export const STAGE_TWO: StageScript = {
  name: "Orbital Trench",
  scenery: "trench",
  subtitle: "Cut into the ice by something with many hands.",
  cruise: 1240,
  quiet: [1725, 2025],
  length: 2640,
  kit: { weapon: 2, rank: 3 },
  // Somebody built it to keep the way shut, so it stands where the city starts.
  // Right after the halfway fight: a tall window must lose it before the Door.
  structures: [{ at: 1190, x: 240, kind: "gate" }],
  breath: 240,
  // The ice shuts it as it comes, and opens it again above the pilot. `at` moves
  // only by whole breaths, 125 cells.
  belts: [{ at: 145, ways: [150, 330], size: 13, rows: 2, breathes: true }],
  landing: doorLanding(1700),
  entries: [
    // --- Act 1: Dive-snipers + pincer Wasps, then two breaths with few enemies
    wave(30, 140, ENEMY_LANCER),
    wave(35, 340, ENEMY_LANCER),
    wave(100, 40, ENEMY_WASP, { path: "pincer", count: 3 }),
    wave(125, 440, ENEMY_WASP, { path: "pincer", count: 3 }),
    wave(300, 90, ENEMY_WASP, {
      path: "swoop-right",
      count: 3,
      drop: CORE_KIND,
    }),
    wave(410, 390, ENEMY_WASP, {
      path: "swoop-left",
      count: 3,
      drop: OVERCHARGE_KIND,
    }),

    // --- Act 1 Escalation: Weaver curtains + Reaper shotgun flankers ---------
    base(540, 240, COLD_HAND, "burst", SHIELD_KIND),
    wave(660, 80, ENEMY_REAPER, { level: 2 }),
    wave(700, 400, ENEMY_REAPER, { level: 2 }),
    wave(740, 120, ENEMY_CALLER, { calls: SHOGGOTH, drop: OVERCHARGE_KIND }),
    wave(810, 240, ENEMY_AEGIS, { count: 3, shape: "vee" }),

    // --- Act 1 Climax: Cyclone pinwheel mini-boss before the flip ------------
    wave(940, 240, ENEMY_CYCLONE, { drop: MUSTER_KIND }),
    wave(1020, 100, ENEMY_LEECH),
    wave(1080, 380, ENEMY_LEECH),

    // --- Act 3 (post-flip): High-tempo crafted combinations ------------------
    wave(1260, 90, ENEMY_REAPER),
    wave(1310, 390, ENEMY_REAPER),
    wave(1400, 150, ENEMY_BASTION),
    wave(1400, 330, ENEMY_BASTION, { drop: OVERCHARGE_KIND }),
    wave(1520, 240, ENEMY_WASP, {
      count: 5,
      shape: "vee",
      path: "sine",
      level: 2,
      emitter: "aimed-fan",
    }),

    // --- Act 3 Finale: past the Door, a quiet drift, then into HYPERION-02 ---
    base(2035, 240, ANGLERLIGHT, "shotgun", SIGIL_KIND),
    wave(2200, 240, ENEMY_CYCLONE, { drop: DRONE_KIND }),
    wave(2285, 95, ENEMY_SEER),
    wave(2325, 385, ENEMY_SEER),
    wave(2405, 130, ENEMY_REAPER),
    wave(2455, 350, ENEMY_REAPER),
    wave(2540, 240, ENEMY_LANCER, { count: 3, shape: "vee", level: 2 }),
  ],
  flips: [
    {
      at: 1180,
      banner: "THE HOLLOW WING",
      maxGens: 2640,
      offer: true,
      mini: FATHER_DAGON,
      spawns: [
        {
          x: 240,
          y: 45,
          shape: "vee",
          count: 3,
          hull: "interceptor",
          level: 1,
        },
        { x: 90, y: 115, shape: "line", count: 2, hull: "fighter", level: 1 },
        { x: 390, y: 115, shape: "line", count: 2, hull: "fighter", level: 1 },
      ],
    },
  ],
  boss: {
    name: "HYPERION-02",
    forms: ["Sleeper", "Waker", "Crowned"],
    trueName: "The Dreamer",
    hull: "heavy",
    level: 5,
    skin: "dreamer",
    radius: 28,
    hp: 108,
    shield: 30,
    holdY: 92,
    phases: [
      { emitter: "cross", hpFraction: 1.0, path: "stalk" },
      {
        emitter: "shotgun",
        hpFraction: 0.72,
        path: "lunge",
        escort: {
          x: 240,
          shape: "line",
          count: 2,
          hull: "scout",
          level: 2,
          path: "pincer",
        },
      },
      { emitter: "vortex", hpFraction: 0.45, path: "orbit" },
      { emitter: "vortex", out: "ring", hpFraction: 0.22, path: "prowl" },
    ],
  },
};

/**
 * Stage 3 ("Ganymede Core"): high-intensity finale combining dual Bastion
 * cross-locks, Cyclone + Lotus bullet-cancel arenas, Ace Squadron flip, and
 * the 5-phase final boss NEMESIS-03.
 */
export const STAGE_THREE: StageScript = {
  name: "Ganymede Core",
  scenery: "womb",
  subtitle: "There is no core. Only an eye, half asleep.",
  cruise: 1240,
  length: 2310,
  kit: { weapon: 3, rank: 4 },
  // Before the first enemy, so the new body opens at the start of the cruise.
  choice: -1228,
  // The first look is slow, before the first enemy and after the first memo. The
  // second falls between the shots of the two Lotuses, and the third on the belt:
  // a rock of it is cover, once.
  looks: [
    { at: 172, warn: 104 },
    { at: 985, warn: 62 },
    { at: 1275, warn: 90 },
  ],
  belts: [{ at: 1200, ways: [120, 300], size: 16, rows: 1 }],
  // The Blink: the window stops under the eye. Each look is faster, and the last
  // two come as a pair. The light of one is out before a pilot has to cross it to
  // leave the next, or a wall would be a trap.
  landing: {
    at: 1700,
    gens: 580,
    orders: [],
    looks: [
      { at: 110, warn: 70 },
      { at: 225, warn: 60 },
      { at: 330, warn: 52 },
      { at: 425, warn: 46 },
      { at: 485, warn: 46 },
    ],
  },
  entries: [
    // --- Act 1: Twin pincer ambush + early Bastion gate ----------------------
    // They close along the walls, so the first fans can be seen coming.
    wave(230, 40, ENEMY_WASP, { path: "pincer", emitter: "aimed-fan" }),
    wave(255, 440, ENEMY_WASP, { path: "pincer", emitter: "aimed-fan" }),
    wave(280, 150, ENEMY_LANCER, { level: 1 }),
    wave(315, 330, ENEMY_LANCER, { level: 1 }),
    wave(355, 130, ENEMY_BASTION),
    wave(355, 350, ENEMY_BASTION, { drop: OVERCHARGE_KIND }),
    wave(440, 240, ENEMY_WASP, {
      count: 5,
      shape: "vee",
      path: "sine",
      level: 2,
      drop: CORE_KIND,
    }),

    // --- Act 1 Escalation: Cyclone center + Reaper flanks --------------------
    base(520, 240, BROOD_ALTAR, "shotgun", SIGIL_KIND),
    wave(600, 75, ENEMY_LEECH),
    wave(650, 405, ENEMY_LEECH),
    wave(760, 110, ENEMY_WEAVER, { level: 3 }),
    wave(760, 370, ENEMY_WEAVER, { level: 3 }),

    // --- Act 1 Climax: Twin Lotus bullet-cancel harvest before the flip ------
    wave(910, 150, ENEMY_LOTUS),
    wave(910, 330, ENEMY_LOTUS, { drop: MUSTER_KIND }),
    wave(1020, 240, ENEMY_LANCER, { count: 3, shape: "vee", level: 3 }),
    // These are still here when the halfway fight opens, so they are light.
    wave(1090, 100, ENEMY_WASP, { path: "swoop-right" }),
    wave(1120, 380, ENEMY_WASP, { path: "swoop-left" }),

    // --- Act 3 (post-flip): Layered fortress gauntlet ------------------------
    wave(1312, 100, ENEMY_WASP, {
      path: "swoop-right",
      level: 2,
      emitter: "aimed-fan",
    }),
    wave(1325, 380, ENEMY_WASP, {
      path: "swoop-left",
      level: 2,
      emitter: "aimed-fan",
    }),
    wave(1400, 370, ENEMY_CALLER, { calls: DARK_YOUNG, drop: OVERCHARGE_KIND }),
    wave(1425, 240, ENEMY_CYCLONE),
    wave(1500, 130, ENEMY_REAPER),
    wave(1540, 350, ENEMY_REAPER),

    // --- Past the Blink: the last base, then dual Cyclones into NEMESIS-03 ---
    base(1725, 240, UMBILICAL, "burst", SHIELD_KIND),
    wave(1830, 240, ENEMY_VEIL),
    wave(1880, 145, ENEMY_CYCLONE),
    wave(1880, 335, ENEMY_CYCLONE, { drop: DRONE_KIND }),
    wave(2010, 90, ENEMY_SEER),
    wave(2070, 390, ENEMY_SEER),
    wave(2220, 240, ENEMY_LANCER, { count: 3, shape: "line", level: 3 }),
  ],
  // Each stands in the middle, so the beams sweep the wings of the next wave.
  structures: [
    { at: 215, x: 240, kind: "pulsar" },
    { at: 1800, x: 240, kind: "pulsar" },
  ],
  flips: [
    {
      at: 1180,
      banner: "THE LAST SQUADRON",
      maxGens: 2640,
      offer: true,
      mini: HOUND,
      looks: Array.from({ length: 10 }, (_, i) => ({
        at: 120 + i * 260,
        warn: 60,
      })),
      spawns: [
        { x: 240, y: 45, shape: "line", count: 2, hull: "heavy", level: 1 },
        {
          x: 85,
          y: 115,
          shape: "line",
          count: 2,
          hull: "interceptor",
          level: 2,
        },
        {
          x: 395,
          y: 115,
          shape: "line",
          count: 2,
          hull: "interceptor",
          level: 2,
        },
      ],
    },
  ],
  boss: {
    name: "NEMESIS-03",
    forms: ["Furled", "Open", "Alight"],
    trueName: "The Elder",
    hull: "heavy",
    level: 5,
    skin: "elder",
    radius: 30,
    hp: 110,
    shield: 35,
    holdY: 94,
    phases: [
      { emitter: "spiral", hpFraction: 1.0, path: "orbit" },
      {
        emitter: "sweep",
        hpFraction: 0.78,
        path: "stalk",
        escort: {
          x: 240,
          shape: "line",
          count: 2,
          hull: "interceptor",
          level: 2,
          path: "dive",
          emitter: "burst",
        },
      },
      { emitter: "vortex", hpFraction: 0.56, path: "prowl" },
      {
        emitter: "curtain",
        hpFraction: 0.36,
        path: "lunge",
        escort: {
          x: 240,
          shape: "line",
          count: 2,
          hull: "scout",
          level: 2,
          path: "pincer",
        },
        looks: [{ at: 30, warn: 60 }],
      },
      {
        emitter: "ring",
        hpFraction: 0.18,
        path: "orbit",
        looks: [{ at: 170, warn: 60 }],
      },
    ],
  },
};

/** Rows from the obelisks of one side, at a place on the walk. */
const columns = (at: number, side: ColumnVolley["side"]): ColumnVolley => ({
  at,
  side,
  fill: 78,
  fire: 60,
});

/**
 * Stage 4 ("The Black Court"): what the lock held (docs/black-court.md). A
 * procession with no all-range beat, a landing where CONTROL gives its last
 * orders, then the 5-phase final boss CONTROL, which changes its whole body and
 * its whole attack with every mask.
 */
export const STAGE_FOUR: StageScript = {
  name: "The Black Court",
  scenery: "court",
  subtitle: "The lock is open. You were ordered to open it.",
  cruise: 1240,
  length: 2240,
  kit: { weapon: 4, rank: 4 },
  // For a run that starts here. A campaign has chosen on the stage before.
  choice: -1228,
  entries: [
    // --- The procession: ranks in step, both sides of the aisle --------------
    wave(120, 110, ENEMY_LANCER, { drop: CORE_KIND }),
    wave(120, 370, ENEMY_LANCER),
    wave(220, 240, ENEMY_VEIL, { drop: SHIELD_KIND }),
    // Rank 2 here took the first life of every scout.
    wave(310, 90, ENEMY_WASP, {
      path: "swoop-right",
      count: 5,
      emitter: "aimed-fan",
    }),
    wave(340, 390, ENEMY_WASP, {
      path: "swoop-left",
      count: 5,
      emitter: "aimed-fan",
    }),
    wave(420, 110, ENEMY_LANCER),
    wave(420, 370, ENEMY_LANCER),

    // --- The priests: a brain on each side, a wheel between them -------------
    wave(500, 100, ENEMY_SEER),
    wave(500, 380, ENEMY_SEER, { drop: OVERCHARGE_KIND }),
    wave(600, 240, ENEMY_CYCLONE, { drop: CORE_KIND }),
    // Their servants cross the aisle in front, so the middle is not a rest.
    wave(670, 140, ENEMY_SEER, { count: 3, path: "swoop-right" }),
    wave(720, 75, ENEMY_LEECH),
    wave(740, 405, ENEMY_LEECH),

    // --- The seal: a singer in the middle, and lines that cross in front -----
    wave(850, 240, ENEMY_CALLER, { calls: BYAKHEE, drop: SHIELD_KIND }),
    wave(890, 340, ENEMY_SEER, { count: 3, path: "swoop-left" }),
    wave(980, 140, ENEMY_WASP, { count: 5, path: "swoop-right" }),

    // --- The guard: a wall, while one side of the aisle fires at a time ------
    wave(1180, 140, ENEMY_BASTION),
    wave(1180, 340, ENEMY_BASTION, { drop: DRONE_KIND }),
    // One pair, then the other: with all four at once, a slow hull in the middle
    // had no way out of their volleys.
    wave(1370, 100, ENEMY_REAPER, { level: 4 }),
    wave(1410, 380, ENEMY_REAPER, { level: 4 }),
    wave(1480, 240, ENEMY_WASP, { count: 5, path: "pincer" }),

    // --- The last offering ---------------------------------------------------
    {
      at: 1570,
      x: 240,
      shape: "line",
      count: 1,
      hull: "heavy",
      level: 3,
      mini: PIPER,
      drop: CORE_KIND,
    },
    wave(1710, 240, ENEMY_LANCER, {
      count: 5,
      shape: "vee",
      level: 3,
      drop: SHIELD_KIND,
    }),
  ],
  // The last light, between the seal and the guard.
  structures: [{ at: 1080, x: 240, kind: "gate" }],
  columns: [
    columns(1250, "left"),
    columns(1330, "right"),
    columns(1440, "left"),
    columns(1520, "right"),
  ],
  landing: {
    at: 1940,
    gens: 1420,
    orders: [
      { at: 230, side: "right", fill: 78, fire: 60 },
      { at: 430, side: "left", fill: 78, fire: 60 },
      { at: 630, side: "right", fill: 78, fire: 60 },
      // The lie: the voice says left.
      { at: 830, side: "left", fill: 78, fire: 60 },
      // No voice, and faster. Only the light is left.
      { at: 1080, side: "right", fill: 56, fire: 40 },
      { at: 1240, side: "left", fill: 56, fire: 40 },
    ],
  },
  boss: {
    name: "CONTROL",
    forms: ["Pharaoh", "Yellow Monk", "Howler"],
    trueName: "Nyarlathotep",
    hull: "heavy",
    level: 5,
    skin: "chaos",
    radius: 24,
    hp: 190,
    shield: 40,
    holdY: 98,
    phases: [
      // The Pharaoh gives orders: slow and exact.
      { emitter: "rank", hpFraction: 1.0, path: "prowl" },
      {
        emitter: "flail",
        hpFraction: 0.82,
        path: "stalk",
        escort: {
          x: 240,
          shape: "line",
          count: 2,
          hull: "fighter",
          level: 2,
          path: "pincer",
        },
      },
      // The Yellow Monk prays, and the light goes. It stays high: an orbit would
      // bring its body down on a pilot who stands in the light.
      { emitter: "doors", hpFraction: 0.6, path: "prowl" },
      { emitter: "teeth", hpFraction: 0.4, path: "stalk" },
      // The Howler gives no orders. It only ruins.
      { emitter: "ruin", hpFraction: 0.2, path: "lunge" },
    ],
  },
};

export const STAGES: readonly StageScript[] = [
  STAGE_ONE,
  STAGE_TWO,
  STAGE_THREE,
  STAGE_FOUR,
];

/**
 * The stage a cleared run flies next. Null while the run is live, after a
 * game over, on the last stage, and for a script that is not in the roster.
 */
export const nextStage = (world: World): StageScript | null => {
  const cfg = world.config.run;
  if (!cfg?.stage || !world.run?.over || world.winner !== cfg.playerTeam) {
    return null;
  }
  const i = STAGES.indexOf(cfg.stage);
  return i < 0 ? null : (STAGES[i + 1] ?? null);
};
