// One choice out of a few, in two looks: cards for a choice that needs a word
// of explanation, segments for one that does not.
import { Radio } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import tw from "@styled-cva/react";

export const RadioGroup = tw(RadioGroupPrimitive, "", {
  variants: {
    $layout: {
      cards: "grid gap-2",
      segments: "flex rounded-lg border bg-background p-0.5",
    },
  },
  defaultVariants: { $layout: "cards" },
}).withProps({ "data-slot": "radio-group" });

/** The card itself, for a choice that acts at once. `--tint` is its colour. */
export const ChoiceCard = tw
  .button([
    "flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-(--tint)/35 bg-(--tint)/8",
    "p-2 text-left transition-[background-color,border-color,box-shadow] outline-none select-none",
    "[--tint:var(--primary)] sm:p-2.5",
    "hover:border-(--tint)/60 hover:shadow-[0_0_14px_-4px_var(--tint)]",
    "focus-visible:ring-2 focus-visible:ring-ring",
    "data-checked:border-(--tint)/70 data-checked:bg-(--tint)/22",
    "data-checked:shadow-[0_0_18px_-3px_var(--tint)]",
  ])
  .withProps({ type: "button", "data-slot": "choice-card" });

export const ChoiceCardTitle = tw.span`
  block truncate text-2xs font-bold uppercase sm:text-xs sm:tracking-[0.06em]
  short:text-2xs short:tracking-normal
`;

export const ChoiceCardDescription = tw.span`
  line-clamp-3 text-3xs leading-snug sm:line-clamp-2 text-muted-foreground sm:text-2xs
`;

export const RadioCard = (props: Radio.Root.Props) => (
  <Radio.Root nativeButton render={<ChoiceCard />} {...props} />
);

const Segment = tw
  .button([
    "flex-1 cursor-pointer rounded-md px-1.5 py-1 text-xs whitespace-nowrap text-muted-foreground",
    "transition-colors outline-none select-none hover:text-foreground",
    "focus-visible:ring-2 focus-visible:ring-ring",
    "data-checked:bg-primary data-checked:font-semibold data-checked:text-primary-foreground",
  ])
  .withProps({ type: "button", "data-slot": "radio-segment" });

export const RadioSegment = (props: Radio.Root.Props) => (
  <Radio.Root nativeButton render={<Segment />} {...props} />
);
