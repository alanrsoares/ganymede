// The seconds before the title. They play on the cover of the loader
// (index.html), and its eye is theirs: it shuts, static comes, the elder sign
// draws itself round it and burns away, and the eye goes to the A of the title
// and opens there. The title is ready behind it from the start.

import { kv, prefersReducedMotion } from "~/drydock/env";
import { createSignPainter, FLAME_MS } from "./openingSign";
import { createPressGate, PRESS_EVENTS } from "./pressGate";
import { BUTTONS_AT } from "./welcome";

// When each thing begins, in ms.
const SIGN_AT = 800;
const FLAME_AT = SIGN_AT + FLAME_MS;
const FLY_AT = FLAME_AT + 420;
const LAND_AT = FLY_AT + 650;
/** The cover goes. The letters come up as it does. */
const LIFT_AT = LAND_AT + 380;
/** As long as `#loader.loaded` takes to fade. */
const FADE_MS = 350;

/** What a shut eye keeps of its height. */
const SHUT = 0.05;

/** Frames of the game to draw at the start, so that its first ones, which are
 * slow, do not come when the cover goes. */
const WARM_FRAMES = 3;

/** The scripts that open the title many times put "off" here. */
const wanted = () =>
  kv.getItem("ganymede.opening") !== "off" && !prefersReducedMotion();

export interface Opening {
  /** Play it. True when it ran to its end, false when a press ended it or when
   * it does not play. `onPress` runs inside the press, which can also come while
   * the title still comes up. */
  play(onPress: () => void): Promise<boolean>;
  /** Ask on each frame of the game: true when nobody would see it. */
  hides(): boolean;
  /** The pad, on each poll. True when it must go no further. */
  takesPad(pressed: boolean): boolean;
}

/** Grey noise, as a picture that the page can repeat. Some rows of it are
 * brighter, as on a tube that has lost its station. */
const noise = (): string => {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 400;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const image = ctx.createImageData(canvas.width, canvas.height);
  let row = 0.5;
  for (let i = 0; i < image.data.length; i += 4) {
    if ((i / 4) % canvas.width === 0)
      row = 0.75 * row + 0.25 * Math.random() ** 2;
    image.data.set([190, 232, 220, Math.random() ** 2 * row * 500], i);
  }
  ctx.putImageData(image, 0, 0);
  return `url(${canvas.toDataURL()})`;
};

/** A tab that opens behind another one plays nothing yet. */
const inSight = () =>
  new Promise<void>((resolve) => {
    if (!document.hidden) return resolve();
    const once = { once: true };
    document.addEventListener("visibilitychange", () => resolve(), once);
  });

const layer = (root: HTMLElement, name: string, tag = "div"): HTMLElement => {
  const el = document.createElement(tag);
  el.className = `opening-${name}`;
  el.setAttribute("aria-hidden", "true");
  root.prepend(el);
  return el;
};

/** How far the sign reaches from its flame, in radii: left, up, right, down. */
const REACH = [0.88, 0.62, 0.97, 0.88] as const;

/** A canvas for the sign, as large as the screen lets it be, with its flame in
 * the middle of the screen but `drop` lower. */
const signCanvas = (root: HTMLElement, drop: number) => {
  const [left, up, right, down] = REACH;
  const { clientWidth, clientHeight } = root;
  const radius =
    0.96 *
    Math.min(
      clientWidth / 2 / Math.max(left, right),
      (clientHeight / 2 + drop) / up,
      (clientHeight / 2 - drop) / down,
    );
  const canvas = layer(root, "sign", "canvas") as HTMLCanvasElement;
  // More dots than this cost a phone much, and nobody sees them.
  const dots = radius * Math.min(2, devicePixelRatio);
  canvas.width = Math.ceil(dots * (left + right));
  canvas.height = Math.ceil(dots * (up + down));
  Object.assign(canvas.style, {
    left: `calc(50% - ${radius * left}px)`,
    top: `calc(50% + ${drop - radius * up}px)`,
    width: `${radius * (left + right)}px`,
    height: `${radius * (up + down)}px`,
  });
  const ctx = canvas.getContext("2d");
  const unit = dots / 1000;
  ctx?.setTransform({ a: unit, d: unit, e: dots * left, f: dots * up });
  return ctx && createSignPainter(ctx);
};

const middle = (el: Element) => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2, width };
};

/** The eye goes to the A, and opens when it is there. */
const flyToTitle = (eye: Element) => {
  const there = document.querySelector(".splash-eye");
  const lid = eye.querySelector("path");
  if (!there || !lid) return;
  const from = middle(lid);
  const to = middle(there);
  const size = to.width / from.width;
  const translate = `${to.x - from.x}px ${to.y - from.y}px`;
  const all = LIFT_AT - FLY_AT;
  const [go, look] = ["cubic-bezier(.6,0,.2,1)", "cubic-bezier(.2,0,.1,1)"];
  const landed = (LAND_AT - FLY_AT) / all;
  eye.animate(
    [
      { translate: "0 0", scale: `1 ${SHUT}`, easing: go },
      { translate, scale: `${size} ${SHUT}`, easing: look, offset: landed },
      { translate, scale: `${size} ${size}` },
    ],
    { duration: all, fill: "forwards" },
  );
};

