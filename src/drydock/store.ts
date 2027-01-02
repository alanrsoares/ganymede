// Drydock store: framework-agnostic state shared by the WebGPU scene and the
// React designer panel. The scene reads `view`/`hulls` directly every frame;
// the UI subscribes and re-renders on `version` bumps. Hull recipes are
// deep-mutable drafts held in memory — nothing reaches localStorage until
// `saveHulls()`. Draft rules (dirty, undo/redo, revert) live in draft.ts.

import { partBounds } from "~/hull/bake";
import {
  ARTICULATION,
  activeAtLevel,
  type PartDef,
  type PrimDef,
  type ShipClass,
} from "~/hull/catalog";
import {
  type Camera,
  frame,
  HOME,
  type Pose,
  poseOf,
  turnTo,
} from "~/workbench/camera";
import type { Sheet } from "~/workbench/commands";
import { hullToCatalogTs } from "./codegen";
import { createDraft, type HullDef, type UndoResult } from "./draft";
import { kv, prefersReducedMotion } from "./env";
import { applyOp, type HullOp, newParts, primLabel } from "./ops";
import type { TransformOp } from "./transform";

export type { HullDef } from "./draft";
export { stockHull } from "./draft";

export type Tool = "select" | TransformOp;

export const view = {
  ...HOME,
  cls: "scout" as ShipClass,
  level: 1,
  team: 0,
  /** Edit the hull at rest in the studio, or watch it fly with the swarm. */
  design: true,
  tool: "move" as Tool,
  grid: true,
  sidebar: true,
  sheet: null as Sheet,
  bank: false,
  mono: false,
  paused: prefersReducedMotion(),
  t: 0,
  /** Turn the hull in flight. A drag takes over. */
  spin: true,
  /** The last thing that happened, for the status bar. */
  status: "",
  /** Set when WebGPU init fails; the UI swaps to an error screen. */
  gpuError: "",
};

const draft = createDraft({ kv });

export const hulls = draft.hulls;

/** `part` is the active one, -1 for none. `more` is the rest of the selection. */
export const sel = { part: 0, more: [] as number[] };

/** Parts put out of sight while editing. Never saved. */
export const hidden = new Set<number>();

/** Every selected part, the active one last. */
export const selection = (): number[] =>
  sel.part < 0 ? [] : [...sel.more, sel.part];

/** Drop the selection and the hidden parts: their numbers mean nothing now. */
const forgetParts = (): void => {
  sel.part = 0;
  sel.more = [];
  hidden.clear();
};

// --- subscription (React side, and the scene) -------------------------------

let version = 0;
const listeners = new Set<() => void>();

export const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const getVersion = (): number => version;

const notify = (): void => {
  version++;
  for (const fn of listeners) fn();
};

let quiet: ReturnType<typeof setTimeout> | undefined;

/** Show a message in the status bar for a few seconds. */
export const say = (message: string): void => {
  view.status = message;
  notify();
  clearTimeout(quiet);
  if (message) quiet = setTimeout(say, 6000, "");
};

// --- mesh rebuild hook (scene side) -------------------------------------------
// The scene re-bakes the hull being edited whenever the version moves. The
// swarm shows the same class at three ranks, so it waits for a pause.

let rebuildSwarm: (cls: ShipClass) => void = () => {};
const pending = new Set<ShipClass>();
let rebuildTimer: ReturnType<typeof setTimeout> | undefined;

export const registerSwarmRebuild = (fn: (cls: ShipClass) => void): void => {
  rebuildSwarm = fn;
};

/**
 * Re-bake and re-render without touching the dirty flag. Used by the actions
 * that already decided what dirty means (undo/redo/revert/reset) — routing them
 * through `touchHull` would re-dirty a class that just returned to saved state.
 */
const refresh = (): void => {
  pending.add(view.cls);
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    pending.forEach(rebuildSwarm);
    pending.clear();
  }, 200);
  notify();
};

/** A gesture moved a part but has not been confirmed yet. */
export const previewHull = notify;

