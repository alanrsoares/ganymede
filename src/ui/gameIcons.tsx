// The marks for what a pilot can do, on the kit's 16×16 grid. The cockpit and
// the touch buttons share them.
import { icon } from "@ganymede/ui/components/icons";
import { ELDER_SIGN } from "~/render/elder-sign";

/** The elder sign, `wide` units across, with its flame at 8, `y`. */
const sign = (wide: number, y: number) => (
  <path
    d={ELDER_SIGN}
    transform={`translate(8 ${y}) scale(${wide / 1760})`}
    fill="currentColor"
    fillRule="evenodd"
    stroke="none"
  />
);

export const MineIcon = icon(
  <>
    <circle cx="8" cy="8" r="3.2" />
    <path d="M8 2v2.8M8 11.2v2.8M2 8h2.8M11.2 8H14M3.8 3.8l1.9 1.9M10.3 10.3l1.9 1.9M12.2 3.8l-1.9 1.9M5.7 10.3l-1.9 1.9" />
  </>,
);

export const MissileIcon = icon(
  <path d="M13.5 2.5c-3.5 0-6 1.5-7.5 4L3.5 7l5.5 5.5.5-2.5c2.5-1.5 4-4 4-7.5zM5 11l-2.5 2.5" />,
);

export const BoostIcon = icon(
  <path d="M3.5 8.5L8 4l4.5 4.5M3.5 12.5L8 8l4.5 4.5" />,
);

/** The plate that the shield drop holds (`organ` in overlay.wgsl). */
export const ShieldIcon = icon(
  <>
    <path d="M8 1.2l5.8 2v4.6c0 3.4-2.3 5.9-5.8 7-3.5-1.1-5.8-3.6-5.8-7V3.2z" />
    {sign(9.5, 7)}
  </>,
);

/** The eye struck out that the cloak drop holds. */
export const CloakIcon = icon(
  <>
    <path d="M1.5 8S4 4 8 4s6.5 4 6.5 4S12 12 8 12 1.5 8 1.5 8z" />
    <circle cx="8" cy="8" r="1.3" />
    <path d="M3 13L13 3" />
  </>,
);

export const FieldIcon = icon(
  <>
    <path d="M8 1.8l5.4 3.100v6.2L8 14.2l-5.4-3.100V4.9z" />
    <circle cx="8" cy="8" r="2" />
  </>,
);

/** Break casts the sign, and Nova is a burst. */
const BreakIcon = icon(sign(16, 7.5));

const NovaIcon = icon(
  <path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.4 3.4l2.100 2.100M10.5 10.5l2.100 2.100M12.600 3.4l-2.100 2.100M5.5 10.5l-2.100 2.100M8 6.7v2.600M6.7 8h2.600" />,
);

export const SPECIAL_ICON = { Break: BreakIcon, Nova: NovaIcon };

export const TargetIcon = icon(
  <>
    <circle cx="8" cy="8" r="4.5" />
    <path d="M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4" />
  </>,
);

export const FocusIcon = icon(
  <>
    <circle cx="8" cy="8" r="1.5" />
    <path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3" />
  </>,
);

export const PauseIcon = icon(<path d="M5.5 3.5v9M10.5 3.5v9" />);
