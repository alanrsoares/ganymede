import { expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import { createHudPref } from "~/ui/hud";

const KEY = "ganymede.hud.status";

const fakeKv = (seed?: string): Kv => {
  const map = new Map<string, string>();
  if (seed !== undefined) map.set(KEY, seed);
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
};

test("a HUD switch starts on and ignores corrupt saved values", () => {
  expect(createHudPref("status", fakeKv()).val).toBe(true);
  expect(createHudPref("status", fakeKv("bogus")).val).toBe(true);
});

test("a HUD switch persists across sessions, each on its own key", () => {
  const storage = fakeKv();
  const shown = createHudPref("status", storage);
  shown.val = false;
  expect(createHudPref("status", storage).val).toBe(false);
  expect(createHudPref("hp", storage).val).toBe(true);
  shown.val = true;
  expect(createHudPref("status", storage).val).toBe(true);
});

test("storage errors do not break live toggling", () => {
  const fail = () => {
    throw new Error("quota exceeded");
  };
  const shown = createHudPref("status", { getItem: fail, setItem: fail });
  expect(shown.val).toBe(true);
  shown.val = false;
  expect(shown.val).toBe(false);
});
