// The backdrop pass. It is most of what a frame costs and most of it is soft, so
// a low level draws it with fewer pixels and stretches it over the scene.

import { backgroundWGSL } from "~/shaders";
import type { SignTexture } from "./elder-sign";
import { FIRST_ICE, type SceneView } from "./scenery";

/** Ten bits, so that the stretched dark gradients keep their steps. */
const SMALL_FORMAT: GPUTextureFormat = "rgb10a2unorm";

export interface Backdrop {
  /** Before the scene pass: draws the small picture, where the level has one. */
  prepare(
    encoder: GPUCommandEncoder,
    size: readonly [number, number],
    scene: Pick<SceneView, "id" | "progress" | "passage">,
  ): void;
  /** First in the scene pass. */
  draw(pass: GPURenderPassEncoder): void;
}

interface Paint {
  readonly pipeline: GPURenderPipeline;
  readonly group: GPUBindGroup;
}

const put = (pass: GPURenderPassEncoder, { pipeline, group }: Paint) => {
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.draw(3);
};

interface Gpu {
  /** For the doors. */
  readonly sign: SignTexture;
  readonly device: GPUDevice;
  readonly module: GPUShaderModule;
  readonly uniforms: GPUBuffer;
  /** The scene pass, with its depth buffer for the rocks. */
  readonly scene: {
    readonly format: GPUTextureFormat;
    readonly depth: GPUTextureFormat;
  };
}

/** `share`: of the scene's width and height that gets drawn. `passes`: with the
 * way down to the next place. */
const planOf = (
  { module, scene }: Gpu,
  entryPoint: "fs" | "fs_stretch",
  share: number,
  format: GPUTextureFormat,
  passes = false,
): GPURenderPipelineDescriptor => ({
  layout: "auto",
  vertex: { module, entryPoint: "vs" },
  fragment: {
    module,
    entryPoint,
    constants: { STEP: 1 / share, PASSES: Number(passes) },
    targets: [{ format }],
  },
  // What draws in the scene pass must name its depth buffer, though the
  // backdrop neither tests nor writes it. The small picture has none.
  depthStencil:
    format === SMALL_FORMAT
      ? undefined
      : {
          format: scene.depth,
          depthWriteEnabled: false,
          depthCompare: "always",
        },
});

const paintWith = (
  { device, uniforms, sign }: Gpu,
  pipeline: GPURenderPipeline,
): Paint => ({
  pipeline,
  group: device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniforms } },
      { binding: 2, resource: sign.sampler },
      { binding: 3, resource: sign.view },
    ],
  }),
});

const paintOf = (gpu: Gpu, share: number, format: GPUTextureFormat): Paint =>
  paintWith(
    gpu,
    gpu.device.createRenderPipeline(planOf(gpu, "fs", share, format)),
  );

const LAST_PLACE = 4; // nothing comes after it

/** What draws the way down, and chapter 0. It compiles in the second half of a
 * stage, so that it is there when the stage is won. A run can also begin right at the end: then
 * a late frame is better than the wrong place. */
const createWays = (gpu: Gpu) => {
  const { device } = gpu;
  const ways = new Map<number, Paint>();
  const asked = new Set<number>();
  const planAt = (share: number) =>
    planOf(gpu, "fs", share, share < 1 ? SMALL_FORMAT : gpu.scene.format, true);
  const foresee = (share: number): void => {
    if (asked.has(share)) return;
    asked.add(share);
    device.createRenderPipelineAsync(planAt(share)).then(
      (pipeline) => void ways.set(share, paintWith(gpu, pipeline)),
      () => {}, // the device is lost, and the next one asks again
    );
  };
  return (
    share: number,
    { id, progress, passage }: Pick<SceneView, "id" | "progress" | "passage">,
  ): Paint | null => {
    if (id > 0 && id < LAST_PLACE && progress > 0.5) foresee(share);
    if (passage <= 0 && id !== FIRST_ICE) return null;
    const way =
      ways.get(share) ??
      paintWith(gpu, device.createRenderPipeline(planAt(share)));
    ways.set(share, way);
    return way;
  };
};

/** What a share needs whatever the size of the screen. */
interface Kit {
  readonly paint: Paint;
  readonly stretch: GPURenderPipeline;
}

const kitOf = (gpu: Gpu, share: number): Kit => ({
  paint: paintOf(gpu, share, SMALL_FORMAT),
  stretch: gpu.device.createRenderPipeline(
    planOf(gpu, "fs_stretch", share, gpu.scene.format),
  ),
});

interface Small {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly paint: Paint;
  readonly stretch: Paint;
}

const createSmall = (
  { device }: Gpu,
  { paint, stretch }: Kit,
  size: [number, number],
): Small => {
  const texture = device.createTexture({
    size,
    format: SMALL_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const view = texture.createView();
  const sampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
  });
  const group = device.createBindGroup({
    layout: stretch.getBindGroupLayout(0),
    entries: [
      { binding: 1, resource: view },
      { binding: 2, resource: sampler },
    ],
  });
  return { texture, view, paint, stretch: { pipeline: stretch, group } };
};

const drawSmall = (
  encoder: GPUCommandEncoder,
  { view }: Small,
  paint: Paint,
) => {
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }],
  });
  put(pass, paint);
  pass.end();
};

/** `share` is read each frame, as the level can move at any time. */
export const createBackdrop = (
  device: GPUDevice,
  scene: Gpu["scene"],
  uniforms: GPUBuffer,
  sign: SignTexture,
  share: () => number,
): Backdrop => {
  const module = device.createShaderModule({ code: backgroundWGSL });
  const gpu = { device, module, uniforms, sign, scene };
  const whole = paintOf(gpu, 1, scene.format);
  const kits = new Map<number, Kit>();
  let small: Small | null = null;
  let made = "";
  const wayAt = createWays(gpu);
  let way: Paint | null = null;

  const remake = (now: number, size: [number, number]): Small | null => {
    small?.texture.destroy();
    if (now >= 1) return null;
    const kit = kits.get(now) ?? kitOf(gpu, now);
    kits.set(now, kit);
    return createSmall(gpu, kit, size);
  };

  return {
    prepare(encoder, [width, height], view) {
      const now = share();
      const size: [number, number] = [
        Math.ceil(width * now),
        Math.ceil(height * now),
      ];
      const wanted = `${now} ${size}`;
      if (wanted !== made) {
        small = remake(now, size);
        made = wanted;
      }
      way = wayAt(now, view);
      if (small) drawSmall(encoder, small, way ?? small.paint);
    },
    draw: (pass) => put(pass, small?.stretch ?? way ?? whole),
  };
};
