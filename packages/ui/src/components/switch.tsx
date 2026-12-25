import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import tw from "@styled-cva/react";

const Root = tw(SwitchPrimitive.Root)`
  inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border bg-muted p-0.5
  transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring
  data-checked:border-primary data-checked:bg-primary/30
`;
const Thumb = tw(SwitchPrimitive.Thumb)`
  size-3.5 rounded-full bg-muted-foreground transition-[translate,background-color]
  data-checked:translate-x-4 data-checked:bg-primary
`;

/** Put it in a `<SwitchLabel>` with its text. */
export const Switch = (props: SwitchPrimitive.Root.Props) => (
  <Root data-slot="switch" {...props}>
    <Thumb />
  </Root>
);

export const SwitchLabel = tw
  .label("flex cursor-pointer items-center justify-between gap-3 text-xs")
  .withProps({ "data-slot": "switch-label" });
