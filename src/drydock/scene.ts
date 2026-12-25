// Drydock scene: the WebGPU half of the tool, reusing the real engine pieces —
// GPU context, mesh-pass, asteroid mesh, starfield background — so what you
// see is what the game renders. Two looks: the studio, where the hull rests on
// a grid to be edited, and flight, where it flies with a drifting swarm at true
// gameplay scale. Reads the shared store every frame, and re-bakes the hull
// whenever the store moves.

import { spineOffset } from "~/hull/articulation";
import { assembleShipMesh, inHide, makePlumeMesh } from "~/hull/bake";
import {
  type ArticulationDef,
  CLASS_SLOT,
  enginesForLevel,
  HULL_TIERS,
  type HullTier,
  hullTierForLevel,
  type PartDef,
  partsForLevel,
  SHIP_CLASSES,
  type ShipClass,
  TIER_LEVELS,
  type V3,
} from "~/hull/catalog";
import { acquireGpu } from "~/render/gpu-context";
import { type Mesh, makeAsteroidMesh } from "~/render/mesh";
import {
  createMeshPass,
  instanceLayout,
  type MeshPass,
} from "~/render/mesh-pass";
import { PLUME_LAYOUT } from "~/render/overlay/frame";
import { orthoPixels } from "~/render/view";
import backgroundWGSL from "~/shaders/background.wgsl" with { type: "text" };
import gridWGSL from "~/shaders/drydock-grid.wgsl" with { type: "text" };
import outlineWGSL from "~/shaders/drydock-outline.wgsl" with { type: "text" };
import plumeWGSL from "~/shaders/plume.wgsl" with { type: "text" };
import rockWGSL from "~/shaders/rock.wgsl" with { type: "text" };
import shipWGSL from "~/shaders/ship.wgsl" with { type: "text" };
import { TEAMS } from "~/world/types";
import { HOME, type Pose } from "./camera";
import { outlineMesh } from "./outline";
import {
  getVersion,
  hulls,
  isShown,
  registerSwarmRebuild,
  sel,
  selection,
  stepCamera,
  view,
  viewPose,
} from "./store";

const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";
const DEPTH_SCALE = 0.0016; // same z compression as gpu.ts
/** Hull units that must fit in the depth range, however far the zoom goes. */
const DEPTH_REACH = 2.4;
const STUDIO = { r: 0.137, g: 0.145, b: 0.161, a: 1 };
const SPACE = { r: 0.016, g: 0.023, b: 0.043, a: 1 };
/** Depth slices, near to far: outline mask, outline, then the hull. */
const HULL_DEPTH = { studio: [0.1, 1], flight: [0, 0.45] } as const;
const OUTLINE_PX = 2;
const ACTIVE: V3 = [1, 0.62, 0.22];
const PICKED: V3 = [0.86, 0.4, 0.12];
const SHIP_LEVEL_SIZES = [4.5, 5.9, 7.0, 8.1, 9.2]; // overlay/ships.ts
const MONO: readonly [number, number, number] = [0.72, 0.74, 0.78];
const MAX_SHIPS = 64;
const MAX_PLUMES = 256;

// prettier-ignore
const SHIP_LAYOUT = instanceLayout([
  "cx",
  "cy",
  "radius",
  "roll",
  "heading",
  "tilt",
  "wavePhase", // spine articulation (ship.wgsl) — keep identical to the
  "bendCurve", // game's SHIP_LAYOUT in render/overlay/frame.ts
  "amp",
  "freq",
  "headStiff",
  "segLen",
  "r",
  "g",
  "b",
  "alpha",
]);
// prettier-ignore
const OUTLINE_LAYOUT = instanceLayout([
  "cx",
  "cy",
  "radius",
  "roll",
  "heading",
  "tilt",
  "width",
  "_",
]);
// prettier-ignore
const ROCK_LAYOUT = instanceLayout([
  "cx",
  "cy",
  "radius",
  "_a",
  "rx",
  "ry",
  "rz",
  "_b",
  "r",
  "g",
  "b",
  "damage",
]);

const ARCH_SPEED: Record<ShipClass, number> = {
  scout: 1.3,
  fighter: 1,
  heavy: 0.78,
  interceptor: 1.12,
};

interface SwarmShip {
  cls: ShipClass;
  team: number;
  level: number;
  x: number;
  y: number;
  heading: number;
  turn: number;
  phase: number;
}

const teamTint = (team: number): readonly [number, number, number] =>
  view.mono ? MONO : TEAMS[team].rgb;

