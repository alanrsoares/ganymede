// Drives the menus from a pad. The poller (runtime/gamepad.ts) hands over one
// `MenuInput` per frame while a menu covers the field; this module moves real
// DOM focus with it and presses the focused control, so every menu works
// without knowing about pads. Markup hooks, all optional:
//   data-pad-root     a surface that is not a dialog (the title screen)
//   data-pad-scroll   the scrolling body of a menu
//   data-pad-primary  the main action, which Start presses
//   data-pad-first    where the focus starts, if not on the first control
//   data-pad-arm      ms to ignore the pad after this menu opens

import type { MenuInput } from "~/runtime/gamepad";
import { focusables } from "./a11y";

export type Dir = "up" | "down" | "left" | "right";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

// --- Which control is next --------------------------------------------------

/** Neighbours may overlap by this much (shared borders) and still be beside. */
const EDGE_SLOP = 4;
/** A control that is not in line costs more than any that is. */
const OFF_LINE_COST = 1e4;
const CROSS_COST = 2;
/** Breaks ties between controls that are equally near. */
const CENTRE_COST = 0.05;

// Turn a box so that `dir` is always "down": a = along the move, c = across it.
const facing = (b: Box, dir: Dir) => {
  const [lo, hi, c0, c1] =
    dir === "up" || dir === "down"
      ? [b.top, b.bottom, b.left, b.right]
      : [b.left, b.right, b.top, b.bottom];
  return dir === "down" || dir === "right"
    ? { near: lo, far: hi, c0, c1 }
    : { near: -hi, far: -lo, c0, c1 };
};

/** The box to move to from `from`, or -1 when nothing lies that way.
 * `inLine` leaves out the boxes that are off to one side. */
export const nextIndex = (
  boxes: readonly Box[],
  from: Box,
  dir: Dir,
  inLine = false,
): number => {
  const f = facing(from, dir);
  let best = -1;
  let bestCost = Infinity;
  boxes.forEach((box, i) => {
    const b = facing(box, dir);
    if (b.near < f.far - EDGE_SLOP) return;
    const across = Math.max(0, b.c0 - f.c1, f.c0 - b.c1);
    if (inLine && across > 0) return;
    const offCentre = Math.abs(b.c0 + b.c1 - f.c0 - f.c1) / 2;
    const cost =
      Math.max(0, b.near - f.far) +
      (across > 0 ? OFF_LINE_COST + across * CROSS_COST : 0) +
      offCentre * CENTRE_COST;
    if (cost < bestCost) {
      best = i;
      bestCost = cost;
    }
  });
  return best;
};

// --- Stick to steps ---------------------------------------------------------

const PRESS_GATE = 0.55;
const RELEASE_GATE = 0.35;
const FIRST_REPEAT_MS = 380;
const REPEAT_MS = 110;

const along = ([x, y]: readonly [number, number], dir: Dir): number =>
  dir === "left" ? -x : dir === "right" ? x : dir === "up" ? -y : y;

// The held direction wins until the stick clearly leaves it, so a thumb that
// drifts toward a diagonal does not step sideways.
const readDir = (
  stick: readonly [number, number],
  held: Dir | null,
): Dir | null => {
  const [x, y] = stick;
  const peak = Math.max(Math.abs(x), Math.abs(y));
  if (held && along(stick, held) > Math.max(RELEASE_GATE, peak * 0.7))
    return held;
  if (peak < PRESS_GATE) return null;
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? "left" : "right";
  return y < 0 ? "up" : "down";
};

export interface Step {
  readonly dir: Dir;
  /** 0 for the press itself, then 1, 2, … while it is held. */
  readonly count: number;
}

export const createRepeater = () => {
  let held: Dir | null = null;
  let count = 0;
  let next = 0;
  let latched = false;
  return {
    /** Ignore a direction that is held now, until the stick is centred. */
    latch: () => {
      latched = true;
    },
    step: (stick: readonly [number, number], now: number): Step | null => {
      const dir = readDir(stick, held);
      const fresh = dir !== held;
      held = dir;
      if (dir === null) {
        latched = false;
        return null;
      }
      if (latched || (!fresh && now < next)) return null;
      [count, next] = fresh
        ? [0, now + FIRST_REPEAT_MS]
        : [count + 1, now + REPEAT_MS];
      return { dir, count };
    },
  };
};

// --- DOM --------------------------------------------------------------------

const ARM_MS = 150;
const SCROLL_PX_PER_MS = 1.1;
/** Repeats on a slider before each one moves ten steps. */
const SLIDER_FAST_AFTER = 8;

