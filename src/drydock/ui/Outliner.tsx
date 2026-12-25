// Every part of the hull in one list, with its color, its copies and its eye.

import {
  type KeyboardEvent,
  type ReactElement,
  useEffect,
  useRef,
} from "react";
import { primLabel } from "~/drydock/ops";
import {
  frameSelected,
  hidden,
  hulls,
  sel,
  selection,
  selectPart,
  toggleHidden,
  view,
} from "~/drydock/store";
import { activeAtLevel, type PartDef } from "~/hull/catalog";
import { EyeIcon, EyeOffIcon } from "./icons";
import { swatch } from "./swatch";

const rankSpan = ({ minLevel = 1, maxLevel = 5 }: PartDef): string => {
  if (maxLevel < 5) return `rank ${minLevel}–${maxLevel}`;
  return minLevel > 1 ? `rank ${minLevel}+` : "";
};

const notes = (part: PartDef): string =>
  [
    part.mirror && "pair",
    (part.seg ?? 1) > 1 && `${part.seg} plates`,
    rankSpan(part),
  ]
    .filter(Boolean)
    .join(", ");

const PartRow = ({ part, i }: { part: PartDef; i: number }): ReactElement => {
  const ref = useRef<HTMLButtonElement>(null);
  const active = sel.part === i;
  const seen = !hidden.has(i);
  const fitted = activeAtLevel(part, view.level);
  const name = `${primLabel(part.prim.kind)} ${i + 1}`;
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <li
      data-active={active || undefined}
      data-picked={selection().includes(i) || undefined}
      className="group flex h-6.5 items-center rounded-sm pr-1 text-xs hover:bg-accent data-picked:bg-primary/15 data-active:bg-primary/30"
    >
      <button
        ref={ref}
        type="button"
        data-part={i}
        aria-pressed={selection().includes(i)}
        title={fitted ? undefined : `Not fitted at rank ${view.level}`}
        className={`flex h-full min-w-0 flex-1 cursor-default items-center gap-2 rounded-sm px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
          fitted && seen ? "" : "opacity-45"
        }`}
        onClick={(e) => selectPart(i, e.shiftKey || e.metaKey || e.ctrlKey)}
        onDoubleClick={frameSelected}
      >
        <span
          className="size-2.5 shrink-0 rounded-full ring-1 ring-white/20"
          style={{ background: swatch(part.color) }}
        />
        <span className="capitalize">{name}</span>
        <span className="ml-auto truncate pr-1 text-[11px] text-muted-foreground">
          {notes(part)}
        </span>
      </button>
      <button
        type="button"
        aria-label={seen ? `Hide ${name}` : `Show ${name}`}
        className="grid size-5 cursor-pointer place-items-center rounded-sm text-muted-foreground opacity-50 outline-none group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
        onClick={() => toggleHidden(i)}
      >
        {seen ? <EyeIcon /> : <EyeOffIcon />}
      </button>
    </li>
  );
};

const STEP: Record<string, number> = { ArrowUp: -1, ArrowDown: 1 };

export const Outliner = (): ReactElement => {
  const { parts } = hulls[view.cls];
  const walk = (e: KeyboardEvent<HTMLUListElement>): void => {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    const next = Math.min(parts.length - 1, Math.max(0, sel.part + step));
    selectPart(next, e.shiftKey);
    e.currentTarget
      .querySelector<HTMLElement>(`[data-part="${next}"]`)
      ?.focus();
  };
  return (
    <section
      aria-label="Parts"
      className="flex max-h-[38%] min-h-32 shrink-0 flex-col rounded-lg bg-card"
    >
      <h2 className="flex justify-between px-3 pt-2.5 pb-1.5 text-xs font-semibold">
        Parts
        <span className="font-normal text-muted-foreground">
          {parts.length}
        </span>
      </h2>
      <ul onKeyDown={walk} className="min-h-0 flex-1 overflow-y-auto px-1 pb-1">
        {parts.map((part, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
          <PartRow key={i} part={part} i={i} />
        ))}
      </ul>
    </section>
  );
};