/**
 * Field-level hull edit (scrub drag etc.): mutate, then call this. Marks the
 * draft dirty and re-bakes — it does NOT persist. Pair it with `beginEdit` or
 * `pushUndo` *before* the mutation so the edit is undoable.
 */
export const touchHull = (): void => {
  draft.touch(view.cls);
  refresh();
};

// --- draft lifecycle ----------------------------------------------------------

/**
 * Call BEFORE mutating, for edits that arrive as a stream (slider drags,
 * held-key nudges): repeats of the same label collapse into one undo step.
 */
export const beginEdit = (label: string): void => {
  draft.beginEdit(view.cls, sel.part, label);
};

/** Call BEFORE mutating, for discrete edits: one action, one undo step. */
export const pushUndo = (label: string): void => {
  draft.pushUndo(view.cls, sel.part, label);
};

const applyStep = (result: UndoResult | null, verb: string): void => {
  if (!result) return;
  // Follow the edit to its own class — silently editing an off-screen hull is
  // worse than moving the camera.
  const count = hulls[result.cls].parts.length;
  if (view.cls !== result.cls || Math.max(-1, ...hidden) >= count)
    hidden.clear();
  view.cls = result.cls;
  sel.part = Math.min(result.sel, count - 1);
  sel.more = [];
  view.status = `${verb} ${result.label}`;
  refresh();
};

export const undo = (): void => applyStep(draft.undo(), "Undid");
export const redo = (): void => applyStep(draft.redo(), "Redid");

/** Label of the next undo/redo step, or null when the stack is empty. */
export const undoLabel = (): string | null => draft.peekUndo();
export const redoLabel = (): string | null => draft.peekRedo();

export const isDirty = (cls?: ShipClass): boolean => draft.isDirty(cls);
export const dirtyClasses = (): ShipClass[] => draft.dirtyClasses();

/** Promote the draft to storage. The only thing that writes. */
export const saveHulls = (): void => {
  draft.save();
  say("Saved in this browser");
};

/** Discard this class's unsaved edits. */
export const revertClass = (): void => {
  draft.revert(view.cls);
  forgetParts();
  view.status = `Went back to the saved ${view.cls}`;
  refresh();
};

/** Load the stock recipe into the draft — still needs a save to persist. */
export const resetClass = (): void => {
  draft.reset(view.cls);
  forgetParts();
  view.status = `Loaded the original ${view.cls}`;
  refresh();
};

/** Warn before a reload throws away unsaved hull edits. */
export const installUnloadGuard = (): void => {
  addEventListener("beforeunload", (e: BeforeUnloadEvent) => {
    if (!draft.isDirty()) return;
    e.preventDefault();
    e.returnValue = "";
  });
};

// --- view actions -----------------------------------------------------------

export const setCls = (cls: ShipClass): void => {
  view.cls = cls;
  forgetParts(); // never leave a stale index armed for delete
  notify();
};

/** Change any view setting and re-render. */
export const setView = (patch: Partial<typeof view>): void => {
  Object.assign(view, patch);
  notify();
};

type Flag = {
  [K in keyof typeof view]: (typeof view)[K] extends boolean ? K : never;
}[keyof typeof view];

export const toggle = (flag: Flag): void => setView({ [flag]: !view[flag] });

export const setLevel = (level: number): void =>
  setView({ level: Math.max(1, Math.min(5, Math.round(level))) });

export const setDesign = (design: boolean): void => setView({ design });

export const setGpuError = (gpuError: string): void => setView({ gpuError });

// --- camera -------------------------------------------------------------------

// The scene reads the camera on every frame, so a move does not notify: that
// would re-bake the hull and re-render the panels for nothing.

let goal: Camera | null = null;

const stopSpin = (): void => {
  if (view.spin) setView({ spin: false });
};

/** A dragged or scrolled camera obeys the hand at once. */
export const moveCamera = (patch: Partial<Camera>): void => {
  goal = null;
  Object.assign(view, patch);
  if (patch.yaw !== undefined) stopSpin();
};

