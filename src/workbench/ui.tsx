// The panels that the drydock and the gallery share: the palette, the sheet of
// keys, a button that shows its key, and the screen for a browser without a GPU.

import { Button } from "@ganymede/ui/components/button";
import { CommandDialog } from "@ganymede/ui/components/command";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@ganymede/ui/components/dialog";
import { Kbd } from "@ganymede/ui/components/kbd";
import type { ReactElement, ReactNode } from "react";
import { keyCaps } from "./chords";
import { type Command, isEnabled, type Sheet } from "./commands";
import { POINTER } from "./pointer";

/** A chord, one cap for each key. Nothing on a screen that has no keys. */
export const Keys = ({ chord }: { chord: string }): ReactElement => (
  <span className="inline-flex gap-0.5 normal-case pointer-coarse:hidden">
    {keyCaps(chord).map((cap) => (
      <Kbd key={cap}>{cap}</Kbd>
    ))}
  </span>
);

/** A button that runs a command and shows its key. */
export const KeyButton = ({
  command,
  className,
  children,
}: {
  command: Command;
  className?: string;
  children: ReactNode;
}): ReactElement => (
  <Button
    $variant="outline"
    $size="sm"
    className={className}
    disabled={!isEnabled(command)}
    onClick={command.run}
  >
    {children}
    {command.keys && <Keys chord={command.keys[0]} />}
  </Button>
);

type Hints = readonly (readonly [how: string, does: string])[];

interface SheetsProps {
  sheet: Sheet;
  onSheet: (sheet: Sheet) => void;
  commands: readonly Command[];
}

const Palette = ({
  sheet,
  onSheet,
  found,
}: Omit<SheetsProps, "commands"> & {
  found: readonly Command[];
}): ReactElement => (
  <CommandDialog
    open={sheet === "palette"}
    onOpenChange={(open) => onSheet(open ? "palette" : null)}
    label="Find anything"
    placeholder="A name, a group or an action"
    items={found.filter((c) => c.id !== "palette" && isEnabled(c))}
    itemText={(c) => `${c.group} ${c.label} ${c.id}`}
    onRun={(command) => {
      onSheet(null);
      command.run();
    }}
  >
    {(command) => (
      <>
        <span className="w-28 shrink-0 truncate opacity-60">
          {command.group}
        </span>
        <span className="truncate">{command.label}</span>
        <span className="ml-auto">
          {command.keys && <Keys chord={command.keys[0]} />}
        </span>
      </>
    )}
  </CommandDialog>
);

const Rows = ({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}): ReactElement => (
  <section>
    <h3 className="mb-1 text-xs text-muted-foreground">{name}</h3>
    <ul>{children}</ul>
  </section>
);

const Row = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement => (
  <li className="flex items-center justify-between gap-4 py-1 text-xs">
    <span className="inline-block first-letter:uppercase">{label}</span>
    <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
      {children}
    </span>
  </li>
);

const KeySheet = ({
  sheet,
  onSheet,
  commands,
  hints,
}: SheetsProps & { hints: Hints }): ReactElement => (
  <Dialog
    open={sheet === "keys"}
    onOpenChange={(open) => onSheet(open ? "keys" : null)}
  >
    <DialogContent $size="wide">
      <DialogHeader>
        <DialogTitle>Keys</DialogTitle>
      </DialogHeader>
      <DialogBody $columns>
        {[
          ...Map.groupBy(
            commands.filter((c) => c.keys),
            (c) => c.group,
          ),
        ].map(([group, all]) => (
          <Rows key={group} name={group}>
            {all.map(({ id, label, keys = [] }) => (
              <Row key={id} label={label}>
                {keys.map((chord) => (
                  <Keys key={chord} chord={chord} />
                ))}
              </Row>
            ))}
          </Rows>
        ))}
        <Rows name="Pointer">
          {[...POINTER, ...hints].map(([how, does]) => (
            <Row key={how} label={does}>
              {how}
            </Row>
          ))}
        </Rows>
      </DialogBody>
    </DialogContent>
  </Dialog>
);

/** The two dialogs of a tool. `found` is what the palette finds, in its order:
 * the first row runs on a bare Enter. */
export const Sheets = ({
  found,
  hints = [],
  ...props
}: SheetsProps & {
  found: readonly Command[];
  /** What the pointer does here beside turn, pan and zoom. */
  hints?: Hints;
}): ReactElement => (
  <>
    <Palette {...props} found={found} />
    <KeySheet {...props} hints={hints} />
  </>
);

export const NoGpu = ({
  tool,
  reason,
}: {
  tool: string;
  reason: string;
}): ReactElement => (
  <div
    role="alert"
    className="grid h-full place-content-center gap-2 bg-background p-8 text-center text-sm"
  >
    <h1 className="text-base font-semibold">The {tool} needs WebGPU</h1>
    <p className="text-muted-foreground">
      Open it in a current Chrome, Edge or Safari. The browser said: {reason}
    </p>
  </div>
);
