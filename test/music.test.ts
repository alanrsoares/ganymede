import { afterEach, expect, test } from "bun:test";
import { createMusic } from "~/runtime/audio";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** An audio context that only notes what was started, and each fade's goal. */
const fakeContext = () => {
  const starts: string[] = [];
  const goals: number[][] = [];
  const context = {
    currentTime: 0,
    decodeAudioData: async (bytes: ArrayBuffer) => ({
      duration: 100,
      track: new TextDecoder().decode(bytes),
    }),
    createGain: () => {
      const seen: number[] = [];
      goals.push(seen);
      const node = {
        gain: {
          value: 1,
          setTargetAtTime: (v: number) => seen.push(v),
          setValueCurveAtTime: () => {},
          cancelScheduledValues: () => {},
        },
        connect: (to: unknown) => to,
      };
      return node;
    },
    createBufferSource: () => {
      const src = {
        buffer: null as { track: string } | null,
        connect: (to: unknown) => to,
        start: () => starts.push(src.buffer?.track ?? ""),
        stop: () => {},
      };
      return src;
    },
  };
  return { context, starts, goals };
};

test("the old scene plays until the new track is there, and a boss starts over", async () => {
  const waiting = new Map<string, () => void>();
  globalThis.fetch = ((url: string) =>
    new Promise((done) => {
      const track = url.split("/").at(-1) ?? "";
      waiting.set(track, () => done(new Response(track)));
    })) as unknown as typeof fetch;
  const arrive = async (track: string) => {
    waiting.get(track)?.();
    await Bun.sleep(1);
  };

  const { context, starts, goals } = fakeContext();
  const ctx = context as unknown as AudioContext;
  const music = createMusic(ctx, {} as GainNode);
  const [, , arcade, boss] = goals; // one gain for each scene comes first
  const pump = () => {
    music.pump();
    music.pump();
  };

  music.setScene("arcade");
  await arrive("arcade-1.ogg");
  pump();
  expect(starts).toEqual(["arcade-1.ogg"]);

  music.setScene("boss");
  pump();
  expect(arcade?.at(-1)).toBe(1); // nothing to play yet: no fade
  await arrive("boss-1.ogg");
  pump();
  expect([arcade?.at(-1), boss?.at(-1)]).toEqual([0, 1]);
  expect(starts).toEqual(["arcade-1.ogg", "boss-1.ogg"]);

  music.setScene("arcade");
  pump();
  expect(starts.length).toBe(2); // the arcade track never stopped
  music.setScene("boss");
  pump();
  expect(starts.at(-1)).toBe("boss-1.ogg");
  expect(starts.length).toBe(3);
});
