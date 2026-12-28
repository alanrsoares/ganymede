import { expect, test } from "bun:test";
import { GREAT_HORRORS, LESSER_LORDS } from "~/hull/horrors";
import type { HullId } from "~/hull/ids";
import { bodyOf } from "~/render/overlay/ships";
import { castOf, createCurtain } from "~/runtime/cast";
import { flyTitle, titleWorld } from "~/runtime/title";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { initArcadeWorld, STAGES } from "~/world";

const names = (hulls: ReturnType<typeof castOf>["hulls"]) =>
  hulls.map((body) => body.join(":"));
const greatIn = (hulls: ReturnType<typeof castOf>["hulls"]) => [
  ...new Set(
    hulls
      .map(([id]) => id)
      .filter((id) => (GREAT_HORRORS as readonly HullId[]).includes(id)),
  ),
];

test("a stage has all that is small, and its own boss in each form", () => {
  for (const stage of STAGES) {
    const run = buildRunConfig("heavy", "normal", "stage", stage);
    const { hulls, pilot } = castOf(initArcadeWorld(5, run));
    const boss = stage.boss?.skin as HullId;
    expect(pilot).toBe("heavy");
    expect(greatIn(hulls)).toEqual([boss]);
    expect(hulls.filter(([id]) => id === boss)).toHaveLength(3);
    // Each body of a boss of its halfway fight, and of no other stage.
    const minis = [...(stage.flips ?? []), ...stage.entries].flatMap((e) =>
      e.mini ? [e.mini] : [],
    );
    for (const id of LESSER_LORDS)
      expect(hulls.filter(([hull]) => hull === id)).toHaveLength(
        minis.some((m) => m.skin === id) ? 2 : 0,
      );
    // What a singer calls is one of the small ones.
    const called = stage.entries.flatMap((e) =>
      e.calls ? [e.calls.skin] : [],
    );
    for (const id of called) expect(names(hulls)).toContain(`${id}:0`);
  }
});

test("the title has only what flies behind it", () => {
  let world = titleWorld(5);
  const { hulls } = castOf(world);
  expect(hulls.length).toBeLessThan(6);
  for (let i = 0; i < 900; i++) {
    world = flyTitle(world);
    for (const s of world.ships.items)
      expect(names(hulls)).toContain(bodyOf(s).join(":"));
  }
});

test("the curtain holds a new match until its bodies are built", async () => {
  const log: string[] = [];
  let left = 2;
  const missing = () => Array.from({ length: left }, () => () => void left--);
  const loader = {
    at: (share: number) => void log.push(`${share}`),
    done: () => void log.push("done"),
  };
  const curtain = createCurtain({ missing }, loader);
  const world = titleWorld(5);
  const down = curtain.isDown(world);
  await Promise.resolve();
  await Bun.sleep(1);
  expect(down).toBe(true);
  expect(curtain.isDown(world)).toBe(false);
  expect(log).toEqual(["0", "0.5", "1", "done"]);
  // The same bodies again: no wait, and no loader.
  expect(curtain.isDown({ ...world, config: { ...world.config } })).toBe(false);
  expect(log).toHaveLength(4);
});
