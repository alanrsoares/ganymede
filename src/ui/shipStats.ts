// Ship-stats read model: one place that answers "what does the HUD say about a
// ship of archetype A at rank N" — class flavor, the L1→L5 tier notes, the
// counter relations, and the derived stat rows + trait chips shared by the
// hover inspector (shipCard.ts) and the browsable codex (codex.ts). Pure data
// + pure helpers — no live World state, no DOM. Stats come from the same
// tuning derivations the sim spawns from, so the views can never drift.

import { seen } from "~/render/palette";
import { ARCHETYPES, type Archetype, type Rgb } from "~/world";
import {
  ARC_MIN_LEVEL,
  ARCHETYPE_MODS,
  carriesArc,
  carriesMissiles,
  cruiseFor,
  DEFAULT_CONFIG,
  fireCooldownFor,
  isCarrier,
  isRecon,
  MISSILE_MIN_LEVEL,
  maxFuelFor,
  maxHpFor,
  minesFor,
} from "~/world/tuning";

// --- Per-class flavor -------------------------------------------------------
// The schematic top-down hull glyph (nose up) is derived on demand from the
// catalog geometry — see hull/silhouette.ts `hullSilhouettePath`. Kept out of
// this data so the codex/hover badges can never drift from the real hulls.
export interface ArchetypeInfo {
  label: string; // display name
  tagline: string; // one-line role hook
  blurb: string; // longer archetypal description
}

// Per-class signature accent (codex glyphs + counter web, arcade hull picker):
// green runner, cyan backbone, amber tank, pink hunter. Team-neutral — the live
// hover card tints by team color instead.
export const CLASS_TINT: Record<Archetype, string> = {
  scout: "#7cff9e",
  fighter: "#3fd8ff",
  heavy: "#ffb545",
  interceptor: "#ff6fae",
};

export const ARCHETYPE_INFO: Record<Archetype, ArchetypeInfo> = {
  scout: {
    label: "Scout",
    tagline: "fast · fragile · recon",
    blurb:
      "Fastest cruise and the lightest hull. No heavy weapons. When it strikes a base, the ships near it grow too.",
  },
  fighter: {
    label: "Fighter",
    tagline: "balanced · rapid fire · frontline",
    blurb:
      "Average speed, average hull, two quick guns. At the last rank it grows a third.",
  },
  heavy: {
    label: "Heavy",
    tagline: "armored · mines · fuel support",
    blurb:
      "Slow, heavily armored support ship. Carries 1.5× hull, lays proximity mines from rank 3, and refuels nearby allies.",
  },
  interceptor: {
    label: "Interceptor",
    tagline: "nimble · guided missiles",
    blurb:
      "Hit-and-run hunter. Above-average speed. It carries missiles before the others do. Keeps its distance while it wears down enemy aces.",
  },
};

// --- Evolution tree ---------------------------------------------------------
// One row per rank. `note` is the universal unlock; `gated`, when present,
// only lights up for the matching archetype (the class weapon tree).
export interface Tier {
  level: number;
  title: string;
  note: string;
  // Class-gated unlocks at this rank (each lights up only for its archetype).
  // A list so one rank can gate several classes at once.
  gated?: readonly { archetype: Archetype; note: string }[];
}

export const TIERS: readonly Tier[] = [
  {
    level: 1,
    title: "Bare",
    note: "stays near the others, shoots at what is near",
  },
  {
    level: 2,
    title: "Bitten",
    note: "kills and raids make it grow",
    gated: [
      {
        archetype: "fighter",
        note: "chain lightning, when nobody is at the stick",
      },
    ],
  },
  {
    level: 3,
    title: "Grown over",
    note: "the ships near it shoot at one target · at the stick, any hull can throw a missile",
    gated: [
      { archetype: "heavy", note: "proximity mines unlocked" },
      {
        archetype: "interceptor",
        note: "missiles, when nobody is at the stick",
      },
    ],
  },
  { level: 4, title: "Hollow", note: "keeps its distance" },
  { level: 5, title: "Full grown", note: "nothing left to learn" },
];