// --- GPU setup ----------------------------------------------------------------

interface Passes {
  bgPipeline: GPURenderPipeline;
  bgBindGroup: GPUBindGroup;
  shipPasses: Record<ShipClass, MeshPass[]>;
  rockPass: MeshPass;
  plumePass: MeshPass;
  /** The hull being edited, without its hidden parts. */
  hullPass: Record<ShipClass, MeshPass>;
  outlineMask: MeshPass;
  outlinePass: MeshPass;
  drawGrid: (pass: GPURenderPassEncoder, pose: Pose, dpr: number) => void;
}

const GLOW: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one" },
  alpha: { srcFactor: "one", dstFactor: "one" },
};
const DEPTH_ONLY: GPUBlendState = {
  color: { srcFactor: "zero", dstFactor: "one" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};
const OVER: GPUBlendState = {
  color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
};

// The drydock flies the plain hull, so a pasted rig must not change the vertex.
const hullMesh = (parts: readonly PartDef[]): Mesh =>
  assembleShipMesh(parts.map(({ rig: _, ...part }) => part));

const tierMesh = (cls: ShipClass, tier: HullTier): Mesh =>
  inHide(cls, hullMesh(partsForLevel(hulls[cls].parts, TIER_LEVELS[tier])));

const editedMesh = (): Mesh =>
  inHide(view.cls, hullMesh(hulls[view.cls].parts.filter(isShown)));

const selectionMesh = (): Mesh => {
  const { parts } = hulls[view.cls];
  return outlineMesh(
    view.design
      ? selection()
          .filter((i) => parts[i] && isShown(parts[i], i))
          .map((i) => ({
            part: parts[i],
            color: i === sel.part ? ACTIVE : PICKED,
          }))
      : [],
  );
};

/** The work plane has its own small uniform: it needs the hull's turn. */
const createGrid = (
  device: GPUDevice,
  format: GPUTextureFormat,
): Passes["drawGrid"] => {
  const module = device.createShaderModule({ code: gridWGSL });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: {
      module,
      entryPoint: "fs",
      targets: [{ format, blend: OVER }],
    },
    depthStencil: {
      format: DEPTH_FORMAT,
      depthWriteEnabled: false,
      depthCompare: "less",
    },
  });
  const buffer = device.createBuffer({
    size: 80,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer } }],
  });
  return (pass, { cx, cy, radius, mat }, dpr) => {
    device.queue.writeBuffer(
      buffer,
      0,
      new Float32Array([
        ...[cx, cy, radius, dpr],
        ...[...mat.slice(0, 3), 0, ...mat.slice(3, 6), 0, ...mat.slice(6), 0],
        ...[...HULL_DEPTH.studio, radius * depthScale(radius), 0],
      ]),
    );
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3);
  };
};

const createSky = (
  device: GPUDevice,
  format: GPUTextureFormat,
  uniformBuffer: GPUBuffer,
): Pick<Passes, "bgPipeline" | "bgBindGroup"> => {
  const module = device.createShaderModule({ code: backgroundWGSL });
  const bgPipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format }] },
    depthStencil: {
      format: DEPTH_FORMAT,
      depthWriteEnabled: false,
      depthCompare: "always",
    },
  });
  const bgBindGroup = device.createBindGroup({
    layout: bgPipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
  });
  return { bgPipeline, bgBindGroup };
};

const createPasses = (
  device: GPUDevice,
  format: GPUTextureFormat,
  uniformBuffer: GPUBuffer,
): Passes => {
  const solid = {
    format,
    uniformBuffer,
    depthFormat: DEPTH_FORMAT,
    depthWrite: true,
    depthCompare: "less",
  } as const;
  const hullPass = (mesh: Mesh, maxInstances: number): MeshPass =>
    createMeshPass(device, {
      ...solid,
      mesh,
      shader: shipWGSL,
      layout: SHIP_LAYOUT,
      maxInstances,
    });
  const outline = {
    ...solid,
    mesh: selectionMesh(),
    shader: outlineWGSL,
    layout: OUTLINE_LAYOUT,
    maxInstances: 1,
  };
  const shipPasses = {} as Record<ShipClass, MeshPass[]>;
  for (const cls of SHIP_CLASSES)
    shipPasses[cls] = HULL_TIERS.map((tier) =>
      hullPass(tierMesh(cls, tier), MAX_SHIPS),
    );
  return {
    ...createSky(device, format, uniformBuffer),
    shipPasses,
    rockPass: createMeshPass(device, {
      ...solid,
      mesh: makeAsteroidMesh(2),
      shader: rockWGSL,
      layout: ROCK_LAYOUT,
      maxInstances: 8,
    }),
    // Additive engine jets: no depth write (glow), still occluded by hulls.
    plumePass: createMeshPass(device, {
      ...solid,
      mesh: makePlumeMesh(),
      shader: plumeWGSL,
      layout: PLUME_LAYOUT,
      maxInstances: MAX_PLUMES,
      depthWrite: false,
      blend: GLOW,
    }),
    // One for each class: a pipeline is compiled for one hide.
    hullPass: Object.fromEntries(
      SHIP_CLASSES.map((cls) => [cls, hullPass(tierMesh(cls, 0), 1)]),
    ) as Record<ShipClass, MeshPass>,
    outlineMask: createMeshPass(device, { ...outline, blend: DEPTH_ONLY }),
    outlinePass: createMeshPass(device, outline),
    drawGrid: createGrid(device, format),
  };
};

