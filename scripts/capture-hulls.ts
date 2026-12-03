// Render the README hull icons (`docs/hulls/<class>.png`) directly from the
// procedural 3D ship meshes using headless WebGPU (`vgpu/node`).
//
//   bun run hulls
//
// Renders each class at 4x supersampling (512x512 -> 128x128) on a transparent
// background using the same ship shader and 28° camera tilt as in-game.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { init as initNode } from "vgpu/node";
import { makeShipMesh } from "~/hull/bake";
import { SHIP_CLASSES, type ShipClass } from "~/hull/catalog";
import { createMeshPass } from "~/render/mesh-pass";
import { SHIP_LAYOUT } from "~/render/overlay/frame";
import { orthoPixels } from "~/render/view";
import shipWGSL from "~/shaders/ship.wgsl" with { type: "text" };
import { TEAMS } from "~/world/types";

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

const sampleCell = (
  src: Uint8Array,
  dst: Uint8Array,
  x: number,
  y: number,
): void => {
  let pr = 0;
  let pg = 0;
  let pb = 0;
  let aSum = 0;
  for (let sy = 0; sy < SS; sy++) {
    const row = (y * SS + sy) * ROW_BYTES;
    for (let sx = 0; sx < SS; sx++) {
      const i = row + (x * SS + sx) * 4;
      const a = (src[i + 3] ?? 0) / 255;
      pr += (src[i] ?? 0) * a;
      pg += (src[i + 1] ?? 0) * a;
      pb += (src[i + 2] ?? 0) * a;
      aSum += a;
    }
  }
  if (aSum <= 0) return;
  const o = (y * OUT_SIZE + x) * 4;
  dst[o] = Math.round(pr / aSum);
  dst[o + 1] = Math.round(pg / aSum);
  dst[o + 2] = Math.round(pb / aSum);
  dst[o + 3] = Math.round((aSum / (SS * SS)) * 255);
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

// Box-filter 4x4 downsample with premultiplied alpha so edges stay crisp and
// fringe-free against both light and dark README backgrounds.
const downsample = (src: Uint8Array): Uint8Array => {
  const dst = new Uint8Array(OUT_SIZE * OUT_SIZE * 4);
  for (let y = 0; y < OUT_SIZE; y++) {
    for (let x = 0; x < OUT_SIZE; x++) sampleCell(src, dst, x, y);
  }
  return centerImage(dst);
};

// Minimal RGBA8 PNG encoder using Bun.deflateSync (zero extra deps).
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

const crc32 = (buf: Uint8Array): number => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (CRC_TABLE[(c ^ (buf[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const pngChunk = (type: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};

const encodePng = (rgba: Uint8Array, w: number, h: number): Uint8Array => {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter type: None
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, w);
  iv.setUint32(4, h);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", new Uint8Array(deflateSync(raw))),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const png = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    png.set(c, off);
    off += c.length;
  }
  return png;
};

const renderHull = async (
  device: GPUDevice,
  ub: GPUBuffer,
  colorTex: GPUTexture,
  depthTex: GPUTexture,
  cls: ShipClass,
): Promise<Uint8Array> => {
  const mesh = makeShipMesh(cls);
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
  const rgba = await renderHull(device, ub, colorTex, depthTex, cls);
  const outPath = join(OUT_DIR, `${cls}.png`);
  await writeFile(outPath, encodePng(rgba, OUT_SIZE, OUT_SIZE));
  console.log("hull ->", outPath);
}

depthTex.destroy();
colorTex.destroy();
ub.destroy();
gpu.dispose();
