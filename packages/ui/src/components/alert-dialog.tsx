import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import type { ComponentProps } from "react";
import { DialogContent } from "./dialog";

export const AlertDialog = AlertDialogPrimitive.Root;
export const AlertDialogClose = AlertDialogPrimitive.Close;

/** Base UI builds both dialogs from the same parts, so they share one look. An
 * alert has no ✕: the player must answer it. */
export const AlertDialogContent = (
  props: Omit<ComponentProps<typeof DialogContent>, "showCloseButton">,
) => <DialogContent showCloseButton={false} {...props} />;