// --- scene --------------------------------------------------------------------

const seedSwarm = (): SwarmShip[] =>
  Array.from({ length: 20 }, (_, i) => ({
    cls: SHIP_CLASSES[i % SHIP_CLASSES.length],
    team: (i >> 2) % TEAMS.length,
    level: 1 + ((i * 7) % 5),
    x: Math.random(),
    y: 0.08 + Math.random() * 0.84,
    heading: Math.random() * Math.PI * 2,
    turn: (Math.random() - 0.5) * 0.4,
    phase: Math.random() * Math.PI * 2,
  }));

const ROCKS = [
  { x: 0.58, y: 0.3, size: 34, id: 1 },
  { x: 0.82, y: 0.72, size: 46, id: 4 },
];

const stepSwarm = (swarm: SwarmShip[], dt: number): void => {
  for (const s of swarm) {
    s.heading += s.turn * dt;
    const speed = 0.03 * ARCH_SPEED[s.cls];
    s.x = (s.x + Math.sin(s.heading) * speed * dt + 1) % 1;
    s.y = (s.y + Math.cos(s.heading) * speed * dt + 1) % 1;
  }
};

// --- instance packing -----------------------------------------------------------

const S = SHIP_LAYOUT.idx;
const R = ROCK_LAYOUT.idx;

interface ShipInstance {
  cls: ShipClass;
  level: number;
  cx: number;
  cy: number;
  radius: number;
  roll: number;
  heading: number;
  team: readonly [number, number, number];
  tilt: number;
  /** Engine output 0..1 — plume length/brightness. */
  throttle: number;
  /** Per-ship flicker phase so plumes never strobe in unison. */
  phase: number;
  /** Spine articulation (ship.wgsl): temporal wave phase + turn lean, and
   * the hull's tuning with the *effective* amp already applied — the same
   * values the plume anchor shift uses. */
  wavePhase: number;
  bendCurve: number;
  art: ArticulationDef;
}

const packShip = (data: Float32Array, i: number, ship: ShipInstance): void => {
  const o = i * SHIP_LAYOUT.floats;
  data[o + S.cx] = ship.cx;
  data[o + S.cy] = ship.cy;
  data[o + S.radius] = ship.radius;
  data[o + S.roll] = ship.roll;
  data[o + S.heading] = ship.heading;
  data[o + S.tilt] = ship.tilt;
  data[o + S.wavePhase] = ship.wavePhase;
  data[o + S.bendCurve] = ship.bendCurve;
  data[o + S.amp] = ship.art.amp;
  data[o + S.freq] = ship.art.freq;
  data[o + S.headStiff] = ship.art.headStiff;
  data[o + S.segLen] = ship.art.segLen;
  data[o + S.r] = ship.team[0];
  data[o + S.g] = ship.team[1];
  data[o + S.b] = ship.team[2];
  data[o + S.alpha] = 1;
};

/** Inspector hull + swarm ships, bucketed per class mesh. */
// Effective articulation for a hull: the working-copy tuning with the wave
// amplitude scaled by engine output — the same read the game packer uses
// (fast ships swim hard, idlers ripple). `freeze` forces a rigid rest pose.
const effArt = (
  cls: ShipClass,
  throttle: number,
  freeze: boolean,
): ArticulationDef => {
  const a = hulls[cls].articulation;
  return { ...a, amp: freeze ? 0 : a.amp * (0.4 + 0.6 * throttle) };
};

