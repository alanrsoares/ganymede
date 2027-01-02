import { describe, expect, test } from "bun:test";
import { init as initNode } from "vgpu/node";
import { createBackdrop } from "~/render/backdrop";
import { createSignTexture } from "~/render/elder-sign";
import { orthoPixels } from "~/render/view";

const SIZE = 256;
const ROW_BYTES = SIZE * 4;
const FORMAT = "rgba8unorm";
const DEPTH = "depth24plus";

/** The open field, as gpu.ts writes it: resolution, time, view, the rest 0. */
const UNIFORMS = new Float32Array(40);
UNIFORMS.set([SIZE, SIZE, 0, 0, ...orthoPixels(SIZE, SIZE, 0.0016)]);

const PLAY = { id: 2, progress: 1, passage: 0 };

const attachment = (device: GPUDevice, format: GPUTextureFormat) =>
  device.createTexture({
    size: [SIZE, SIZE],
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });

const rig = async () => {
  const gpu = await initNode();
  const device = gpu.device.gpu;
  const uniforms = device.createBuffer({
    size: UNIFORMS.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(uniforms, 0, UNIFORMS);
  const color = attachment(device, FORMAT);
  const depth = attachment(device, DEPTH);
  let share = 1;
  const backdrop = createBackdrop(
    device,
    { format: FORMAT, depth: DEPTH },
    uniforms,
    { view: createSignTexture(device), sampler: device.createSampler() },
    () => share,
  );

  const draw = async (next: number, scene = PLAY): Promise<Uint8Array> => {
    share = next;
    const encoder = device.createCommandEncoder();
    backdrop.prepare(encoder, [SIZE, SIZE], scene);
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: color.createView(), loadOp: "clear", storeOp: "store" },
      ],
      depthStencilAttachment: {
        view: depth.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    });
    backdrop.draw(pass);
    pass.end();
    const read = device.createBuffer({
      size: ROW_BYTES * SIZE,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    encoder.copyTextureToBuffer(
      { texture: color },
      { buffer: read, bytesPerRow: ROW_BYTES },
      [SIZE, SIZE],
    );
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    return new Uint8Array(read.getMappedRange()).slice();
  };
  return { draw, [Symbol.dispose]: () => gpu.dispose() };
};

const meanDiff = (a: Uint8Array, b: Uint8Array): number =>
  a.reduce((sum, v, i) => sum + Math.abs(v - (b[i] ?? 0)), 0) / a.length;

const hasAdapter = await initNode().then(
  (gpu) => {
    gpu.dispose();
    return true;
  },
  () => false,
);

describe.skipIf(!hasAdapter)("backdrop", () => {
  test("is the same picture, stretched, and lets go when the level rises", async () => {
    using made = await rig();
    const whole = await made.draw(1);
    expect(new Set(whole).size).toBeGreaterThan(20); // a fault draws one colour

    // A wrong scale or offset moves the moon, and that is far more than 1.
    expect(meanDiff(whole, await made.draw(0.5))).toBeLessThan(1);
    expect(await made.draw(1)).toEqual(whole);
  });

  // The uniforms still say play here, so only the pipeline is another one.
  test("is the same picture from the pipeline of the way down", async () => {
    using made = await rig();
    const down = { ...PLAY, passage: 0.5 };
    for (const share of [1, 0.5])
      expect(await made.draw(share, down)).toEqual(await made.draw(share));
  });
});
