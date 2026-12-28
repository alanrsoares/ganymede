// WebGPU renderer: draws a procedural starfield background plus the instanced
// game sprites (ships, asteroids, mines, pickups, explosions, HUD rings).

import * as d from "typegpu/data";
import { type Lazy, lazy } from "~/engine/lazy";
import {
  assembleShipMesh,
  makeHullMesh,
  makePilotMesh,
  makePlumeMesh,
} from "~/hull/bake";
import {
  type HullTier,
  SHIP_CLASSES,
  type ShipClass,
  TIER_LEVELS,
} from "~/hull/catalog";
import { type Gear, shownSpans } from "~/hull/gear";
import { HULL_IDS, type HullId, isHorror, tiersOf } from "~/hull/ids";
import { hullSilhouettePath } from "~/hull/silhouette";
import { BASE_PARTS, PAD_PARTS } from "~/hull/stations";
// WGSL lives in .wgsl files (real syntax highlighting) and is imported as text.
import type { SceneView } from "~/render/scenery";
import baseWGSL from "~/shaders/base.wgsl" with { type: "text" };
import overlayWGSL from "~/shaders/overlay.wgsl" with { type: "text" };
import plumeWGSL from "~/shaders/plume.wgsl" with { type: "text" };
import rockWGSL from "~/shaders/rock.wgsl" with { type: "text" };
import shieldWGSL from "~/shaders/shield.wgsl" with { type: "text" };
import shipWGSL from "~/shaders/ship.wgsl" with { type: "text" };
import { type Backdrop, createBackdrop } from "./backdrop";
import { type BloomPassManager, createBloomPassManager } from "./bloom-pass";
import { createSignTexture } from "./elder-sign";
import type { GpuContext } from "./gpu-context";
import { type Mesh, makeAsteroidMesh, makeSphereMesh } from "./mesh";
import {
  createMeshPass,
  type InstanceLayout,
  type MeshPass,
} from "./mesh-pass";
import {
  FLOATS_PER_INSTANCE,
  type FrameInstances,
  MAX_BASES,
  MAX_CENTER_PADS,
  MAX_INSTANCES,
  MAX_MESH_SHIPS,
  MAX_PLUMES,
  MAX_ROCKS,
  MAX_SHIELDS,
  PILOT_LAYOUT,
  PLUME_LAYOUT,
  ROCK_LAYOUT,
  SHIELD_LAYOUT,
  SHIP_LAYOUT,
} from "./overlay/frame";
import { LIMB_FLOATS, MAX_LIMBS } from "./overlay/limbs";
import type { QualitySettings, QualityStore } from "./quality";
import { SPRITE_URLS, TEXTURE_LAYER_COUNT } from "./sprites";
import { orthoPixels, type ViewProj } from "./view";

// Instance caps and layouts live in ./overlay/frame — they describe the
// overlay's projection of the World; this module only consumes them.
const DEPTH_FORMAT = "depth24plus";
// Compresses pixel-space z into the [0,1] depth range (radius ≲ 60px stays well
// inside the band, so rocks self-occlude without ever clipping the near/far plane).
const DEPTH_SCALE = 0.0016;

// Typed data model for the per-frame uniforms and per-sprite instance layout.
// These schemas mirror the WGSL structs; TypeGPU derives sizes/strides so the
// magic byte math (16, FLOATS_PER_INSTANCE * 4) is expressed once, in types.
const FrameUniforms = d.struct({
  resolution: d.vec2f,
  time: d.f32,
  mask: d.f32, // render/scenery.ts; only the background reads it
  // Shared view-projection (world pixels → clip). Identity ortho today; a
  // camera writes a different matrix here and every pass follows.
  viewProj: d.mat4x4f,
  // The same camera as a translation in drawing-buffer pixels. The scene passes
  // read it through `viewProj`; the background can't — it is a fullscreen
  // triangle in clip space with no world position to transform — so it gets the
  // offset directly and parallaxes its layers by hand.
  camera: d.vec2f,
  scene: d.vec2f, // render/scenery.ts: place id, stage progress
  columns: d.vec2f, // and what only the court looks at
  eyes: d.f32,
  ice: d.f32, // and what only the trench looks at
  door: d.vec4f, // its middle, how far it is open, its dark lane
  glare: d.f32,
  passage: d.f32, // how far the way down to the next place is
  gaze: d.vec2f, // and what the eye of the womb looks at
  onward: d.f32, // down to the camera of the next place
});
const Instance = d.struct({
  posSize: d.vec4f, // [cx, cy, hx, hy]
  rotShape: d.vec4f, // [rot, shape, layer, _]
  color: d.vec4f,
});
const InstanceArray = d.arrayOf(Instance, MAX_INSTANCES);

