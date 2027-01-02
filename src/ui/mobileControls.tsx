// On-screen touch controls. The left stick steers, and the ship fires for as long
// as a thumb is on it: to lift the thumb is to stop, which on a stage also pulls
// the pickups in. The right thumb has the two big buttons with the abilities
// above them. Mounted only on touch-primary devices and shown only while a ship
// is under control (arcade always, autobattle when a hull is tapped). Pure view:
// it emits the same `controlKeys`/`action` intent as a controller, so the sim
// stays oblivious to the input source.

import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ACTION_ID } from "~/runtime/bindings";
import { applyDeadzone } from "~/runtime/gamepad";
import { type Signal, useSignal } from "~/ui/signal";
import type { LightCycle } from "~/world";
import { ABILITIES, type Ability, type AbilityState } from "./abilities";
import { FocusIcon, SPECIAL_ICON, TargetIcon } from "./gameIcons";
import type { CockpitHud, SpecialHud } from "./hudState";

/** What the thumbs ask for; the stick part of World.controlKeys. */
export interface Keys {
  sx: number;
  sy: number;
  space: boolean;
  focus: boolean;
}

export interface MobileControlsOpts {
  controlledShip: Signal<LightCycle | null>;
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
/** Travel of the thumb to full speed (px). */
export const STICK_REACH = 40;
const STICK_REST = 0.12; // a thumb never lies still, so the middle is quiet

/** Where the knob sits and how the ship flies, for a thumb this far (px) off. */
export const pullStick = (dx: number, dy: number) => {
  const k = Math.min(1, STICK_REACH / (Math.hypot(dx, dy) || 1));
  const knob = [dx * k, dy * k] as const;
  const [sx, sy] = applyDeadzone(
    knob[0] / STICK_REACH,
    knob[1] / STICK_REACH,
    STICK_REST,
  );
  return { knob, sx, sy };
};

// The knob moves by direct writes, not through React state, so a drag never
// renders.
const Stick = ({ keys, emit }: { keys: Keys; emit: () => void }) => {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);

  const drive = (dx: number, dy: number, space: boolean) => {
    const { knob, sx, sy } = pullStick(dx, dy);
    if (knobRef.current)
      knobRef.current.style.translate = `${knob[0]}px ${knob[1]}px`;
    if (sx === keys.sx && sy === keys.sy && space === keys.space) return;
    Object.assign(keys, { sx, sy, space });
    baseRef.current?.toggleAttribute("data-held", space);
    emit();
  };
  const move = (e: { clientX: number; clientY: number }) => {
    const r = baseRef.current?.getBoundingClientRect();
    if (!r) return;
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    drive(e.clientX - x, e.clientY - y, true);
  };
  const release = () => drive(0, 0, false);

  return (
    <div
      ref={baseRef}
      role="img"
      aria-label="Stick: steer and fire"
      className="group pointer-events-auto relative grid shrink-0 place-items-center rounded-full border border-signal/25 bg-deep/45 [touch-action:none]"
      style={{ width: STICK, height: STICK }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e);
      }}
      onLostPointerCapture={release}
    >
      <div
        ref={knobRef}
        className="rounded-full border border-signal/70 bg-signal/25 shadow-[0_0_12px_#3fd8ff55] group-data-held:border-gold group-data-held:bg-gold/30 group-data-held:shadow-[0_0_14px_#ffb83f66]"
        style={{ width: KNOB, height: KNOB }}
      />
    </div>
  );
};

const ABILITY_LOOK = {
  ready: "border-signal/50 bg-deep/70 text-mint",
  dry: "border-white/15 bg-deep/60 text-frost/45",
  locked: "border-dashed border-white/15 bg-deep/45 text-frost/25",
} satisfies Record<AbilityState, string>;

/** A phone sends no click for a second finger while the first holds the stick, so
 * a finger acts as it lands. A click with no pointer comes from a key. */
export const onPress = (act: () => void) => ({
  onPointerDown: act,
  onClick: (e: { detail: number }) => {
    if (e.detail === 0) act();
  },
});

// One tap = one ability trigger (the sim gates cooldown/fuel itself). No target is
// under 44 px, and none grows far with the text: a small phone has none to spare.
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
    className={`pointer-events-auto flex h-[min(2.75rem,48px)] w-full flex-col items-center justify-center gap-0.5 rounded-lg border [touch-action:manipulation] active:bg-signal/20 ${ABILITY_LOOK[state]}`}
    {...onPress(() => onAction(ACTION_ID[ability.name]))}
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
    <div className="grid grid-cols-[repeat(3,minmax(0,3rem))] gap-1.5">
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

