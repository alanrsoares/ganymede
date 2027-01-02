// The pointer in the viewport: pick parts, and hand the pointer to a running
// transform. src/workbench/pointer.ts turns, pans and zooms the view.

import { pickPart } from "~/hull/bake";
import type { V2 } from "~/workbench/camera";
import { localTo, wireView } from "~/workbench/pointer";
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
import type { Lock, TransformOp } from "./transform";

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
  // First, so a grabbed handle starts from where the pointer is now.
  wireTransform(host, localTo(host));
  wireView(host, {
    camera: () => view,
    move: moveCamera,
    busy: () => running() !== null,
    click(at, { shiftKey }) {
      if (!view.design) return;
      const hit = partAt(host, at);
      // Shift on empty space keeps the selection.
      if (hit >= 0 || !shiftKey) selectPart(hit, hit >= 0 && shiftKey);
    },
  });
};