// Cinematic camera for the composite pass: a whole-frame push-in / drift /
// rotate in image space (see bloom.wgsl `Camera`). `fx,fy` is the focus point
// in [0,1] uv held fixed under zoom. Identity = centred, no zoom, no rotation:
// the game renders with it and the frame is untouched; the welcome scene eases
// these to frame the swarm.
export interface CameraView {
  fx: number;
  fy: number;
  zoom: number;
  rot: number;
}
export const CAMERA_IDENTITY: CameraView = {
  fx: 0.5,
  fy: 0.5,
  zoom: 1,
  rot: 0,
};

/** The bodies that a match draws. */
export interface Cast {
  readonly hulls: readonly (readonly [HullId, HullTier])[];
  /** Whose own hull is flown, if anybody flies. */
  readonly pilot: string | null;
}

export interface Renderer {
  render(frame: FrameInstances, time: number, camera: CameraView): void;
  resize(): void;
  /** What still has to be built before this cast can be drawn. */
  missing(cast: Cast): readonly (() => void)[];
  /** Move the world-space camera, in drawing-buffer pixels. This is the whole
   * of "the camera follows the scroll": one translation in the shared view. */
  setCamera(x: number, y: number): void;
  /** The view-projection the last frame drew with — input un-projects through
   * it, so a moving camera and the pointer can never disagree. */
  view(): ViewProj;
  /** Stop listening for quality changes. The device frees the rest. */
  dispose(): void;
}

interface SignTexture {
  readonly view: GPUTextureView;
  readonly sampler: GPUSampler;
}

interface SpritePipeline {
  instanceBuffer: GPUBuffer;
  spritePipeline: GPURenderPipeline;
  spriteBindGroup: GPUBindGroup;
}

// --- Sprite pipeline ---
const createSpritePipeline = (
  device: GPUDevice,
  format: GPUTextureFormat,
  root: GpuContext["root"],
  uniformBuffer: GPUBuffer,
  textureView: GPUTextureView,
  sign: SignTexture,
): SpritePipeline => {
  const instanceBuffer = root.unwrap(
    root.createBuffer(InstanceArray).$usage("vertex"),
  );
  const spriteModule = device.createShaderModule({ code: overlayWGSL });
  const spritePipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: {
      module: spriteModule,
      entryPoint: "vs",
      buffers: [
        {
          arrayStride: FLOATS_PER_INSTANCE * 4,
          stepMode: "instance",
          attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x4" },
            { shaderLocation: 1, offset: 16, format: "float32x4" },
            { shaderLocation: 2, offset: 32, format: "float32x4" },
          ],
        },
      ],
    },
    fragment: {
      module: spriteModule,
      entryPoint: "fs",
      // Inject the atlas layer ceiling into the shader's LAYER_MAX override.
      constants: { LAYER_MAX: TEXTURE_LAYER_COUNT - 1 },
      targets: [
        {
          format,
          blend: {
            color: {
              srcFactor: "src-alpha",
              dstFactor: "one-minus-src-alpha",
            },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
          },
        },
      ],
    },
    // Sprites draw over the rocks unconditionally (2D layering by draw order).
    depthStencil: {
      format: DEPTH_FORMAT,
      depthWriteEnabled: false,
      depthCompare: "always",
    },
  });
  const spriteBindGroup = device.createBindGroup({
    layout: spritePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
      { binding: 1, resource: textureView },
      { binding: 2, resource: sign.sampler },
      { binding: 3, resource: sign.view },
    ],
  });
  return { instanceBuffer, spritePipeline, spriteBindGroup };
};

