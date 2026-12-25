import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { Menubar as MenubarPrimitive } from "@base-ui/react/menubar";
import tw from "@styled-cva/react";
import type { ReactNode } from "react";

export const Menubar = tw(MenubarPrimitive, "flex items-center").withProps({
  "data-slot": "menubar",
});

export const Menu = MenuPrimitive.Root;

export const MenuTrigger = tw(MenuPrimitive.Trigger, [
  "h-7 cursor-default rounded-md px-2.5 text-xs text-muted-foreground outline-none select-none",
  "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
  "data-popup-open:bg-accent data-popup-open:text-foreground",
]).withProps({ "data-slot": "menu-trigger" });

/** The same popup from a right click, or from a long press. */
export const ContextMenu = ContextMenuPrimitive.Root;
export const ContextMenuTrigger = ContextMenuPrimitive.Trigger;

const Popup = tw(MenuPrimitive.Popup)`
  max-h-(--available-height) min-w-52 origin-(--transform-origin) overflow-y-auto rounded-lg border
  bg-popover p-1 text-popover-foreground shadow-xl outline-none transition-opacity duration-100
  data-ending-style:opacity-0 data-starting-style:opacity-0 data-instant:transition-none
`;

export const MenuContent = ({
  children,
  ...props
}: MenuPrimitive.Positioner.Props & { children: ReactNode }) => (
  <MenuPrimitive.Portal>
    <MenuPrimitive.Positioner className="z-50" sideOffset={4} {...props}>
      <Popup data-slot="menu-content">{children}</Popup>
    </MenuPrimitive.Positioner>
  </MenuPrimitive.Portal>
);

const ITEM = [
  "flex h-7 cursor-default items-center gap-2 rounded-sm px-2 text-xs outline-none select-none",
  "data-highlighted:bg-primary data-highlighted:text-primary-foreground",
  "data-disabled:opacity-40",
];

export const MenuItem = tw(MenuPrimitive.Item, ITEM).withProps({
  "data-slot": "menu-item",
});

const CheckboxItem = tw(MenuPrimitive.CheckboxItem, ITEM);

/** An item that is on or off. */
export const MenuCheckboxItem = ({
  children,
  ...props
}: MenuPrimitive.CheckboxItem.Props) => (
  <CheckboxItem data-slot="menu-checkbox-item" {...props}>
    <span className="grid size-3 place-items-center rounded-[3px] border border-current/50">
      <MenuPrimitive.CheckboxItemIndicator className="size-1.5 rounded-[1px] bg-current" />
    </span>
    {children}
  </CheckboxItem>
);

export const MenuSeparator = tw(
  MenuPrimitive.Separator,
  "mx-1 my-1 h-px bg-border",
).withProps({ "data-slot": "menu-separator" });

/** The keys that do the same as the item. */
export const MenuShortcut = tw
  .span("ml-auto pl-6 text-[11px] tracking-wide opacity-60")
  .withProps({ "data-slot": "menu-shortcut" });
