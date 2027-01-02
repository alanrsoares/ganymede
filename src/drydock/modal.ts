// The running transform. G, R, S or a gizmo handle starts it; then the pointer,
// the axis keys and typed numbers steer it until it is confirmed or cancelled.
// The hull shows every step, but history gets one step, and only on confirm.

import type { PartDef, V3 } from "~/hull/catalog";
import { project, type V2 } from "~/workbench/camera";
import {
  hulls,
  partsLabel,
  previewHull,
  pushUndo,
  selection,
  touchHull,
  view,
  viewPose,
} from "./store";
import {
  type Axis,
  type Change,
  describe,
  type Gesture,
  type Lens,
  type Lock,
  type Placement,
  place,
  readGesture,
  type TransformOp,
  typeKey,
} from "./transform";

interface Start {
  readonly i: number;
  readonly at: Placement;
  /** The part as it was, to put back exactly. */
  readonly part: PartDef;
}

interface Running {
  gesture: Gesture;
  readonly lens: Lens;
  readonly pivot: V3;
  readonly from: readonly Start[];
  /** Started on a gizmo handle: letting go confirms. */
  readonly drag: boolean;
  change: Change;
}

let run: Running | null = null;
let pointer: V2 = { x: 0, y: 0 };
let size = { w: 1, h: 1 };

export const running = (): Readonly<Running> | null => run;

/** The live numbers, while a transform runs. */
export const readout = (): string | null =>
  run && describe(run.gesture, run.change);

const startOf = (i: number): Start => {
  const part = structuredClone(hulls[view.cls].parts[i]);
  const { pos, rot = [0, 0, 0], scale } = part;
  return { i, part, at: { pos, rot, scale } };
};

const put = (i: number, { pos, rot, scale }: Placement): void => {
  const part = hulls[view.cls].parts[i];
  part.pos = [...pos];
  part.scale = [...scale];
  // Recipes leave a zero rotation out.
  if (rot.some(Boolean)) part.rot = [...rot];
  else delete part.rot;
};

/** The middle of the selection: what it turns and grows about. */
export const pivotOf = (picked: readonly number[]): V3 => {
  const { parts } = hulls[view.cls];
  const mean = (axis: Axis): number =>
    picked.reduce((sum, i) => sum + parts[i].pos[axis], 0) / picked.length;
  return [mean(0), mean(1), mean(2)];
};

const apply = (): void => {
  if (!run) return;
  run.change = readGesture(run.gesture, run.lens);
  for (const { i, at } of run.from) put(i, place(at, run.pivot, run.change));
  previewHull();
};

const steer = (patch: Partial<Gesture>): void => {
  if (!run) return;
  run.gesture = { ...run.gesture, ...patch };
  apply();
};

export const startTransform = (
  op: TransformOp,
  { lock = null, drag = false }: { lock?: Lock | null; drag?: boolean } = {},
): void => {
  const picked = selection();
  if (run || !view.design || picked.length === 0) return;
  const pose = viewPose(size.w, size.h);
  const pivot = pivotOf(picked);
  const gesture: Gesture = {
    op,
    lock,
    start: pointer,
    now: pointer,
    typed: "",
    snap: false,
    fine: false,
  };
  const lens = { ...pose, pivot: project(pose, pivot) };
  run = {
    gesture,
    lens,
    pivot,
    drag,
    from: picked.map(startOf),
    change: readGesture(gesture, lens),
  };
  previewHull();
};

const restore = (): void => {
  for (const { i, part } of run?.from ?? [])
    hulls[view.cls].parts[i] = structuredClone(part);
};

export const cancelTransform = (): void => {
  if (!run) return;
  restore();
  run = null;
  previewHull();
};

export const confirmTransform = (): void => {
  if (!run) return;
  const { gesture, change, from, pivot } = run;
  const moved = gesture.typed || gesture.now !== gesture.start;
  restore();
  run = null;
  if (!moved) {
    previewHull();
    return;
  }
  pushUndo(`${gesture.op} ${partsLabel()}`);
  for (const { i, at } of from) put(i, place(at, pivot, change));
  touchHull();
};

/** Follow the pointer. Shift slows it to a tenth, for fine work. */
export const trackPointer = (
  to: V2,
  viewport: { w: number; h: number },
  { shiftKey, ctrlKey }: { shiftKey: boolean; ctrlKey: boolean },
): void => {
  const pace = shiftKey ? 0.1 : 1;
  const [dx, dy] = [(to.x - pointer.x) * pace, (to.y - pointer.y) * pace];
  pointer = to;
  size = viewport;
  if (!run) return;
  const { now } = run.gesture;
  steer({
    now: { x: now.x + dx, y: now.y + dy },
    snap: ctrlKey,
    fine: shiftKey,
  });
};

const AXIS_KEYS: Record<string, Axis> = { x: 0, y: 1, z: 2 };
const OP_KEYS: Record<string, TransformOp> = {
  g: "move",
  r: "rotate",
  s: "scale",
};
const ARROWS: Record<string, V2> = {
  arrowleft: { x: -1, y: 0 },
  arrowright: { x: 1, y: 0 },
  arrowup: { x: 0, y: -1 },
  arrowdown: { x: 0, y: 1 },
};

const lockOn = (axis: Axis, plane: boolean): void => {
  const was = run?.gesture.lock;
  const again = was?.axis === axis && was.plane === plane;
  steer({ lock: again ? null : { axis, plane } });
};

const nudge = ({ x, y }: V2, fine: boolean): void => {
  if (!run) return;
  const { now } = run.gesture;
  const step = fine ? 1 : 8;
  steer({ now: { x: now.x + x * step, y: now.y + y * step } });
};

const switchTo = (op: TransformOp): void => {
  const { lock = null } = run?.gesture ?? {};
  cancelTransform();
  startTransform(op, { lock });
};

const steerByKey = (key: string, shift: boolean): boolean => {
  if (key in AXIS_KEYS) lockOn(AXIS_KEYS[key], shift);
  else if (key in ARROWS) nudge(ARROWS[key], shift);
  else if (key in OP_KEYS) switchTo(OP_KEYS[key]);
  else {
    const typed = typeKey(run?.gesture.typed ?? "", key);
    if (typed === null) return false;
    steer({ typed });
  }
  return true;
};

/** Every key belongs to the transform while it runs. True when one did. */
export const transformKey = ({
  key,
  shiftKey,
}: {
  key: string;
  shiftKey: boolean;
}): boolean => {
  if (!run) return false;
  if (key === "Enter" || key === " ") confirmTransform();
  else if (key === "Escape") cancelTransform();
  else if (!steerByKey(key === "Backspace" ? key : key.toLowerCase(), shiftKey))
    return key !== "Shift" && key !== "Control" && key !== "Meta";
  return true;
};
