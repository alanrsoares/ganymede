// What the menus share: the open-state store that bridges the imperative game
// loop to React, the panel shell, and the option grid. The look comes from
// @ganymede/ui; this module only adds what the game needs on top.

import { Button } from "@ganymede/ui/components/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ganymede/ui/components/dialog";
import {
  ChoiceCardDescription,
  ChoiceCardTitle,
  RadioCard,
  RadioGroup,
} from "@ganymede/ui/components/radio-group";
import { Section, SectionTitle } from "@ganymede/ui/components/section";
import { tint } from "@ganymede/ui/lib/utils";
import type { HTMLAttributes, KeyboardEvent, ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { PadHints } from "./padPrompts";

// A dialog's open-state lives in a framework-agnostic store: the game loop
// reads it synchronously (`isOpen()` gates sim freeze) and drives it
// imperatively (`show`/`hide`), while React subscribes via
// `useSyncExternalStore`. Mirrors the drydock store bridge.
export interface DialogStore {
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
  subscribe: (cb: () => void) => () => void;
}

export const createDialogStore = (initial: boolean): DialogStore => {
  let open = initial;
  const subs = new Set<() => void>();
  const emit = () => {
    for (const cb of subs) cb();
  };
  return {
    open: () => {
      if (!open) {
        open = true;
        emit();
      }
    },
    close: () => {
      if (open) {
        open = false;
        emit();
      }
    },
    isOpen: () => open,
    subscribe: (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
  };
};

/** Subscribe a React tree to a dialog's open state. */
export const useDialogOpen = (store: DialogStore): boolean =>
  useSyncExternalStore(store.subscribe, store.isOpen);

/** Append a container to <body> and render the tree into its own root. */
export const mountReactDialog = (node: ReactNode): void => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  createRoot(container).render(node);
};

/** A labeled block of a menu. It stays whole when the menu flows in columns. */
export const MenuSection = ({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) => (
  <Section className={className}>
    <SectionTitle>{title}</SectionTitle>
    {children}
  </Section>
);

export const ChoiceText = ({
  title,
  said,
  blurb,
  className,
}: {
  title: string;
  /** Stands over the blurb, also on a short screen: it is there to be read. */
  said?: ReactNode;
  blurb: string;
  /** For the blurb. */
  className?: string;
}) => (
  <span className="min-w-0 flex-1">
    <ChoiceCardTitle>{title}</ChoiceCardTitle>
    {said && (
      <span className="block text-xs leading-snug sm:text-sm phone:text-xs">
        {said}
      </span>
    )}
    <ChoiceCardDescription className={className}>{blurb}</ChoiceCardDescription>
  </span>
);

export interface Choice<T extends string> {
  value: T;
  title: string;
  said?: ReactNode;
  blurb: string;
  /** Per-option accent (e.g. a class tint); defaults to the theme accent. */
  tint?: string;
  /** Optional leading glyph (e.g. a hull silhouette). */
  icon?: ReactNode;
}

/** Pick one of a few cards. */
export const ChoiceGroup = <T extends string>({
  label,
  value,
  choices,
  onSelect,
  className = "grid-cols-2",
}: {
  label: string;
  /** Null when no card matches. */
  value: T | null;
  choices: readonly Choice<T>[];
  onSelect: (value: T) => void;
  className?: string;
}) => (
  <RadioGroup
    aria-label={label}
    value={value}
    onValueChange={(next) => onSelect(next as T)}
    className={className}
  >
    {choices.map((c) => (
      <RadioCard key={c.value} value={c.value} style={tint(c.tint)}>
        {c.icon}
        {/* A short screen keeps the names and drops the notes. */}
        <ChoiceText
          title={c.title}
          said={c.said}
          blurb={c.blurb}
          className="short:hidden"
        />
      </RadioCard>
    ))}
  </RadioGroup>
);

export interface DialogShellProps {
  store: DialogStore;
  title: string;
  subtitle?: string;
  /** The subtitle is the point of this dialog, so a small screen keeps it. */
  keepSubtitle?: boolean;
  onClose: (reason: string) => void;
  /** Ways out that this dialog does not take. */
  ignore?: readonly ("escape-key" | "outside-press")[];
  children: ReactNode;
  /** Which page of the menu this is: a new one starts at its top. */
  page?: string;
  /** Stands over the main action, in view with it. */
  aside?: ReactNode;
  /** The main action. It sits below the scroll area, so it is always in view,
   * and Start presses it on a pad. */
  action?: { label: string; note?: string; run: () => void };
  /** What Start does on a pad in a menu with no `action`. */
  padStart?: string;
  /** Flow the sections in columns on any screen with the width for it, not
   * only on a short one. */
  wide?: boolean;
  /** Ms to ignore the pad after it opens, for a menu that opens mid-fight. */
  padArm?: number;
  /** What a press must be to count (`createFreshPresses`), for the same menu. */
  presses?: HTMLAttributes<HTMLElement>;
  /** Start on the main action, for a menu that asks "again?" first. */
  focusAction?: boolean;
}

/** A key still held from the fight repeats, and must press nothing here. */
const dropRepeat = (e: KeyboardEvent) => {
  if (e.repeat && (e.key === " " || e.key === "Enter")) e.preventDefault();
};

/** The menu that this one follows can still be fading away. */
const firstFocus = () =>
  document.querySelector<HTMLElement>(
    "[role=dialog][data-open] [data-pad-first]",
  );

/** The panel of a menu. `store` drives its visibility; ✕, Escape and a press on
 * the backdrop go through `onClose`. */
export const DialogShell = ({
  store,
  title,
  subtitle,
  keepSubtitle = false,
  onClose,
  ignore = [],
  children,
  page,
  aside,
  action,
  padStart,
  wide = false,
  padArm,
  presses,
  focusAction = false,
}: DialogShellProps) => (
  <Dialog
    open={useDialogOpen(store)}
    onOpenChange={(next, { reason }) => {
      if (next || ignore.some((way) => way === reason)) return;
      onClose(reason);
    }}
  >
    <DialogContent
      $size={wide ? "wide" : "default"}
      data-pad-arm={padArm}
      onKeyDownCapture={dropRepeat}
      {...presses}
      initialFocus={focusAction ? firstFocus : undefined}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {subtitle && (
          <DialogDescription
            className={
              keepSubtitle
                ? undefined
                : "max-[474px]:hidden [@media(max-height:700px)]:hidden"
            }
          >
            {subtitle}
          </DialogDescription>
        )}
      </DialogHeader>
      <DialogBody key={page} $columns={wide} data-pad-scroll>
        {children}
      </DialogBody>
      <DialogFooter>
        {aside}
        {action && (
          <Button
            $size="lg"
            data-pad-primary
            data-pad-first={focusAction || undefined}
            onClick={action.run}
          >
            {action.label}
          </Button>
        )}
        {action?.note && (
          <p className="text-center text-xs text-muted-foreground">
            {action.note}
          </p>
        )}
        <PadHints back="Back" start={action?.label ?? padStart} />
      </DialogFooter>
    </DialogContent>
  </Dialog>
);
