import { describe, expect, test } from "bun:test";
import { init } from "vgpu/node";
import { BLAST, BLAST_SEEDS } from "~/render/sprites";
import overlayWGSL from "~/shaders/overlay.wgsl" with { type: "text" };

// A blast is drawn on a quad. If its light has not faded where the quad ends, the
// player sees the border. A phone showed that, and no picture test did.

const KINDS = Object.keys(BLAST) as (keyof typeof BLAST)[];
const AGES = 24;
const POINTS = 256; // round the border

const probe = `
@group(1) @binding(0) var<storage, read_write> rim: array<f32>;
@compute @workgroup_size(1, 8)
fn probe(@builtin(global_invocation_id) id: vec3u) {
  for (var i = 0; i < ${AGES * POINTS}; i++) {
    let age = (f32(i / ${POINTS}) + 0.5) / ${AGES}.0 * 0.98;
    let along = f32(i % ${POINTS}) / ${POINTS / 4}.0;
    let k = fract(along) * 2.0 - 1.0;
    let side = select(vec2f(k, 1.0), vec2f(1.0, k), along % 2.0 >= 1.0);
    let p = select(side, -side, along >= 2.0);
    let light = blast(i32(id.x), p, f32(id.y), age, vec3f(0.5), 0.02).a;
    let at = id.x * ${BLAST_SEEDS}u + id.y;
    rim[at] = max(rim[at], light);
  }
}`;

const adapter = await init().catch(() => null);
if (!adapter)
  console.warn("no WebGPU adapter — skipping the rim of the blasts");

/** The most light on the border, for each kind and seed. */
const lightAtRim = async (device: GPUDevice): Promise<Float32Array> => {
  const module = device.createShaderModule({ code: overlayWGSL + probe });
  const pipeline = device.createComputePipeline({
    layout: "auto",
    compute: { module, entryPoint: "probe" },
  });
  const size = KINDS.length * BLAST_SEEDS * 4;
  const { STORAGE, UNIFORM, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage;
  const rim = device.createBuffer({ size, usage: STORAGE | COPY_SRC });
  const out = device.createBuffer({ size, usage: COPY_DST | MAP_READ });
  const uniforms = device.createBuffer({ size: 112, usage: UNIFORM });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  for (const [i, buffer] of [uniforms, rim].entries())
    pass.setBindGroup(
      i,
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(i),
        entries: [{ binding: 0, resource: { buffer } }],
      }),
    );
  pass.dispatchWorkgroups(KINDS.length, BLAST_SEEDS / 8);
  pass.end();
  encoder.copyBufferToBuffer(rim, 0, out, 0, size);
  device.queue.submit([encoder.finish()]);
  await out.mapAsync(GPUMapMode.READ);
  return new Float32Array(out.getMappedRange()).slice();
};

describe.skipIf(!adapter)("blasts", () => {
  test("are dark where their quad ends", async () => {
    if (!adapter) return;
    const rim = await lightAtRim(adapter.device.gpu);
    const lit = KINDS.filter((kind) =>
      rim
        .subarray(BLAST[kind] * BLAST_SEEDS, (BLAST[kind] + 1) * BLAST_SEEDS)
        .some((light) => light > 0.004),
    );
    expect(lit).toEqual([]);
  });
});

// Neither fault shows on a desktop GPU, so the source is checked.
describe("the overlay shader keeps to maths that every GPU does alike", () => {
  const code = overlayWGSL.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");

  test("it squares with square(), as pow() has no value below zero", () => {
    expect(code).not.toMatch(/\bpow\([^;]*?, 2\.0\)/);
  });

  test("its noise has no sine", () => {
    expect(code).not.toMatch(/fract\(sin\(/);
  });
});
