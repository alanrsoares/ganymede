// Render a multi-angle + tiny-scale hull critique contact sheet via headless
// WebGPU (`vgpu/node`). Columns per row (matching `hull-critique` checks):
//   1. Top-down (in-game 28° tilt, cyan tint)
//   2. 3/4 Hero (44° tilt, 34° roll)
//   3. Banked (24° tilt, 72° roll — checks edge-on thinness)
//   4. Mono (28° tilt, neutral white tint — checks shape without palette)
//   5. Tiny scale strip (16px / 24px / 36px — the in-game squint test)
//
//   bun run hull:sheet              # all 4 classes (L1) -> /tmp/hull-sheet.png
//   bun run hull:sheet heavy        # single class
//   bun run hull:sheet horrors      # stage enemies and bosses
//   bun run hull:sheet bosses --levels   # boss mutations
//   bun run hull:sheet bosses --levels --moult   # each form as it arrives
//   bun run hull:sheet --levels     # all 4 classes × L1 / L3 / L5 progression
//   bun run hull:sheet --pilot [class]   # what the pilot grows, see pilotRows
//   bun run hull:sheet seraph --veil      # it takes its wings from its face
//   OUT=docs/hull-sheet.png CELL=320 bun run hull:sheet
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { makeHullMesh, makePilotMesh } from "~/hull/bake";
import {
  HULL_TIERS,
  SHIP_CLASSES,
  type ShipClass,
  TIER_LEVELS,
} from "~/hull/catalog";
import { GEAR_CHANNELS, type Gear, shownSpans } from "~/hull/gear";
import { GREAT_HORRORS, HORROR_IDS } from "~/hull/horrors";
import { HULL_IDS, type HullId, isHorror } from "~/hull/ids";
import { type Mesh, meshStride, type Span } from "~/render/mesh";
import type { InstanceLayout } from "~/render/mesh-pass";
import { PILOT_LAYOUT, SHIP_LAYOUT } from "~/render/overlay/frame";
import { moultPose } from "~/render/overlay/horror-pose";
import { type LightCycle, type PathId, pathsOf } from "~/world";
import { growGear } from "~/world/gear";
import { blitRgba, downsampleRgba, encodePng } from "./lib/png";
import {
  type AngleSpec,
  CYAN,
  kitOf,
  openStudio,
  packInstance as pack,
} from "./lib/studio";

const CELL = Number(process.env.CELL ?? 160);
const PAD = 12;
const SS = 2;
const RENDER_SIZE = CELL * SS;
const MONO: readonly [number, number, number] = [1, 1, 1];
const BG: readonly [number, number, number, number] = [7, 13, 18, 255];
const CELL_BG: readonly [number, number, number, number] = [12, 22, 30, 255];

const deg = (d: number) => (d * Math.PI) / 180;
const kit = await kitOf();

const ANGLES: readonly AngleSpec[] = [
  { tilt: deg(28), roll: deg(8), rgb: CYAN }, // Top-down in-game
  { tilt: deg(44), roll: deg(34), rgb: CYAN }, // 3/4 hero
  { tilt: deg(24), roll: deg(72), rgb: CYAN }, // Full bank edge check
  { tilt: deg(28), roll: deg(12), rgb: MONO }, // Mono tint check
];

// --motion: half a cycle at rest, then coiled for a shot, then sliding right.
const MOTION: readonly AngleSpec[] = [
  { clock: 0 },
  { clock: 1.6 },
  { clock: 3.2, gaze: 1.2 },
  { clock: 3.4, clench: 1 },
  { clock: 4.4, dragX: -0.8, gaze: -1.2 },
].map((pose) => ({ tilt: deg(28), roll: 0, rgb: CYAN, pose }));

// --moult: a boss changing into the form of its row, start to finish.
const MOULT: readonly AngleSpec[] = [0.12, 0.34, 0.5, 0.62, 0.74, 0.88].map(
  (t) => {
    const { clench, heat } = moultPose(t);
    return {
      tilt: deg(28),
      roll: 0,
      rgb: CYAN,
      pose: { clock: t * 3, clench, heat, moult: 1 - t },
    };
  },
);

// --veil: the Seraph takes its wings from its face.
const VEIL: readonly AngleSpec[] = [1, 0.75, 0.5, 0.25, 0].map((veil) => ({
  tilt: deg(28),
  roll: 0,
  rgb: CYAN,
  pose: { clock: 0, veil },
}));

