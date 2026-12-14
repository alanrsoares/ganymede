// Automated static critique of procedural hull recipes against the rules in
// `.agents/skills/hull-critique/SKILL.md`: silhouette bounds, boxiness, eye
// contract, eldritch asymmetry, banking thickness, and engine anchor sync.
//
//   bun run hull:audit            # audit all ship classes
//   bun run hull:audit --strict   # exit 1 on warnings too
import { makeShipMesh } from "~/hull/bake";
import {
  classEnginesForLevel,
  HULL_TIERS,
  type HullTier,
  type PartDef,
  recipeForLevel,
  SHIP_CLASSES,
  type ShipClass,
  TIER_LEVELS,
} from "~/hull/catalog";

type Level = "error" | "warn";
interface Finding {
  readonly level: Level;
  readonly cls: ShipClass;
  readonly tier: HullTier;
  readonly part?: number;
  readonly msg: string;
}

const Y_LIMIT = 1.35;
const MIN_BANK_Z = 0.05;
const ANCHOR_TOL = 0.18;

const checkEyes = (
  cls: ShipClass,
  tier: HullTier,
  parts: readonly PartDef[],
): Finding[] => {
  const out: Finding[] = [];
  const eyes = parts
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.color === "eye");
  if (eyes.length !== 1) {
    out.push({
      level: "error",
      cls,
      tier,
      msg: `expected exactly 1 eye part, found ${eyes.length}`,
    });
    return out;
  }
  const { p, i } = eyes[0];
  if (p.prim.kind !== "orb") {
    out.push({
      level: "warn",
      cls,
      tier,
      part: i,
      msg: `eye uses ${p.prim.kind} instead of orb`,
    });
  }
  if (Math.abs(p.pos[0]) >= 0.005) {
    out.push({
      level: "warn",
      cls,
      tier,
      part: i,
      msg: `eye is off-centre (x=${p.pos[0]}); hulls should be symmetric`,
    });
  }
  return out;
};

const checkSymmetry = (
  cls: ShipClass,
  tier: HullTier,
  parts: readonly PartDef[],
): Finding[] => {
  const out: Finding[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.mirror && Math.abs(p.pos[0]) >= 0.005) {
      out.push({
        level: "warn",
        cls,
        tier,
        part: i,
        msg: `unmirrored off-centre part (x=${p.pos[0]}); set mirror: true or x=0`,
      });
    }
  }
  return out;
};

const checkPartShape = (
  cls: ShipClass,
  tier: HullTier,
  p: PartDef,
  i: number,
): Finding[] => {
  const out: Finding[] = [];
  const rot = p.rot ?? [0, 0, 0];
  const axisAligned = rot.every((r) => Math.abs(r) < 0.02);
  if (
    p.prim.kind === "slab" &&
    p.prim.tx >= 0.85 &&
    p.prim.tz >= 0.85 &&
    axisAligned
  ) {
    out.push({
      level: "warn",
      cls,
      tier,
      part: i,
      msg: "boxy slab (tx/tz >= 0.85 with no rotation)",
    });
  }
  if (p.scale[0] >= 0.6 && p.scale[2] < MIN_BANK_Z) {
    out.push({
      level: "warn",
      cls,
      tier,
      part: i,
      msg: `wide part is razor-thin (z=${p.scale[2]}); may vanish at full roll`,
    });
  }
  return out;
};

const checkBounds = (cls: ShipClass, tier: HullTier): Finding[] => {
  const mesh = makeShipMesh(cls, TIER_LEVELS[tier]);
  let minY = Infinity;
  let maxY = -Infinity;
  let maxX = 0;
  for (let i = 0; i < mesh.data.length; i += 9) {
    maxX = Math.max(maxX, Math.abs(mesh.data[i] ?? 0));
    const y = mesh.data[i + 1] ?? 0;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const out: Finding[] = [];
  if (Math.max(Math.abs(minY), Math.abs(maxY)) > Y_LIMIT) {
    out.push({
      level: "warn",
      cls,
      tier,
      msg: `Y extent [${minY.toFixed(2)}, ${maxY.toFixed(2)}] exceeds ±${Y_LIMIT} hitbox budget`,
    });
  }
  if (maxX > 1.55) {
    out.push({
      level: "warn",
      cls,
      tier,
      msg: `half-width ${maxX.toFixed(2)} is very wide relative to length`,
    });
  }
  return out;
};

const checkEngines = (
  cls: ShipClass,
  tier: HullTier,
  parts: readonly PartDef[],
): Finding[] => {
  const out: Finding[] = [];
  const anchors = classEnginesForLevel(cls, TIER_LEVELS[tier]);
  if (anchors.length === 0) {
    out.push({ level: "error", cls, tier, msg: "no engine anchors defined" });
    return out;
  }
  const nozzles = parts
    .filter((p) => p.color === "acid")
    .flatMap((p) =>
      p.mirror ? [p.pos, [-p.pos[0], p.pos[1], p.pos[2]] as const] : [p.pos],
    );
  for (const a of anchors) {
    const matched = nozzles.some(
      (n) =>
        Math.hypot(n[0] - a.pos[0], n[1] - a.pos[1], n[2] - a.pos[2]) <=
        ANCHOR_TOL,
    );
    if (!matched) {
      out.push({
        level: "error",
        cls,
        tier,
        msg: `engine anchor [${a.pos.join(", ")}] has no nearby acid nozzle part`,
      });
    }
  }
  return out;
};

const auditClassTier = (cls: ShipClass, tier: HullTier): Finding[] => {
  const parts = recipeForLevel(cls, TIER_LEVELS[tier]);
  const findings: Finding[] = [
    ...checkEyes(cls, tier, parts),
    ...checkSymmetry(cls, tier, parts),
    ...checkBounds(cls, tier),
    ...checkEngines(cls, tier, parts),
  ];
  for (let i = 0; i < parts.length; i++) {
    findings.push(...checkPartShape(cls, tier, parts[i], i));
  }
  if (parts.length < 8 || parts.length > 24) {
    findings.push({
      level: "warn",
      cls,
      tier,
      msg: `part count ${parts.length} outside recommended 8..24 range`,
    });
  }
  return findings;
};

const strict = process.argv.includes("--strict");
const all = SHIP_CLASSES.flatMap((cls) =>
  HULL_TIERS.flatMap((tier) => auditClassTier(cls, tier)),
);

for (const cls of SHIP_CLASSES) {
  for (const tier of HULL_TIERS) {
    const lvl = TIER_LEVELS[tier];
    const items = all.filter((f) => f.cls === cls && f.tier === tier);
    const count = recipeForLevel(cls, lvl).length;
    const engines = classEnginesForLevel(cls, lvl).length;
    if (items.length === 0) {
      console.log(
        `✓ ${cls} L${lvl} (${count} parts, ${engines} engines) — clean`,
      );
      continue;
    }
    console.log(`! ${cls} L${lvl} (${count} parts, ${engines} engines)`);
    for (const f of items) {
      const loc = f.part !== undefined ? ` part[${f.part}]` : "";
      console.log(`  [${f.level}]${loc} ${f.msg}`);
    }
  }
}

const errors = all.filter((f) => f.level === "error").length;
const warns = all.filter((f) => f.level === "warn").length;
console.log(`\nSummary: ${errors} error(s), ${warns} warning(s)`);
if (errors > 0 || (strict && warns > 0)) process.exit(1);
