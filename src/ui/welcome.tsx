// Welcome / title screen. Pure DOM chrome — it owns NO canvas. The living
// backdrop is the real WebGPU scene (runtime/title.ts: the first boss at play),
// framed by the cinematic camera in bloom.wgsl's `fs_composite`.
//
// Two concerns share this module: the rAF camera director (eases the
// `CameraView` — push-in on load, calm drift while idle, quick push-in on
// launch) and the splash overlay. The director stays plain imperative TS; it
// never touches React or the DOM. The overlay is a React `<Splash>` mounted
// into its own body container (non-dialog idiom — this isn't a modal).

import tw from "@styled-cva/react";
import type { CSSProperties } from "react";
import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { prefersReducedMotion } from "~/drydock/env";
import { clamp01, lerp } from "~/engine/physics";
import {
  type AppOffer,
  acceptOffer,
  appOffer,
  isDesktop,
  updateEndsRun,
} from "~/pwa/app";
import { CAMERA_IDENTITY, type CameraView } from "~/render/gpu";
import { lostFlight } from "~/runtime/lastFlight";
import { loadRun } from "~/runtime/savedRun";
import type { World } from "~/world";
import { trapTab } from "./a11y";
import { PadHints } from "./padPrompts";
import { useSignal } from "./signal";

const MINT = "#e6fbf1";
const MONO = "ui-monospace,'SF Mono',Menlo,monospace";

// The entry path the player chose on the title screen.
export type WelcomeMode = "arcade" | "story" | "autobattle" | "resume";

export interface Welcome {
  // Mutated in place each frame; the render loop reads it to feed the
  // composite camera. Holds the identity view once the splash is dismissed.
  readonly camera: CameraView;
  // Resolves to the chosen mode when the player launches — the moment to
  // reveal the arcade lobby (arcade) or the autobattle setup screen, or to fly
  // the saved run on (resume).
  readonly begun: Promise<WelcomeMode>;
  /** Launch without a click, for an app shortcut. */
  begin(mode: WelcomeMode): void;
  /** Come in again, as the opening goes away: the eye in the A is open first,
   * and the title comes up round it. */
  enter(): void;
  /** Stand at once, whatever was still to come. */
  stand(): void;
}

const easeOutCubic = (k: number) => 1 - (1 - k) ** 3;
const easeInCubic = (k: number) => k * k * k;

// Camera framings. Zoom > 1 magnifies (push in); focus is the held point in uv.
const ENTER_ZOOM = 1.34; // where the load push-in starts
const IDLE_ZOOM = 1.1; // the resting frame, gently breathing
const LAUNCH_ZOOM = 1.72; // the whoosh as we dive into the match
const FOCUS_Y = 0.2; // sets the boss between the wordmark and the buttons
const ENTER_MS = 2200;
const LAUNCH_MS = 320;

// --- Splash DOM -----------------------------------------------------------

/** The letters of the wordmark: the width that each takes, and its outline. The
 * moon wakes in it, so the bar of the A is an eye. */
