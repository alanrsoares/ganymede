// The on-canvas chrome: hairline signal-cyan borders on translucent, near-black
// metal. It sits over a live battle, so it keeps its own surfaces and does not
// use the menu tokens.
import { Meter as MeterPrimitive } from "@base-ui/react/meter";
import tw from "@styled-cva/react";

/** A machined bezel panel. The caller gives the position and the padding. */
export const HudPanel = tw.div(
  [
    "rounded-lg border bg-linear-to-b from-[#0c1a22]/90 via-[#061017]/92 to-[#040a0e]/95 font-mono backdrop-blur-[6px]",
    "shadow-[0_12px_32px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(190,245,255,0.12),inset_0_-1px_0_rgba(0,0,0,0.55)]",
  ],
  {
    variants: {
      $accent: { cyan: "border-signal/25", amber: "border-gold/25" },
    },
    defaultVariants: { $accent: "cyan" },
  },
);

/** A recessed instrument well for readouts and score lists. */
export const HudWell = tw.div`
  rounded border border-signal/15 bg-black/55
  shadow-[inset_0_2px_6px_rgba(0,0,0,0.72),0_1px_0_rgba(255,255,255,0.03)]
`;

/** An instrument gauge. It names and reports its value; the caller draws the
 * fill, because a bar, a boss and a round charge each fill their own way. */
export const HudMeter = tw(MeterPrimitive.Root)`
  relative overflow-hidden rounded-[2px] bg-black/70 ring-1 ring-white/12
`;

/** A tactile console keycap: HUD toggles and openers. */
export const HudButton = tw
  .button([
    "cursor-pointer touch-manipulation rounded border border-signal/30 bg-linear-to-b",
    "from-[#132530]/90 to-[#08131a]/95 tracking-[0.1em] text-frost uppercase",
    "shadow-[0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.1)]",
    "transition-[background,border-color,color,transform,box-shadow]",
    "hover:border-signal/55 hover:from-[#193342]/95 hover:to-[#0b1b24]/95 hover:text-mint",
    "active:translate-y-px active:shadow-[inset_0_2px_4px_rgba(0,0,0,0.65)]",
  ])
  .withProps({ type: "button" });