// `data-open` leaves out a dialog that is still fading away. A dialog joins the
// page when it opens, so the last one is on top.
const DIALOG = '[role="dialog"][data-open], [role="alertdialog"][data-open]';

// The dialog on top, else the title screen with the settings corner beside it.
const surfaces = (): HTMLElement[] => {
  const dialogs = document.querySelectorAll<HTMLElement>(DIALOG);
  if (dialogs.length > 0) return [dialogs[dialogs.length - 1]];
  const title = document.querySelector('[data-pad-root="title"]');
  if (!title) return [];
  return [
    title as HTMLElement,
    ...document.querySelectorAll<HTMLElement>('[data-pad-root="corner"]'),
  ];
};

const isEnabled = (el: HTMLElement): boolean =>
  !el.matches(":disabled, [aria-disabled='true']") &&
  !el.closest("[inert], [aria-hidden='true']");

const controlsIn = (roots: readonly HTMLElement[]): HTMLElement[] =>
  roots.flatMap(focusables).filter(isEnabled);

// A slider or a switch is small, so its whole row is its box.
const boxOf = (el: HTMLElement): HTMLElement =>
  el.closest<HTMLElement>('[data-slot="slider"], [data-slot="switch-label"]') ??
  el;

// A plain copy: a DOMRect loses its sides when it is spread.
const rectOf = (el: HTMLElement): Box => {
  const { left, top, right, bottom } = boxOf(el).getBoundingClientRect();
  return { left, top, right, bottom };
};

const GROUPS = '[role="radiogroup"], [role="tablist"]';
const CHOSEN = '[aria-checked="true"], [aria-selected="true"]';

// Entering a group lands on its chosen item, not on the nearest one.
const landing = (to: HTMLElement, from: Element | null): HTMLElement => {
  const group = to.closest(GROUPS);
  if (!group || group.contains(from)) return to;
  return group.querySelector<HTMLElement>(CHOSEN) ?? to;
};

const focusOn = (to: HTMLElement, from: Element | null): void => {
  const el = landing(to, from);
  el.focus({ preventScroll: true });
  boxOf(el).scrollIntoView({ block: "nearest" });
};

const scrollBody = (roots: readonly HTMLElement[]): HTMLElement | null =>
  roots[0].querySelector<HTMLElement>("[data-pad-scroll]");

// Where focus was on each surface, for when the menu above it closes.
const lastFocus = new WeakMap<HTMLElement, Element | null>();

/** Put focus on a control if it is on none. True when it had to. */
const recoverFocus = (roots: readonly HTMLElement[]): boolean => {
  const active = document.activeElement;
  const all = controlsIn(roots);
  if (all.some((el) => el === active)) return false;
  const body = scrollBody(roots);
  const start =
    all.find((el) => el === lastFocus.get(roots[0])) ??
    all.find((el) => el.matches("[data-pad-first]")) ??
    all.find((el) => body?.contains(el)) ??
    all[0];
  if (start) focusOn(start, null);
  return true;
};

const nearest = (
  items: readonly HTMLElement[],
  from: Box,
  dir: Dir,
  inLine = false,
): HTMLElement | undefined =>
  items[nextIndex(items.map(rectOf), from, dir, inLine)];

// Off the last control and back in at the far side.
const wrapped = (
  items: readonly HTMLElement[],
  from: Box,
  dir: Dir,
): HTMLElement | undefined => {
  const far = 1e5;
  const edge = dir === "down" ? -far : far;
  return nearest(items, { ...from, top: edge, bottom: edge }, dir);
};

// Text below the last control still has to be readable.
const scrollRest = (body: HTMLElement, dir: Dir): boolean => {
  const before = body.scrollTop;
  body.scrollBy({ top: (dir === "down" ? 0.4 : -0.4) * body.clientHeight });
  return Math.abs(body.scrollTop - before) > 1;
};

const moveVertical = (
  roots: readonly HTMLElement[],
  from: HTMLElement,
  { dir, count }: Step,
): void => {
  // Tabs stand in one row. Up and down leave it, and never change the tab.
  const row = from.closest('[role="tablist"]');
  const items = controlsIn(roots).filter(
    (el) => el !== from && !row?.contains(el),
  );
  const box = rectOf(from);
  const body = scrollBody(roots);
  if (body?.contains(from)) {
    const inside = items.filter((el) => body.contains(el));
    const to = nearest(inside, box, dir, true);
    if (to) focusOn(to, from);
    if (to || scrollRest(body, dir)) return;
  }
  // A held stick stops at the end; a new press goes round.
  const to =
    nearest(items, box, dir) ??
    (count === 0 ? wrapped(items, box, dir) : undefined);
  if (to) focusOn(to, from);
};