/** Glide to a camera, so the eye keeps its place on the hull. */
export const flyTo = (patch: Partial<Camera>): void => {
  const { yaw, pitch, zoom, panX, panY } = view;
  goal = { yaw, pitch, zoom, panX, panY, ...patch };
  if (patch.yaw !== undefined) stopSpin();
  if (prefersReducedMotion()) stepCamera(Number.POSITIVE_INFINITY);
};

/** Advance the glide. The scene calls it on every frame. */
export const stepCamera = (dt: number): void => {
  if (!goal) return;
  const turn = {
    yaw: turnTo(view.yaw, goal.yaw),
    pitch: turnTo(view.pitch, goal.pitch),
    zoom: goal.zoom - view.zoom,
    panX: goal.panX - view.panX,
    panY: goal.panY - view.panY,
  };
  const left = Math.max(...Object.values(turn).map(Math.abs));
  const share = left < 0.002 ? 1 : 1 - Math.exp(-dt * 14);
  for (const key of ["yaw", "pitch", "zoom", "panX", "panY"] as const)
    view[key] += turn[key] * share;
  if (share === 1) goal = null;
};

/** The hull's place in a viewport of this size. */
export const viewPose = (w: number, h: number): Pose =>
  poseOf(
    view,
    w,
    h,
    view.bank && !view.design ? Math.sin(view.t * 1.6) * 0.55 : 0,
  );

// --- selection ----------------------------------------------------------------

/** Select one part, or with `add` put it in or take it out of the selection. */
export const selectPart = (i: number, add = false): void => {
  const rest = selection().filter((n) => n !== i);
  sel.part = add && i === sel.part ? (rest.pop() ?? -1) : i;
  sel.more = add ? rest : [];
  notify();
};

/** A part that is fitted at the shown rank and not hidden. */
export const isShown = (part: PartDef, i: number): boolean =>
  activeAtLevel(part, view.level) && !(view.design && hidden.has(i));

const shownParts = (): number[] =>
  hulls[view.cls].parts.flatMap((part, i) => (isShown(part, i) ? [i] : []));

export const selectAll = (): void => {
  const all = shownParts();
  sel.part = all.pop() ?? -1;
  sel.more = all;
  notify();
};

export const toggleHidden = (i: number): void => {
  if (!hidden.delete(i)) hidden.add(i);
  notify();
};

export const hideSelected = (): void => {
  for (const i of selection()) hidden.add(i);
  sel.part = -1;
  sel.more = [];
  notify();
};

export const showAll = (): void => {
  hidden.clear();
  notify();
};

/** Hide everything else, or bring it all back. */
export const isolate = (): void => {
  if (hidden.size) {
    showAll();
    return;
  }
  const keep = selection();
  hulls[view.cls].parts.forEach((_, i) => {
    if (!keep.includes(i)) hidden.add(i);
  });
  notify();
};

/** Zoom to the selection, or to the whole hull when nothing is selected. */
export const frameSelected = (): void => {
  const { parts } = hulls[view.cls];
  const boxes = (sel.part < 0 ? shownParts() : selection())
    .map((i) => partBounds(parts[i]))
    .filter((box) => box !== null);
  if (boxes.length === 0) return;
  const edge = (of: "min" | "max", axis: number): number =>
    Math[of](...boxes.map((box) => box[of][axis]));
  flyTo(
    frame(view, {
      min: [edge("min", 0), edge("min", 1), edge("min", 2)],
      max: [edge("max", 0), edge("max", 1), edge("max", 2)],
    }),
  );
};

// --- agent ops (natural-language / hull-op DSL) -------------------------------
// Apply a batch from the design agent as one undoable step. Bad ops are
// skipped by applyOp; returns the applied-op log lines for the UI.

export const applyOps = (ops: HullOp[], label: string): string[] => {
  pushUndo(label);
  const hull = hulls[view.cls];
  const log = ops
    .map((op) => applyOp(hull, op))
    .filter((line): line is string => line !== null);
  sel.part = Math.min(sel.part, hull.parts.length - 1);
  sel.more = [];
  hidden.clear();
  touchHull();
  return log;
};

// --- hull structure ops -------------------------------------------------------

