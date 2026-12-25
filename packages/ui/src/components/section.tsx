import tw from "@styled-cva/react";

export const Section = tw.section("flex flex-col gap-3").withProps({
  "data-slot": "section",
});

/** A heading centred on a hairline rule. */
export const SectionTitle = tw
  .h3([
    "flex items-center gap-3 text-xs tracking-[0.06em] text-muted-foreground lowercase",
    "before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border",
  ])
  .withProps({ "data-slot": "section-title" });
