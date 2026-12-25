import tw from "@styled-cva/react";

/** A small label. Set `--tint` to give it an identity colour. */
export const Badge = tw
  .span([
    "inline-flex items-center rounded-md border border-(--tint)/45 bg-(--tint)/12 px-1.5 py-0.5",
    "text-[11px] leading-4 text-(--tint) [--tint:var(--muted-foreground)]",
  ])
  .withProps({ "data-slot": "badge" });