// Wave phase advances with scene time at the game's rate (4 rad/s at
// speed 1 — overlay/ships.ts uses now·ms × 0.004); pausing freezes view.t,
// so reduced-motion users get a still hull for free.
const wavePhase = (a: ArticulationDef, flickerPhase: number): number =>
  view.t * 4 * a.speed + flickerPhase;

const collectHull = (pose: Pose): ShipInstance => {
  // In the studio the engines idle: a full flame hides the tail.
  const throttle = view.design ? 0.1 : 0.85;
  const art = effArt(view.cls, throttle, view.design);
  return {
    cls: view.cls,
    level: view.level,
    ...pose,
    team: teamTint(view.team),
    throttle,
    phase: 1,
    wavePhase: wavePhase(art, 1),
    bendCurve: view.bank && !view.design ? Math.sin(view.t * 1.6) * 0.28 : 0,
    art,
  };
};

const collectSwarmShips = (
  swarm: SwarmShip[],
  w: number,
  h: number,
  cellPx: number,
): ShipInstance[] => {
  const ships: ShipInstance[] = [];
  for (const s of swarm) {
    const throttle =
      0.35 +
      0.5 * ARCH_SPEED[s.cls] * (0.7 + 0.3 * Math.sin(view.t * 0.7 + s.phase));
    const art = effArt(s.cls, throttle, false);
    ships.push({
      cls: s.cls,
      level: s.level,
      cx: s.x * w,
      cy: s.y * h,
      radius: SHIP_LEVEL_SIZES[s.level - 1] * cellPx,
      roll: Math.sin(view.t * 1.3 + s.phase) * 0.3 + s.turn * 0.8,
      heading: s.heading,
      tilt: HOME.pitch,
      team: teamTint(s.team),
      throttle,
      phase: s.phase * 7,
      wavePhase: wavePhase(art, s.phase),
      bendCurve: Math.max(-0.35, Math.min(0.35, s.turn * 0.5)),
      art,
    });
  }
  return ships;
};

/** One plume instance per engine anchor per ship. Returns instance count. */
const packPlumes = (data: Float32Array, ships: ShipInstance[]): number => {
  const P = PLUME_LAYOUT.idx;
  let count = 0;
  for (const ship of ships) {
    for (const eng of enginesForLevel(hulls[ship.cls].engines, ship.level)) {
      if (count >= MAX_PLUMES) return count;
      const o = count * PLUME_LAYOUT.floats;
      data[o + P.cx] = ship.cx;
      data[o + P.cy] = ship.cy;
      data[o + P.radius] = ship.radius;
      data[o + P.roll] = ship.roll;
      data[o + P.heading] = ship.heading;
      data[o + P.tilt] = ship.tilt;
      data[o + P.throttle] = ship.throttle;
      data[o + P.phase] = ship.phase + count;
      // Tail-follow: the nozzle rides the spine's lateral offset at its y —
      // CPU mirror of the deformation ship.wgsl applies to hull vertices.
      data[o + P.nx] =
        eng.pos[0] +
        spineOffset(eng.pos[1], ship.wavePhase, ship.bendCurve, ship.art);
      data[o + P.ny] = eng.pos[1];
      data[o + P.nz] = eng.pos[2];
      data[o + P.w] = eng.w;
      data[o + P.r] = ship.team[0];
      data[o + P.g] = ship.team[1];
      data[o + P.b] = ship.team[2];
      data[o + P.alpha] = 1;
      data[o + P.bend] = ship.bendCurve;
      data[o + P.reach] = view.design ? 0 : 1 + 3.6 * ship.throttle;
      data[o + P.drive] = CLASS_SLOT[ship.cls];
      count++;
    }
  }
  return count;
};

const packRocks = (
  data: Float32Array,
  w: number,
  h: number,
  cellPx: number,
): void => {
  ROCKS.forEach((rock, i) => {
    const o = i * ROCK_LAYOUT.floats;
    data[o + R.cx] = rock.x * w;
    data[o + R.cy] = rock.y * h;
    data[o + R.radius] = rock.size * (cellPx / 3);
    data[o + R.rx] = view.t * 0.6 + rock.id * 1.3;
    data[o + R.ry] = view.t * 0.9 + rock.id * 2.1;
    data[o + R.rz] = rock.id;
    data[o + R.r] = 0.52;
    data[o + R.g] = 0.53;
    data[o + R.b] = 0.6;
    data[o + R.damage] = 0;
  });
};

const packOutline = (data: Float32Array, pose: Pose, width: number): void => {
  const { cx, cy, radius, roll, heading, tilt } = pose;
  data.set([cx, cy, radius, roll, heading, tilt, width, 0]);
};

