import tw from "@styled-cva/react";

/** A key or a pad button, as it is printed on the device. */
export const Kbd = tw
  .kbd([
    "inline-block min-w-5 rounded-sm border border-foreground/40 bg-foreground/10 px-1 text-center",
    "font-mono text-[11px] leading-4 text-foreground",
  ])
  .withProps({ "data-slot": "kbd" });
