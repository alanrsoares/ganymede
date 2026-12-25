import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import tw from "@styled-cva/react";

const Root = tw(SliderPrimitive.Root)`
  grid w-full grid-cols-[1fr_auto] items-baseline gap-x-3 text-xs
`;
const Label = tw(SliderPrimitive.Label)`text-foreground`;
const Value = tw(SliderPrimitive.Value)`text-muted-foreground tabular-nums`;
const Control = tw(SliderPrimitive.Control)`
  col-span-2 flex cursor-pointer touch-none items-center py-2.5 select-none
`;
const Track = tw(SliderPrimitive.Track)`h-1 w-full rounded-full bg-muted`;
const Range = tw(SliderPrimitive.Indicator)`rounded-full bg-primary`;
const Thumb = tw(SliderPrimitive.Thumb)`
  size-4 rounded-full bg-primary ring-offset-2 ring-offset-popover transition-shadow
  hover:shadow-[0_0_12px_var(--primary)]
  has-focus-visible:ring-2 has-focus-visible:ring-ring
`;

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  /** How the value reads, on screen and to a screen reader. */
  format?: (value: number) => string;
  /** Leave the number out when an exact field sits beside the slider. */
  showValue?: boolean;
  className?: string;
}

/** One value on a track, with its label and its reading above. */
export const Slider = ({
  label,
  format = String,
  showValue = true,
  onValueChange,
  step,
  ...props
}: SliderProps) => (
  <Root
    data-slot="slider"
    thumbAlignment="edge"
    step={step}
    // Page Up and Page Down. The default of 10 overshoots a 0 to 1 range.
    largeStep={step * 10}
    onValueChange={(value) => onValueChange(value as number)}
    {...props}
  >
    <Label>{label}</Label>
    {showValue && <Value>{(_, [value]) => format(value)}</Value>}
    <Control>
      <Track>
        <Range />
        <Thumb getAriaValueText={(_, value) => format(value)} />
      </Track>
    </Control>
  </Root>
);
