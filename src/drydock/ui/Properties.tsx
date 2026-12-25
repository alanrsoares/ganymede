// The properties editor: a rail of icons picks what it is about.

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { Tabs, TabsContent } from "@ganymede/ui/components/tabs";
import { Tooltip } from "@ganymede/ui/components/tooltip";
import tw from "@styled-cva/react";
import type { ReactElement, ReactNode } from "react";
import { hulls, sel, view, whatIsPicked } from "~/drydock/store";
import { CodePanel, EnginesPanel, MotionPanel, ShipPanel } from "./HullPanels";
import { CodeIcon, EngineIcon, HullIcon, MotionIcon, PartIcon } from "./icons";
import { PartPanel } from "./PartPanel";

const RailTab = tw(
  TabsPrimitive.Tab,
)`grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none
  hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring
  data-active:bg-card data-active:text-primary [&_svg]:size-4`;

const TABS: readonly {
  id: string;
  label: string;
  icon: ReactNode;
  panel: () => ReactElement;
}[] = [
  {
    id: "part",
    label: "Part",
    icon: <PartIcon />,
    // A new key starts the fields fresh for each part.
    panel: () => (
      <PartPanel
        key={`${view.cls}:${sel.part}`}
        part={hulls[view.cls].parts[sel.part]}
      />
    ),
  },
  {
    id: "engines",
    label: "Engines",
    icon: <EngineIcon />,
    panel: () => <EnginesPanel key={view.cls} />,
  },
  {
    id: "motion",
    label: "Motion",
    icon: <MotionIcon />,
    panel: () => <MotionPanel key={view.cls} />,
  },
  { id: "ship", label: "Ship", icon: <HullIcon />, panel: () => <ShipPanel /> },
  { id: "code", label: "Code", icon: <CodeIcon />, panel: () => <CodePanel /> },
];

export const Properties = (): ReactElement => (
  <Tabs
    defaultValue="part"
    orientation="vertical"
    className="min-h-0 flex-1 flex-row gap-0"
  >
    <TabsPrimitive.List
      aria-label="Properties"
      className="flex flex-col gap-0.5 pr-0.5"
    >
      {TABS.map(({ id, label, icon }) => (
        <Tooltip key={id} side="left" content={label}>
          <RailTab value={id} aria-label={label}>
            {icon}
          </RailTab>
        </Tooltip>
      ))}
    </TabsPrimitive.List>
    {TABS.map(({ id, label, panel }) => (
      <TabsContent
        key={id}
        value={id}
        className="flex min-w-0 flex-1 flex-col gap-2 overflow-y-auto rounded-lg bg-card px-3 py-2.5"
      >
        <h2 className="flex justify-between text-xs font-semibold">
          {label}
          {id === "part" && (
            <span className="font-normal text-muted-foreground first-letter:uppercase">
              {whatIsPicked()}
            </span>
          )}
        </h2>
        {panel()}
      </TabsContent>
    ))}
  </Tabs>
);
