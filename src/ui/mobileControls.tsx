// On-screen touch controls: a left virtual stick that drives the ship's
// direction vector, a right fire button, and an ability pad — the touch
// equivalent of WASD / Space / keys 1-7. Mounted only on touch-primary devices
// and shown only while a ship is under control (arcade always, autobattle when
// a hull is tapped). Pure view: it emits the same `controlKeys`/`action` intent
// the keyboard path does, so the sim stays oblivious to the input source.

import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { ACTION_ID } from "~/runtime/bindings";
import { type Signal, signal, useSignal } from "~/ui/signal";
import type { LightCycle } from "~/world";
import { ABILITIES, type Ability, type AbilityState } from "./abilities";
import { TargetIcon } from "./gameIcons";
import type { CockpitHud } from "./hudState";

// Live boolean set the stick + fire button write into; mirrors World.controlKeys.
export interface Keys {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  space: boolean;
  focus: boolean;
}

// Structural `.val` read cell: satisfied by both a legacy vanjs `State<T>`
// (today's `ui.ts`, which hasn't been ported off vanjs yet) and our own
// `Signal<T>` (from `~/ui/signal`, once `ui.ts` migrates). A plain vanjs
// `State` exposes no `subscribe`, so visibility below is polled once per
// frame rather than pushed — see the rAF loop in `MobileControls`.
export interface ValCell<T> {
  readonly val: T;
}

export interface MobileControlsOpts {
  controlledShip: ValCell<LightCycle | null>;
  cockpit: Signal<CockpitHud | null>;
  onKeys: (k: Keys) => void;
  onAction: (id: number) => void;
  onCycle: (dir: 1 | -1) => void;
}

// Touch-primary device: no hover, coarse pointer. Desktops (incl. touchscreen
// laptops with a mouse) report `hover: hover`, so they keep the keyboard path.
export const isTouchPrimary = (): boolean =>
  typeof matchMedia === "function" &&
  matchMedia("(hover: none) and (pointer: coarse)").matches;

const STICK = 132; // base diameter (px)
const KNOB = 58; // knob diameter (px)
const MAX_R = (STICK - KNOB) / 2; // knob travel radius
const DIR_T = 0.36; // fraction of travel before a direction latches

// Resolve a clamped stick offset into the 4 direction booleans. Screen y grows
// downward, which already matches the sim's `iy = down - up`.
const dirsFor = (nx: number, ny: number) => ({
  up: ny < -DIR_T,
  down: ny > DIR_T,
  left: nx < -DIR_T,
  right: nx > DIR_T,
});

// Owns pointer capture on the stick base and rewrites the shared `keys` on
// every move, emitting only when the latched directions change. The knob's
// transform is written directly to the DOM (not through React state) so
// dragging never triggers a re-render, matching the original's imperative
// `knob.style.transform` writes.
const useStickDrag = (keys: Keys, emit: () => void) => {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);

  const setDirs = (nx: number, ny: number) => {
    const d = dirsFor(nx, ny);
    const changed =
      d.up !== keys.up ||
      d.down !== keys.down ||
      d.left !== keys.left ||
      d.right !== keys.right;
    keys.up = d.up;
    keys.down = d.down;
    keys.left = d.left;
    keys.right = d.right;
    if (changed) emit();
  };

  const move = (e: { clientX: number; clientY: number }) => {
    const base = baseRef.current;
    const knob = knobRef.current;
    if (!base || !knob) return;
    const r = base.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy) || 1;
    if (len > MAX_R) {
      dx = (dx / len) * MAX_R;
      dy = (dy / len) * MAX_R;
    }
    knob.style.transform = `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px))`;
    setDirs(dx / MAX_R, dy / MAX_R);
  };

  const release = () => {
    if (knobRef.current) {
      knobRef.current.style.transform = "translate(-50%,-50%)";
    }
    setDirs(0, 0);
  };

  return { baseRef, knobRef, move, release };
};

