// The backdrop pass. It is most of what a frame costs and most of it is soft, so
// a low level draws it with fewer pixels and stretches it over the scene.

import backgroundWGSL from "~/shaders/background.wgsl" with { type: "text" };

/** Ten bits, so that the stretched dark gradients keep their steps. */
const SMALL_FORMAT: GPUTextureFormat = "rgb10a2unorm";

export interface Backdrop {
  /** Before the scene pass: draws the small picture, where the level has one. */
  prepare(encoder: GPUCommandEncoder, size: readonly [number, number]): void;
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
  readonly device: GPUDevice;
  readonly module: GPUShaderModule;
  readonly uniforms: GPUBuffer;
  /** The scene pass, with its depth buffer for the rocks. */
  readonly scene: {
    readonly format: GPUTextureFormat;
    readonly depth: GPUTextureFormat;
  };
}

/** `share`: of the scene's width and height that gets drawn. */
const pipelineOf = (
  { device, module, scene }: Gpu,
  entryPoint: "fs" | "fs_stretch",
  share: number,
  format: GPUTextureFormat,
): GPURenderPipeline =>
  device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: {
      module,
      entryPoint,
      constants: { STEP: 1 / share },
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

const paintOf = (gpu: Gpu, share: number, format: GPUTextureFormat): Paint => {
  const pipeline = pipelineOf(gpu, "fs", share, format);
  const group = gpu.device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: gpu.uniforms } }],
  });
  return { pipeline, group };
};

/** What a share needs whatever the size of the screen. */
interface Kit {
  readonly paint: Paint;
  readonly stretch: GPURenderPipeline;
}

const kitOf = (gpu: Gpu, share: number): Kit => ({
  paint: paintOf(gpu, share, SMALL_FORMAT),
  stretch: pipelineOf(gpu, "fs_stretch", share, gpu.scene.format),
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

const drawSmall = (encoder: GPUCommandEncoder, { view, paint }: Small) => {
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
  share: () => number,
): Backdrop => {
  const module = device.createShaderModule({ code: backgroundWGSL });
  const gpu = { device, module, uniforms, scene };
  const whole = paintOf(gpu, 1, scene.format);
  const kits = new Map<number, Kit>();
  let small: Small | null = null;
  let made = "";

  const remake = (now: number, size: [number, number]): Small | null => {
    small?.texture.destroy();
    if (now >= 1) return null;
    const kit = kits.get(now) ?? kitOf(gpu, now);
    kits.set(now, kit);
    return createSmall(gpu, kit, size);
  };

  return {
    prepare(encoder, [width, height]) {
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
      if (small) drawSmall(encoder, small);
    },
    draw: (pass) => put(pass, small?.stretch ?? whole),
  };
};
