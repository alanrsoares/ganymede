import { Autocomplete } from "@base-ui/react/autocomplete";
import tw from "@styled-cva/react";
import type { ReactNode } from "react";
import { hasWords } from "../lib/utils";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

const Input = tw(Autocomplete.Input)`
  h-11 w-full bg-transparent px-4 text-sm outline-none placeholder:text-muted-foreground
`;
const List = tw(Autocomplete.List)`
  max-h-80 scroll-py-1 overflow-y-auto border-t p-1 outline-none empty:hidden
`;
const Item = tw(Autocomplete.Item)`
  flex h-8 cursor-default items-center gap-3 rounded-md px-3 text-xs outline-none select-none
  pointer-coarse:h-11 data-highlighted:bg-primary data-highlighted:text-primary-foreground
`;

export interface CommandDialogProps<T> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Names the dialog and its field. */
  label: string;
  placeholder: string;
  items: readonly T[];
  /** The text that a search is matched against. */
  itemText: (item: T) => string;
  children: (item: T) => ReactNode;
  onRun: (item: T) => void;
}

/** Type a few letters, press Enter, and it is done. */
export const CommandDialog = <T extends { id: string }>({
  open,
  onOpenChange,
  label,
  placeholder,
  items,
  itemText,
  children,
  onRun,
}: CommandDialogProps<T>) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      data-slot="command-dialog"
      showCloseButton={false}
      className="top-[18%] max-w-130 translate-y-0 p-0 sm:p-0"
    >
      <DialogTitle className="sr-only">{label}</DialogTitle>
      <Autocomplete.Root
        inline
        open
        autoHighlight="always"
        items={items}
        itemToStringValue={itemText}
        filter={(item: T, query) => hasWords(itemText(item), query)}
      >
        <Input aria-label={label} placeholder={placeholder} />
        <Autocomplete.Empty className="px-4 text-xs text-muted-foreground not-empty:border-t not-empty:py-4">
          Nothing by that name
        </Autocomplete.Empty>
        <List>
          {(item: T) => (
            <Item key={item.id} value={item} onClick={() => onRun(item)}>
              {children(item)}
            </Item>
          )}
        </List>
      </Autocomplete.Root>
    </DialogContent>
  </Dialog>
);
