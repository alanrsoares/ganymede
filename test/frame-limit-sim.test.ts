// A limit of 30 puts two steps in a frame. The run must come out the same.

import { expect, test } from "bun:test";
import { createAccumulator } from "~/engine/loop";
import { stageWindow } from "~/render/view";
import { initLoopState, stepSimulation } from "~/runtime/frame";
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
