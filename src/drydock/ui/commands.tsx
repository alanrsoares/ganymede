// The command list as controls: menu entries, icon buttons and the
// dialogs.

import {
  MenuCheckboxItem,
  MenuItem,
  MenuShortcut,
} from "@ganymede/ui/components/menu";
import { Tooltip } from "@ganymede/ui/components/tooltip";
import tw from "@styled-cva/react";
import type { ReactElement, ReactNode } from "react";
import { COMMANDS, commandById } from "~/drydock/commands";
import { setView, view } from "~/drydock/store";
import { isEnabled, shortcutOf } from "~/workbench/commands";
import { Sheets } from "~/workbench/ui";

export const CommandItem = ({ id }: { id: string }): ReactElement => {
  const command = commandById(id);
  const keys = shortcutOf(command);
  const common = {
    disabled: !isEnabled(command),
    children: (
      <>
        {command.label}
        {keys && <MenuShortcut>{keys}</MenuShortcut>}
      </>
    ),
  };
  return command.checked ? (
    <MenuCheckboxItem
      {...common}
      checked={command.checked()}
      onCheckedChange={command.run}
    />
  ) : (
    <MenuItem {...common} onClick={command.run} />
  );
};

export const ToolButton = tw
  .button([
    "grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none",
    "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
    "aria-pressed:bg-primary aria-pressed:text-primary-foreground",
    "disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-4",
  ])
  .withProps({ type: "button" });

/** An icon that runs a command, and tells its name and key on hover. */
export const CommandButton = ({
  id,
  side,
  children,
}: {
  id: string;
  side?: "top" | "right" | "bottom";
  children: ReactNode;
}): ReactElement => {
  const command = commandById(id);
  return (
    <Tooltip
      side={side}
      content={
        <>
          {command.label}
          <span className="text-muted-foreground">{shortcutOf(command)}</span>
        </>
      }
    >
      <ToolButton
        aria-label={command.label}
        aria-pressed={command.checked?.()}
        disabled={!isEnabled(command)}
        onClick={command.run}
      >
        {children}
      </ToolButton>
    </Tooltip>
  );
};

// The first row runs on a bare Enter, so the ones that replace a hull go last.
const FOUND = [
  ...COMMANDS.filter((c) => c.group !== "File"),
  ...COMMANDS.filter((c) => c.group === "File"),
];

const HINTS = [
  ["Click", "select"],
  ["⇧ click", "add to selection"],
] as const;

export const CommandSheets = (): ReactElement => (
  <Sheets
    sheet={view.sheet}
    onSheet={(sheet) => setView({ sheet })}
    commands={COMMANDS}
    found={FOUND}
    hints={HINTS}
  />
);
