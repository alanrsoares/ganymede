import { afterEach, beforeEach, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { createMusic, sceneFor, TRACKS } from "~/runtime/music";
import type { World } from "~/world";
import { STAGE_FOUR, STAGE_TWO } from "~/world";

const realFetch = globalThis.fetch;
const LONG = 200;
let asked: string[] = [];
let missing = new Set<string>();

beforeEach(() => {
  asked = [];
  missing = new Set();
  globalThis.fetch = (async (url: string) => {
    const track = url.split("/").at(-1)?.replace(".ogg", "") ?? "";
    asked.push(track);
    if (missing.has(track)) throw new Error("offline");
    return new Response(track);
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A player on an audio context that only notes what starts and what stops. */
const setUp = () => {
  const log: string[] = [];
  const clock = { currentTime: 0 };
  const context = Object.assign(clock, {
    decodeAudioData: async (bytes: ArrayBuffer) => ({
      duration: LONG,
      track: new TextDecoder().decode(bytes),
    }),
    createGain: () => ({
      gain: { setValueCurveAtTime: () => {} },
      connect: (to: unknown) => to,
    }),
    createBufferSource: () => {
      const src = {
        buffer: null as { track: string } | null,
        connect: (to: unknown) => to,
        start: (at: number) =>
          log.push(`${src.buffer?.track} from ${Math.round(at)}`),
        stop: (at: number) =>
          log.push(`${src.buffer?.track} until ${Math.round(at)}`),
      };
      return src;
    },
  });
  const music = createMusic(
    context as unknown as AudioContext,
    {} as unknown as GainNode,
  );
  const goTo = async (time: number) => {
    clock.currentTime = time;
    music.pump();
    await Bun.sleep(1); // the track loads
    music.pump();
  };
  return { music, log, goTo };
};

test("a scene takes its tracks in turn, and loads each one only when it is due", async () => {
  const { music, log, goTo } = setUp();
  music.setScene("battle");
  await goTo(0);
  await goTo(100);
  expect(asked).toEqual(["battle-1"]);
  await goTo(180);
  expect(asked).toEqual(["battle-1", "battle-2"]);
  expect(log).toEqual(["battle-1 from 0"]);
  await goTo(197.4);
  expect(log.slice(1)).toEqual(["battle-1 until 200", "battle-2 from 198"]);
});

test("a scene of one track loops it without a second download", async () => {
  const { music, log, goTo } = setUp();
  music.setScene("menu");
  await goTo(0);
  await goTo(180);
  await goTo(197.4);
  expect(asked).toEqual(["menu-1"]);
  expect(log.at(-1)).toBe("menu-1 from 198");
});

test("the old track plays until the new one has loaded", async () => {
  const { music, log, goTo } = setUp();
  music.setScene("stage-1");
  await goTo(0);
  music.setScene("boss");
  music.pump();
  expect(log).toEqual(["stage-1 from 0"]);
  await goTo(10);
  expect(log.slice(1)).toEqual(["stage-1 until 12", "boss-1 from 10"]);
});

test("a dead boss brings silence, and the end piece plays once", async () => {
  const { music, log, goTo } = setUp();
  music.setScene("final");
  await goTo(0);
  music.setScene("hush");
  await goTo(5);
  music.skip();
  await goTo(50);
  expect(log).toEqual(["final-1 from 0", "final-1 until 2"]);
  music.setScene("victory");
  await goTo(60);
  await goTo(250);
  await goTo(500);
  expect(log.slice(2)).toEqual(["victory-1 from 60"]);
});

test("a track that does not load gives way to the next one", async () => {
  const { music, log, goTo } = setUp();
  missing.add("boss-1");
  music.setScene("boss");
  await goTo(1);
  expect(log).toEqual([]);
  await goTo(7);
  expect(log).toEqual(["boss-2 from 7"]);
});

test("each moment of a run has its scene", () => {
  const run = { over: false };
  const waves = { config: { format: "waves" }, run, winner: null };
  const at = (stage: object, more: object = {}) =>
    sceneFor(
      {
        ...waves,
        config: { format: "scroll", run: { stage } },
        ...more,
      } as unknown as World,
      "match",
    );
  const world = waves as unknown as World;
  expect(sceneFor(world, "menu")).toBe("menu");
  expect(sceneFor({ ...world, run: null }, "match")).toBe("battle");
  expect(sceneFor(world, "match")).toBe("arcade");
  expect(
    sceneFor(
      { ...world, run: { ...run, over: true } } as unknown as World,
      "results",
    ),
  ).toBe("over");
  expect(at(STAGE_TWO, { scrollY: 400 })).toBe("hush");
  expect(at(STAGE_TWO, { scrollY: -1800 })).toBe("hush");
  expect(at(STAGE_TWO, { scroll: null })).toBe("stage-2");
  expect(at(STAGE_TWO, { flip: {} })).toBe("battle");
  expect(at(STAGE_TWO, { boss: {} })).toBe("boss");
  expect(at(STAGE_FOUR, { boss: {} })).toBe("final");
  expect(at(STAGE_FOUR, { boss: { dying: 3 } })).toBe("hush");
  expect(at(STAGE_FOUR, { run: { over: true }, winner: "cyan" })).toBe(
    "victory",
  );
});

test("the files and the list of tracks agree", () => {
  const files = readdirSync("src/assets/audio/music").filter((f) =>
    f.endsWith(".ogg"),
  );
  const listed = Object.values(TRACKS).flat();
  expect(files.sort()).toEqual(listed.map((t) => `${t}.ogg`).sort());
});
