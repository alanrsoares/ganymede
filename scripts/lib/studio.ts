// Draws hulls off screen (`vgpu/node`), for the scripts that judge them.

import { join } from "node:path";
import { init as initNode } from "vgpu/node";
import type { HullId } from "~/hull/ids";
import type { Mesh, Span } from "~/render/mesh";
import type { InstanceLayout, MeshPass } from "~/render/mesh-pass";
import type { HorrorPose } from "~/render/overlay/horror-pose";
import { orthoPixels } from "~/render/view";
import type { LightCycle } from "~/world";
import { TEAMS } from "~/world/types";

const DEPTH_SCALE = 0.0016;
export const CYAN = TEAMS[0]?.rgb ?? [0.0, 0.78, 1.0];

/** Each finished shader of a tree, by its name. A tree from before
 * `shaders/index.ts` has whole files. */
export const shadersOf = async (
  root: string,
): Promise<Record<string, string>> => {
  const dir = join(root, "src/shaders");
  const index = join(dir, "index.ts");
  if (await Bun.file(index).exists()) {
    const all = Object.entries<string>(await import(index));
    return Object.fromEntries(all.map(([k, v]) => [k.replace("WGSL", ""), v]));
  }
  const files = [...new Bun.Glob("*.wgsl").scanSync(dir)];
  const texts = files.map((f) => Bun.file(join(dir, f)).text());
  const names = files.map((f) => f.slice(0, -5).replace("drydock-", ""));
  return Object.fromEntries(
    (await Promise.all(texts)).map((text, i) => [names[i], text]),
  );
};

/** The code that draws a hull, from this tree or from one of `treeOf`. */
export const kitOf = async (root = process.cwd()) => {
  const load = <M>(file: string): Promise<M> => import(join(root, "src", file));
  const [bake, catalog, ids, pass, frame, limbs, shader] = await Promise.all([
    load<typeof import("~/hull/bake")>("hull/bake.ts"),
    load<typeof import("~/hull/catalog")>("hull/catalog.ts"),
    load<typeof import("~/hull/ids")>("hull/ids.ts"),
    load<typeof import("~/render/mesh-pass")>("render/mesh-pass.ts"),
    load<typeof import("~/render/overlay/frame")>("render/overlay/frame.ts"),
    load<typeof import("~/render/overlay/limbs")>("render/overlay/limbs.ts"),
    shadersOf(root).then((all) => all.ship),
  ]);
  return {
    bake,
    catalog,
    ids,
    pass,
    frame,
    limbs: limbs.createLimbs(),
    shader,
  };
};
export type Kit = Awaited<ReturnType<typeof kitOf>>;

export type StillPose = Partial<HorrorPose> & { readonly clock?: number };
export interface AngleSpec {
  readonly tilt: number;
  readonly roll: number;
  readonly rgb: readonly [number, number, number];
  readonly pose?: StillPose;
}

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly heading: number;
}

export const packInstance = (
  { frame }: Kit,
  at: Place,
  { tilt, roll, rgb, pose }: AngleSpec,
): Float32Array => {
  const { floats, idx } = frame.SHIP_LAYOUT;
  const d = new Float32Array(floats);
  const row = {
    cx: at.x,
    cy: at.y,
    radius: at.radius,
    heading: at.heading,
    roll,
    tilt,
    headStiff: 1,
    r: rgb[0],
    g: rgb[1],
    b: rgb[2],
    alpha: 1,
    wavePhase: pose?.clock ?? 0,
    clench: pose?.clench ?? 0,
    dragX: pose?.dragX ?? 0,
    gaze: pose?.gaze ?? 0,
    moult: pose?.moult ?? 0,
    heat: pose?.heat ?? 0,
  };
  for (const [name, value] of Object.entries(row))
    d[idx[name as keyof typeof row]] = value;
  return d;
};

export interface Shot {
  readonly instances: Float32Array;
  readonly count: number;
  /** Unset, the whole mesh. */
  readonly spans?: readonly Span[];
}

/** What a pass draws with, when it is not the kit's own. */
interface Look {
  readonly layout?: InstanceLayout<string>;
  readonly shader?: string;
}

let sitters = 0;

/** Bend the limbs as one pose holds them. A body that is new arrives at rest,
 * so one call is enough. */
