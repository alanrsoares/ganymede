// 3×3 rotation maths, row-major. Screen space is x right, y down, z toward the
// viewer, the same as ship.wgsl.

import type { V3 } from "~/hull/catalog";

export type Mat3 = readonly number[];

export const matMul = (a: Mat3, b: Mat3): number[] => {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
};

export const mulV = (m: Mat3, v: V3): V3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

/** The inverse, for a rotation. */
export const transpose = (m: Mat3): number[] => [
  m[0],
  m[3],
  m[6],
  m[1],
  m[4],
  m[7],
  m[2],
  m[5],
  m[8],
];

export const rotX = (a: number): Mat3 => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [1, 0, 0, 0, c, -s, 0, s, c];
};
const rotY = (a: number): Mat3 => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [c, 0, s, 0, 1, 0, -s, 0, c];
};
const rotZ = (a: number): Mat3 => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};

/** Rz(heading)·Rx(tilt)·Ry(roll), matching ship.wgsl's shipMat. */
export const shipMat = (heading: number, tilt: number, roll: number): Mat3 =>
  matMul(rotZ(heading), matMul(rotX(tilt), rotY(roll)));

/** A turntable: spin about the hull's up axis, then lean the table. */
export const turntable = (yaw: number, pitch: number): Mat3 =>
  matMul(rotX(pitch), rotZ(yaw));

const clampUnit = (n: number): number => Math.max(-1, Math.min(1, n));

/** The angles that make `shipMat` build `m`: the shader takes no matrix. */
export const shipAngles = (
  m: Mat3,
): { heading: number; tilt: number; roll: number } => {
  const tilt = Math.asin(clampUnit(m[7]));
  // Edge-on, heading and roll turn about the same axis, so heading takes both.
  return Math.abs(m[7]) > 0.99999
    ? { heading: Math.atan2(m[3], m[0]), tilt, roll: 0 }
    : {
        heading: Math.atan2(-m[1], m[4]),
        tilt,
        roll: Math.atan2(-m[6], m[8]),
      };
};

/** The `shipMat` angles of a hull that lies on a floor which runs away from the
 * viewer: Rx(pitch)·Rz(heading)·Rx(tilt)·Ry(roll). The floor shortens what
 * points up the screen, so turn the hull until its nose shows along `heading`
 * again, where its shots go. */
export const onFloor = (
  pitch: number,
  heading: number,
  tilt: number,
  roll: number,
): ReturnType<typeof shipAngles> => {
  const seen = Math.atan2(
    Math.sin(heading) * Math.cos(pitch),
    Math.cos(heading),
  );
  return shipAngles(matMul(rotX(pitch), shipMat(seen, tilt, roll)));
};

/** The part angles (Rz·Ry·Rx, as `partRotMat` reads them) that build `m`. */
export const partAngles = (m: Mat3): V3 => {
  const y = Math.asin(clampUnit(-m[6]));
  return Math.abs(m[6]) > 0.99999
    ? [0, y, Math.atan2(-m[1], m[4])]
    : [Math.atan2(m[7], m[8]), y, Math.atan2(m[3], m[0])];
};

/** A turn of `angle` about the unit vector `axis`. */
export const about = ([x, y, z]: V3, angle: number): Mat3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = 1 - c;
  return [
    c + x * x * k,
    x * y * k - z * s,
    x * z * k + y * s,
    y * x * k + z * s,
    c + y * y * k,
    y * z * k - x * s,
    z * x * k - y * s,
    z * y * k + x * s,
    c + z * z * k,
  ];
};

/** Rz·Ry·Rx, matching rotMat in rock.wgsl and base.wgsl. */
export const rockMat = (rx: number, ry: number, rz: number): Mat3 =>
  matMul(rotZ(rz), matMul(rotY(ry), rotX(rx)));

/** The angles that make `rockMat` build `m`. */
export const rockAngles = (
  m: Mat3,
): { rx: number; ry: number; rz: number } => ({
  rx: Math.atan2(m[7], m[8]),
  ry: Math.asin(clampUnit(-m[6])),
  rz: Math.atan2(m[3], m[0]),
});
