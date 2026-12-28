import { expect, test } from "bun:test";
import { SIGN_STROKES } from "~/render/elder-sign";
import { createSession } from "~/runtime/session";
import { PULLS } from "~/ui/openingSign";
import { createPressGate } from "~/ui/pressGate";

type Point = readonly [x: number, y: number];

const cornersOf = (stroke: string): Point[] => {
  const n = stroke.slice(1, -1).split(" ").map(Number);
  return Array.from({ length: n.length / 2 }, (_, i) => [
    n[2 * i],
    n[2 * i + 1],
  ]);
};

const isIn = (corners: readonly Point[], [x, y]: Point): boolean =>
  corners.filter(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % corners.length];
    return ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay);
  }).length %
    2 ===
  1;

/** Every tenth point of the sheet, each way. */
const SHEET = Array.from(
  { length: 201 ** 2 },
  (_, i): Point => [(i % 201) * 10 - 1000, Math.floor(i / 201) * 10 - 1000],
);

const toLine = ([x, y]: Point, line: readonly Point[]): number =>
  Math.min(
    ...line.slice(1).map(([bx, by], i) => {
      const [ax, ay] = line[i];
      const [ex, ey] = [bx - ax, by - ay];
      const h = ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey);
      const k = Math.min(1, Math.max(0, h));
      return Math.hypot(x - ax - ex * k, y - ay - ey * k);
    }),
  );

test("the brush of the opening leaves no part of the sign out", () => {
  const missed = SIGN_STROKES.flatMap((stroke, i) => {
    const corners = cornersOf(stroke);
    const pulls = PULLS.filter((p) => p.stroke === i);
    return SHEET.filter((at) => isIn(corners, at))
      .concat(corners)
      .filter((at) => !pulls.some((p) => toLine(at, p.line) <= p.width / 2));
  });
  expect(missed).toEqual([]);
});

test("the brush lights nothing again that has gone out", () => {
  const again = PULLS.flatMap((old) => {
    const later = PULLS.filter(
      (p) => p.stroke === old.stroke && p.from > old.to + 200,
    );
    const corners = cornersOf(SIGN_STROKES[old.stroke]);
    return SHEET.filter((at) =>
      later.some((p) =>
        [p, old].every((q) => toLine(at, q.line) <= q.width / 2),
      ),
    ).filter((at) => isIn(corners, at));
  });
  expect(again).toEqual([]);
});

const event = (type: string, more: Partial<KeyboardEvent> = {}) => ({
  ...{ type, code: "", repeat: false, isTrusted: true },
  ...{ ctrlKey: false, metaKey: false, altKey: false },
  ...more,
});

const gateAt = (...before: ReturnType<typeof event>[]) => {
  let presses = 0;
  const gate = createPressGate(() => presses++);
  for (const e of before) gate.takes(e);
  return {
    open: gate.open,
    presses: () => presses,
    takes: (type: string, more?: Partial<KeyboardEvent>) =>
      gate.takes(event(type, more)),
  };
};

test("one key ends the opening, and nothing of that press goes further", () => {
  const gate = gateAt();
  expect(gate.takes("keydown", { code: "Enter" })).toBe(true);
  gate.open();
  expect(gate.takes("keydown", { code: "Enter", repeat: true })).toBe(true);
  expect(gate.takes("keyup", { code: "Enter" })).toBe(true);
  expect(gate.presses()).toBe(1);
  expect(gate.takes("keydown", { code: "Enter" })).toBe(false);
  expect(gate.takes("keyup", { code: "Enter" })).toBe(false);
});

test("a finger ends the opening, and its late click starts no run", () => {
  const gate = gateAt();
  expect(gate.takes("pointerdown")).toBe(false);
  expect(gate.presses()).toBe(0);
  expect(gate.takes("pointerup")).toBe(false);
  expect(gate.presses()).toBe(1);
  expect(gate.takes("mousedown")).toBe(true);
  expect(gate.takes("click")).toBe(true);
  for (const type of ["pointerdown", "pointerup", "mousedown", "click"])
    expect(gate.takes(type)).toBe(false);
  expect(gate.presses()).toBe(1);
});

test("a swipe ends it too, and the tap after it is a tap", () => {
  const gate = gateAt(event("pointerdown"), event("pointerup"));
  expect(gate.takes("pointerdown")).toBe(false);
  expect(gate.takes("click")).toBe(false);
});

test("a click with no finger or key before it is a whole press", () => {
  const gate = gateAt();
  expect(gate.takes("click")).toBe(true);
  expect(gate.presses()).toBe(1);
  expect(gate.takes("click")).toBe(false);
});

test("the keys of the browser pass, and do not end the opening", () => {
  const gate = gateAt();
  expect(gate.takes("keydown", { code: "KeyR", metaKey: true })).toBe(false);
  expect(gate.takes("keydown", { code: "F5" })).toBe(false);
  expect(gate.takes("keydown", { code: "ShiftLeft", altKey: true })).toBe(
    false,
  );
  expect(gate.presses()).toBe(0);
  gate.takes("keydown", { code: "Escape" });
  expect(gate.presses()).toBe(1);
});

test("what is held when the opening ends by itself starts nothing", () => {
  const held = { code: "Enter", repeat: true };
  const key = gateAt(event("keydown", held));
  key.open();
  expect(key.takes("keydown", held)).toBe(true);
  expect(key.takes("keyup", { code: "Enter" })).toBe(true);
  const mouse = gateAt(event("pointerdown"));
  mouse.open();
  expect(mouse.takes("pointerup")).toBe(false);
  expect(mouse.takes("click")).toBe(true);
  expect(mouse.presses() + key.presses()).toBe(0);
  const nothing = gateAt();
  nothing.open();
  expect(nothing.takes("click")).toBe(false);
});

test("after a pad has ended it, the clicks of the pad count", () => {
  const gate = gateAt(event("keydown", { code: "Enter" }));
  expect(gate.takes("click", { isTrusted: false })).toBe(false);
});

test("the press that ends it turns the sound on, and nothing before does", () => {
  const { document, window } = globalThis;
  const win = new EventTarget();
  Object.assign(globalThis, { document: new EventTarget(), window: win });
  try {
    let resumed = 0;
    const session = createSession({
      audio: { resume: () => resumed++, sleep: () => {} },
      onHide: () => {},
    });
    win.dispatchEvent(new Event("keydown"));
    session.wake();
    expect(resumed).toBe(0);
    session.hear();
    expect(resumed).toBe(1);
    // The browser can refuse it to Escape or to a pad. The next press asks again.
    win.dispatchEvent(new Event("click"));
    expect(resumed).toBe(2);
  } finally {
    Object.assign(globalThis, { document, window });
  }
});