// --- render loop ----------------------------------------------------------------

interface FrameBuffers {
  swarmBuf: Record<ShipClass, Float32Array[]>;
  hullData: Float32Array;
  rockData: Float32Array;
  swarmPlumeData: Float32Array;
  hullPlumeData: Float32Array;
  maskData: Float32Array;
  outlineData: Float32Array;
}

interface Stage {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly canvas: HTMLCanvasElement;
  readonly uniformBuffer: GPUBuffer;
  readonly passes: Passes;
  readonly bufs: FrameBuffers;
  readonly swarm: SwarmShip[];
  readonly depth: () => GPUTexture;
}

const pixelRatio = (): number => Math.min(devicePixelRatio || 1, 2);

/** The starfield, two rocks and the swarm, behind the hull. */
const drawFlight = (
  pass: GPURenderPassEncoder,
  { canvas: { width: w, height: h }, passes, bufs, swarm }: Stage,
): void => {
  const cellPx = 3 * pixelRatio();
  pass.setPipeline(passes.bgPipeline);
  pass.setBindGroup(0, passes.bgBindGroup);
  pass.draw(3);
  pass.setViewport(0, 0, w, h, 0.55, 1);
  packRocks(bufs.rockData, w, h, cellPx);
  passes.rockPass.draw(pass, bufs.rockData, ROCKS.length);
  const { counts, plumeCount } = packSwarm(
    swarm,
    w,
    h,
    cellPx,
    bufs.swarmBuf,
    bufs.swarmPlumeData,
  );
  for (const cls of SHIP_CLASSES)
    for (const tier of HULL_TIERS)
      passes.shipPasses[cls][tier].draw(
        pass,
        bufs.swarmBuf[cls][tier],
        counts[cls][tier],
      );
  passes.plumePass.draw(pass, bufs.swarmPlumeData, plumeCount);
};

/** The grid under the hull, and a line round every selected part. */
const drawStudio = (
  pass: GPURenderPassEncoder,
  { canvas: { width: w, height: h }, passes, bufs }: Stage,
  pose: Pose,
): void => {
  const dpr = pixelRatio();
  if (view.grid) {
    pass.setViewport(0, 0, w, h, 0, 1); // the shader picks its own depth
    passes.drawGrid(pass, pose, dpr);
  }
  packOutline(bufs.maskData, pose, 0);
  packOutline(bufs.outlineData, pose, OUTLINE_PX * dpr);
  pass.setViewport(0, 0, w, h, 0, 0.05);
  passes.outlineMask.draw(pass, bufs.maskData, 1);
  pass.setViewport(0, 0, w, h, 0.05, 0.1);
  passes.outlinePass.draw(pass, bufs.outlineData, 1);
};

const drawHull = (
  pass: GPURenderPassEncoder,
  { canvas: { width: w, height: h }, passes, bufs }: Stage,
  pose: Pose,
): void => {
  const ship = collectHull(pose);
  packShip(bufs.hullData, 0, ship);
  const plumes = packPlumes(bufs.hullPlumeData, [ship]);
  const [near, far] = HULL_DEPTH[view.design ? "studio" : "flight"];
  pass.setViewport(0, 0, w, h, near, far);
  passes.hullPass[view.cls].draw(pass, bufs.hullData, 1);
  passes.plumePass.draw(pass, bufs.hullPlumeData, plumes);
};

const encodeFrame = (stage: Stage, pose: Pose): void => {
  const { device, context, depth } = stage;
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: context.getCurrentTexture().createView(),
        clearValue: view.design ? STUDIO : SPACE,
        loadOp: "clear",
        storeOp: "store",
      },
    ],
    depthStencilAttachment: {
      view: depth().createView(),
      depthClearValue: 1,
      depthLoadOp: "clear",
      depthStoreOp: "store",
    },
  });
  if (!view.design) drawFlight(pass, stage);
  drawHull(pass, stage, pose);
  if (view.design) drawStudio(pass, stage, pose);
  pass.end();
  device.queue.submit([encoder.finish()]);
};

