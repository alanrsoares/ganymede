// How the drydock and the gallery look at a thing. In the drydock the scene,
// the picking and the gizmo all read the same pose, or a handle drifts off the
// mesh while the view turns.

import {
  type Mat3,
  matMul,
  mulV,
  shipAngles,
  shipMat,
  turntable,
} from "~/drydock/mat3";
import type { V3 } from "~/hull/catalog";

export type V2 = { x: number; y: number };

export interface Camera {
  yaw: number;
  pitch: number;
  zoom: number;
  /** Its centre, off the viewport centre, as a share of its short side. */
  panX: number;
  panY: number;
}

export interface Pose {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly heading: number;
  readonly tilt: number;
  readonly roll: number;
  readonly mat: Mat3;
}

/** One hull unit at zoom 1, as a share of the viewport's short side. */
const UNIT = 0.27;
export const ZOOM_LIMITS = [0.3, 10] as const;

/** Nose up, leaned like the hulls in play. */
export const HOME: Camera = {
  yaw: Math.PI,
  pitch: (28 * Math.PI) / 180,
  zoom: 1,
  panX: 0,
  panY: 0,
};

const QUARTER = Math.PI / 2;

/** Look straight down a hull axis, with its natural up side on top. */
export const AXIS_VIEWS = {
  "+z": { label: "Top", yaw: Math.PI, pitch: 0 },
  "-z": { label: "Bottom", yaw: 0, pitch: Math.PI },
  "+y": { label: "Front", yaw: 0, pitch: QUARTER },
  "-y": { label: "Back", yaw: Math.PI, pitch: QUARTER },
  "+x": { label: "Right", yaw: QUARTER, pitch: QUARTER },
  "-x": { label: "Left", yaw: -QUARTER, pitch: QUARTER },
} as const;
export type AxisView = keyof typeof AXIS_VIEWS;

const clampZoom = (zoom: number): number =>
  Math.min(ZOOM_LIMITS[1], Math.max(ZOOM_LIMITS[0], zoom));

/** The turn from `from` to `to`, the short way round. */
export const turnTo = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

export const poseOf = (cam: Camera, w: number, h: number, bank = 0): Pose => {
  const side = Math.min(w, h);
  const mat = matMul(turntable(cam.yaw, cam.pitch), shipMat(0, 0, bank));
  return {
    cx: w / 2 + cam.panX * side,
    cy: h / 2 + cam.panY * side,
    radius: side * UNIT * cam.zoom,
    mat,
    ...shipAngles(mat),
  };
};

export const project = ({ mat, cx, cy, radius }: Pose, v: V3): V2 => {
  const [x, y] = mulV(mat, v);
  return { x: cx + x * radius, y: cy + y * radius };
};

/** Zoom, and keep whatever is under `at` where it is. */
export const zoomAt = (
  cam: Camera,
  factor: number,
  at: V2,
  w: number,
  h: number,
): Pick<Camera, "zoom" | "panX" | "panY"> => {
  const zoom = clampZoom(cam.zoom * factor);
  const grown = zoom / cam.zoom;
  const side = Math.min(w, h);
  const [x, y] = [(at.x - w / 2) / side, (at.y - h / 2) / side];
  return {
    zoom,
    panX: x - (x - cam.panX) * grown,
    panY: y - (y - cam.panY) * grown,
  };
};

/** Zoom on the middle of the view. */
export const zoomBy = (cam: Camera, factor: number): Partial<Camera> =>
  zoomAt(cam, factor, { x: 0.5, y: 0.5 }, 1, 1);

/** Centre a box in the view, and fill about two thirds of it. */
export const frame = (
  cam: Camera,
  { min, max }: { min: V3; max: V3 },
): Camera => {
  const reach = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const zoom = clampZoom(0.66 / (UNIT * Math.max(reach, 0.05)));
  const [x, y] = mulV(turntable(cam.yaw, cam.pitch), [
    (min[0] + max[0]) / 2,
    (min[1] + max[1]) / 2,
    (min[2] + max[2]) / 2,
  ]);
  return { ...cam, zoom, panX: -x * UNIT * zoom, panY: -y * UNIT * zoom };
};

/** The name of the view, when it looks straight down an axis. */
export const viewLabel = (cam: Camera): string => {
  const hit = Object.values(AXIS_VIEWS).find(
    ({ yaw, pitch }) =>
      Math.abs(turnTo(cam.yaw, yaw)) < 0.01 &&
      Math.abs(turnTo(cam.pitch, pitch)) < 0.01,
  );
  return hit?.label ?? "User";
};
