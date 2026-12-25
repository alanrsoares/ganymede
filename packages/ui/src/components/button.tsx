import { Button as ButtonPrimitive } from "@base-ui/react/button";
import tw from "@styled-cva/react";

export const Button = tw(
  ButtonPrimitive,
  [
    "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-transparent",
    "font-semibold uppercase tracking-[0.08em] whitespace-nowrap select-none touch-manipulation",
    "transition-[background-color,border-color,color,box-shadow,translate] active:translate-y-px",
    "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover",
    "disabled:pointer-events-none disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      $variant: {
        default:
          "bg-primary text-primary-foreground hover:shadow-[0_0_18px_-3px_var(--primary)]",
        outline:
          "border-border bg-secondary text-secondary-foreground hover:border-input hover:bg-accent",
        ghost:
          "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        destructive:
          "border-destructive/50 bg-destructive/15 text-destructive hover:bg-destructive/25",
      },
      $size: {
        default: "h-9 px-4 text-xs",
        sm: "h-7 px-3 text-[11px]",
        lg: "h-11 px-6 text-sm",
        icon: "size-10 [&_svg]:size-5",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: { $variant: "default", $size: "default" },
  },
).withProps({ "data-slot": "button" });