const GLYPHS = {
  G: [
    94,
    "M90 20C80 5 65-3 49-3C19-3 0 21 0 50C0 79 19 103 49 103C66 103 80 97 91 86C87 76 87 66 90 58L97 49C82 52 68 51 55 47C64 54 70 59 72 67C73 75 73 81 71 86C66 90 60 92 54 92C32 91 19 72 19 48C19 25 33 8 53 8C68 8 80 13 90 20Z",
  ],
  A: [
    88,
    "M43-10L45 16C36 46 25 84 28 100L-6 100C10 84 26 44 35 8ZM35 8L43-10C55 30 70 82 92 100L52 100C60 88 55 62 48 40C44 27 40 17 35 8ZM17 65C30 50 48 50 62 65C48 81 30 81 17 65ZM39.5 55C35 61 35 69 39.5 75C44 69 44 61 39.5 55Z",
  ],
  N: [
    90,
    "M8 0L17 8C15 40 15 84 27 100L-3 100C8 84 9 40 8 0ZM-6-3C6 0 15 1 24 1C40 30 62 62 80 80L80 110C50 74 28 42 8 13C6 6 2 1-6-3ZM60 0L91-3C82 14 80 60 80 110L71 96C71 60 71 16 60 0Z",
  ],
  Y: [
    84,
    "M-6-3C6 0 18 1 30 0C32 14 41 32 50 44L48 64C30 44 14 18 6 6C4 2 0-1-6-3ZM60 0L90-3C78 8 62 34 54 58L45 50C58 32 68 14 60 0ZM39 44L56 44C55 74 56 94 48 120C41 94 40 74 39 44Z",
  ],
  M: [
    114,
    "M13 0L21 10C19 40 19 84 30 100L-5 100C8 84 11 40 13 0ZM1-3C12 0 20 1 29 0C35 28 46 56 58 76L57 112C42 80 24 44 14 11C12 5 8 0 1-3ZM88 2L98 8C84 40 71 72 57 112L54 84C66 60 80 26 88 2ZM86 0L117-3C107 6 105 16 105 26C105 54 107 86 119 100L78 100C88 86 90 54 89 26C89 16 88 6 86 0Z",
  ],
  E: [
    66,
    "M-4-2C20 3 44 2 63-5C59 4 60 12 66 22C56 13 44 11 28 13C25 24 25 34 26 43C36 43 43 41 51 34C48 45 49 55 54 66C45 57 36 55 26 55C25 66 25 76 28 87C44 89 57 87 68 76C63 87 63 97 68 107C46 98 20 97-4 102C7 96 10 92 10 84C8 60 8 40 10 16C10 8 7 4-4-2Z",
  ],
  D: [
    94,
    "M-4-2C10 1 24 0 38 0C74 2 94 24 94 50C94 76 74 98 38 100C24 100 10 99-4 102C7 96 10 92 10 84C8 60 8 40 10 16C10 8 7 4-4-2ZM40 11C25 36 25 64 40 89C82 72 82 28 40 11Z",
  ],
} as const;

const LETTER_GAP = 14;
const LETTERS = (["G", "A", "N", "Y", "M", "E", "D", "E"] as const).map(
  (name, i, word) => ({
    path: GLYPHS[name][1],
    x: word
      .slice(0, i)
      .reduce((x, before) => x + GLYPHS[before][0] + LETTER_GAP, 0),
  }),
);

/** The eye that the A holds, and its pupil: the same curves as in its outline. */
const A_AT = LETTERS[1].x;
const EYE = "M17 65C30 50 48 50 62 65C48 81 30 81 17 65Z";
const PUPIL = "M39.5 55C35 61 35 69 39.5 75C44 69 44 61 39.5 55Z";

/** `lit`: the moon looks at somebody. */
const Wordmark = ({ lit }: { lit: boolean }) => (
  <h1 className="m-0">
    <svg
      role="img"
      aria-label="Ganymede"
      viewBox="-8 -12 808 134"
      className="splash-wordmark block"
    >
      <linearGradient
        id="bone"
        gradientUnits="userSpaceOnUse"
        x1="0"
        y1="0"
        x2="0"
        y2="112"
      >
        <stop offset="0.35" stopColor="#f1fff9" />
        <stop offset="1" stopColor="#7cc9ba" />
      </linearGradient>
      {LETTERS.map(({ path, x }) => (
        <g key={x} transform={`translate(${x})`}>
          <path className="splash-letter" fill="url(#bone)" d={path} />
        </g>
      ))}
      <g
        transform={`translate(${A_AT})`}
        className="splash-eye"
        opacity={lit ? 1 : 0}
      >
        <path fill="#ffb84d" d={EYE} />
        <path fill="#1c0d02" d={PUPIL} />
      </g>
    </svg>
  </h1>
);