const bent = (
  { catalog, limbs }: Kit,
  hull: HullId,
  level: number,
  pose: StillPose,
): Float32Array<ArrayBuffer> => {
  const still = {
    clench: 0,
    dragX: 0,
    dragY: 0,
    gaze: 0,
    moult: 0,
    heat: 0,
    veil: 0,
  };
  limbs.begin();
  limbs.bend({
    hull,
    tier: catalog.HULL_TIERS.find((t) => catalog.TIER_LEVELS[t] === level) ?? 0,
    ship: { id: sitters++, hp: 1, maxHp: 1 } as LightCycle,
    heading: 0,
    pose: { ...still, ...pose },
    pulls: [],
    clock: pose.clock ?? 0,
    speed: 1,
    now: 0,
  });
  return limbs.rows;
};

const uniformsOf = (device: GPUDevice, side: number): GPUBuffer => {
  const { COPY_DST, UNIFORM } = GPUBufferUsage;
  const buffer = device.createBuffer({ size: 80, usage: UNIFORM | COPY_DST });
  const view = orthoPixels(side, side, DEPTH_SCALE);
  device.queue.writeBuffer(
    buffer,
    0,
    new Float32Array([side, side, 0, 0, ...view]),
  );
  return buffer;
};

/** A camera with a square picture: it draws one shot and reads it back. */
const cameraOf = (device: GPUDevice, side: number, rowBytes: number) => {
  const texture = (format: GPUTextureFormat, usage = 0) =>
    device.createTexture({
      size: [side, side],
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | usage,
    });
  const depth = texture("depth24plus");
  const color = texture("rgba8unorm", GPUTextureUsage.COPY_SRC);
  return async (pass: MeshPass, shot: Shot): Promise<Uint8Array> => {
    const encoder = device.createCommandEncoder();
    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: color.createView(),
          loadOp: "clear",
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          storeOp: "store",
        },
      ],
      depthStencilAttachment: {
        view: depth.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    });
    pass.draw(render, shot.instances, shot.count, 0, shot.spans);
    render.end();
    const staging = device.createBuffer({
      size: rowBytes * side,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    encoder.copyTextureToBuffer(
      { texture: color },
      { buffer: staging, bytesPerRow: rowBytes },
      [side, side],
    );
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const raw = new Uint8Array(staging.getMappedRange()).slice();
    staging.destroy();
    return raw;
  };
};

/** Pictures `side` pixels wide and high. Hold it with `using`. */
export const openStudio = async (side: number) => {
  const gpu = await initNode();
  const { gpu: device } = gpu.device;
  const rowBytes = Math.ceil((side * 4) / 256) * 256;
  const uniformBuffer = uniformsOf(device, side);
  const joints = new Map<Kit, GPUBuffer>();
  const jointsOf = (kit: Kit): GPUBuffer => {
    const buffer =
      joints.get(kit) ??
      device.createBuffer({
        size: kit.limbs.rows.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    joints.set(kit, buffer);
    return buffer;
  };
  return {
    rowBytes,
    /** RGBA rows of `rowBytes`, with nothing behind the hull. */
    shoot: cameraOf(device, side, rowBytes),
    pass: (kit: Kit, hull: HullId, mesh: Mesh, look: Look = {}): MeshPass =>
      kit.pass.createMeshPass(device, {
        format: "rgba8unorm",
        uniformBuffer,
        mesh,
        shader: look.shader ?? kit.shader,
        layout: look.layout ?? kit.frame.SHIP_LAYOUT,
        maxInstances: 3,
        depthFormat: "depth24plus",
        depthWrite: true,
        depthCompare: "less",
        resources: kit.ids.isHorror(hull) ? [{ buffer: jointsOf(kit) }] : [],
      }),
    /** Pose the limbs for the next shot. Its instances all share them. */
    bend: (kit: Kit, hull: HullId, level: number, pose: StillPose = {}) => {
      if (kit.ids.isHorror(hull))
        device.queue.writeBuffer(
          jointsOf(kit),
          0,
          bent(kit, hull, level, pose),
        );
    },
    [Symbol.dispose]: () => gpu.dispose(),
  };
};
export type Studio = Awaited<ReturnType<typeof openStudio>>;