interface MeshPasses {
  limbBuffer: GPUBuffer;
  rockPass: MeshPass;
  shieldPass: MeshPass;
  basePass: MeshPass;
  centerPadPass: MeshPass;
  shipPasses: ShipPasses;
  pilotPasses: PilotPasses;
  plumePass: MeshPass;
}

const createHelperMeshPass = (
  device: GPUDevice,
  format: GPUTextureFormat,
  uniformBuffer: GPUBuffer,
  mesh: Mesh,
  shader: string,
  layout: InstanceLayout<string>,
  max: number,
  depthWrite = true,
  depthCompare: GPUCompareFunction = "less",
  blend?: GPUBlendState,
  resources?: readonly GPUBindingResource[],
): MeshPass =>
  createMeshPass(device, {
    format,
    uniformBuffer,
    mesh,
    shader,
    layout,
    maxInstances: max,
    depthFormat: DEPTH_FORMAT,
    depthWrite,
    depthCompare,
    blend,
    resources,
  });

const createOpaquePasses = (
  device: GPUDevice,
  format: GPUTextureFormat,
  ub: GPUBuffer,
) => ({
  rockPass: createHelperMeshPass(
    device,
    format,
    ub,
    makeAsteroidMesh(2),
    rockWGSL,
    ROCK_LAYOUT,
    MAX_ROCKS,
  ),
  basePass: createHelperMeshPass(
    device,
    format,
    ub,
    assembleShipMesh(BASE_PARTS),
    baseWGSL,
    ROCK_LAYOUT,
    MAX_BASES,
  ),
  centerPadPass: createHelperMeshPass(
    device,
    format,
    ub,
    assembleShipMesh(PAD_PARTS),
    baseWGSL,
    ROCK_LAYOUT,
    MAX_CENTER_PADS,
  ),
});

const createShieldPass = (
  device: GPUDevice,
  format: GPUTextureFormat,
  uniformBuffer: GPUBuffer,
  sign: SignTexture,
): MeshPass =>
  createMeshPass(device, {
    format,
    uniformBuffer,
    mesh: makeSphereMesh(3),
    shader: shieldWGSL,
    layout: SHIELD_LAYOUT,
    maxInstances: MAX_SHIELDS,
    depthFormat: DEPTH_FORMAT,
    depthWrite: false,
    depthCompare: "always",
    blend: {
      color: { srcFactor: "src-alpha", dstFactor: "one" },
      alpha: { srcFactor: "one", dstFactor: "one" },
    },
    resources: [sign.sampler, sign.view],
  });

// --- 3D mesh passes: opaque tumbling rocks + additive translucent shields.
// All are adapters of createMeshPass; they differ
// only in mesh, layout, blend, and depth mode. ---
// Hull passes: one per ship class × visual tier, each drawing its baked
// part-assembly for every ship of that class and rank tier. Alpha-blended
// (cloak fades the hull) but still depth-written so parts occlude correctly.
const createHullPass = (
  device: GPUDevice,
  format: GPUTextureFormat,
  ub: GPUBuffer,
  mesh: Mesh,
  layout: InstanceLayout<string>,
  max: number,
  resources?: readonly GPUBindingResource[],
): MeshPass =>
  createHelperMeshPass(
    device,
    format,
    ub,
    mesh,
    shipWGSL,
    layout,
    max,
    true,
    "less",
    {
      color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
      alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
    },
    resources,
  );

const createLimbBuffer = (device: GPUDevice): GPUBuffer =>
  device.createBuffer({
    size: MAX_LIMBS * LIMB_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });

type ShipPasses = Record<HullId, Lazy<MeshPass>[]>;

