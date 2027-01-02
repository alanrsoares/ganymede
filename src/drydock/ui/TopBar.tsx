// The top bar: menus, the four hulls, the rank, and the two ways to look at a
// hull.

import { Button } from "@ganymede/ui/components/button";
import { SearchIcon } from "@ganymede/ui/components/icons";
import {
  Menu,
  Menubar,
  MenuContent,
  MenuSeparator,
  MenuTrigger,
} from "@ganymede/ui/components/menu";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@ganymede/ui/components/toggle-group";
import { Fragment, type ReactElement } from "react";
import { commandById, shortcutOf } from "~/drydock/commands";
import {
  isDirty,
  saveHulls,
  setCls,
  setDesign,
  setLevel,
  view,
} from "~/drydock/store";
import { SHIP_CLASSES, type ShipClass } from "~/hull/catalog";
import { hullSilhouettePath } from "~/hull/silhouette";
import { CommandItem } from "./commands";

/** Command ids by menu. A null draws a line. */
const MENUS: Record<string, readonly (string | null)[]> = {
  File: [
    "save",
    "revert",
    "reset",
    null,
    "copy-recipe",
    "copy-hull",
    "paste-hull",
  ],
  Edit: ["undo", "redo", null, "select-all", "select-none", null, "palette"],
  Add: ["add-slab", "add-hex", "add-orb", "add-tube", "add-wing", "add-drape"],
  Part: [
    "move",
    "rotate",
    "scale",
    null,
    "duplicate",
    "mirror",
    null,
    "hide",
    "isolate",
    "show-all",
    null,
    "delete",
  ],
  View: [
    "frame",
    "home",
    null,
    "view+y",
    "view-y",
    "view+x",
    "view-x",
    "view+z",
    "view-z",
    null,
    "grid",
    "mono",
    "sidebar",
    null,
    "flight",
    "play",
    "spin",
    "bank",
  ],
};

export const MenuEntries = ({ menu }: { menu: string }): ReactElement[] =>
  MENUS[menu].map((id, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list with lines in it
    <Fragment key={i}>
      {id === null ? <MenuSeparator /> : <CommandItem id={id} />}
    </Fragment>
  ));

const Silhouette = ({ cls }: { cls: ShipClass }): ReactElement => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={hullSilhouettePath(cls)} />
  </svg>
);

const HullPicker = (): ReactElement => (
  <ToggleGroup aria-label="Hull" value={view.cls} onValueChange={setCls}>
    {SHIP_CLASSES.map((cls) => (
      <ToggleGroupItem key={cls} value={cls} className="capitalize">
        <Silhouette cls={cls} />
        <span className="max-lg:sr-only">{cls}</span>
        {isDirty(cls) && (
          <>
            <span className="size-1.5 rounded-full bg-primary" />
            <span className="sr-only">not saved</span>
          </>
        )}
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
);

const RankPicker = (): ReactElement => (
  <div className="flex items-center gap-2 text-xs text-muted-foreground">
    <span className="max-lg:hidden">Rank</span>
    <ToggleGroup
      aria-label="Rank"
      value={String(view.level)}
      onValueChange={(level) => setLevel(Number(level))}
    >
      {["1", "2", "3", "4", "5"].map((level) => (
        <ToggleGroupItem key={level} value={level} className="px-1.5">
          {level}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  </div>
);

const ModePicker = (): ReactElement => (
  <ToggleGroup
    aria-label="Mode"
    value={view.design ? "edit" : "flight"}
    onValueChange={(mode) => setDesign(mode === "edit")}
  >
    <ToggleGroupItem value="edit">Edit</ToggleGroupItem>
    <ToggleGroupItem value="flight">Flight</ToggleGroupItem>
  </ToggleGroup>
);

export const TopBar = (): ReactElement => {
  const find = commandById("palette");
  return (
    <header className="flex h-10 min-w-0 items-center gap-3 px-2">
      <h1 className="pl-1 text-xs font-semibold">Drydock</h1>
      <Menubar>
        {Object.keys(MENUS).map((menu) => (
          <Menu key={menu}>
            <MenuTrigger>{menu}</MenuTrigger>
            <MenuContent align="start">
              <MenuEntries menu={menu} />
            </MenuContent>
          </Menu>
        ))}
      </Menubar>
      <div className="mx-auto shrink-0">
        <HullPicker />
      </div>
      <RankPicker />
      <ModePicker />
      <button
        type="button"
        onClick={find.run}
        className="flex h-7 cursor-pointer items-center gap-2 rounded-md border bg-background px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
      >
        <SearchIcon />
        <span className="max-lg:sr-only">Find</span>
        <span className="opacity-70 max-lg:hidden">{shortcutOf(find)}</span>
      </button>
      <Button
        $size="sm"
        $variant={isDirty() ? "default" : "outline"}
        disabled={!isDirty()}
        onClick={saveHulls}
      >
        {isDirty() ? "Save" : "Saved"}
      </Button>
    </header>
  );
};