/** What moves without the main thread, which still has the title to draw. */
const animate = (eye: Element, snow: HTMLElement, halo: HTMLElement) => {
  const at = (ms: number) => ms / LIFT_AT;
  const all = { duration: LIFT_AT, fill: "forwards" } as const;
  eye.animate([{ scale: `1 ${SHUT}` }], {
    duration: 380,
    easing: "cubic-bezier(.5,0,.2,1)",
    fill: "forwards",
  });
  eye.animate(
    [
      { opacity: 1, offset: at(380) },
      { opacity: 0.45, offset: at(SIGN_AT) },
      { opacity: 0.45, offset: at(FLAME_AT - 250) },
      { opacity: 0, offset: at(FLAME_AT) },
      { opacity: 0, offset: at(FLAME_AT + 200) },
      { opacity: 1, offset: at(FLY_AT) },
    ],
    all,
  );
  snow.animate(
    [
      { opacity: 0, offset: at(260) },
      { opacity: 0.5, offset: at(520) },
      { opacity: 0.5, offset: at(SIGN_AT) },
      { opacity: 0.2, offset: at(SIGN_AT + 700) },
      { opacity: 0.2, offset: at(FLAME_AT) },
      { opacity: 0, offset: at(FLY_AT) },
    ],
    all,
  );
  halo.animate(
    [
      { opacity: 0, offset: at(SIGN_AT) },
      { opacity: 0.45, offset: at(FLAME_AT - 200) },
      { opacity: 1, offset: at(FLAME_AT + 160) },
      { opacity: 0, offset: at(FLY_AT + 250) },
    ],
    all,
  );
};

/** Put the opening on the cover. */
const stage = (root: HTMLElement, eye: Element) => {
  root.classList.add("opening");
  // The words under the eye push it up.
  const drop = middle(eye).y - root.clientHeight / 2;
  const paint = signCanvas(root, drop);
  const snow = layer(root, "static");
  snow.style.backgroundImage = noise();
  const halo = layer(root, "halo");
  halo.style.setProperty("--drop", `${drop}px`);
  animate(eye, snow, halo);
  let flies = false;
  return {
    frame: (ms: number) => {
      if (ms > SIGN_AT && ms < LAND_AT) paint?.(ms - SIGN_AT);
      if (ms >= FLY_AT && !flies) {
        flies = true;
        flyToTitle(eye);
      }
    },
    /** It holds still while the cover goes, and then the cover is as it was. */
    lift: () => {
      root.classList.add("loaded");
      const moves = root.getAnimations({ subtree: true });
      for (const move of moves)
        if (!(move instanceof CSSTransition)) move.pause();
      setTimeout(() => {
        root.classList.remove("opening");
        for (const el of root.querySelectorAll("[class^=opening-]"))
          el.remove();
        for (const move of eye.getAnimations()) move.cancel();
      }, FADE_MS);
    },
  };
};

/** Each press on the page comes here first. */
const watchPresses = (onPress: () => void) => {
  const gate = createPressGate(onPress);
  for (const type of PRESS_EVENTS)
    window.addEventListener(
      type,
      (e) => {
        if (!gate.takes(e as KeyboardEvent)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
  return gate;
};

export const createOpening = (): Opening => {
  let covers = false;
  let drawn = 0;
  /** Takes each press until the title does. */
  let press: (() => void) | null = null;
  const run = (root: HTMLElement, eye: Element, onPress: () => void) =>
    new Promise<boolean>((resolve) => {
      const { frame, lift } = stage(root, eye);
      const gate = watchPresses(() => press?.());
      const t0 = performance.now();
      let raf = 0;
      const uncover = (whole: boolean) => {
        covers = false;
        cancelAnimationFrame(raf);
        lift();
        resolve(whole);
      };
      const handOver = () => {
        press = null;
        gate.open();
      };
      covers = true;
      press = () => {
        onPress();
        handOver();
        if (covers) uncover(false);
      };
      const tick = (now: number) => {
        const ms = now - t0;
        if (ms >= LIFT_AT) {
          // Nobody means a button that is not there yet.
          setTimeout(handOver, BUTTONS_AT);
          return uncover(true);
        }
        // First: a fault in a picture must not leave the cover on the title.
        raf = requestAnimationFrame(tick);
        frame(ms);
      };
      raf = requestAnimationFrame(tick);
    });
  return {
    play: async (onPress) => {
      const root = document.getElementById("loader");
      const eye = root?.querySelector("svg");
      if (!root || !eye || !wanted()) return false;
      root.classList.remove("loaded");
      await inSight();
      return run(root, eye, onPress).catch((fault) => {
        // The title is up behind it, and that is all that the player needs.
        console.error(fault);
        return false;
      });
    },
    hides: () => covers && ++drawn > WARM_FRAMES,
    takesPad: (pressed) => {
      if (!press) return false;
      if (pressed) press();
      return true;
    },
  };
};