// One absolutely-positioned label pinned to a screen corner.
const CornerTag = ({ pos, text }: { pos: CSSProperties; text: string }) => (
  <div
    style={{
      position: "absolute",
      ...pos,
      fontSize: "0.625rem",
      letterSpacing: ".28em",
      textTransform: "uppercase",
      color: "#6fb7a6",
      opacity: 0.7,
      fontFamily: MONO,
    }}
  >
    {text}
  </div>
);

// One mode CTA. The primary (arcade) one is filled brighter; the secondary
// (autobattle) reads as a quieter alternative beside it.
const CtaButton = tw
  .button(
    [
      "cursor-pointer rounded-xl border px-7.5 py-3 font-mono text-[0.8125rem] font-bold tracking-[0.2em] text-[#e6fbf1] uppercase",
      "transition-colors outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:ring-offset-deep",
    ],
    {
      variants: {
        $primary: {
          true: "border-signal/65 bg-[#0d2c38]/92 hover:bg-[#143d4d]",
          false: "border-signal/35 bg-[#081820]/88 hover:bg-[#0d2c38]",
        },
      },
      defaultVariants: { $primary: false },
    },
  )
  .withProps({ type: "button" });

const OFFER_TEXT: Record<Exclude<AppOffer, "none">, string> = {
  install: "Install · play offline",
  ios: "To install: share, then add to home screen",
  update: "New version · reload",
  updating: "Updating…",
  pad: "To use a controller here, update your browser",
};

const OFFER_LOOK = "font-mono text-2xs tracking-[0.12em] text-[#8fe6ff]";
const LineButton = tw
  .button([
    "min-h-11 cursor-pointer border-0 bg-transparent px-4 underline underline-offset-4",
    OFFER_LOOK,
  ])
  .withProps({ type: "button" });

// Install or update, offered here only: a reload must never cost a run. The
// desktop app has no window frame to close, so it gets a way out instead.
const AppOfferLine = () => {
  const offer = useSignal(appOffer);
  if (isDesktop())
    return <LineButton onClick={() => window.close()}>Quit game</LineButton>;
  if (offer === "none") return null;
  const text =
    offer === "update" && updateEndsRun()
      ? "New version · ends your saved run"
      : OFFER_TEXT[offer];
  if (offer !== "install" && offer !== "update")
    return (
      <p role="status" className={`m-0 ${OFFER_LOOK}`}>
        {text}
      </p>
    );
  return (
    <LineButton
      onClick={(e) => {
        e.stopPropagation();
        void acceptOffer();
      }}
    >
      {text}
    </LineButton>
  );
};

// The ways in, side by side: Arcade (primary), Story and Autobattle. A saved run
// goes before both.
const CtaRow = ({
  onBegin,
  saved,
  primaryRef,
}: {
  onBegin: (mode: WelcomeMode) => void;
  saved: boolean;
  primaryRef: React.Ref<HTMLButtonElement>;
}) => (
  <div
    className="splash-cta"
    style={{
      marginTop: "6px",
      display: "flex",
      gap: "14px",
      alignItems: "center",
      justifyContent: "center",
      flexWrap: "wrap",
    }}
  >
    {saved && (
      <CtaButton ref={primaryRef} $primary onClick={() => onBegin("resume")}>
        Resume
      </CtaButton>
    )}
    <CtaButton
      ref={saved ? undefined : primaryRef}
      $primary={!saved}
      onClick={() => onBegin("arcade")}
    >
      Arcade
    </CtaButton>
    <CtaButton onClick={() => onBegin("story")}>Story</CtaButton>
    <CtaButton onClick={() => onBegin("autobattle")}>Autobattle</CtaButton>
  </div>
);

const Label = ({
  text,
  style,
  extra = false,
}: {
  text: string;
  style: CSSProperties;
  /** Dropped on a short screen, where the title and the buttons need the room. */
  extra?: boolean;
}) => (
  <p
    className={extra ? "splash-extra" : undefined}
    style={{ margin: 0, fontFamily: MONO, ...style }}
  >
    {text}
  </p>
);

