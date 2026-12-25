import { expect, test } from "bun:test";
import { BTN, padFamily } from "~/runtime/gamepad";
import { type Box, createRepeater, nextIndex } from "~/ui/padNav";
import { buttonNames } from "~/ui/padPrompts";

const box = (left: number, top: number, w = 100, h = 40): Box => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

// The arcade lobby: two columns of cards over one full-width button.
const LOBBY = {
  arena: box(0, 0),
  stage: box(110, 0),
  scout: box(0, 100),
  fighter: box(110, 100),
  easy: box(260, 0),
  hard: box(260, 50),
  start: box(0, 300, 360),
};
const NAMES = Object.keys(LOBBY) as (keyof typeof LOBBY)[];

const go = (
  from: keyof typeof LOBBY,
  dir: Parameters<typeof nextIndex>[2],
  inLine = false,
) => {
  const names = NAMES.filter((n) => n !== from);
  const at = nextIndex(
    names.map((n) => LOBBY[n]),
    LOBBY[from],
    dir,
    inLine,
  );
  return names[at] ?? null;
};

test("a step goes to the neighbour in line", () => {
  expect(go("arena", "right")).toBe("stage");
  expect(go("stage", "right")).toBe("easy");
  expect(go("arena", "down")).toBe("scout");
  expect(go("fighter", "up")).toBe("stage");
});

test("a far control in line beats a near one in the next column", () => {
  expect(go("hard", "down")).toBe("start");
  expect(go("hard", "down", true)).toBe("start");
});

test("off to one side counts only when nothing is in line", () => {
  expect(go("scout", "right")).toBe("fighter");
  expect(go("fighter", "right")).toBe("hard");
  expect(go("fighter", "right", true)).toBeNull();
  expect(go("arena", "up")).toBeNull();
});

test("a held stick steps once, waits, then repeats", () => {
  const r = createRepeater();
  const right = [1, 0] as const;
  expect(r.step(right, 0)).toEqual({ dir: "right", count: 0 });
  expect(r.step(right, 379)).toBeNull();
  expect(r.step(right, 380)).toEqual({ dir: "right", count: 1 });
  expect(r.step(right, 489)).toBeNull();
  expect(r.step(right, 490)).toEqual({ dir: "right", count: 2 });
  expect(r.step([0, 0], 500)).toBeNull();
  expect(r.step(right, 510)).toEqual({ dir: "right", count: 0 });
});

test("a thumb that drifts to a diagonal does not change direction", () => {
  const r = createRepeater();
  r.step([0, 1], 0);
  expect(r.step([0.75, 0.65], 16)).toBeNull();
  expect(r.step([1, 0.1], 32)).toEqual({ dir: "right", count: 0 });
});

test("a direction held into a new menu waits for the stick to centre", () => {
  const r = createRepeater();
  r.step([0, 1], 0);
  r.latch();
  expect(r.step([0, 1], 2000)).toBeNull();
  r.step([0, 0], 2016);
  expect(r.step([0, 1], 2032)).toEqual({ dir: "down", count: 0 });
});

test("the prompts name the buttons as the pad prints them", () => {
  expect(padFamily("DualSense (Vendor: 054c Product: 0ce6)")).toBe(
    "playstation",
  );
  expect(padFamily("Generic USB pad")).toBe("xbox");
  expect(buttonNames("playstation", BTN.LT, BTN.A)).toBe("L2 + ✕");
  expect(buttonNames("nintendo", BTN.A)).toBe("B");
});
