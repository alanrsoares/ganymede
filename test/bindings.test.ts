import { afterEach, expect, test } from "bun:test";
import {
  ALT,
  BTN,
  canBindButton,
  canBindKey,
  codeOf,
  DEFAULT_KEYS,
  DEFAULT_PAD,
  keyAction,
  keyBinds,
  padBinds,
  readBinds,
  swapBind,
  swapPadBind,
} from "~/runtime/bindings";
import { bindName, keyGuide, keyName, steerKeys } from "~/ui/padPrompts";

const saved = (value: unknown) =>
  readBinds({
    getItem: () => (typeof value === "string" ? value : JSON.stringify(value)),
    setItem: () => {},
  });

afterEach(() => {
  keyBinds.val = DEFAULT_KEYS;
  padBinds.val = DEFAULT_PAD;
});

test("two actions trade places, so none is left without a key", () => {
  const next = swapBind(DEFAULT_KEYS, "boost", "KeyR");
  expect(next.boost).toBe("KeyR");
  expect(next.special).toBe("Digit4");
  expect(new Set(Object.values(next)).size).toBe(
    Object.values(DEFAULT_KEYS).length,
  );
  expect(swapBind(DEFAULT_KEYS, "boost", "Digit4")).toEqual(DEFAULT_KEYS);
});

test("arrows steer until they are given another job", () => {
  expect(keyAction("ArrowUp")).toBe("up");
  expect(steerKeys(DEFAULT_KEYS)).toBe("WASD / arrows");
  keyBinds.val = swapBind(DEFAULT_KEYS, "boost", "ArrowUp");
  expect(keyAction("ArrowUp")).toBe("boost");
  expect(keyAction("Digit4")).toBeUndefined();
  expect(steerKeys(keyBinds.val)).toBe("WASD");
});

test("the second-set button keeps every pair possible to press", () => {
  // Moved to a face button, `alt` may not sit under a pair of its own.
  const next = swapPadBind(DEFAULT_PAD, "alt", BTN.B);
  expect(next.alt).toBe(BTN.B);
  expect(next.boost).toBe(BTN.LT);
  expect(next.shield).toBe(BTN.LT + ALT);
  expect(Object.values(next)).not.toContain(BTN.B + ALT);
  // Taken by another action, it hands over the button that action had.
  const taken = swapPadBind(DEFAULT_PAD, "fire", BTN.LT);
  expect([taken.fire, taken.alt]).toEqual([BTN.LT, BTN.RT]);
  // A pair cannot be made of the button that makes the pairs.
  expect(swapPadBind(DEFAULT_PAD, "mine", BTN.LT)).toBe(DEFAULT_PAD);
  for (const table of [next, taken])
    expect(new Set(Object.values(table)).size).toBe(
      Object.values(DEFAULT_PAD).length,
    );
});

test("the ways out cannot be bound", () => {
  expect(canBindButton(BTN.START)).toBe(false);
  expect(canBindButton(BTN.DPAD_UP)).toBe(false);
  expect(canBindButton(BTN.L3)).toBe(true);
  for (const code of ["Escape", "F5", "MetaLeft", "ControlLeft", ""])
    expect(canBindKey(code)).toBe(false);
  expect(canBindKey("KeyF")).toBe(true);
  expect(codeOf({ code: "ShiftRight" })).toBe("Shift");
});

test("saved binds come back; damaged ones fall back whole", () => {
  const keys = swapBind(DEFAULT_KEYS, "fire", "KeyJ");
  expect(saved({ keys }).keys).toEqual(keys);
  // A table from before an action existed keeps what it has.
  expect(saved({ keys: { fire: "KeyJ" } }).keys.fire).toBe("KeyJ");
  for (const bad of [
    "{not json",
    "null",
    { keys: 4, pad: "x" },
    { keys: { fire: "KeyW" }, pad: { fire: BTN.LB } },
    { keys: { fire: "Escape" }, pad: { fire: BTN.START } },
    { keys: { fire: 3 }, pad: { fire: "3" } },
  ])
    expect(saved(bad)).toEqual({ keys: DEFAULT_KEYS, pad: DEFAULT_PAD });
});

test("prompts and the guide follow the binds", () => {
  expect(bindName("playstation", DEFAULT_PAD, "shield")).toBe("L2 + ○");
  expect(["Digit2", "KeyQ", "Period", "PageUp"].map(keyName)).toEqual([
    "2",
    "Q",
    ".",
    "Page Up",
  ]);
  const guide = keyGuide(swapBind(DEFAULT_KEYS, "fire", "KeyJ"));
  expect(guide.find((r) => r.action === "Fire")?.keys).toBe("J");
});
