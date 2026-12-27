// A recorded run, flown again from its text, ends in the very same world.

import { afterEach, expect, test } from "bun:test";
import { NO_MEMORY } from "~/runtime/marks";
import { createRecorder, playBack } from "~/runtime/replay";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type MatchConfig,
  type Msg,
  STAGES,
  setGridBounds,
  update,
  type World,
} from "~/world";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

/** Fly as the runtime does: uneven ticks, actions, offers, and a turned phone. */
const fly = (launched: MatchConfig, gens: number) => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H);
  const recorder = createRecorder();
  let world: World = initArcadeWorld(11, launched);
  recorder.begin({ world, launched, memory: NO_MEMORY }); // as a resumed run
  const send = (msg: Msg) => {
    recorder.note(msg);
    world = update(msg, world);
  };
  const keys = { up: false, down: false, left: false, right: false };
  for (let i = 0; world.age < gens; i++) {
    if (i === 200)
      setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H, { w: 210, h: 400 });
    const sx = Math.sin(i / 25);
    send({ kind: "controlKeys", ...keys, space: i % 90 < 70, sx });
    if (i % 130 === 0) send({ kind: "action", actionId: 1 + (i % 5) });
    const [offer] = world.run?.offer ?? [];
    if (offer) send({ kind: "pickAugment", id: offer });
    if (world.run?.over) send({ kind: "nextStage" });
    send({ kind: "tick", steps: 1 + (i % 3), now: i * 16 });
  }
  return { recorder, world };
};

const RUNS: [string, MatchConfig][] = [
  ["arena", buildRunConfig("fighter", "normal")],
  ["stage", buildRunConfig("fighter", "easy", "stage", STAGES[1])],
  ["path", buildRunConfig("scout", "easy", "stage", STAGES[3])],
];

test.each(RUNS)("the %s run ends the same again", (_name, launched) => {
  const { recorder, world } = fly(launched, 2500);
  const text = recorder.recording(world) ?? "";
  const played = playBack(text);
  expect(played.same).toBe(true);
  expect(played.ticks).toBe(world.age);
  expect(played.world.score).toEqual(world.score);
  // One tick less is another world.
  const file = JSON.parse(text);
  file.log.pop();
  expect(playBack(JSON.stringify(file)).same).toBe(false);
});

test("an autobattle is not recorded", () => {
  const { recorder, world } = fly(RUNS[0][1], 10);
  recorder.stop();
  recorder.note({ kind: "tick", steps: 1, now: 0 });
  expect(recorder.recording(world)).toBeNull();
});