const createShipPasses = (
  device: GPUDevice,
  format: GPUTextureFormat,
  ub: GPUBuffer,
  limbBuffer: GPUBuffer,
): ShipPasses => {
  const passes = {} as ShipPasses;
  for (const cls of HULL_IDS) {
    passes[cls] = tiersOf(cls).map((tier) =>
      lazy(() =>
        createHullPass(
          device,
          format,
          ub,
          makeHullMesh(cls, TIER_LEVELS[tier]),
          SHIP_LAYOUT,
          MAX_MESH_SHIPS,
          isHorror(cls) ? [{ buffer: limbBuffer }] : [],
        ),
      ),
    );
  }
  return passes;
};

type DrawPilot = (
  pass: GPURenderPassEncoder,
  row: Float32Array,
  gear: Gear,
) => void;

type PilotPasses = Record<ShipClass, Lazy<DrawPilot>>;

// One hull per class for the piloted ship, with everything it can grow. Only
// the parts that show are drawn.
const createPilotPasses = (
  device: GPUDevice,
  format: GPUTextureFormat,
  ub: GPUBuffer,
): PilotPasses => {
  const createDraw = (cls: ShipClass): DrawPilot => {
    const mesh = makePilotMesh(cls);
    const hull = createHullPass(device, format, ub, mesh, PILOT_LAYOUT, 1);
    return (pass, row, gear) =>
      hull.draw(pass, row, 1, 0, shownSpans(cls, mesh.spans, gear));
  };
  return Object.fromEntries(
    SHIP_CLASSES.map((cls) => [cls, lazy(() => createDraw(cls))]),
  ) as PilotPasses;
};

/** What builds the bodies of this cast that nobody has drawn yet. One that a
 * cast forgets is built as it is first drawn, which can cost a frame. */
const missingFrom =
  ({ shipPasses, pilotPasses }: MeshPasses) =>
  ({ hulls, pilot }: Cast): (() => void)[] => {
    const own = SHIP_CLASSES.find((cls) => cls === pilot);
    const passes = hulls.map(([cls, tier]) => shipPasses[cls][tier]);
    return [...new Set([...passes, ...(own ? [pilotPasses[own]] : [])])].filter(
      (pass) => !pass.isMade(),
    );
  };

const createMeshPasses = (
  device: GPUDevice,
  format: GPUTextureFormat,
  ub: GPUBuffer,
  sign: SignTexture,
  limbBuffer = createLimbBuffer(device),
): MeshPasses => ({
  limbBuffer,
  ...createOpaquePasses(device, format, ub),
  shieldPass: createShieldPass(device, format, ub, sign),
  shipPasses: createShipPasses(device, format, ub, limbBuffer),
  pilotPasses: createPilotPasses(device, format, ub),
  // Additive engine jets: no depth write (glow), still occluded by
  // hulls written just before.
  plumePass: createHelperMeshPass(
    device,
    format,
    ub,
    makePlumeMesh(),
    plumeWGSL,
    PLUME_LAYOUT,
    MAX_PLUMES,
    false,
    "less",
    {
      color: { srcFactor: "one", dstFactor: "one" },
      alpha: { srcFactor: "one", dstFactor: "one" },
    },
  ),
});

// Writes the shared frame uniforms and the sprite instance buffer for this frame
// (all GPU-side arrays reused across frames, just overwritten).
const writeFrameUniforms = (
  deps: RenderFnDeps,
  time: number,
  instances: Float32Array<ArrayBuffer>,
  instanceCount: number,
  viewProj: ViewProj,
  camera: { x: number; y: number },
  scene: SceneView,
) => {
  const { device, canvas } = deps;
  const { x, y, open, lane, glare } = scene.house;
  device.queue.writeBuffer(
    deps.uniformBuffer,
    0,
    new Float32Array([
      canvas.width,
      canvas.height,
      time,
      scene.mask,
      ...viewProj,
      camera.x,
      camera.y,
      scene.id,
      scene.progress,
      ...scene.columns,
      scene.eyes,
      scene.ice,
      x,
      y,
      open,
      lane,
      glare,
      scene.passage,
      ...scene.gaze,
      scene.onward,
    ]),
  );
  device.queue.writeBuffer(
    deps.instanceBuffer,
    0,
    instances,
    0,
    instanceCount * FLOATS_PER_INSTANCE,
  );
};

