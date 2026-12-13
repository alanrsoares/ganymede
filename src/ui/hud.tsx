// Shared HUD chrome primitives — the game's on-canvas overlay look (signal-cyan
// hairline borders, translucent near-black surfaces, mono uppercase text). One
// source of truth so the scoreboard, controls, guide, and codex opener can't
// drift apart. astryx components are for dialog/codex interiors; the HUD wears
// this hand-styled chrome instead (astryx neutral defaults read off-brand here).
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { type Kv, kv } from "~/drydock/env";
import { type Signal, signal } from "~/ui/signal";

/** Brand palette — the only place these hexes live. */
export const HUD = {
  cyan: "#3fd8ff", // accent: borders, glow, selection
  ink: "#8fe6ff", // interactive/label text
  mint: "#d3f5e9", // heading text
  deep: "#040a0e", // surface base
} as const;

const cx = (...xs: (string | false | undefined)[]) =>
  xs.filter(Boolean).join(" ");

const PANEL_ACCENT = {
  cyan: "border-signal/25",
  amber: "border-gold/25",
} as const;

/** Machined dark flight-deck bezel panel. Shared chrome (rounded, specular
 *  top lip, subtle metallic gradient, mono, blur); caller supplies position
 *  and padding via className. */
export const HudPanel = ({
  accent = "cyan",
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { accent?: keyof typeof PANEL_ACCENT }) => (
  <div
    className={cx(
      "rounded-lg border bg-gradient-to-b from-[#0c1a22]/90 via-[#061017]/92 to-[#040a0e]/95 font-mono shadow-[0_12px_32px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(190,245,255,0.12),inset_0_-1px_0_rgba(0,0,0,0.55)] backdrop-blur-[6px]",
      PANEL_ACCENT[accent],
      className,
    )}
    {...rest}
  >
    {children}
  </div>
);

/** Recessed dark instrument well for telemetry readouts and score lists. */
export const HudWell = ({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cx(
      "rounded border border-signal/15 bg-black/55 shadow-[inset_0_2px_6px_rgba(0,0,0,0.72),0_1px_0_rgba(255,255,255,0.03)]",
      className,
    )}
    {...rest}
  >
    {children}
  </div>
);

/** Tactile hardware console keycap — HUD toggles and openers. */
export const HudButton = ({
  className,
  children,
  type,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) => (
  <button
    type={type ?? "button"}
    className={cx(
      "cursor-pointer rounded border border-signal/30 bg-gradient-to-b from-[#132530]/90 to-[#08131a]/95 uppercase tracking-[0.1em] text-frost shadow-[0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] transition-[background,border-color,color,transform,box-shadow] [touch-action:manipulation] hover:border-signal/55 hover:from-[#193342]/95 hover:to-[#0b1b24]/95 hover:text-mint active:translate-y-px active:shadow-[inset_0_2px_4px_rgba(0,0,0,0.65)]",
      className,
    )}
    {...rest}
  >
    {children}
  </button>
);

const STATUS_KEY = "ganymede.hud.status";

const readStatusPref = (storage: Kv): boolean => {
  try {
    return storage.getItem(STATUS_KEY) !== "hidden";
  } catch {
    return true;
  }
};

const syncStatusAttr = (shown: boolean) => {
  if (typeof document !== "undefined") {
    document.body.dataset.statusHidden = shown ? "0" : "1";
  }
};

/** Persistent visibility signal for the top-right HUD status readout (#39). */
export const createStatusVisibility = (storage: Kv = kv): Signal<boolean> => {
  const shown = signal(readStatusPref(storage));
  syncStatusAttr(shown.val);
  shown.subscribe(() => {
    syncStatusAttr(shown.val);
    try {
      storage.setItem(STATUS_KEY, shown.val ? "shown" : "hidden");
    } catch {
      // Private-mode / quota failure: keep the live session working.
    }
  });
  return shown;
};
