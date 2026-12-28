import { expect, test } from "bun:test";
import { createFreshPresses, createOfferStore } from "~/ui/augmentOffer";

test("a key that was down before the offer opened chooses nothing", () => {
  let armed = true;
  const keys = createFreshPresses(() => armed);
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
  const keys = createFreshPresses(() => true);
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

test("a finger that was down before the page opened chooses nothing", () => {
  let armed = true;
  const presses = createFreshPresses(() => armed);
  const counts = (detail: number) => {
    let through = true;
    const stopPropagation = () => {
      through = false;
    };
    const preventDefault = () => {};
    presses.onClickCapture({ detail, stopPropagation, preventDefault });
    return through;
  };
  expect(counts(1)).toBe(false);
  presses.onPointerDownCapture();
  expect(counts(1)).toBe(true);
  // Each click needs a finger of its own, but a key or the pad has none.
  expect(counts(1)).toBe(false);
  expect(counts(0)).toBe(true);
  armed = false;
  presses.onPointerDownCapture();
  armed = true;
  expect(counts(1)).toBe(false);
});
