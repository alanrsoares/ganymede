import { beforeEach, describe, expect, test } from "bun:test";
import { COMMANDS } from "~/drydock/commands";
import { mulV } from "~/drydock/mat3";
import {
  confirmTransform,
  readout,
  running,
  startTransform,
  trackPointer,
  transformKey,
} from "~/drydock/modal";
import {
  hulls,
  isDirty,
  redo,
  saveHulls,
  selectPart,
  setCls,
  stockHull,
  undo,
  undoLabel,
} from "~/drydock/store";
import {
  AXIS_VIEWS,
  frame,
  HOME,
  poseOf,
  project,
  viewLabel,
  zoomAt,
  zoomBy,
} from "~/workbench/camera";
import { chordOf, keyCaps } from "~/workbench/chords";

const press = (e: Partial<KeyboardEvent>) => ({
  key: "",
  code: "",
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...e,
});

describe("commands", () => {
  test("no two commands share an id or a key", () => {
    const ids = COMMANDS.map((c) => c.id);
    const keys = COMMANDS.flatMap((c) => c.keys ?? []);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("reads chords the same on a Mac and on a PC", () => {
    const redoKey = press({ key: "Z", code: "KeyZ", shiftKey: true });
    expect(chordOf({ ...redoKey, metaKey: true }, true)).toBe("mod+shift+z");
    expect(chordOf({ ...redoKey, ctrlKey: true }, false)).toBe("mod+shift+z");
    // Alt+H types a symbol on a Mac.
    const alt = press({ key: "˙", code: "KeyH", altKey: true });
    expect(chordOf(alt, true)).toBe("alt+h");
    const help = press({ key: "?", code: "Slash", shiftKey: true });
    expect(chordOf(help, true)).toBe("?");
    expect(chordOf(press({ key: "7", code: "Numpad7" }), true)).toBe("num7");
    expect(chordOf(press({ key: " ", code: "Space" }), true)).toBe("space");
  });

  test("shows a chord as key caps", () => {
    expect(keyCaps("alt+7").at(-1)).toBe("7");
    expect(keyCaps("space")).toEqual(["Space"]);
    expect(["num7", "numdecimal"].flatMap(keyCaps)).toEqual(["Num 7", "Num ."]);
    expect(keyCaps("+")).toEqual(["+"]);
    expect(keyCaps("shift++")).toEqual(["⇧", "+"]);
  });
});

describe("camera", () => {
  const facing = { "+x": 0, "-x": 0, "+y": 1, "-y": 1, "+z": 2, "-z": 2 };
  test("an axis view points its axis at the viewer", () => {
    for (const [axis, i] of Object.entries(facing)) {
      const { yaw, pitch, label } = AXIS_VIEWS[axis as keyof typeof facing];
      const cam = { ...HOME, yaw, pitch };
      const v: [number, number, number] = [0, 0, 0];
      v[i] = axis.startsWith("+") ? 1 : -1;
      expect(mulV(poseOf(cam, 800, 600).mat, v)[2]).toBeCloseTo(1);
      expect(viewLabel(cam)).toBe(label);
    }
    expect(viewLabel(HOME)).toBe("User");
  });

  test("zoom keeps the point under the pointer still", () => {
    const at = { x: 500, y: 120 };
    const before = poseOf(HOME, 800, 600);
    const after = poseOf(
      { ...HOME, ...zoomAt(HOME, 1.7, at, 800, 600) },
      800,
      600,
    );
    expect((at.x - after.cx) / after.radius).toBeCloseTo(
      (at.x - before.cx) / before.radius,
    );
    expect((at.y - after.cy) / after.radius).toBeCloseTo(
      (at.y - before.cy) / before.radius,
    );
  });

  test("a zoom key keeps the middle of the view still", () => {
    const cam = { ...HOME, panX: 0.2, panY: -0.1 };
    const { zoom, panX, panY } = { ...cam, ...zoomBy(cam, 1.5) };
    expect([zoom, panX / zoom, panY / zoom]).toEqual([
      1.5,
      expect.closeTo(0.2),
      expect.closeTo(-0.1),
    ]);
  });

  test("framing a box puts its middle in the middle", () => {
    const cam = frame(HOME, { min: [0.5, 0.5, 0], max: [0.7, 0.9, 0.2] });
    const mid = project(poseOf(cam, 800, 600), [0.6, 0.7, 0.1]);
    expect(mid.x).toBeCloseTo(400);
    expect(mid.y).toBeCloseTo(300);
  });
});

describe("a running transform", () => {
  const viewport = { w: 800, h: 600 };
  const plain = { shiftKey: false, ctrlKey: false };
  const type = (keys: string) => {
    for (const key of keys) transformKey({ key, shiftKey: false });
  };
  const part = () => hulls.scout.parts[2];

  beforeEach(() => {
    hulls.scout = stockHull("scout");
    setCls("scout");
    saveHulls();
    selectPart(2);
    trackPointer({ x: 300, y: 200 }, viewport, plain);
  });

  test("G X .25 Enter moves the part once, as one undo step", () => {
    const [x, y, z] = part().pos;
    startTransform("move");
    type("x.25");
    expect(readout()).toBe("Move X 0.250 along hull X  [.25]");
    transformKey({ key: "Enter", shiftKey: false });
    expect(running()).toBeNull();
    expect(part().pos).toEqual([expect.closeTo(x + 0.25), y, z]);
    expect(undoLabel()).toStartWith("move ");
    undo();
    expect(hulls.scout).toEqual(stockHull("scout"));
    expect(isDirty()).toBe(false);
    redo();
    expect(part().pos[0]).toBeCloseTo(x + 0.25);
  });

  test("Escape puts the part back exactly, with nothing to undo", () => {
    const label = undoLabel();
    startTransform("rotate");
    trackPointer({ x: 500, y: 500 }, viewport, plain);
    expect(part()).not.toEqual(stockHull("scout").parts[2]);
    transformKey({ key: "Escape", shiftKey: false });
    expect(hulls.scout).toEqual(stockHull("scout"));
    expect(undoLabel()).toBe(label);
  });

  test("letting go without a move changes nothing", () => {
    const label = undoLabel();
    startTransform("scale", { drag: true });
    confirmTransform();
    expect(undoLabel()).toBe(label);
    expect(isDirty()).toBe(false);
  });
});
