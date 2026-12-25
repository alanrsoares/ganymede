import { expect, test } from "bun:test";
import type { Renderer } from "~/render/gpu";
import { createLastingRenderer } from "~/render/lasting";

const settle = () => new Promise((done) => setTimeout(done, 0));

/** A GPU whose devices die on demand, and which may refuse to come back. */
const rig = async (refusals: number) => {
  const log: string[] = [];
  const kill: (() => void)[] = [];
  let left = refusals;
  const lasting = await createLastingRenderer({
    build: async () => {
      if (kill.length > 0 && left-- > 0) throw new Error("no adapter");
      const id = kill.length;
      const lost = new Promise<void>((done) => kill.push(done));
      const renderer = {
        render: () => log.push(`draw ${id}`),
        dispose: () => log.push(`dispose ${id}`),
      } as unknown as Renderer;
      return { renderer, lost };
    },
    onFail: () => log.push("fail"),
    wait: async () => {},
    now: () => 0,
  });
  lasting.onLost(() => log.push("lost"));
  const draw = () =>
    lasting.render(...([] as unknown as Parameters<Renderer["render"]>));
  return { log, kill, draw, isDown: lasting.isDown };
};

test("a lost device is replaced, and nothing is drawn on the dead one", async () => {
  const { log, kill, draw, isDown } = await rig(2);
  draw();
  kill[0]();
  await Promise.resolve();
  await Promise.resolve();
  draw();
  expect(isDown()).toBe(true);
  await settle();
  expect(isDown()).toBe(false);
  draw();
  expect(log).toEqual(["draw 0", "lost", "dispose 0", "draw 1"]);
});

test("it gives up when the device never comes back, or dies every time", async () => {
  const gone = await rig(99);
  gone.kill[0]();
  await settle();
  expect(gone.log.at(-1)).toBe("fail");
  expect(gone.isDown()).toBe(true);

  const looping = await rig(0);
  for (let i = 0; i < 6; i++) {
    looping.kill[i]();
    await settle();
  }
  expect(looping.log.filter((l) => l === "fail")).toHaveLength(1);
  expect(looping.kill).toHaveLength(6);
});