const Stick = ({ keys, emit }: { keys: Keys; emit: () => void }) => {
  const { baseRef, knobRef, move, release } = useStickDrag(keys, emit);
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: preserved verbatim from the original vanilla `aria-label`
    <div
      ref={baseRef}
      aria-label="Movement stick"
      className="pointer-events-auto relative shrink-0 rounded-full border border-signal/25 bg-deep/55 backdrop-blur-[3px] [touch-action:none]"
      style={{ width: STICK, height: STICK }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => {
        if (e.buttons || e.pointerType === "touch") move(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div
        ref={knobRef}
        className="absolute rounded-full border border-signal/70 bg-signal/25 shadow-[0_0_12px_#3fd8ff55]"
        style={{
          width: KNOB,
          height: KNOB,
          left: "50%",
          top: "50%",
          transform: "translate(-50%,-50%)",
          transition: "transform .05s linear",
        }}
      />
    </div>
  );
};

// Hold-to-fire button; sets `space` for the duration of the press.
const Fire = ({ keys, emit }: { keys: Keys; emit: () => void }) => {
  const press = (down: boolean) => {
    keys.space = down;
    emit();
  };
  return (
    <button
      type="button"
      aria-label="Fire"
      className="pointer-events-auto flex h-[92px] w-[92px] items-center justify-center rounded-full border border-[#ffd866]/70 bg-gold/20 text-[0.8125rem] font-bold uppercase tracking-[0.14em] text-gold-ink shadow-[0_0_16px_#ffb83f44] [touch-action:none] active:bg-gold/40"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press(true);
      }}
      onPointerUp={() => press(false)}
      onPointerCancel={() => press(false)}
    >
      Fire
    </button>
  );
};

const ABILITY_LOOK = {
  ready: "border-signal/50 bg-deep/70 text-mint",
  dry: "border-white/15 bg-deep/60 text-frost/45",
  locked: "border-dashed border-white/15 bg-deep/45 text-frost/25",
} satisfies Record<AbilityState, string>;

// One tap = one ability trigger (the sim gates cooldown/fuel itself). The height
// stops short of the largest text: a small phone has none to spare.
const AbilityButton = ({
  ability,
  state,
  onAction,
}: {
  ability: Ability;
  state: AbilityState;
  onAction: (id: number) => void;
}) => (
  <button
    type="button"
    aria-disabled={state !== "ready"}
    className={`pointer-events-auto flex h-[min(3rem,52px)] w-full flex-col items-center justify-center gap-0.5 rounded-lg border [touch-action:manipulation] active:bg-signal/20 ${ABILITY_LOOK[state]}`}
    onClick={() => onAction(ACTION_ID[ability.name])}
  >
    <ability.Icon className="size-5" />
    <span className="text-3xs leading-none tracking-tight">
      {ability.label}
    </span>
  </button>
);

const AbilityPad = ({
  cockpit,
  onAction,
}: {
  cockpit: Signal<CockpitHud | null>;
  onAction: (id: number) => void;
}) => {
  const c = useSignal(cockpit);
  return (
    <div className="grid grid-cols-[repeat(3,minmax(0,3rem))] gap-1.5 [@media(max-height:500px)_and_(min-width:474px)]:grid-cols-[repeat(6,minmax(0,3rem))]">
      {ABILITIES.map((a, i) => (
        <AbilityButton
          key={a.name}
          ability={a}
          state={c?.abilities[i] ?? "dry"}
          onAction={onAction}
        />
      ))}
    </div>
  );
};

// Hold for Focus. Releases on unmount too: a stage that ends under the thumb
// takes the button away before any pointerup can arrive.
const FocusButton = ({ keys, emit }: { keys: Keys; emit: () => void }) => {
  const press = (down: boolean) => {
    keys.focus = down;
    emit();
  };
  useEffect(
    () => () => {
      keys.focus = false;
      emit();
    },
    [keys, emit],
  );
  return (
    <button
      type="button"
      aria-label="Focus"
      className="pointer-events-auto h-[min(2.75rem,48px)] rounded-lg border border-signal/35 bg-deep/70 px-3 text-2xs uppercase tracking-[0.1em] text-mint-soft [touch-action:none] active:bg-signal/20"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press(true);
      }}
      onPointerUp={() => press(false)}
      onPointerCancel={() => press(false)}
    >
      Focus
    </button>
  );
};