const TINY_RADII = [9, 14, 22] as const;

const maxExtentOf = (data: Float32Array, stride: number): number => {
  let m = 0.001;
  for (let i = 0; i < data.length; i += stride) {
    const r = Math.max(
      Math.abs(data[i] ?? 0),
      Math.abs(data[i + 1] ?? 0),
      Math.abs(data[i + 2] ?? 0),
    );
    if (r > m) m = r;
  }
  return m;
};

const packInstance = (
  x: number,
  y: number,
  radius: number,
  spec: AngleSpec,
  heading: number,
): Float32Array => pack(kit, { x, y, radius, heading }, spec);

const fillRect = (
  buf: Uint8Array,
  w: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  rgba: readonly [number, number, number, number],
): void => {
  for (let y = y0; y < y0 + rh; y++) {
    for (let x = x0; x < x0 + rw; x++) {
      const i = (y * w + x) * 4;
      buf[i] = rgba[0];
      buf[i + 1] = rgba[1];
      buf[i + 2] = rgba[2];
      buf[i + 3] = rgba[3];
    }
  }
};

const tinyStripInstances = (heading: number): Float32Array => {
  const stride = SHIP_LAYOUT.floats;
  const out = new Float32Array(stride * TINY_RADII.length);
  const spec = ANGLES[0];
  const ys = [RENDER_SIZE * 0.2, RENDER_SIZE * 0.48, RENDER_SIZE * 0.8];
  for (let i = 0; i < TINY_RADII.length; i++) {
    out.set(
      packInstance(
        RENDER_SIZE / 2,
        ys[i] ?? RENDER_SIZE / 2,
        TINY_RADII[i] * SS,
        spec,
        heading,
      ),
      i * stride,
    );
  }
  return out;
};

interface Tile {
  readonly instances: Float32Array;
  readonly count: number;
  readonly pose?: AngleSpec["pose"];
  /** Unset, the whole mesh. */
  readonly spans?: readonly Span[];
}
interface Row {
  readonly name: string;
  readonly cls: HullId;
  readonly level: number;
  readonly mesh: Mesh;
  readonly layout: InstanceLayout<string>;
  readonly tiles: readonly Tile[];
}

const MIDDLE = RENDER_SIZE / 2;

const hullRow = (cls: HullId, level: number): Row => {
  // Ships stand nose up; horrors come at the pilot nose down.
  const heading = isHorror(cls) ? 0 : Math.PI;
  const mesh = makeHullMesh(cls, level);
  const radius =
    (RENDER_SIZE * 0.42) / maxExtentOf(mesh.data, meshStride(mesh));
  return {
    name: `${cls}:L${level}`,
    cls,
    level,
    mesh,
    layout: SHIP_LAYOUT,
    tiles: [
      ...views.map((spec) => ({
        instances: packInstance(MIDDLE, MIDDLE, radius, spec, heading),
        count: 1,
        pose: spec.pose,
      })),
      { instances: tinyStripInstances(heading), count: TINY_RADII.length },
    ],
  };
};

// --- --pilot: one row for each form of a hull --------------------------------
// Weapon 1, 3 and 5 from above, weapon 5 in the hero and the bank view, weapon 5
// under each power-up, and last the three levels at the size of play.

/** One scale for every form, so a hull that grew also looks bigger. */
const PILOT_RADIUS = RENDER_SIZE * 0.2;
/** Ship-local radius in play, where the pilot is about 40 px wide. */
const PLAY_RADIUS = 19 * SS;
/** The rank that a campaign has reached at each weapon level. */
const GROWN = [
  { weapon: 1, level: 2 },
  { weapon: 3, level: 4 },
  { weapon: 5, level: 5 },
] as const;
const LAST = GROWN[2];
const POWER_UPS = [
  "boostTime",
  "overchargeTime",
  "invulnTime",
  "forceFieldTime",
  "shield",
  "muster",
  "drones",
] as const;

const packPilot = (
  [y, radius]: readonly [number, number],
  spec: AngleSpec,
  { weapon, level }: (typeof GROWN)[number],
  path?: PathId,
  power?: (typeof POWER_UPS)[number],
): Float32Array => {
  const d = new Float32Array(PILOT_LAYOUT.floats);
  d.set(packInstance(MIDDLE, y, radius, spec, Math.PI).subarray(0, 16));
  const ship = {
    level,
    boostTime: 0,
    overchargeTime: 0,
    invulnTime: 0,
    forceFieldTime: 0,
    shield: 0,
    maxShield: 999,
    ...(power && { [power]: 999 }),
  } as LightCycle;
  const escort = { muster: power === "muster", drones: power === "drones" };
  const gear = growGear(ship, { weapon, path, ...escort }, 1);
  for (const c of GEAR_CHANNELS) d[PILOT_LAYOUT.idx[c]] = gear[c];
  return d;
};

