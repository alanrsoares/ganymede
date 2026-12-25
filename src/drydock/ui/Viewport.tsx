// The viewport cell. The canvas and the gizmo live outside React in one plain
// element that this cell takes in; React draws only the controls over it.

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import {
  ContextMenu,
  ContextMenuTrigger,
  Menu,
  MenuContent,
} from "@ganymede/ui/components/menu";
import { Tooltip } from "@ganymede/ui/components/tooltip";
import type { ReactElement, ReactNode } from "react";
import { setTool } from "~/drydock/commands";
import { readout } from "~/drydock/modal";
import { sel, type Tool, view, whatIsPicked } from "~/drydock/store";
import { CommandButton, ToolButton } from "./commands";
import {
  MotionIcon,
  MoveIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RotateIcon,
  ScaleIcon,
  SelectIcon,
} from "./icons";
import { MenuEntries } from "./TopBar";

const TOOLS: readonly { tool: Tool; label: string; icon: ReactNode }[] = [
  { tool: "select", label: "Select", icon: <SelectIcon /> },
  { tool: "move", label: "Move handles", icon: <MoveIcon /> },
  { tool: "rotate", label: "Rotate handles", icon: <RotateIcon /> },
  { tool: "scale", label: "Scale handles", icon: <ScaleIcon /> },
];

const Shelf = ({
  children,
  ...props
}: {
  children: ReactNode;
  "aria-label": string;
  className: string;
}): ReactElement => (
  <div
    role="toolbar"
    {...props}
    className={`absolute flex gap-0.5 rounded-lg border bg-card/90 p-1 shadow-lg ${props.className}`}
  >
    {children}
  </div>
);

const ToolShelf = (): ReactElement => (
  <Shelf aria-label="Tools" className="top-3 left-3 flex-col">
    {TOOLS.map(({ tool, label, icon }) => (
      <Tooltip key={tool} side="right" content={label}>
        <ToolButton
          aria-label={label}
          aria-pressed={view.tool === tool}
          onClick={() => setTool(tool)}
        >
          {icon}
        </ToolButton>
      </Tooltip>
    ))}
    <Menu>
      <Tooltip side="right" content="Add a part">
        <MenuPrimitive.Trigger render={<ToolButton aria-label="Add a part" />}>
          <PlusIcon />
        </MenuPrimitive.Trigger>
      </Tooltip>
      <MenuContent side="right" align="start">
        <MenuEntries menu="Add" />
      </MenuContent>
    </Menu>
  </Shelf>
);

const FlightBar = (): ReactElement => (
  <Shelf aria-label="Flight" className="bottom-3 left-1/2 -translate-x-1/2">
    <CommandButton id="play">
      {view.paused ? <PlayIcon /> : <PauseIcon />}
    </CommandButton>
    <CommandButton id="spin">
      <RotateIcon />
    </CommandButton>
    <CommandButton id="bank">
      <MotionIcon />
    </CommandButton>
  </Shelf>
);

export const Viewport = ({ stage }: { stage: HTMLElement }): ReactElement => {
  const live = readout();
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <main
            aria-label="Viewport"
            className="relative min-w-0 flex-1 overflow-hidden rounded-lg"
          />
        }
      >
        <div
          className="absolute inset-0"
          ref={(cell) => {
            cell?.append(stage);
          }}
        />
        {view.design ? <ToolShelf /> : <FlightBar />}
        <p
          className={`pointer-events-none absolute top-3 left-16 rounded-md px-2 py-1 text-xs tabular-nums ${
            live
              ? "bg-primary font-semibold whitespace-pre text-primary-foreground"
              : "text-foreground/75"
          }`}
        >
          {live ?? (view.design ? `${view.cls}, ${whatIsPicked()}` : view.cls)}
        </p>
      </ContextMenuTrigger>
      <MenuContent>
        <MenuEntries menu={sel.part < 0 ? "Add" : "Part"} />
      </MenuContent>
    </ContextMenu>
  );
};
