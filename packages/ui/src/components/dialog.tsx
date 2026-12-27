import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import tw, { type VariantsOf } from "@styled-cva/react";
import type { ComponentProps } from "react";
import { Button } from "./button";
import { XIcon } from "./icons";

export const Dialog = DialogPrimitive.Root;
export const DialogClose = DialogPrimitive.Close;

const Backdrop = tw(DialogPrimitive.Backdrop, [
  "fixed inset-0 z-50 bg-background/75 backdrop-blur-[2px] transition-opacity duration-150",
  "data-ending-style:opacity-0 data-starting-style:opacity-0",
]).withProps({ "data-slot": "dialog-backdrop" });

// On a short screen a menu grows sideways before it scrolls.
const Popup = tw(
  DialogPrimitive.Popup,
  [
    "fixed top-1/2 left-1/2 z-50 flex max-h-[94dvh] w-[92vw] -translate-1/2 flex-col rounded-xl border",
    "bg-popover p-4 text-sm text-popover-foreground shadow-2xl outline-none sm:p-5 short:p-3",
    "transition-[opacity,scale] duration-150 motion-reduce:transition-none",
    "data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0",
  ],
  {
    variants: {
      $size: {
        default: "max-w-110 short:max-w-190",
        wide: "max-w-190 short:max-w-215",
      },
    },
    defaultVariants: { $size: "default" },
  },
);

export interface DialogContentProps
  extends DialogPrimitive.Popup.Props,
    VariantsOf<typeof Popup> {
  showCloseButton?: boolean;
}

export const DialogContent = ({
  children,
  showCloseButton = true,
  ...props
}: DialogContentProps) => (
  <DialogPrimitive.Portal>
    {/* A press beside the panel must not take the focus out of it. */}
    <Backdrop onMouseDown={(e) => e.preventDefault()} />
    <Popup data-slot="dialog-content" {...props}>
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close
          aria-label="Close"
          render={
            <Button
              $variant="ghost"
              $size="icon-sm"
              className="absolute top-3 right-3 short:top-2 short:right-2"
            />
          }
        >
          <XIcon />
        </DialogPrimitive.Close>
      )}
    </Popup>
  </DialogPrimitive.Portal>
);

export const DialogHeader = tw
  .header("flex shrink-0 flex-col gap-1 pr-10 pb-3 short:pb-2")
  .withProps({ "data-slot": "dialog-header" });

export const DialogTitle = tw(
  DialogPrimitive.Title,
  "text-base leading-6 font-semibold tracking-[0.12em] uppercase",
).withProps({ "data-slot": "dialog-title" });

export const DialogDescription = tw(
  DialogPrimitive.Description,
  "text-xs leading-5 text-muted-foreground",
).withProps({ "data-slot": "dialog-description" });

// The margin and the padding cancel out: they leave room for the glow and the
// focus ring of a control at the edge, which the scroll box would cut off.
/** The scrolling part, when its content sets its own layout. */
export const DialogScroll = tw.div`
  -mx-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-1
`;

const Flow = tw.div(
  [
    "gap-5 *:break-inside-avoid *:pb-4 short:*:gap-1.5 short:*:pb-1.5",
    "short:min-[560px]:columns-2",
  ],
  { variants: { $columns: "sm:columns-2" } },
);

/** The scrolling part. Its sections flow in columns where there is room: on
 * any wide screen with `$columns`, else only on a short one. */
export const DialogBody = ({
  $columns = false,
  children,
  ...props
}: ComponentProps<"div"> & { $columns?: boolean }) => (
  <DialogScroll {...props}>
    {/* Columns need their own auto-height box: inside a bounded one they
        overflow sideways instead of balancing. */}
    <Flow $columns={$columns}>{children}</Flow>
  </DialogScroll>
);

export const DialogFooter = tw
  .footer("empty:hidden flex shrink-0 flex-col gap-2 pt-3 short:pt-2")
  .withProps({ "data-slot": "dialog-footer" });