interface ScenePassInput {
  backdrop: Backdrop;
  rockPass: MeshPass;
  spritePipeline: GPURenderPipeline;
  spriteBindGroup: GPUBindGroup;
  instanceBuffer: GPUBuffer;
  shieldPass: MeshPass;
  basePass: MeshPass;
  centerPadPass: MeshPass;
  shipPasses: ShipPasses;
  pilotPasses: PilotPasses;
  plumePass: MeshPass;
  frame: FrameInstances;
}

/** One instanced draw per class × tier mesh, over the sprite FX layer. */
const drawFleet = (pass: GPURenderPassEncoder, input: ScenePassInput) => {
  const { instances, counts, plumes, pilotPlumes } = input.frame.ships;
  for (const cls of HULL_IDS) {
    for (const tier of tiersOf(cls)) {
      const count = counts[cls][tier];
      if (count > 0)
        input.shipPasses[cls][tier]().draw(pass, instances[cls][tier], count);
    }
  }
  input.plumePass.draw(pass, plumes, pilotPlumes);
};

const drawPilot = (pass: GPURenderPassEncoder, input: ScenePassInput) => {
  const { pilot, pilotClass, pilotGear, plumes, plumeCount, pilotPlumes } =
    input.frame.ships;
  if (pilotClass && pilotGear)
    input.pilotPasses[pilotClass]()(pass, pilot, pilotGear);
  input.plumePass.draw(pass, plumes, plumeCount - pilotPlumes, pilotPlumes);
};

/** The front of the depth range is the pilot's own, so no hull hides it. */
const PILOT_DEPTH = 0.1;

// Pass 1: the scene, into the offscreen sceneTex (+depth for the rocks).
// Background (behind, no depth) → 3D rocks/bases/pads (depth-tested) → sprites
// (trails/exhaust/FX) → 3D ship hulls (over their own trails) → the pilot →
// pickups, shots and bursts → translucent shields (last, over the ships).
const encodeScenePass = (
  encoder: GPUCommandEncoder,
  bloomPass: BloomPassManager,
  input: ScenePassInput,
) => {
  const { size } = bloomPass.sceneTarget;
  input.backdrop.prepare(encoder, size, input.frame.scene);
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: bloomPass.sceneTarget.color.view,
        loadOp: "clear",
        clearValue: { r: 0.016, g: 0.027, b: 0.039, a: 1 },
        storeOp: "store",
      },
    ],
    depthStencilAttachment: {
      view: bloomPass.depthView,
      depthClearValue: 1.0,
      depthLoadOp: "clear",
      depthStoreOp: "store",
    },
  });
  pass.setViewport(0, 0, ...size, PILOT_DEPTH, 1);
  input.backdrop.draw(pass);

  const { frame } = input;
  const drawSprites = (count: number, first: number) => {
    if (count <= 0) return;
    pass.setPipeline(input.spritePipeline);
    pass.setBindGroup(0, input.spriteBindGroup);
    pass.setVertexBuffer(0, input.instanceBuffer);
    pass.draw(6, count, 0, first);
  };

  // Portals are the leading sprite instances, drawn before the 3D passes so
  // rocks, shrapnel and bases fly OVER the portal vortices (background floor).
  drawSprites(frame.portalCount, 0);

  const lying = frame.rockCount - frame.aloft;
  input.rockPass.draw(pass, frame.rockInstances, lying);
  input.basePass.draw(pass, frame.baseInstances, frame.baseCount);
  input.centerPadPass.draw(
    pass,
    frame.centerPadInstances,
    frame.centerPadCount,
  );

  // The rest of the overlay (actors, HUD, base/pad glow) over the 3D passes.
  const { pilotSprites } = frame.ships;
  drawSprites(pilotSprites - frame.portalCount, frame.portalCount);

  drawFleet(pass, input);
  drawSprites(frame.topStart - pilotSprites, pilotSprites);
  pass.setViewport(0, 0, ...size, 0, PILOT_DEPTH);
  drawPilot(pass, input);
  input.rockPass.draw(pass, frame.rockInstances, frame.aloft, lying);
  pass.setViewport(0, 0, ...size, PILOT_DEPTH, 1);

  // Shots and bursts over the hulls.
  drawSprites(frame.count - frame.topStart, frame.topStart);
  input.shieldPass.draw(pass, frame.shieldInstances, frame.shieldCount);
  pass.end();
};

