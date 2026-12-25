import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import tw from "@styled-cva/react";

const Root = tw(
  ToggleGroupPrimitive,
)`flex rounded-md border bg-background p-0.5 data-[orientation=vertical]:flex-col`;

/** One of a few choices, all in sight. A click on the chosen one keeps it. */
export const ToggleGroup = <T extends string>({
  value,
  onValueChange,
  ...props
}: Omit<ToggleGroupPrimitive.Props<T>, "value" | "onValueChange"> & {
  value: T;
  onValueChange: (value: T) => void;
}) => (
  <Root
    data-slot="toggle-group"
    value={[value]}
    onValueChange={([next]) => {
      if (next !== undefined) onValueChange(next as T);
    }}
    {...props}
  />
);

export const ToggleGroupItem = tw(Toggle, [
  "inline-flex h-6 min-w-6 flex-auto cursor-pointer items-center justify-center gap-1.5 rounded-sm px-2",
  "text-xs whitespace-nowrap text-muted-foreground outline-none select-none hover:text-foreground",
  "focus-visible:ring-2 focus-visible:ring-ring data-pressed:bg-accent data-pressed:text-foreground",
  "[&_svg]:size-4 [&_svg]:shrink-0",
]).withProps({ "data-slot": "toggle-group-item" });