const BIG =
  "pointer-events-auto relative flex h-[min(4rem,68px)] min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl border text-2xs font-bold";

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
      className={`${BIG} border-signal/45 bg-deep/70 text-mint [touch-action:none] active:bg-signal/25`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press(true);
      }}
      onLostPointerCapture={() => press(false)}
    >
      <FocusIcon className="size-5" />
      Focus
    </button>
  );
};

/** The next enemy in range to fire at. A stage aims by itself. */
const CycleButton = ({ onCycle }: { onCycle: (dir: 1 | -1) => void }) => (
  <button
    type="button"
    aria-label="Change target"
    className={`${BIG} border-[#ff6b6b]/45 bg-deep/70 text-[#ffb4b4] [touch-action:manipulation] active:bg-[#ff6b6b]/20`}
    {...onPress(() => onCycle(1))}
  >
    <TargetIcon className="size-5" />
    Target
  </button>
);

/** The Break of a stage, or the Nova of the arena. */
const SpecialButton = ({
  special: { name, charge },
  onAction,
}: {
  special: SpecialHud;
  onAction: (id: number) => void;
}) => {
  const Icon = SPECIAL_ICON[name];
  return (
    <button
      type="button"
      disabled={charge < 100}
      className={`${BIG} border-gold/70 bg-deep/70 text-gold-ink [touch-action:manipulation] active:bg-gold/40 disabled:border-gold/30 disabled:text-gold-ink/55`}
      {...onPress(() => onAction(ACTION_ID.special))}
    >
      <span
        className="absolute inset-0 origin-bottom bg-gold/30"
        style={{ transform: `scaleY(${charge / 100})` }}
      />
      <Icon className="relative size-6" />
      <span className="relative">{name}</span>
    </button>
  );
};

const BigButtons = ({
  cockpit,
  keys,
  emit,
  onAction,
  onCycle,
}: Pick<MobileControlsOpts, "cockpit" | "onAction" | "onCycle"> & {
  keys: Keys;
  emit: () => void;
}) => {
  const special = useSignal(cockpit)?.special;
  return (
    <div className="grid auto-cols-[minmax(0,1fr)] grid-flow-col gap-1.5">
      {special?.name === "Break" ? (
        <FocusButton keys={keys} emit={emit} />
      ) : (
        <CycleButton onCycle={onCycle} />
      )}
      {special && <SpecialButton special={special} onAction={onAction} />}
    </div>
  );
};

const REST: Keys = { sx: 0, sy: 0, space: false, focus: false };

// Shows the controls while there is a ship to fly. A hidden stick feels no thumb,
// so its keys go with the ship. A new ship starts with none, so a thumb that is
// still down speaks up for it.
const useFlying = (
  controlledShip: Signal<LightCycle | null>,
  keys: Keys,
  emit: () => void,
): boolean => {
  const [flying, setFlying] = useState(false);
  useEffect(() => {
    let last: number | undefined;
    const sync = () => {
      const id = controlledShip.val?.id;
      if (id === last) return;
      last = id;
      setFlying(id !== undefined);
      if (!keys.space && !keys.focus) return;
      if (id === undefined) Object.assign(keys, REST);
      emit();
    };
    sync();
    return controlledShip.subscribe(sync);
  }, [controlledShip, keys, emit]);
  return flying;
};

const MobileControls = ({
  controlledShip,
  cockpit,
  onKeys,
  onAction,
  onCycle,
}: MobileControlsOpts) => {
  const [keys] = useState<Keys>(() => ({ ...REST }));
  const emit = useCallback(() => onKeys({ ...keys }), [onKeys, keys]);
  const flying = useFlying(controlledShip, keys, emit);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-end justify-between gap-2"
      hidden={!flying}
      data-mobile-controls="1"
    >
      <Stick keys={keys} emit={emit} />
      <div className="flex min-w-0 flex-col gap-2">
        <AbilityPad cockpit={cockpit} onAction={onAction} />
        <BigButtons
          cockpit={cockpit}
          keys={keys}
          emit={emit}
          onAction={onAction}
          onCycle={onCycle}
        />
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