// Nearest git tag / commit, inlined by the prod bundler; "dev" under the dev
// server (see scripts/build.ts + globals.d.ts).
const BUILD_LABEL = `build ${typeof __BUILD__ === "string" ? __BUILD__ : "dev"}`;

// --- Entrance animation (WAAPI, skipped under reduced motion) --------------

const ENTRANCE = "entrance";
/** The buttons begin to show this long after the start, in ms. */
export const BUTTONS_AT = 1180;

const playEntrance = (root: Element | null) => {
  if (!root || prefersReducedMotion()) return;
  root.querySelectorAll(".splash-letter").forEach((l, i) => {
    // Each letter comes up out of the dark, one after another.
    l.animate(
      [
        { opacity: 0, transform: "translateY(26px) scaleY(1.25)" },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: 900,
        delay: 160 + i * 110,
        easing: "cubic-bezier(.16,1,.3,1)",
        id: ENTRANCE,
        fill: "backwards",
      },
    );
  });
  root.querySelector(".splash-cta")?.animate(
    [
      { opacity: 0, transform: "translateY(10px)" },
      { opacity: 1, transform: "translateY(0)" },
    ],
    {
      duration: 600,
      delay: BUTTONS_AT,
      easing: "ease-out",
      id: ENTRANCE,
      fill: "backwards",
    },
  );
};

/** The opening leaves the eye open. It goes out when the title stands, or stays
 * if it looks at somebody. */
const coolEye = (root: Element | null) =>
  root?.querySelector(".splash-eye")?.animate([{ opacity: 1 }, {}], {
    duration: 900,
    delay: 1500,
    id: ENTRANCE,
    fill: "backwards",
  });

// --- Splash component -------------------------------------------------------

// Title block: kicker + wordmark, at the top edge.
const TopGroup = ({ dreams }: { dreams: boolean }) => (
  <div className="splash-top">
    <Label
      extra={!dreams}
      text={
        dreams
          ? "The moon is dreaming of you"
          : "Jovian orbit · the moon is dreaming"
      }
      style={{
        fontSize: dreams ? "1rem" : "0.75rem",
        letterSpacing: ".16em",
        textTransform: "uppercase",
        color: "#a7d9cb",
      }}
    />
    <Wordmark lit={dreams} />
  </div>
);

interface SplashProps {
  onBegin: (mode: WelcomeMode) => void;
  /** The run that waits to be flown on. */
  saved: World | null;
  /** The last stage run was lost, and the moon keeps that pilot. */
  dreams: boolean;
  /** The splash itself: `mountWelcome` moves it. */
  rootRef: React.RefObject<HTMLDivElement | null>;
}

const savedLine = ({ config, run, score }: World): string => {
  const at = config.run?.stage?.name ?? `Wave ${run?.waves?.wave ?? 1}`;
  const points = score[config.run?.playerTeam ?? ""] ?? 0;
  return `Saved run: ${at}, ${points.toLocaleString()} points. A new arcade or story run replaces it.`;
};

// The modes and what each one is, at the bottom edge.
const BottomGroup = ({
  onBegin,
  saved,
  primaryRef,
}: Pick<SplashProps, "onBegin" | "saved"> & {
  primaryRef: React.Ref<HTMLButtonElement>;
}) => (
  <div className="splash-bottom">
    <Label
      text="Story: four pilots go down, one after the other. Arcade: take one pilot all the way down, or hold against the waves. Autobattle: set the fleets on each other, and watch."
      style={{
        maxWidth: "34rem",
        textWrap: "balance",
        fontSize: "clamp(0.75rem,1.6vw,0.875rem)",
        lineHeight: 1.6,
        letterSpacing: ".04em",
        color: "#c4eadd",
      }}
    />
    <CtaRow onBegin={onBegin} saved={saved !== null} primaryRef={primaryRef} />
    {saved && (
      <p className="m-0 rounded-lg bg-deep/75 px-3 py-1.5 font-mono text-2xs text-[#8fe6ff]">
        {savedLine(saved)}
      </p>
    )}
    <AppOfferLine />
    <PadHints className="rounded-full bg-deep/75 px-4 py-2" />
  </div>
);

