// The pointer on a view: a drag turns it, with Shift it pans, and the wheel or
// a pinch zooms on what is under the pointer.

import { type Camera, type V2, zoomAt } from "./camera";

/** Pointer travel, in px, that turns a click into a drag. */
const DRAG_PX = 4;
const TURN_RATE = 0.008; // radians per px

/** What the pointer does here, as it is told to the user. */
export const POINTER = [
  ["Drag", "turn"],
  ["⇧ drag", "pan"],
  ["Scroll", "zoom"],
] as const;

export interface Grip {
  readonly camera: () => Camera;
  readonly move: (patch: Partial<Camera>) => void;
  /** Something else has the pointer now. */
  readonly busy?: () => boolean;
  /** A press that went nowhere. */
  readonly click?: (at: V2, e: PointerEvent) => void;
}

/** A place in px from the corner of `host`. */
export const localTo =
  (host: HTMLElement) =>
  (e: MouseEvent): V2 => {
    const box = host.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

const dragBy = (
  { yaw, pitch, panX, panY }: Camera,
  by: V2,
  side: number,
  pan: boolean,
): Partial<Camera> =>
  pan
    ? { panX: panX + by.x / side, panY: panY + by.y / side }
    : { yaw: yaw - by.x * TURN_RATE, pitch: pitch - by.y * TURN_RATE };

const wireDrag = (
  host: HTMLElement,
  { camera, move, busy, click }: Grip,
  signal: AbortSignal,
): void => {
  const local = localTo(host);
  let last: V2 | null = null;
  let travel = 0;
  const press = (e: PointerEvent): void => {
    // On a Mac, Ctrl+click is a right click.
    if (busy?.() || e.button === 2 || (e.button === 0 && e.ctrlKey)) return;
    if (e.button === 1) e.preventDefault(); // no autoscroll
    last = local(e);
    travel = 0;
    host.setPointerCapture(e.pointerId);
  };
  const drag = (e: PointerEvent): void => {
    if (!last) return;
    const at = local(e);
    const by = { x: at.x - last.x, y: at.y - last.y };
    travel += Math.abs(by.x) + Math.abs(by.y);
    if (travel < DRAG_PX) return;
    last = at;
    host.dataset.dragging = "";
    const side = Math.min(host.clientWidth, host.clientHeight);
    move(dragBy(camera(), by, side, e.shiftKey));
  };
  const release = (e: PointerEvent): void => {
    if (last && travel < DRAG_PX && e.type === "pointerup")
      click?.(local(e), e);
    last = null;
    delete host.dataset.dragging;
  };
  host.addEventListener("pointerdown", press, { signal });
  host.addEventListener("pointermove", drag, { signal });
  host.addEventListener("pointerup", release, { signal });
  host.addEventListener("pointercancel", release, { signal });
};

/** Returns the way to let go of `host` again. */
export const wireView = (host: HTMLElement, grip: Grip): (() => void) => {
  const wires = new AbortController();
  const local = localTo(host);
  wireDrag(host, grip, wires.signal);
  const scroll = (e: WheelEvent): void => {
    e.preventDefault();
    if (grip.busy?.()) return;
    // A pinch arrives as Ctrl+wheel, in much smaller steps.
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
    const { clientWidth: w, clientHeight: h } = host;
    grip.move(zoomAt(grip.camera(), factor, local(e), w, h));
  };
  host.addEventListener("wheel", scroll, {
    passive: false,
    signal: wires.signal,
  });
  return () => wires.abort();
};
