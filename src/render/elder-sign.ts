// The elder sign: one shape for the shaders and the UI, in thousandths of its
// radius, y down, with the flame of its eye at the middle.

/** Its strokes, one by one, as SVG path data. */
export const SIGN_STROKES: readonly string[] = [
  "M-439 863 -443 863 -482 840 -489 830 -497 752 -502 634 -499 523 -491 409 -467 245 -438 119 -414 45 -365 -82 -337 -147 -315 -189 -311 -192 -294 -180 -289 -172 -354 -16 -372 41 -378 74 -385 127 -397 262 -402 397 -405 402 -409 400 -429 372 -433 367 -437 369 -456 474 -461 540 -461 568 -458 570 -425 495 -417 484 -413 484 -422 585 -421 674 -417 676 -347 595 -262 505 -196 442 -131 384 -123 382 -81 421 -176 523 -259 621Z",
  "M719 695 711 698 670 691 581 673 503 651 433 627 356 597 278 562 196 520 127 479 -16 384 -142 290 -200 242 -266 180 -329 110 -332 102 -324 74 -318 74 -184 185 -113 237 -16 296 94 211 196 141 589 -98 592 -102 585 -105 458 -118 364 -130 348 -151 347 -160 527 -165 658 -175 859 -198 953 -204 952 -200 793 -128 630 -49 360 91 286 134 204 186 110 253 22 323 25 327 86 373 139 407 146 405 172 375 180 372 184 374 274 438 358 491 356 494 343 491 237 457 232 458 235 462 286 491 376 532 474 569 536 585 544 585 531 576 454 537 433 523 442 522 515 545 564 555 589 558 593 557 595 552 558 446 517 347 413 127 413 123 425 116 474 97 482 98 540 221 599 364 659 523Z",
  "M548 470 548 473 544 471 459 372 418 331 417 327 442 313 450 312 506 392 541 454Z",
  "M474 466 470 468 462 464 388 423 327 393 274 372 274 368 301 339 309 339 352 366 397 399Z",
  "M-285 380 -286 384 -288 376 -286 315 -282 309 -266 308 -262 315 -281 376Z",
  "M35 119 29 118 8 107 -22 82 -9 20 -12 17 -41 47 -47 45 -49 16 -35 -20 -32 -49 -33 -74 -43 -114 -56 -139 -56 -143 -53 -145 -29 -134 -4 -112 13 -86 38 -37 70 -4 78 8 80 20 75 29 46 57 35 74Z",
  "M-71 98 -78 100 -139 96 -204 88 -245 79 -266 71 -282 61 -288 53 -290 41 -283 29 -270 16 -229 -9 -135 -45 -69 -61 -65 -49 -69 -42 -114 -28 -176 -2 -221 22 -229 29 -234 37 -221 47 -188 55 -123 64 -86 65 -81 69Z",
  "M71 86 65 88 59 86 58 78 61 70 110 54 155 31 200 -1 213 -14 217 -25 213 -35 200 -43 155 -55 61 -63 52 -82 53 -86 57 -89 106 -91 172 -91 233 -79 245 -74 262 -61 271 -45 271 -29 266 -15 242 8 188 42 123 71Z",
  "M-448 4 -455 4 -528 -86 -602 -188 -651 -262 -740 -413 -798 -531 -797 -540 -679 -454 -564 -384 -433 -318 -298 -265 -164 -224 -25 -193 102 -177 213 -172 216 -176 213 -181 151 -239 82 -296 -4 -356 -90 -406 -98 -403 -107 -388 -98 -331 -102 -330 -139 -343 -186 -270 -192 -265 -262 -278 -264 -282 -261 -290 -229 -343 -188 -403 -119 -490 -90 -523 -86 -524 -33 -484 18 -442 102 -362 184 -274 254 -188 325 -94 370 -29 368 -23 347 -6 343 -3 337 -4 284 -94 262 -122 249 -132 123 -142 0 -158 -139 -183 -213 -199 -407 -253 -507 -289 -593 -324 -595 -319 -578 -282 -532 -192 -483 -110 -436 -45Z",
  "M-441 -123 -450 -129 -512 -229 -515 -239 -511 -238 -413 -139 -413 -135 -419 -131Z",
];

/** SVG path data. The view box is -1000 -1000 2000 2000. */
export const ELDER_SIGN = SIGN_STROKES.join("");

type Edge = readonly [ax: number, ay: number, bx: number, by: number];

const EDGES: readonly Edge[] = SIGN_STROKES.flatMap((stroke) => {
  const n = stroke
    .slice(1, -1)
    .split(" ")
    .map((v) => Number(v) / 1000);
  return Array.from({ length: n.length / 2 }, (_, i): Edge => {
    const j = (i * 2 + 2) % n.length;
    return [n[i * 2], n[i * 2 + 1], n[j], n[j + 1]];
  });
});

/** Signed distance to the ink, below zero inside it. The radius is 1. */
export const elderSignDistance = (x: number, y: number): number => {
  let best = Number.POSITIVE_INFINITY;
  let inside = false;
  for (const [ax, ay, bx, by] of EDGES) {
    const ex = bx - ax;
    const ey = by - ay;
    const px = x - ax;
    const py = y - ay;
    const h = (px * ex + py * ey) / (ex * ex + ey * ey);
    const k = Math.min(1, Math.max(0, h));
    best = Math.min(best, (px - ex * k) ** 2 + (py - ey * k) ** 2);
    if (ay > y !== by > y && px < (ex * py) / ey) inside = !inside;
  }
  return Math.sqrt(best) * (inside ? -1 : 1);
};

// `elderSign` in overlay.wgsl and shield.wgsl undoes this packing. Few steps go
// to the inside, so the edge stays smooth in eight bits.
const FIELD_OUT = 0.25;
const FIELD_SPAN = 0.31;
const FIELD_SIZE = 256;

export interface SignTexture {
  readonly view: GPUTextureView;
  readonly sampler: GPUSampler;
}

/** The distance field as a texture, so one read draws the edge and its glow. */
export const createSignTexture = (device: GPUDevice): GPUTextureView => {
  const data = new Uint8Array(FIELD_SIZE * FIELD_SIZE).map((_, i) => {
    const x = (((i % FIELD_SIZE) + 0.5) / FIELD_SIZE) * 2 - 1;
    const y = ((Math.floor(i / FIELD_SIZE) + 0.5) / FIELD_SIZE) * 2 - 1;
    const v = (FIELD_OUT - elderSignDistance(x, y)) / FIELD_SPAN;
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
  });
  const texture = device.createTexture({
    size: [FIELD_SIZE, FIELD_SIZE],
    format: "r8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture }, data, { bytesPerRow: FIELD_SIZE }, [
    FIELD_SIZE,
    FIELD_SIZE,
  ]);
  return texture.createView();
};