const press = (el: Element, key: string): void => {
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
};

const nudgeSlider = (slider: HTMLElement, { dir, count }: Step): void => {
  const [down, up] =
    count < SLIDER_FAST_AFTER
      ? ["ArrowLeft", "ArrowRight"]
      : ["PageDown", "PageUp"];
  press(slider, dir === "right" ? up : down);
};

const moveSideways = (
  roots: readonly HTMLElement[],
  from: HTMLElement,
  step: Step,
): void => {
  if (from.matches('input[type="range"]')) {
    nudgeSlider(from, step);
    return;
  }
  const items = controlsIn(roots).filter((el) => el !== from);
  const to = nearest(items, rectOf(from), step.dir);
  if (to) focusOn(to, from);
};

const stepTab = (roots: readonly HTMLElement[], by: number): void => {
  const tabs = Array.from(
    roots[0].querySelectorAll<HTMLElement>('[role="tab"]'),
  );
  if (tabs.length === 0) return;
  const at = tabs.findIndex((t) => t.matches(CHOSEN));
  const to = tabs[(at + by + tabs.length) % tabs.length];
  to.click();
  if (tabs.some((t) => t === document.activeElement))
    to.focus({ preventScroll: true });
};

const pressPrimary = (roots: readonly HTMLElement[], from: HTMLElement) => {
  const main = roots[0].querySelector<HTMLElement>("[data-pad-primary]");
  (main ?? from).click();
};

const act = (
  roots: readonly HTMLElement[],
  input: MenuInput,
  step: Step | null,
): void => {
  if (!step && !input.confirm && !input.start && input.tab === 0) return;
  // Focus was nowhere: this press only shows the player where they are.
  if (recoverFocus(roots)) return;
  const from = document.activeElement as HTMLElement;
  if (input.start) pressPrimary(roots, from);
  else if (input.confirm) from.click();
  else if (input.tab !== 0) stepTab(roots, input.tab);
  else if (step?.dir === "up" || step?.dir === "down")
    moveVertical(roots, from, step);
  else if (step) moveSideways(roots, from, step);
};

// A dialog opens with focus on its first control, which in a group may not be
// the chosen one.
const settleFocus = (roots: readonly HTMLElement[]): void => {
  if (recoverFocus(roots)) return;
  const at = document.activeElement as HTMLElement;
  const to = landing(at, null);
  if (to !== at) focusOn(to, null);
};

// Notices a new surface on top, and holds it shut for a moment: a press meant
// for the last screen must not land on this one.
const createDoor = () => {
  let shown: HTMLElement | undefined;
  let armAt = 0;
  return {
    /** True on the frame that `top` appears. */
    opened: (top: HTMLElement | undefined, now: number): boolean => {
      if (top === shown) return false;
      shown = top;
      if (!top) return false;
      armAt = now + Number(top.dataset.padArm ?? ARM_MS);
      return true;
    },
    isShut: (now: number): boolean => now < armAt,
  };
};

const play = (
  roots: readonly HTMLElement[],
  input: MenuInput,
  step: Step | null,
  dt: number,
): void => {
  const body = scrollBody(roots);
  if (body && input.scroll !== 0)
    body.scrollTop += input.scroll * SCROLL_PX_PER_MS * dt;
  if (input.back) press(document.activeElement ?? roots[0], "Escape");
  else act(roots, input, step);
};

/** Returns the per-frame step. `input` is null while the field is live. */
export const createPadNav = (padInUse: () => boolean) => {
  const repeater = createRepeater();
  const door = createDoor();
  let last = 0;
  const drive = (
    roots: readonly HTMLElement[],
    input: MenuInput,
    now: number,
    dt: number,
  ): void => {
    const step = repeater.step(input.stick, now);
    if (!padInUse()) return;
    if (door.isShut(now)) settleFocus(roots);
    else play(roots, input, step, dt);
    if (roots.some((r) => r.contains(document.activeElement)))
      lastFocus.set(roots[0], document.activeElement);
  };
  return (input: MenuInput | null, now: number): void => {
    const dt = Math.min(50, now - last);
    last = now;
    const roots = input ? surfaces() : [];
    if (door.opened(roots[0], now)) repeater.latch();
    if (input && roots[0]) drive(roots, input, now, dt);
  };
};