/** Put `parts` at the end of the hull and select them. */
const append = (parts: PartDef[], label: string): void => {
  pushUndo(label);
  const all = hulls[view.cls].parts;
  const added = parts.map((part) => all.push(part) - 1);
  sel.part = added.pop() ?? -1;
  sel.more = added;
  touchHull();
};

export const addPart = (kind: PrimDef["kind"] = "slab"): void =>
  append(newParts(kind), "add part");

export const dupPart = (): void => {
  const { parts } = hulls[view.cls];
  const copies = selection().map((i) => structuredClone(parts[i]));
  if (copies.length) append(copies, `duplicate ${partsLabel()}`);
};

/** "horn", or "3 parts". */
export const partsLabel = (): string => {
  const picked = selection();
  return picked.length === 1
    ? primLabel(hulls[view.cls].parts[picked[0]].prim.kind)
    : `${picked.length} parts`;
};

/** For the headings: "horn 5", "3 parts" or "no selection". */
export const whatIsPicked = (): string => {
  const count = selection().length;
  if (count === 0) return "no selection";
  return count === 1 ? `${partsLabel()} ${sel.part + 1}` : partsLabel();
};

export const canDelete = (): boolean =>
  sel.part >= 0 && selection().length < hulls[view.cls].parts.length;

export const delPart = (): void => {
  if (!canDelete()) return;
  const hull = hulls[view.cls];
  const gone = new Set(selection());
  pushUndo(`delete ${partsLabel()}`);
  const kept = hull.parts.flatMap((_, i) => (gone.has(i) ? [] : [i]));
  hull.parts = kept.map((i) => hull.parts[i]);
  const stillHidden = kept.flatMap((i, now) => (hidden.has(i) ? [now] : []));
  hidden.clear();
  for (const i of stillHidden) hidden.add(i);
  sel.part = -1;
  sel.more = [];
  touchHull();
};

export const toggleMirror = (): void => {
  const part = hulls[view.cls].parts[sel.part];
  if (!part) return;
  pushUndo("mirror");
  const mirror = !part.mirror;
  for (const i of selection()) hulls[view.cls].parts[i].mirror = mirror;
  touchHull();
};

export const addEngine = (): void => {
  pushUndo("add engine");
  hulls[view.cls].engines.push({ pos: [0, -1.2, 0], w: 0.12 });
  touchHull();
};

export const delEngine = (i: number): void => {
  pushUndo(`delete engine ${i}`);
  hulls[view.cls].engines.splice(i, 1);
  touchHull();
};

// --- clipboard round-trip -------------------------------------------------------
// Pure `{ parts, engines, articulation }` JSON: a valid TS literal to paste into
// hull/catalog.ts, parseable back by import.

const copy = (text: string, what: string): Promise<void> =>
  navigator.clipboard.writeText(text).then(
    () => say(`Copied ${what}`),
    () => say("The browser did not allow the copy"),
  );

export const copyRecipe = (): Promise<void> =>
  copy(hullToCatalogTs(view.cls, hulls[view.cls]), `the ${view.cls} recipe`);

export const exportHull = (): Promise<void> => {
  const { parts, engines, articulation } = hulls[view.cls];
  return copy(
    JSON.stringify({ parts, engines, articulation }, null, 2),
    `the ${view.cls} hull as JSON`,
  );
};

export const importHull = async (): Promise<void> => {
  try {
    const parsed = JSON.parse(
      await navigator.clipboard.readText(),
    ) as Partial<HullDef>;
    if (!parsed.parts?.length || !Array.isArray(parsed.engines)) {
      throw new Error("bad shape");
    }
    pushUndo("paste hull");
    hulls[view.cls] = {
      parts: parsed.parts,
      engines: parsed.engines,
      // Pre-articulation clipboard payloads stay valid — fall back to stock.
      articulation:
        parsed.articulation ?? structuredClone(ARTICULATION[view.cls]),
    };
    forgetParts();
    view.status = "Pasted a hull";
    touchHull();
  } catch {
    say("The clipboard does not hold a hull");
  }
};