const pilotRow = (cls: ShipClass, path?: PathId): Row => {
  const at = [MIDDLE, PILOT_RADIUS] as const;
  const mesh = makePilotMesh(cls);
  const one = (instances: Float32Array): Tile => {
    const held = GEAR_CHANNELS.map((c) => [c, instances[PILOT_LAYOUT.idx[c]]]);
    const gear: Gear = Object.fromEntries(held);
    return { instances, count: 1, spans: shownSpans(cls, mesh.spans, gear) };
  };
  const [above, hero, bank] = ANGLES;
  const strip = GROWN.flatMap((grown, i) => [
    ...packPilot(
      [RENDER_SIZE * (0.2 + i * 0.3), PLAY_RADIUS],
      above,
      grown,
      path,
    ),
  ]);
  return {
    name: path ?? cls,
    cls,
    level: LAST.level,
    mesh,
    layout: PILOT_LAYOUT,
    tiles: [
      ...GROWN.map((grown) => one(packPilot(at, above, grown, path))),
      ...[hero, bank].map((spec) => one(packPilot(at, spec, LAST, path))),
      ...POWER_UPS.map((p) => one(packPilot(at, above, LAST, path, p))),
      { instances: new Float32Array(strip), count: GROWN.length },
    ],
  };
};

const pilotRows = (cls: ShipClass): Row[] =>
  [undefined, ...pathsOf(cls)].map((path) => pilotRow(cls, path));

const args = process.argv.slice(2);
const views = args.includes("--veil")
  ? VEIL
  : args.includes("--moult")
    ? MOULT
    : args.includes("--motion")
      ? MOTION
      : ANGLES;
const showLevels = args.includes("--levels");
const clsArg = args.find((a) => !a.startsWith("--")) as
  | HullId
  | "horrors"
  | "bosses"
  | undefined;
const pickHulls = (arg: typeof clsArg): readonly HullId[] => {
  if (arg === "horrors") return HORROR_IDS;
  if (arg === "bosses") return GREAT_HORRORS;
  if (!arg) return SHIP_CLASSES;
  if (HULL_IDS.includes(arg)) return [arg];
  console.error(
    `No hull "${arg}". Use horrors, bosses, or: ${HULL_IDS.join(", ")}`,
  );
  process.exit(1);
};
const classes = pickHulls(clsArg);
const outPath = process.env.OUT ?? "/tmp/hull-sheet.png";

const levels = showLevels ? HULL_TIERS.map((tier) => TIER_LEVELS[tier]) : [1];
const rows: readonly Row[] = args.includes("--pilot")
  ? SHIP_CLASSES.filter((cls) => classes.includes(cls)).flatMap(pilotRows)
  : classes.flatMap((cls) => levels.map((level) => hullRow(cls, level)));

const cols = Math.max(...rows.map((row) => row.tiles.length));
const sheetW = PAD + cols * (CELL + PAD);
const sheetH = PAD + rows.length * (CELL + PAD);
const sheet = new Uint8Array(sheetW * sheetH * 4);
fillRect(sheet, sheetW, 0, 0, sheetW, sheetH, BG);

using studio = await openStudio(RENDER_SIZE);

for (const [r, row] of rows.entries()) {
  const pass = studio.pass(kit, row.cls, row.mesh, { layout: row.layout });
  const cy = PAD + r * (CELL + PAD);
  for (const [c, tile] of row.tiles.entries()) {
    const cx = PAD + c * (CELL + PAD);
    fillRect(sheet, sheetW, cx, cy, CELL, CELL, CELL_BG);
    studio.bend(kit, row.cls, row.level, tile.pose);
    const raw = await studio.shoot(pass, tile);
    const image = downsampleRgba(raw, studio.rowBytes, CELL, CELL, SS);
    blitRgba(sheet, sheetW, sheetH, image, CELL, CELL, cx, cy);
  }
}

await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, encodePng(sheet, sheetW, sheetH));
console.log(
  `hull sheet (${rows.map((r) => r.name).join(", ")}) -> ${outPath} [${sheetW}x${sheetH}]`,
);
