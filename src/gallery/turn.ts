// Turn the assets of a packed frame by hand, the way the drydock turns a hull.

import {
  type Mat3,
  matMul,
  rockAngles,
  rockMat,
  rotX,
  shipAngles,
  shipMat,
  turntable,
} from "~/drydock/mat3";
import type { InstanceLayout } from "~/render/mesh-pass";
import {
  type FrameInstances,
  PILOT_LAYOUT,
  PLUME_LAYOUT,
  ROCK_LAYOUT,
  SHIP_LAYOUT,
} from "~/render/overlay/frame";

type Rows = Float32Array;

export interface Turn {
  yaw: number;
  pitch: number;
}

/** Spin `m` about its own up axis, which leans by `lean`, then tip it. */
const turned = (m: Mat3, { yaw, pitch }: Turn, lean: number): Mat3 =>
  matMul(turntable(yaw, lean + pitch), matMul(rotX(-lean), m));

const turnShips = (
  d: Rows,
  count: number,
  { floats, idx }: InstanceLayout<"heading" | "tilt" | "roll">,
  turn: Turn,
): void => {
  for (let o = 0; o < count * floats; o += floats) {
    const [h, t, r] = [d[o + idx.heading], d[o + idx.tilt], d[o + idx.roll]];
    // Nose up the screen, the same tilt leans the hull the other way.
    const to = shipAngles(turned(shipMat(h, t, r), turn, t * Math.cos(h)));
    d[o + idx.heading] = to.heading;
    d[o + idx.tilt] = to.tilt;
    d[o + idx.roll] = to.roll;
  }
};

const turnRocks = (d: Rows, count: number, turn: Turn): void => {
  const { floats, idx } = ROCK_LAYOUT;
  for (let o = 0; o < count * floats; o += floats) {
    const m = rockMat(d[o + idx.rx], d[o + idx.ry], d[o + idx.rz]);
    const to = rockAngles(turned(m, turn, 0));
    d[o + idx.rx] = to.rx;
    d[o + idx.ry] = to.ry;
    d[o + idx.rz] = to.rz;
  }
};

/** Turn each mesh in the frame about its own middle. Sprites are flat, so they
 * stay as they are. */
export const turnFrame = (frame: FrameInstances, turn: Turn): void => {
  if (turn.yaw === 0 && turn.pitch === 0) return;
  const { instances, counts, plumes, plumeCount, pilot, pilotClass } =
    frame.ships;
  for (const id of Object.keys(instances) as (keyof typeof instances)[])
    instances[id].forEach((rows, tier) => {
      turnShips(rows, counts[id][tier], SHIP_LAYOUT, turn);
    });
  turnShips(pilot, pilotClass ? 1 : 0, PILOT_LAYOUT, turn);
  turnShips(plumes, plumeCount, PLUME_LAYOUT, turn);
  turnRocks(frame.rockInstances, frame.rockCount, turn);
  turnRocks(frame.baseInstances, frame.baseCount, turn);
  turnRocks(frame.centerPadInstances, frame.centerPadCount, turn);
};
