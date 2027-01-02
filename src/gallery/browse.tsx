// The ways round the gallery: the list with its filter, the bar that stands in
// for it on a phone, the palette, and the sheet of keys.

import { Button } from "@ganymede/ui/components/button";
import { CommandDialog } from "@ganymede/ui/components/command";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@ganymede/ui/components/dialog";
import { ChevronIcon, SearchIcon } from "@ganymede/ui/components/icons";
import { Kbd } from "@ganymede/ui/components/kbd";
import tw from "@styled-cva/react";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import { keyCaps } from "~/ui/chords";
import { type Acts, type Command, findable, type Place } from "./commands";

/** A chord, one cap for each key. Nothing on a screen that has no keys. */
export const Keys = ({ chord }: { chord: string }) => (
  <span className="inline-flex gap-0.5 normal-case pointer-coarse:hidden">
    {keyCaps(chord).map((cap) => (
      <Kbd key={cap}>{cap}</Kbd>
    ))}
  </span>
);

// --- The list ---------------------------------------------------------------
const Entry = tw.a`
  block w-full scroll-my-9 rounded px-2 py-1 text-left text-sm outline-none
  hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring
  aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground
`;
const GroupName = tw.h2`
  sticky top-0 bg-card px-2 py-1 text-xs text-muted-foreground
`;
const Field = tw.input`
  h-8 w-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground
`;
const FieldBox = tw.label`
  flex items-center gap-2 rounded-md border bg-background px-2 text-muted-foreground
  focus-within:ring-2 focus-within:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0
`;

export interface Filter {
  readonly field: RefObject<HTMLInputElement | null>;
  readonly query: string;
  readonly set: (query: string) => void;
}

interface ListProps {
  active: string;
  shown: readonly Place[];
  filter: Filter;
  acts: Acts;
}

/** What a key does in the filter. False leaves the key to the field. */
const fieldKey = (
  { key, currentTarget: field }: KeyboardEvent<HTMLInputElement>,
  { active, shown, filter, acts }: ListProps,
): boolean => {
  if (key === "ArrowDown") acts.step(1);
  else if (key === "ArrowUp") acts.step(-1);
  else if (key === "Enter") {
    if (!shown.some((p) => p.id === active)) acts.step(1);
    field.blur();
  } else if (key === "Escape") {
    if (filter.query) filter.set("");
    else field.blur();
  } else return false;
  return true;
};

const FilterField = (props: ListProps) => {
  const { filter } = props;
  return (
    <FieldBox>
      <SearchIcon />
      <Field
        ref={filter.field}
        aria-label="Filter the list"
        placeholder="Filter"
        value={filter.query}
        onChange={(e) => filter.set(e.target.value)}
        onKeyDown={(e) => fieldKey(e, props) && e.preventDefault()}
      />
      <Keys chord={filter.query ? "escape" : "/"} />
    </FieldBox>
  );
};

export const List = (props: ListProps) => {
  const { active, shown, filter, acts } = props;
  const list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the mark moves with them
  useEffect(() => {
    list.current
      ?.querySelector("[aria-current=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, shown]);
  return (
    <nav
      aria-label="Assets"
      className="flex w-56 shrink-0 flex-col bg-card phone:hidden"
    >
      <div className="p-3 pb-2">
        <FilterField {...props} />
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-3">
        {[...Map.groupBy(shown, (p) => p.group)].map(([group, places]) => (
          <section key={group} className="mb-3">
            <GroupName>{group}</GroupName>
            {places.map(({ id, name }) => (
              <Entry key={id} href={`#${id}`} aria-current={id === active}>
                {name}
              </Entry>
            ))}
          </section>
        ))}
        <p role="status" className="px-2 text-xs text-muted-foreground">
          {shown.length === 0 && "Nothing by that name"}
          {filter.query && shown.length > 0 && `${shown.length} found`}
        </p>
      </div>
      <div className="flex gap-2 border-t p-3">
        <Button
          $variant="outline"
          $size="sm"
          className="flex-1"
          onClick={acts.find}
        >
          Find <Keys chord="mod+k" />
        </Button>
        <Button $variant="outline" $size="sm" onClick={acts.help}>
          Keys <Keys chord="?" />
        </Button>
      </div>
    </nav>
  );
};

/** On a phone: where you are, one step either way, and the palette. */
export const Bar = ({
  place,
  acts,
}: {
  place: Place | undefined;
  acts: Acts;
}) => (
  <nav
    aria-label="Assets"
    className="hidden shrink-0 items-center gap-1 bg-card p-1 phone:flex"
  >
    <Button
      $variant="ghost"
      $size="icon"
      aria-label="Previous"
      onClick={() => acts.step(-1)}
    >
      <ChevronIcon className="rotate-90" />
    </Button>
    <button
      type="button"
      onClick={acts.find}
      className="flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
    >
      <SearchIcon />
      <span className="truncate">{place?.name}</span>
      <span className="truncate text-xs text-muted-foreground">
        {place?.group}
      </span>
    </button>
    <Button
      $variant="ghost"
      $size="icon"
      aria-label="Next"
      onClick={() => acts.step(1)}
    >
      <ChevronIcon className="-rotate-90" />
    </Button>
  </nav>
);

// --- The dialogs ------------------------------------------------------------
interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: readonly Command[];
}

export const Palette = ({
  commands,
  go,
  ...dialog
}: SheetProps & { go: Acts["go"] }) => (
  <CommandDialog
    {...dialog}
    label="Find anything"
    placeholder="A name, a group or an action"
    items={findable(commands, go)}
    itemText={(c) => `${c.group} ${c.label} ${c.id}`}
    onRun={(command) => {
      dialog.onOpenChange(false);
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

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <li className="flex items-center justify-between gap-4 py-1 text-xs">
    {label}
    <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
      {children}
    </span>
  </li>
);

const POINTER = {
  Turn: "Drag",
  Move: "Shift and drag",
  Zoom: "Wheel",
  "Reset the view": "Double-click",
} as const;

export const KeySheet = ({ commands, ...dialog }: SheetProps) => (
  <Dialog {...dialog}>
    <DialogContent $size="wide">
      <DialogHeader>
        <DialogTitle>Keys</DialogTitle>
      </DialogHeader>
      <DialogBody $columns>
        {[...Map.groupBy(commands, (c) => c.group)].map(([group, all]) => (
          <section key={group}>
            <h3 className="mb-1 text-xs text-muted-foreground">{group}</h3>
            <ul>
              {all.map(({ id, label, keys = [] }) => (
                <Row key={id} label={label}>
                  {keys.map((chord) => (
                    <Keys key={chord} chord={chord} />
                  ))}
                </Row>
              ))}
            </ul>
          </section>
        ))}
        <section>
          <h3 className="mb-1 text-xs text-muted-foreground">Pointer</h3>
          <ul>
            {Object.entries(POINTER).map(([label, how]) => (
              <Row key={label} label={label}>
                {how}
              </Row>
            ))}
          </ul>
        </section>
      </DialogBody>
    </DialogContent>
  </Dialog>
);
