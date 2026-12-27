import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import tw from "@styled-cva/react";

export const Tabs = tw(TabsPrimitive.Root, "flex flex-col gap-4").withProps({
  "data-slot": "tabs",
});

export const TabsList = tw(
  TabsPrimitive.List,
  "grid auto-cols-auto grid-flow-col border-b sm:auto-cols-fr",
).withProps({ "data-slot": "tabs-list" });

export const TabsTrigger = tw(TabsPrimitive.Tab, [
  "-mb-px flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 border-b-2 border-transparent",
  // The largest text must not push four names into one another on a phone.
  "px-1 py-2 text-[length:min(var(--text-2xs),3.8vw)] text-muted-foreground transition-colors outline-none select-none",
  "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
  "data-active:border-(--tint) data-active:font-semibold data-active:text-foreground",
  "[--tint:var(--primary)] sm:flex-row sm:gap-2 sm:text-sm",
]).withProps({ "data-slot": "tabs-trigger" });

export const TabsContent = tw(TabsPrimitive.Panel, "outline-none").withProps({
  "data-slot": "tabs-content",
});