// Full overlay tree. Entrance animation + initial focus run once on mount.
const Splash = ({ onBegin, saved, dreams, rootRef }: SplashProps) => {
  const primaryRef = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once on mount only; refs are stable identities.
  useEffect(() => {
    // Land focus on the primary button; Enter/Space then activate
    // it natively, so no global key hijack is needed.
    queueMicrotask(() => primaryRef.current?.focus());
    playEntrance(rootRef.current);
  }, []);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Ganymede welcome"
      data-pad-root="title"
      // The browser shows a pad on its first press, and that press may launch.
      data-pad-arm={0}
      tabIndex={-1}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 50,
        overflow: "hidden",
        cursor: "pointer",
        color: MINT,
      }}
      onKeyDown={(e) => trapTab(e.currentTarget, e.nativeEvent)}
    >
      <CornerTag
        pos={{
          bottom: "max(22px, env(safe-area-inset-bottom))",
          left: "max(24px, env(safe-area-inset-left))",
        }}
        text={BUILD_LABEL}
      />
      <TopGroup dreams={dreams} />
      <BottomGroup onBegin={onBegin} saved={saved} primaryRef={primaryRef} />
    </div>
  );
};

// --- Camera director --------------------------------------------------------
// Each phase is a small pure-ish mutator over the shared `camera`, kept
// separate so the per-frame `tick` stays a flat dispatch.

// Load push-in: ease from the wide framing to the resting one. Returns true
// once the entrance is complete.
const applyEnter = (
  cam: CameraView,
  elapsedMs: number,
  parX: number,
  parY: number,
): boolean => {
  const k = easeOutCubic(clamp01(elapsedMs / ENTER_MS));
  cam.zoom = lerp(ENTER_ZOOM, IDLE_ZOOM, k);
  cam.fx = lerp(0.5, parX, k);
  cam.fy = lerp(FOCUS_Y, parY, k);
  return k >= 1;
};

// Resting life: breathing zoom, a lazy lissajous drift toward the cursor, a
// hair of roll.
const applyIdle = (cam: CameraView, t: number, parX: number, parY: number) => {
  cam.zoom = IDLE_ZOOM + 0.02 * Math.sin(t * 0.5);
  cam.fx += (parX + 0.014 * Math.sin(t * 0.37) - cam.fx) * 0.045;
  cam.fy += (parY + 0.011 * Math.cos(t * 0.29) - cam.fy) * 0.045;
  cam.rot = 0.008 * Math.sin(t * 0.23);
};

// Launch dive: push zoom and recentre fast, easing in.
const applyLaunch = (cam: CameraView, from: CameraView, elapsedMs: number) => {
  const k = easeInCubic(clamp01(elapsedMs / LAUNCH_MS));
  cam.zoom = lerp(from.zoom, LAUNCH_ZOOM, k);
  cam.fx = lerp(from.fx, 0.5, k);
  cam.fy = lerp(from.fy, FOCUS_Y, k);
  cam.rot = lerp(from.rot, 0, k);
};

type Phase = "enter" | "idle" | "launch" | "done";

interface Director {
  readonly camera: CameraView;
  /** Push in again from the start. */
  enter(): void;
  begin(): void;
  stop(): void;
}

type Point = { x: number; y: number };

// Pointer parallax: nudge the focus a hair toward the cursor for a sense of
// depth.
const onPointerMoveFor = (pointer: Point) => (e: PointerEvent) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
};