interface RenderFnDeps {
  limbBuffer: GPUBuffer;
  device: GPUDevice;
  canvas: HTMLCanvasElement;
  uniformBuffer: GPUBuffer;
  instanceBuffer: GPUBuffer;
  backdrop: Backdrop;
  rockPass: MeshPass;
  spritePipeline: GPURenderPipeline;
  spriteBindGroup: GPUBindGroup;
  shieldPass: MeshPass;
  basePass: MeshPass;
  centerPadPass: MeshPass;
  shipPasses: ShipPasses;
  pilotPasses: PilotPasses;
  plumePass: MeshPass;
  bloomPass: BloomPassManager;
  getView: () => ViewProj;
  getCamera: () => { x: number; y: number };
  settings: () => QualitySettings;
}

// Builds the per-frame render() closure: write uniforms, encode the scene
// pass, encode the bloom chain, submit. Split out of createRenderer purely so
// the setup function itself stays short — behavior is identical either way.
const createRenderFn =
  (deps: RenderFnDeps): Renderer["render"] =>
  (frame, time, camera) => {
    const { device } = deps;
    writeFrameUniforms(
      deps,
      time,
      frame.instances,
      frame.count,
      deps.getView(),
      deps.getCamera(),
      frame.scene,
    );
    const { rows, count } = frame.ships.limbs;
    device.queue.writeBuffer(deps.limbBuffer, 0, rows, 0, count * LIMB_FLOATS);
    const encoder = device.createCommandEncoder();
    encodeScenePass(encoder, deps.bloomPass, {
      ...deps,
      frame,
    });
    device.queue.submit([encoder.finish()]);
    deps.bloomPass.render(camera);
    // The first picture is late: its pipelines compile on the way. Scripts that
    // photograph the canvas wait for this mark.
    const { dataset } = deps.canvas;
    if (dataset.drawn === undefined)
      void device.queue.onSubmittedWorkDone().then(() => {
        dataset.drawn = "";
      });
  };

// The live view-projection: pixel-space ortho, translated by the camera, and
// rebuilt whenever either input changes. Everything downstream — every pass and
// the pointer un-projection — reads the result through `get`.
const createView = (canvas: HTMLCanvasElement) => {
  let camX = 0;
  let camY = 0;
  let viewProj = orthoPixels(
    canvas.width || 1,
    canvas.height || 1,
    DEPTH_SCALE,
  );

  const rebuild = () => {
    const w = canvas.width || 1;
    const h = canvas.height || 1;
    viewProj = orthoPixels(w, h, DEPTH_SCALE);
    // Column 3 is the translation; shifting it by the camera in NDC moves the
    // whole scene coherently, which is what the identity-matrix seam bought.
    viewProj[12] -= (2 / w) * camX;
    viewProj[13] += (2 / h) * camY;
  };

  return {
    rebuild,
    get: (): ViewProj => viewProj,
    /** The camera as the backdrop wants it: raw pixels, not baked into a matrix. */
    camera: () => ({ x: camX, y: camY }),
    setCamera: (x: number, y: number) => {
      if (x === camX && y === camY) return;
      camX = x;
      camY = y;
      rebuild();
    },
  };
};

/**
 * The backing-store sizing rule — the one place the drawing-buffer size is
 * decided (`bloomPass.resize` drives the canvas surface itself; see the
 * auto-resize note there). Two separate quality levers: `dprCap` keeps a
 * retina panel from asking for 4x the pixels, `renderScale` trades sharpness
 * for fill rate below that. Factored out of `createRenderer` so that function
 * stays a wiring list.
 */
const createResize =
  (
    canvas: HTMLCanvasElement,
    settings: () => QualitySettings,
    view: { rebuild: () => void },
    bloomPass: BloomPassManager,
  ) =>
  () => {
    const { dprCap, renderScale } = settings();
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap) * renderScale;
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    bloomPass.resize(w, h);
    // After the canvas, so the ortho is built for the size just applied.
    view.rebuild();
  };

