// Minimal RGBA8 PNG encoder + alpha-aware box downsample shared by the
// headless WebGPU hull rendering scripts (zero extra dependencies).
import { deflateSync } from "node:zlib";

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

export const encodePng = (
  rgba: Uint8Array,
  w: number,
  h: number,
): Uint8Array => {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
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

const sampleCell = (
  src: Uint8Array,
  rowBytes: number,
  dst: Uint8Array,
  outW: number,
  ss: number,
  x: number,
  y: number,
): void => {
  let pr = 0;
  let pg = 0;
  let pb = 0;
  let aSum = 0;
  for (let sy = 0; sy < ss; sy++) {
    const row = (y * ss + sy) * rowBytes;
    for (let sx = 0; sx < ss; sx++) {
      const i = row + (x * ss + sx) * 4;
      const a = (src[i + 3] ?? 0) / 255;
      pr += (src[i] ?? 0) * a;
      pg += (src[i + 1] ?? 0) * a;
      pb += (src[i + 2] ?? 0) * a;
      aSum += a;
    }
  }
  if (aSum <= 0) return;
  const o = (y * outW + x) * 4;
  dst[o] = Math.round(pr / aSum);
  dst[o + 1] = Math.round(pg / aSum);
  dst[o + 2] = Math.round(pb / aSum);
  dst[o + 3] = Math.round((aSum / (ss * ss)) * 255);
};

export const downsampleRgba = (
  src: Uint8Array,
  rowBytes: number,
  outW: number,
  outH: number,
  ss: number,
): Uint8Array => {
  const dst = new Uint8Array(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      sampleCell(src, rowBytes, dst, outW, ss, x, y);
    }
  }
  return dst;
};

const blendPixel = (
  dst: Uint8Array,
  di: number,
  src: Uint8Array,
  si: number,
): void => {
  const sa = (src[si + 3] ?? 0) / 255;
  if (sa <= 0) return;
  const inv = 1 - sa;
  dst[di] = Math.round((src[si] ?? 0) * sa + (dst[di] ?? 0) * inv);
  dst[di + 1] = Math.round((src[si + 1] ?? 0) * sa + (dst[di + 1] ?? 0) * inv);
  dst[di + 2] = Math.round((src[si + 2] ?? 0) * sa + (dst[di + 2] ?? 0) * inv);
  const da = (dst[di + 3] ?? 0) / 255;
  dst[di + 3] = Math.min(255, Math.round((sa + da * inv) * 255));
};

/** Alpha-composite `src` (sw×sh) onto `dst` (dw×dh) at `(dx, dy)`. */
export const blitRgba = (
  dst: Uint8Array,
  dw: number,
  dh: number,
  src: Uint8Array,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
): void => {
  const y0 = Math.max(0, -dy);
  const y1 = Math.min(sh, dh - dy);
  const x0 = Math.max(0, -dx);
  const x1 = Math.min(sw, dw - dx);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      blendPixel(dst, ((dy + y) * dw + dx + x) * 4, src, (y * sw + x) * 4);
    }
  }
};
