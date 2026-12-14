// Render the README hull icons (`docs/hulls/<class>.png`) directly from the
// procedural 3D ship meshes using headless WebGPU (`vgpu/node`).
//
//   bun run hulls
//
// Renders each class at 4x supersampling (512x512 -> 128x128) on a transparent
// background using the same ship shader and 28° camera tilt as in-game.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { init as initNode } from "vgpu/node";
import { makeShipMesh } from "~/hull/bake";
import {
  HULL_TIERS,
  SHIP_CLASSES,
  type ShipClass,
  TIER_LEVELS,
} from "~/hull/catalog";
import { createMeshPass } from "~/render/mesh-pass";
import { SHIP_LAYOUT } from "~/render/overlay/frame";
import { orthoPixels } from "~/render/view";
import shipWGSL from "~/shaders/ship.wgsl" with { type: "text" };
import { TEAMS } from "~/world/types";
import { downsampleRgba, encodePng } from "./lib/png";

const OUT_DIR = "docs/hulls";
const OUT_SIZE = 128;
const SS = 4; // 4x supersampling for clean anti-aliased edges
const RENDER_SIZE = OUT_SIZE * SS;
const ROW_BYTES = Math.ceil((RENDER_SIZE * 4) / 256) * 256;

// Match in-game / drydock default tilt so the 3D form reads cleanly at 48px.
const HULL_TILT = (28 * Math.PI) / 180;
const HULL_ROLL = (10 * Math.PI) / 180;
const HEADING_NOSE_UP = Math.PI;
const DEPTH_SCALE = 0.0016;
const TEAM_RGB = TEAMS[0]?.rgb ?? [0.0, 0.78, 1.0];

// Compute a bounding-radius-aware pixel radius so each hull fills the frame
// evenly with breathing room for the 3D tilt.
const radiusForMesh = (vertices: Float32Array): number => {
  let maxExtent = 0.001;
  // Vertex stride in bake.ts is 9 floats: pos(3), nrm(3), col(3).
  for (let i = 0; i < vertices.length; i += 9) {
    const x = Math.abs(vertices[i] ?? 0);
    const y = Math.abs(vertices[i + 1] ?? 0);
    const z = Math.abs(vertices[i + 2] ?? 0);
    const r = Math.max(x, y, z);
    if (r > maxExtent) maxExtent = r;
  }
  return (RENDER_SIZE * 0.44) / maxExtent;
};

const makeInstance = (radius: number): Float32Array => {
  const data = new Float32Array(SHIP_LAYOUT.floats);
  const S = SHIP_LAYOUT.idx;
  data[S.cx] = RENDER_SIZE / 2;
  data[S.cy] = RENDER_SIZE / 2;
  data[S.radius] = radius;
  data[S.roll] = HULL_ROLL;
  data[S.heading] = HEADING_NOSE_UP;
  data[S.tilt] = HULL_TILT;
  data[S.wavePhase] = 0;
  data[S.bendCurve] = 0;
  data[S.amp] = 0;
  data[S.freq] = 0;
  data[S.headStiff] = 1;
  data[S.segLen] = 0;
  data[S.r] = TEAM_RGB[0];
  data[S.g] = TEAM_RGB[1];
  data[S.b] = TEAM_RGB[2];
  data[S.alpha] = 1;
  return data;
};

const alphaBounds = (rgba: Uint8Array) => {
  let minX = OUT_SIZE;
  let minY = OUT_SIZE;
  let maxX = -1;
  let maxY = -1;
  for (let i = 0; i < OUT_SIZE * OUT_SIZE; i++) {
    if ((rgba[i * 4 + 3] ?? 0) <= 4) continue;
    const x = i % OUT_SIZE;
    const y = (i - x) / OUT_SIZE;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
};

const centerImage = (rgba: Uint8Array): Uint8Array => {
  const { minX, minY, maxX, maxY } = alphaBounds(rgba);
  if (maxX < minX || maxY < minY) return rgba;
  const dx = Math.round((OUT_SIZE - 1 - (minX + maxX)) / 2);
  const dy = Math.round((OUT_SIZE - 1 - (minY + maxY)) / 2);
  const x0 = Math.max(minX, -dx);
  const x1 = Math.min(maxX, OUT_SIZE - 1 - dx);
  const y0 = Math.max(minY, -dy);
  const y1 = Math.min(maxY, OUT_SIZE - 1 - dy);
  const out = new Uint8Array(OUT_SIZE * OUT_SIZE * 4);
  for (let y = y0; y <= y1; y++) {
    const srcStart = (y * OUT_SIZE + x0) * 4;
    const srcEnd = (y * OUT_SIZE + x1 + 1) * 4;
    out.set(
      rgba.subarray(srcStart, srcEnd),
      ((y + dy) * OUT_SIZE + x0 + dx) * 4,
    );
  }
  return out;
};

const downsample = (src: Uint8Array): Uint8Array =>
  centerImage(downsampleRgba(src, ROW_BYTES, OUT_SIZE, OUT_SIZE, SS));

const renderHull = async (
  device: GPUDevice,
  ub: GPUBuffer,
  colorTex: GPUTexture,
  depthTex: GPUTexture,
  cls: ShipClass,
  level: number,
): Promise<Uint8Array> => {
  const mesh = makeShipMesh(cls, level);
  const meshPass = createMeshPass(device, {
    format: "rgba8unorm",
    uniformBuffer: ub,
    mesh,
    shader: shipWGSL,
    layout: SHIP_LAYOUT,
    maxInstances: 1,
    depthFormat: "depth24plus",
    depthWrite: true,
    depthCompare: "less",
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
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
  meshPass.draw(pass, makeInstance(radiusForMesh(mesh.data)), 1);
  pass.end();

  const staging = device.createBuffer({
    size: ROW_BYTES * RENDER_SIZE,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  encoder.copyTextureToBuffer(
    { texture: colorTex },
    { buffer: staging, bytesPerRow: ROW_BYTES },
    [RENDER_SIZE, RENDER_SIZE],
  );
  device.queue.submit([encoder.finish()]);

  await staging.mapAsync(GPUMapMode.READ);
  const pixels = new Uint8Array(staging.getMappedRange()).slice();
  staging.unmap();
  staging.destroy();
  return downsample(pixels);
};

await mkdir(OUT_DIR, { recursive: true });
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

for (const cls of SHIP_CLASSES) {
  for (const tier of HULL_TIERS) {
    const level = TIER_LEVELS[tier];
    const rgba = await renderHull(device, ub, colorTex, depthTex, cls, level);
    const suffix = level === 1 ? "" : `-l${level}`;
    const outPath = join(OUT_DIR, `${cls}${suffix}.png`);
    await writeFile(outPath, encodePng(rgba, OUT_SIZE, OUT_SIZE));
    console.log("hull ->", outPath);
  }
}

depthTex.destroy();
colorTex.destroy();
ub.destroy();
gpu.dispose();