// The R / Y blast, and Focus (Shift / LB) where the format has it.
const SpecialButtons = ({
  cockpit,
  keys,
  emit,
  onAction,
}: {
  cockpit: Signal<CockpitHud | null>;
  keys: Keys;
  emit: () => void;
  onAction: (id: number) => void;
}) => {
  const special = useSignal(cockpit)?.special;
  if (!special) return null;
  const { name, charge } = special;
  return (
    <>
      {name === "Break" && <FocusButton keys={keys} emit={emit} />}
      <button
        type="button"
        disabled={charge < 100}
        className="pointer-events-auto relative h-[min(2.75rem,48px)] overflow-hidden rounded-lg border border-gold/70 px-3 text-xs font-bold text-gold-ink [touch-action:manipulation] active:bg-gold/40 disabled:border-gold/30 disabled:text-gold-ink/55"
        onClick={() => onAction(9)}
      >
        <span
          className="absolute inset-0 origin-left bg-gold/30"
          style={{ transform: `scaleX(${charge / 100})` }}
        />
        <span className="relative">{name}</span>
      </button>
    </>
  );
};

// Cycle the fire lock to the next in-range enemy.
const CycleButton = ({ onCycle }: { onCycle: (dir: 1 | -1) => void }) => (
  <button
    type="button"
    aria-label="Cycle target"
    className="pointer-events-auto flex h-[min(2.75rem,48px)] items-center justify-center gap-1 rounded-lg border border-[#ff6b6b]/45 bg-deep/70 px-3 text-2xs uppercase tracking-[0.1em] text-[#ffb4b4] [touch-action:manipulation] active:bg-[#ff6b6b]/20"
    onClick={() => onCycle(1)}
  >
    <TargetIcon className="size-4" />
    <span>Target</span>
  </button>
);

// Shows the controls while there is a ship to fly, and
// guarantees keys don't stick when control is dropped mid-press. Polled on a
// rAF loop rather than pushed: `controlledShip` is only a structural `.val`
// cell (see `ValCell`), since pre-T4 `ui.ts` still hands in a plain vanjs
// `State` with no `subscribe` hook. `frame.ts` writes it at most once per
// game frame, so a rAF poll is never more than a frame behind a true push.
const useVisibility = (
  controlledShip: ValCell<LightCycle | null>,
  keys: Keys,
  emit: () => void,
) => {
  const visibleRef = useRef<Signal<boolean> | null>(null);
  if (!visibleRef.current) visibleRef.current = signal(false);
  const visible = visibleRef.current;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const on = controlledShip.val !== null;
      visible.val = on;
      const anyKeyDown =
        keys.up ||
        keys.down ||
        keys.left ||
        keys.right ||
        keys.space ||
        keys.focus;
      if (!on && anyKeyDown) {
        keys.up = keys.down = keys.left = keys.right = keys.space = false;
        keys.focus = false;
        emit();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [controlledShip, keys, emit, visible]);

  return useSignal(visible);
};

const MobileControls = ({
  controlledShip,
  cockpit,
  onKeys,
  onAction,
  onCycle,
}: MobileControlsOpts) => {
  const keysRef = useRef<Keys>({
    up: false,
    down: false,
    left: false,
    right: false,
    space: false,
    focus: false,
  });
  const keys = keysRef.current;
  const emit = () => onKeys({ ...keys });
  const on = useVisibility(controlledShip, keys, emit);

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-40 flex items-end justify-between gap-2 px-4 ${on ? "flex" : "hidden"}`}
      style={{ bottom: 0 }}
      data-mobile-controls="1"
    >
      <Stick keys={keys} emit={emit} />
      <div className="flex flex-col items-end gap-2 [@media(max-height:380px)_and_(min-width:474px)]:gap-1">
        <div className="flex flex-wrap justify-end gap-1.5">
          <SpecialButtons
            cockpit={cockpit}
            keys={keys}
            emit={emit}
            onAction={onAction}
          />
          <CycleButton onCycle={onCycle} />
        </div>
        <AbilityPad cockpit={cockpit} onAction={onAction} />
        <Fire keys={keys} emit={emit} />
      </div>
    </div>
  );
};

export const mountMobileControls = (opts: MobileControlsOpts) => {
  if (!isTouchPrimary()) return;
  const container = document.createElement("div");
  document.body.appendChild(container);
  createRoot(container).render(<MobileControls {...opts} />);
};
