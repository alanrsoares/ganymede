import { expect, test } from "bun:test";
import { createFreshKeys, createOfferStore } from "~/ui/augmentOffer";

test("a key that was down before the offer opened chooses nothing", () => {
  let armed = true;
  const keys = createFreshKeys(() => armed);
  const counts = (
    on: "onKeyDownCapture" | "onKeyUpCapture",
    repeat = false,
  ) => {
    let stopped = false;
    keys[on]({
      code: "Space",
      repeat,
      preventDefault: () => {
        stopped = true;
      },
    });
    return !stopped;
  };
  expect(counts("onKeyDownCapture", true)).toBe(false);
  expect(counts("onKeyUpCapture")).toBe(false);
  expect(counts("onKeyDownCapture")).toBe(true);
  expect(counts("onKeyDownCapture", true)).toBe(true);
  expect(counts("onKeyUpCapture")).toBe(true);
  // One that goes down too early chooses nothing, even if it is held.
  armed = false;
  expect(counts("onKeyDownCapture")).toBe(false);
  armed = true;
  expect(counts("onKeyDownCapture", true)).toBe(false);
  expect(counts("onKeyUpCapture")).toBe(false);
});

test("a new offer takes no pick until it has been up for a moment", () => {
  let now = 5000;
  const store = createOfferStore(() => now);
  store.set(["maw", "shoal"]);
  expect(store.armed()).toBe(false);
  now += 700;
  expect(store.armed()).toBe(true);
  store.set(["cage", "storm"]);
  expect(store.armed()).toBe(false);
});

test("an Enter that is held presses once", () => {
  const keys = createFreshKeys(() => true);
  const stops = (repeat: boolean) => {
    let stopped = false;
    const preventDefault = () => {
      stopped = true;
    };
    keys.onKeyDownCapture({ code: "NumpadEnter", repeat, preventDefault });
    return stopped;
  };
  expect([stops(false), stops(true), stops(true)]).toEqual([false, true, true]);
});
