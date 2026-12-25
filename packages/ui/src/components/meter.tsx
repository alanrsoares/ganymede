import { Meter as MeterPrimitive } from "@base-ui/react/meter";
import tw from "@styled-cva/react";

const Root = tw(MeterPrimitive.Root)`
  grid grid-cols-[1fr_auto] gap-y-1 text-xs [--tint:var(--primary)]
`;
const Track = tw(MeterPrimitive.Track)`
  col-span-2 h-1.5 overflow-hidden rounded-full bg-muted
`;
const Range = tw(MeterPrimitive.Indicator)`
  rounded-full bg-(--tint) transition-[width] duration-200
`;

export interface MeterProps extends Omit<MeterPrimitive.Root.Props, "render"> {
  label: string;
  /** The reading in its own unit; the bar only shows the share. */
  reading: string;
}

/** A measured amount out of 100. `--tint` is the bar colour. */
export const Meter = ({ label, reading, ...props }: MeterProps) => (
  <Root data-slot="meter" getAriaValueText={() => reading} {...props}>
    <MeterPrimitive.Label>{label}</MeterPrimitive.Label>
    <MeterPrimitive.Value className="text-muted-foreground tabular-nums">
      {() => reading}
    </MeterPrimitive.Value>
    <Track>
      <Range />
    </Track>
  </Root>
);