const createFrameBuffers = (): FrameBuffers => {
  const swarmBuf = {} as Record<ShipClass, Float32Array[]>;
  for (const cls of SHIP_CLASSES) {
    swarmBuf[cls] = HULL_TIERS.map(
      () => new Float32Array(MAX_SHIPS * SHIP_LAYOUT.floats),
    );
  }
  return {
    swarmBuf,
    hullData: new Float32Array(SHIP_LAYOUT.floats),
    rockData: new Float32Array(8 * ROCK_LAYOUT.floats),
    swarmPlumeData: new Float32Array(MAX_PLUMES * PLUME_LAYOUT.floats),
    hullPlumeData: new Float32Array(MAX_PLUMES * PLUME_LAYOUT.floats),
    maskData: new Float32Array(OUTLINE_LAYOUT.floats),
    outlineData: new Float32Array(OUTLINE_LAYOUT.floats),
  };
};

const packSwarm = (
  swarm: SwarmShip[],
  w: number,
  h: number,
  cellPx: number,
  swarmBuf: Record<ShipClass, Float32Array[]>,
  swarmPlumeData: Float32Array,
): { counts: Record<ShipClass, number[]>; plumeCount: number } => {
  const counts = {} as Record<ShipClass, number[]>;
  for (const cls of SHIP_CLASSES) counts[cls] = HULL_TIERS.map(() => 0);
  const ships = collectSwarmShips(swarm, w, h, cellPx);
  for (const ship of ships) {
    const tier = hullTierForLevel(ship.level);
    packShip(swarmBuf[ship.cls][tier], counts[ship.cls][tier]++, ship);
  }
  return { counts, plumeCount: packPlumes(swarmPlumeData, ships) };
};

/** Depth per pixel: the game's, or less when a close-up would not fit. */
const depthScale = (radius: number): number =>
  Math.min(DEPTH_SCALE, 0.5 / (radius * DEPTH_REACH));

const writeUniforms = (
  { device, uniformBuffer, canvas }: Stage,
  scale: number,
) => {
  const { width: w, height: h } = canvas;
  const data = new Float32Array(24);
  data.set([w, h, view.t, 0, ...orthoPixels(w, h, scale)]);
  device.queue.writeBuffer(uniformBuffer, 0, data);
};

const advance = (swarm: SwarmShip[], dt: number): void => {
  stepCamera(dt);
  if (view.paused) return;
  view.t += dt;
  if (view.design) return;
  if (view.spin) view.yaw += dt * 0.5;
  stepSwarm(swarm, dt);
};

/** `afterFrame` lets the gizmo follow the hull in the same frame. */
const runLoop = (stage: Stage, afterFrame: () => void): void => {
  let last = performance.now();
  let baked = -1; // so the first frame bakes the hull on the stand
  const frame = (now: number): void => {
    advance(stage.swarm, Math.min((now - last) / 1000, 0.1));
    last = now;
    if (baked !== getVersion()) {
      baked = getVersion();
      const outline = selectionMesh();
      stage.passes.hullPass[view.cls].setMesh(editedMesh());
      stage.passes.outlineMask.setMesh(outline);
      stage.passes.outlinePass.setMesh(outline);
    }
    const pose = viewPose(stage.canvas.width, stage.canvas.height);
    writeUniforms(stage, depthScale(pose.radius));
    encodeFrame(stage, pose);
    afterFrame();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};

/** Keep the drawing buffer the size of the canvas; hands back its depth. */
const fitCanvas = (
  device: GPUDevice,
  canvas: HTMLCanvasElement,
): (() => GPUTexture) => {
  let depth: GPUTexture | undefined;
  const fit = (): void => {
    const dpr = pixelRatio();
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  };
  fit();
  new ResizeObserver(fit).observe(canvas);
  return () => {
    if (depth?.width !== canvas.width || depth.height !== canvas.height) {
      depth?.destroy();
      depth = device.createTexture({
        size: [canvas.width, canvas.height],
        format: DEPTH_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }
    return depth;
  };
};

/** Boot the GPU scene on `canvas`. Rejects when WebGPU is unavailable. */
export const startScene = async (
  canvas: HTMLCanvasElement,
  afterFrame: () => void,
): Promise<void> => {
  const { device, context, format } = await acquireGpu(canvas);
  const uniformBuffer = device.createBuffer({
    // resolution + time + pad (16) + viewProj mat4x4f (64) + camera + pad2 (16) = 96.
    size: 96,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const passes = createPasses(device, format, uniformBuffer);
  registerSwarmRebuild((cls) => {
    for (const tier of HULL_TIERS)
      passes.shipPasses[cls][tier].setMesh(tierMesh(cls, tier));
  });
  runLoop(
    {
      device,
      context,
      canvas,
      uniformBuffer,
      passes,
      bufs: createFrameBuffers(),
      swarm: seedSwarm(),
      depth: fitCanvas(device, canvas),
    },
    afterFrame,
  );
};
