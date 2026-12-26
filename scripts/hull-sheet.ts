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
//   OUT=docs/hull-sheet.png bun run hull:sheet
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { init as initNode } from "vgpu/node";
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
import {
  createMeshPass,
  type InstanceLayout,
  type MeshPass,
} from "~/render/mesh-pass";
import { PILOT_LAYOUT, SHIP_LAYOUT } from "~/render/overlay/frame";
import { moultPose } from "~/render/overlay/horror-pose";
import { createLimbs } from "~/render/overlay/limbs";
import { orthoPixels } from "~/render/view";
import shipWGSL from "~/shaders/ship.wgsl" with { type: "text" };
import { type LightCycle, type PathId, pathsOf } from "~/world";
import { growGear } from "~/world/gear";
import { TEAMS } from "~/world/types";
import { blitRgba, downsampleRgba, encodePng } from "./lib/png";

const CELL = 160;
const PAD = 12;
const SS = 2;
const RENDER_SIZE = CELL * SS;
const ROW_BYTES = Math.ceil((RENDER_SIZE * 4) / 256) * 256;
const DEPTH_SCALE = 0.0016;
const CYAN = TEAMS[0]?.rgb ?? [0.0, 0.78, 1.0];
const MONO: readonly [number, number, number] = [1, 1, 1];
const BG: readonly [number, number, number, number] = [7, 13, 18, 255];
const CELL_BG: readonly [number, number, number, number] = [12, 22, 30, 255];

const deg = (d: number) => (d * Math.PI) / 180;

interface AngleSpec {
  readonly tilt: number;
  readonly roll: number;
  readonly rgb: readonly [number, number, number];
  /** Spine wave for the hull on show; still sheets hold it at rest. */
  readonly pose?: {
    clock: number;
    clench?: number;
    dragX?: number;
    gaze?: number;
    moult?: number;
    heat?: number;
  };
}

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
  cx: number,
  cy: number,
  radius: number,
  spec: AngleSpec,
  heading: number,
): Float32Array => {
  const d = new Float32Array(SHIP_LAYOUT.floats);
  const S = SHIP_LAYOUT.idx;
  d[S.cx] = cx;
  d[S.cy] = cy;
  d[S.radius] = radius;
  d[S.roll] = spec.roll;
  d[S.heading] = heading;
  d[S.tilt] = spec.tilt;
  d[S.headStiff] = 1;
  d[S.r] = spec.rgb[0];
  d[S.g] = spec.rgb[1];
  d[S.b] = spec.rgb[2];
  d[S.alpha] = 1;
  d[S.wavePhase] = spec.pose?.clock ?? 0;
  d[S.clench] = spec.pose?.clench ?? 0;
  d[S.dragX] = spec.pose?.dragX ?? 0;
  d[S.gaze] = spec.pose?.gaze ?? 0;
  d[S.moult] = spec.pose?.moult ?? 0;
  d[S.heat] = spec.pose?.heat ?? 0;
  return d;
};

const drawPass = async (
  device: GPUDevice,
  passObj: MeshPass,
  colorTex: GPUTexture,
  depthTex: GPUTexture,
  { instances, count, spans }: Tile,
): Promise<Uint8Array> => {
  const enc = device.createCommandEncoder();
  const rp = enc.beginRenderPass({
    colorAttachments: [
      {
        view: colorTex.createView(),
        loadOp: "clear",
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        storeOp: "store",
      },
    ],
    depthStencilAttachment: {
      view: depthTex.createView(),
      depthClearValue: 1,
      depthLoadOp: "clear",
      depthStoreOp: "store",
    },
  });
  passObj.draw(rp, instances, count, 0, spans);
  rp.end();

  const staging = device.createBuffer({
    size: ROW_BYTES * RENDER_SIZE,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  enc.copyTextureToBuffer(
    { texture: colorTex },
    { buffer: staging, bytesPerRow: ROW_BYTES },
    [RENDER_SIZE, RENDER_SIZE],
  );
  device.queue.submit([enc.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const raw = new Uint8Array(staging.getMappedRange()).slice();
  staging.unmap();
  staging.destroy();
  return downsampleRgba(raw, ROW_BYTES, CELL, CELL, SS);
};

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

const limbs = createLimbs();

/** Bend the limbs as one pose holds them. A body that is new arrives at rest,
 * so one call is enough. Every instance of a draw reads row 0. */
const bendLimbs = (hull: HullId, level: number, pose: AngleSpec["pose"]) => {
  if (!isHorror(hull)) return;
  limbs.begin();
  limbs.bend({
    hull,
    tier: HULL_TIERS.find((t) => TIER_LEVELS[t] === level) ?? 0,
    ship: { id: bent++, hp: 1, maxHp: 1 } as LightCycle,
    heading: 0,
    pose: {
      clench: 0,
      dragX: 0,
      dragY: 0,
      gaze: 0,
      moult: 0,
      heat: 0,
      ...pose,
    },
    pulls: [],
    clock: pose?.clock ?? 0,
    speed: 1,
    now: 0,
  });
  device.queue.writeBuffer(limbBuffer, 0, limbs.rows);
};
let bent = 0;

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
const views = args.includes("--moult")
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

const gpu = await initNode();
const device = gpu.device.gpu;
const view = orthoPixels(RENDER_SIZE, RENDER_SIZE, DEPTH_SCALE);
const ub = device.createBuffer({
  size: 80,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
device.queue.writeBuffer(
  ub,
  0,
  new Float32Array([RENDER_SIZE, RENDER_SIZE, 0, 0, ...view]),
);
const limbBuffer = device.createBuffer({
  size: limbs.rows.byteLength,
  usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
});
const depthTex = device.createTexture({
  size: [RENDER_SIZE, RENDER_SIZE],
  format: "depth24plus",
  usage: GPUTextureUsage.RENDER_ATTACHMENT,
});
const colorTex = device.createTexture({
  size: [RENDER_SIZE, RENDER_SIZE],
  format: "rgba8unorm",
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
});

for (const [r, row] of rows.entries()) {
  const pass = createMeshPass(device, {
    format: "rgba8unorm",
    uniformBuffer: ub,
    mesh: row.mesh,
    shader: shipWGSL,
    layout: row.layout,
    maxInstances: TINY_RADII.length,
    depthFormat: "depth24plus",
    depthWrite: true,
    depthCompare: "less",
    resources: isHorror(row.cls) ? [{ buffer: limbBuffer }] : [],
  });
  const cy = PAD + r * (CELL + PAD);
  for (const [c, tile] of row.tiles.entries()) {
    const cx = PAD + c * (CELL + PAD);
    fillRect(sheet, sheetW, cx, cy, CELL, CELL, CELL_BG);
    bendLimbs(row.cls, row.level, tile.pose);
    const image = await drawPass(device, pass, colorTex, depthTex, tile);
    blitRgba(sheet, sheetW, sheetH, image, CELL, CELL, cx, cy);
  }
}

await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, encodePng(sheet, sheetW, sheetH));
console.log(
  `hull sheet (${rows.map((r) => r.name).join(", ")}) -> ${outPath} [${sheetW}x${sheetH}]`,
);

depthTex.destroy();
colorTex.destroy();
ub.destroy();
limbBuffer.destroy();
gpu.dispose();