/** Hand the game a clean frame. */
const stopAt = (camera: CameraView) => {
  Object.assign(camera, CAMERA_IDENTITY);
};

const createCameraDirector = (reduce: boolean): Director => {
  const pointer = { x: 0, y: 0 };
  const onPointerMove = onPointerMoveFor(pointer);
  const camera: CameraView = {
    fx: 0.5,
    fy: FOCUS_Y,
    zoom: reduce ? IDLE_ZOOM : ENTER_ZOOM,
    rot: 0,
  };
  // Less motion: the view holds still, and the launch is a cut.
  if (reduce)
    return { camera, enter() {}, begin() {}, stop: () => stopAt(camera) };
  window.addEventListener("pointermove", onPointerMove);

  let phase: Phase = "enter";
  let t0 = performance.now();
  let launchT0 = 0;
  const launchFrom: CameraView = { ...camera };
  let raf = 0;

  // Advance one frame of whichever phase is active, returning the next phase.
  function stepPhase(p: Phase, now: number, parX: number, parY: number): Phase {
    switch (p) {
      case "enter":
        return applyEnter(camera, now - t0, parX, parY) ? "idle" : "enter";
      case "idle":
        applyIdle(camera, (now - t0) / 1000, parX, parY);
        return "idle";
      case "launch":
        applyLaunch(camera, launchFrom, now - launchT0);
        break;
    }
    return p;
  }

  const tick = (now: number) => {
    phase = stepPhase(
      phase,
      now,
      0.5 + pointer.x * 0.03,
      FOCUS_Y + pointer.y * 0.022,
    );
    if (phase !== "done") raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return {
    camera,
    enter() {
      t0 = performance.now();
      phase = "enter";
    },
    begin() {
      Object.assign(launchFrom, camera);
      launchT0 = performance.now();
      phase = "launch";
    },
    stop() {
      phase = "done";
      stopAt(camera);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
    },
  };
};

// --- Public entry ------------------------------------------------------------

export const mountWelcome = (): Welcome => {
  const reduce = prefersReducedMotion();
  const director = createCameraDirector(reduce);

  let resolveBegun: (mode: WelcomeMode) => void = () => {};
  const begun = new Promise<WelcomeMode>((res) => {
    resolveBegun = res;
  });

  const container = document.createElement("div");
  document.body.appendChild(container);
  const reactRoot = createRoot(container);
  // Plain ref object (not a hook — we're outside a component): React accepts
  // any object shaped `{ current }` as a ref target.
  const rootRef: { current: HTMLDivElement | null } = { current: null };

  let dismissed = false;
  const finish = (mode: WelcomeMode) => {
    director.stop();
    reactRoot.unmount();
    container.remove();
    resolveBegun(mode);
  };
  const begin = (mode: WelcomeMode) => {
    if (dismissed) return;
    dismissed = true;
    director.begin();
    const root = rootRef.current;
    if (reduce || !root) return finish(mode);
    // Fade + scale the chrome out while the camera dives in; reveal on finish.
    const anim = root.animate(
      [
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: "scale(1.06)" },
      ],
      {
        duration: LAUNCH_MS,
        easing: "cubic-bezier(.5,0,.75,0)",
        fill: "forwards",
      },
    );
    anim.onfinish = () => finish(mode);
    anim.oncancel = () => finish(mode);
  };

  const saved = loadRun()?.world ?? null;
  reactRoot.render(
    <Splash
      rootRef={rootRef}
      onBegin={begin}
      saved={saved}
      dreams={lostFlight() !== null}
    />,
  );

  const enter = () => {
    if (dismissed) return;
    director.enter();
    playEntrance(rootRef.current);
    coolEye(rootRef.current);
  };
  const stand = () => {
    for (const move of rootRef.current?.getAnimations({ subtree: true }) ?? [])
      if (move.id === ENTRANCE) move.finish();
  };
  return { camera: director.camera, begun, begin, enter, stand };
};
