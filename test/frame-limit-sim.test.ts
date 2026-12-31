// A limit of 30 puts two steps in a frame. The run must come out the same.

import { expect, test } from "bun:test";
import { createAccumulator } from "~/engine/loop";
import { stageWindow } from "~/render/view";
import {
  initLoopState,
  panTo,
  stepSimulation,
  updateScreenShake,
} from "~/runtime/frame";
import { update, type World } from "~/world";
import { flyTo } from "../scripts/lib/moment";

/** Four seconds of the run at this many frames a second. */
const flown = (start: World, hz: number, most?: number) => {
  const state = initLoopState();
  const steps = createAccumulator(() => start.config.tempo);
  let world = start;
  const dispatch = (msg: Parameters<typeof update>[0]) => {
    world = update(msg, world);
  };
  for (let i = 0; i < hz * 4; i++) {
    stepSimulation(steps, dispatch, 1 / hz, 1000, 0, state, most);
  }
  return world;
};

test("a frame limit does not change the run", () => {
  const start = flyTo("1:boss", stageWindow(390, 844)).world;
  expect(flown(start, 30, 1)).toEqual(flown(start, 60));
});

test.each([30, 120, 144])("the view eases as fast at %d Hz as at 60", (hz) => {
  const { world } = flyTo("1:boss", stageWindow(390, 844));
  const canvas = { style: {} } as HTMLCanvasElement;
  const eased = (rate: number) => {
    const state = initLoopState();
    // The first look at a world takes its blasts and its boss as new.
    updateScreenShake(canvas, world, 0, state, 1, undefined, 0);
    Object.assign(state, { pan: 0, shake: 7, flash: 1 });
    for (let i = 0; i < rate / 2; i++) {
      panTo(world, state, 60 / rate);
      updateScreenShake(canvas, world, 0, state, 1, undefined, 60 / rate);
    }
    return state;
  };
  const [now, then] = [eased(hz), eased(60)];
  expect(then.pan).toBeGreaterThan(0);
  for (const key of ["pan", "shake", "flash"] as const)
    expect(now[key]).toBeCloseTo(then[key], 6);
});
