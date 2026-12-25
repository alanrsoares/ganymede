import { NumberField as NumberFieldPrimitive } from "@base-ui/react/number-field";
import tw from "@styled-cva/react";
import { type CSSProperties, type PointerEvent, useRef } from "react";
import { type ScrubRange, scrub } from "../lib/scrub";

const Input = tw(NumberFieldPrimitive.Input)`
  h-6 w-full min-w-0 cursor-ew-resize touch-pan-y rounded-sm border border-transparent bg-input-fill px-2
  text-right text-xs tabular-nums outline-none select-none
  hover:border-input focus:cursor-text focus:border-ring focus:bg-background focus:bg-none focus:select-text
`;

export interface NumberFieldProps
  extends Omit<
      NumberFieldPrimitive.Root.Props,
      "onValueChange" | "value" | keyof ScrubRange
    >,
    ScrubRange {
  "aria-label": string;
  value: number;
  onValueChange: (value: number) => void;
  /** Show how full the range is, for a value with two real ends. */
  meter?: boolean;
}

const fillStyle = ({ value, min, max }: NumberFieldProps): CSSProperties => {
  if (min === undefined || max === undefined) return {};
  const share = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const fill = "color-mix(in oklab, var(--primary) 32%, transparent)";
  return {
    backgroundImage: `linear-gradient(${fill}, ${fill})`,
    backgroundSize: `${share * 100}% 100%`,
    backgroundRepeat: "no-repeat",
  };
};

/** Drag sideways to change the value, with Shift for fine steps. A plain click
 * opens the field for typing. */
const useScrub = ({ value, onValueChange, ...range }: NumberFieldProps) => {
  const drag = useRef<{ from: number; px: number; x: number } | null>(null);
  return {
    onPointerDown: (e: PointerEvent<HTMLInputElement>) => {
      const typing = document.activeElement === e.currentTarget;
      if (e.button !== 0 || typing) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { from: value, px: 0, x: e.clientX };
    },
    onPointerMove: (e: PointerEvent<HTMLInputElement>) => {
      const d = drag.current;
      if (!d) return;
      d.px += (e.clientX - d.x) * (e.shiftKey ? 0.1 : 1);
      d.x = e.clientX;
      if (Math.abs(d.px) < 3) return;
      const next = scrub(d.from, d.px, range);
      if (next !== value) onValueChange(next);
    },
    onPointerUp: (e: PointerEvent<HTMLInputElement>) => {
      const d = drag.current;
      drag.current = null;
      if (!d || Math.abs(d.px) >= 3) return;
      e.currentTarget.focus();
      e.currentTarget.select();
    },
    onPointerCancel: () => {
      drag.current = null;
    },
  };
};

/** An exact number. An empty field reports nothing. */
export const NumberField = (props: NumberFieldProps) => {
  const {
    "aria-label": label,
    onValueChange,
    step,
    meter = false,
    ...rest
  } = props;
  const scrubbing = useScrub(props);
  return (
    <NumberFieldPrimitive.Root
      data-slot="number-field"
      className="min-w-0 flex-1"
      step={step}
      smallStep={step / 10}
      largeStep={step * 10}
      format={{ maximumFractionDigits: 4, useGrouping: false }}
      onValueChange={(value) => value !== null && onValueChange(value)}
      {...rest}
    >
      <Input
        aria-label={label}
        style={meter ? fillStyle(props) : undefined}
        {...scrubbing}
      />
    </NumberFieldPrimitive.Root>
  );
};
