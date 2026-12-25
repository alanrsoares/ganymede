import tw from "@styled-cva/react";

export const Card = tw
  .div("rounded-lg border bg-card p-3 text-card-foreground")
  .withProps({ "data-slot": "card" });
