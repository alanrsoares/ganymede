import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import tw from "@styled-cva/react";
import type { ReactElement, ReactNode } from "react";

/** Put one round the app: a second tooltip then opens at once. */
export const TooltipProvider = TooltipPrimitive.Provider;

const Popup = tw(TooltipPrimitive.Popup)`
  flex items-center gap-2 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-lg
  transition-opacity duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0
  data-instant:transition-none
`;

/** Extra words for a control that already has a name of its own. */
export const Tooltip = ({
  content,
  side = "top",
  children,
}: {
  content: ReactNode;
  side?: TooltipPrimitive.Positioner.Props["side"];
  children: ReactElement;
}) => (
  <TooltipPrimitive.Root>
    <TooltipPrimitive.Trigger render={children} />
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner className="z-50" side={side} sideOffset={6}>
        <Popup data-slot="tooltip">{content}</Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
);
