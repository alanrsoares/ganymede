// The pointer in the viewport: turn, pan and zoom the view, pick parts, and
// hand the pointer to a running transform.

import { pickPart } from "~/hull/bake";
import { zoomAt } from "./camera";
import { mulV, transpose } from "./mat3";
import {
  cancelTransform,
  confirmTransform,
  running,
  startTransform,
  trackPointer,
} from "./modal";
import {
  hulls,
  isShown,
  moveCamera,
  selection,
  selectPart,
  view,
  viewPose,
} from "./store";
import type { Lock, TransformOp, V2 } from "./transform";

/** Pointer travel, in px, that turns a click into a drag. */
const DRAG_PX = 4;

export interface Handle {
  readonly op: TransformOp;
  readonly lock: Lock | null;
}

const partAt = (host: HTMLElement, at: V2): number => {
  const { cx, cy, radius, mat } = viewPose(host.clientWidth, host.clientHeight);
  // The camera has no perspective: undo the pose, then look along the view.
  const back = transpose(mat);
  const origin = mulV(back, [(at.x - cx) / radius, (at.y - cy) / radius, 0]);
  const shown = hulls[view.cls].parts.flatMap((part, i) =>
    isShown(part, i) ? [{ part, i }] : [],
  );
  const hit = pickPart(
    shown.map(({ part }) => part),
    origin,
    mulV(back, [0, 0, 1]),
  );
  return hit === null ? -1 : shown[hit].i;
};

/** One drag: Shift pans, a plain drag turns the hull under the pointer. */
const dragView = (host: HTMLElement, by: V2, pan: boolean): void => {
  const side = Math.min(host.clientWidth, host.clientHeight);
  if (pan)
    moveCamera({
      panX: view.panX + by.x / side,
      panY: view.panY + by.y / side,
    });
  else
    moveCamera({
      yaw: view.yaw - by.x * 0.008,
      pitch: view.pitch - by.y * 0.008,
    });
};

const wireDrag = (host: HTMLElement, local: (e: MouseEvent) => V2): void => {
  let last: V2 | null = null;
  let travel = 0;
  host.addEventListener("pointerdown", (e) => {
    // On a Mac, Ctrl+click is a right click.
    if (running() || e.button === 2 || (e.button === 0 && e.ctrlKey)) return;
    if (e.button === 1) e.preventDefault(); // no autoscroll
    last = local(e);
    travel = 0;
    host.setPointerCapture(e.pointerId);
  });
  host.addEventListener("pointermove", (e) => {
    if (!last) return;
    const at = local(e);
    const by = { x: at.x - last.x, y: at.y - last.y };
    travel += Math.abs(by.x) + Math.abs(by.y);
    if (travel < DRAG_PX) return;
    last = at;
    host.dataset.dragging = "";
    dragView(host, by, e.shiftKey);
  });
  const release = (e: PointerEvent): void => {
    if (last && travel < DRAG_PX && view.design && e.type === "pointerup") {
      const hit = partAt(host, local(e));
      // Shift on empty space keeps the selection.
      if (hit >= 0 || !e.shiftKey) selectPart(hit, hit >= 0 && e.shiftKey);
    }
    last = null;
    delete host.dataset.dragging;
  };
  host.addEventListener("pointerup", release);
  host.addEventListener("pointercancel", release);
};

const wireZoom = (host: HTMLElement, local: (e: MouseEvent) => V2): void => {
  host.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (running()) return;
      // A pinch arrives as Ctrl+wheel, in much smaller steps.
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
      moveCamera(
        zoomAt(view, factor, local(e), host.clientWidth, host.clientHeight),
      );
    },
    { passive: false },
  );
};

/** While a transform runs, any click ends it: left keeps it, right drops it. */
const wireTransform = (host: HTMLElement, local: (e: MouseEvent) => V2) => {
  const track = (e: PointerEvent): void =>
    trackPointer(
      local(e),
      { w: host.clientWidth, h: host.clientHeight },
      { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey || e.metaKey },
    );
  let droppedByRightClick = false;
  const end = (e: PointerEvent): void => {
    droppedByRightClick = e.button === 2 && running() !== null;
    if (!running()) {
      track(e);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (droppedByRightClick) cancelTransform();
    else confirmTransform();
  };
  addEventListener("pointermove", track);
  addEventListener("pointerdown", end, { capture: true });
  addEventListener("pointerup", () => {
    if (running()?.drag) confirmTransform();
  });
  host.addEventListener("contextmenu", (e) => {
    if (droppedByRightClick || !view.design) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const hit = partAt(host, local(e));
    if (hit >= 0 && !selection().includes(hit)) selectPart(hit);
  });
};

/** A handle of the gizmo starts its transform, and letting go ends it. */
export const grabHandle = (e: PointerEvent, { op, lock }: Handle): void => {
  if (e.button !== 0 || running()) return;
  e.stopPropagation();
  startTransform(op, { lock, drag: true });
};

export const wireViewport = (host: HTMLElement): void => {
  const local = (e: MouseEvent): V2 => {
    const box = host.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  // First, so a grabbed handle starts from where the pointer is now.
  wireTransform(host, local);
  wireDrag(host, local);
  wireZoom(host, local);
};