// Shared frame uniforms: resolution + time + the view and the camera that
// produced it. The typed schema is the one place their sizes are decided;
// every WGSL `Uniforms` struct mirrors a prefix of it.
const createFrameUniforms = (root: GpuContext["root"]): GPUBuffer =>
  root.unwrap(root.createBuffer(FrameUniforms).$usage("uniform"));

export const createRenderer = (
  { device, format, root, vgpu }: GpuContext,
  canvas: HTMLCanvasElement,
  textureView: GPUTextureView,
  sampler: GPUSampler,
  quality: QualityStore,
): Renderer => {
  const uniformBuffer = createFrameUniforms(root);

  const settings = () => quality.settings();
  const backdrop = createBackdrop(
    device,
    { format, depth: DEPTH_FORMAT },
    uniformBuffer,
    () => settings().backdrop,
  );
  const sign = { view: createSignTexture(device), sampler };
  const { instanceBuffer, spritePipeline, spriteBindGroup } =
    createSpritePipeline(
      device,
      format,
      root,
      uniformBuffer,
      textureView,
      sign,
    );
  const meshPasses = createMeshPasses(device, format, uniformBuffer, sign);
  const bloomPass = createBloomPassManager(
    vgpu,
    canvas,
    format,
    DEPTH_FORMAT,
    settings,
  );

  const view = createView(canvas);

  const resize = createResize(canvas, settings, view, bloomPass);
  resize();
  // A tier change resizes the backing store and the blur chain; the client box
  // is unchanged, so the loop's own resize sync would never notice.
  const dispose = quality.subscribe(resize);

  return {
    resize,
    dispose,
    setCamera: view.setCamera,
    view: view.get,
    missing: missingFrom(meshPasses),
    render: createRenderFn({
      getView: view.get,
      getCamera: view.camera,
      device,
      canvas,
      uniformBuffer,
      instanceBuffer,
      backdrop,
      spritePipeline,
      spriteBindGroup,
      ...meshPasses,
      bloomPass,
      settings,
    }),
  };
};

const renderSilhouette = (cls: ShipClass): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = "#fff";
  ctx.scale(64 / 24, 64 / 24);
  ctx.fill(new Path2D(hullSilhouettePath(cls)));
  return canvas;
};

export const loadCycleTextures = async (
  device: GPUDevice,
): Promise<{ textureView: GPUTextureView; sampler: GPUSampler }> => {
  const loadImage = (url: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.src = url;
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load sprite: ${url}`));
    });

  const loadAndCenter = async (url: string): Promise<HTMLCanvasElement> => {
    const img = await loadImage(url);
    const bitmap = await createImageBitmap(img);
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      // Scale and center using decoded bitmap dimensions
      const maxDim = Math.max(bitmap.width, bitmap.height);
      const scale = 64 / maxDim;
      const w = bitmap.width * scale;
      const h = bitmap.height * scale;
      ctx.drawImage(bitmap, (64 - w) / 2, (64 - h) / 2, w, h);
    }
    bitmap.close(); // free GPU resources
    return canvas;
  };

  const spriteCanvases = await Promise.all(
    SPRITE_URLS.map((url) =>
      loadAndCenter(url).catch((err) => {
        console.warn(err);
        return document.createElement("canvas");
      }),
    ),
  );
  const canvases = [
    ...spriteCanvases,
    ...SHIP_CLASSES.map((cls) => renderSilhouette(cls)),
  ];

  const texture = device.createTexture({
    size: [64, 64, TEXTURE_LAYER_COUNT],
    format: "rgba8unorm",
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT,
  });

  canvases.forEach((canvas, layer) => {
    device.queue.copyExternalImageToTexture(
      { source: canvas, flipY: false },
      { texture, origin: { x: 0, y: 0, z: layer } },
      [64, 64],
    );
  });

  const textureView = texture.createView({ dimension: "2d-array" });
  const sampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
  });

  return { textureView, sampler };
};