// --- Counter relations ------------------------------------------------------
// The rock-paper-scissors web, derived once from the tuning table. With a
// clean 4-cycle every class has exactly one predator, so both maps stay total.
export const COUNTERS: Record<Archetype, Archetype> = ARCHETYPES.reduce(
  (acc, a) => {
    acc[a] = ARCHETYPE_MODS[a].counters;
    return acc;
  },
  {} as Record<Archetype, Archetype>,
);

export const COUNTERED_BY: Record<Archetype, Archetype> = ARCHETYPES.reduce(
  (acc, a) => {
    acc[ARCHETYPE_MODS[a].counters] = a;
    return acc;
  },
  {} as Record<Archetype, Archetype>,
);

// --- Derived stats ----------------------------------------------------------
// An `rgb` (0..1) triple → CSS `rgba()`, with optional alpha.
export const rgbCss = (c: Rgb, a = 1) =>
  `rgba(${seen(c)
    .map((v) => Math.round(v * 255))
    .join(",")},${a})`;

// Peak multiplier on each axis across all classes, so bars normalize to the
// strongest class on that axis (a comparison, not an absolute).
const PEAK = {
  speed: Math.max(...Object.values(ARCHETYPE_MODS).map((m) => m.speed)),
  hp: Math.max(...Object.values(ARCHETYPE_MODS).map((m) => m.hp)),
  fuel: Math.max(...Object.values(ARCHETYPE_MODS).map((m) => m.fuel)),
  fire: Math.max(...Object.values(ARCHETYPE_MODS).map((m) => 1 / m.fire)),
};

// One HUD gauge row: `norm` (0..1, relative to the strongest class on the
// axis) drives the meter fill; `text` is the sim-accurate formatted readout.
export interface StatRow {
  key: "hull" | "speed" | "fire" | "fuel";
  norm: number;
  text: string;
}

export interface ShipStats {
  rows: readonly StatRow[];
  traits: readonly string[];
}

/**
 * Everything the HUD says about a ship of archetype `a` at rank `lvl`. Both
 * ship views render these rows/chips verbatim; live per-ship extras (shield)
 * stay with the caller.
 */
export const statsFor = (a: Archetype, lvl: number): ShipStats => {
  const mod = ARCHETYPE_MODS[a];
  const mines = minesFor(a, lvl);
  const pct = (v: number) => Math.round(v * 100);
  const at = (unlocked: boolean, label: string, level: number, soon = label) =>
    unlocked ? label : `${soon} from rank ${level}`;
  // [predicate, label] pairs — filtered to what applies, so this reads as data
  // rather than a branch pile (keeps cognitive complexity in check).
  const candidates: readonly [boolean, string][] = [
    [mines > 0, `${mines} mines`],
    [mines === 0 && mod.mines, "mines from rank 3"],
    [
      carriesMissiles(a),
      // At the stick it has them from the first rank; only alone does it wait.
      at(
        lvl >= MISSILE_MIN_LEVEL,
        "missiles",
        MISSILE_MIN_LEVEL,
        "auto missiles",
      ),
    ],
    [mod.rammer, "rams ships and bases"],
    // The piloted ship never fires it.
    [carriesArc(a), at(lvl >= ARC_MIN_LEVEL, "auto chain arc", ARC_MIN_LEVEL)],
    [isCarrier(a), "refuels allies"],
    [isRecon(a), "its raids feed the others"],
    [mod.meleeResist > 0, `${pct(mod.meleeResist)}% melee armor`],
    [mod.pierceArmor > 0, `${pct(mod.pierceArmor)}% pierce armor`],
  ];
  return {
    rows: [
      { key: "hull", norm: mod.hp / PEAK.hp, text: String(maxHpFor(a, lvl)) },
      {
        key: "speed",
        norm: mod.speed / PEAK.speed,
        text: cruiseFor(a, lvl).toFixed(2),
      },
      // Volleys a second at 100% speed. A fuller bar and a higher number both
      // mean quicker.
      {
        key: "fire",
        norm: 1 / mod.fire / PEAK.fire,
        text: `${(DEFAULT_CONFIG.tempo / fireCooldownFor(a, lvl)).toFixed(1)}/s`,
      },
      {
        key: "fuel",
        norm: mod.fuel / PEAK.fuel,
        text: String(maxFuelFor(a, lvl)),
      },
    ],
    traits: candidates.filter(([on]) => on).map(([, label]) => label),
  };
};
