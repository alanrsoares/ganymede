// The growth offer: a forced-choice dialog that surfaces the 3 augments the sim
// rolled, or the two paths of the hull with their last forms, raised whenever
// `world.run.offer` is non-null. The render loop freezes the frozen field behind it (see main.ts: the offer feeds
// the sim-freeze predicate) and pushes the live offer into this module's store
// each frame; picking one dispatches `pickAugment`, which clears the offer and
// un-freezes. No dismiss affordance — you must choose.

import {
  AlertDialog,
  AlertDialogContent,
} from "@ganymede/ui/components/alert-dialog";
import {
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ganymede/ui/components/dialog";
import { ChoiceCard } from "@ganymede/ui/components/radio-group";
import { tint } from "@ganymede/ui/lib/utils";
import { type KeyboardEvent, useState, useSyncExternalStore } from "react";
import { isPath, type OfferId, PATHS } from "~/world";
import { AUGMENTS, type AugmentStat } from "~/world/augments";
import { ChoiceText, mountReactDialog } from "./dialog";
import { HullForm } from "./hullForm";
import { PadHints } from "./padPrompts";

export interface AugmentOffer {
  /** Push the sim's current offer (or null) into the dialog each frame. */
  sync: (offer: readonly OfferId[] | null) => void;
}

interface OfferStore {
  get: () => readonly OfferId[] | null;
  /** Whether the offer has been up for long enough to take a pick. */
  armed: () => boolean;
  subscribe: (cb: () => void) => () => void;
  set: (offer: readonly OfferId[] | null) => void;
}

/** It opens mid-fight, where a thumb never rests, and a pick is for good. */
export const ARM_MS = 700;

export const createOfferStore = (now = () => performance.now()): OfferStore => {
  let current: readonly OfferId[] | null = null;
  let since = 0;
  const subs = new Set<() => void>();
  return {
    get: () => current,
    armed: () => now() - since >= ARM_MS,
    subscribe: (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    // Identity-compare: the frozen sim hands back the same array each frame, so
    // this only emits on a real change (offer appears, or clears to null).
    set: (offer) => {
      if (offer === current) return;
      current = offer;
      since = now();
      for (const cb of subs) cb();
    },
  };
};

// Card accent by what the augment does — defense cyan, offense amber, mobility
// lime — so the three choices read apart at a glance. `satisfies` keeps this
// exhaustive: a new AugmentStat in the sim fails the build here until tinted.
const STAT_TINT = {
  hp: "var(--primary)",
  shield: "var(--primary)",
  regen: "#34d399",
  damage: "#f59e0b",
  cooldown: "#f59e0b",
  speed: "#a3e635",
} satisfies Record<AugmentStat, string>;

type Key = Pick<KeyboardEvent, "code" | "repeat" | "preventDefault">;
type Click = Pick<UIEvent, "detail" | "preventDefault" | "stopPropagation">;

/** The key that fires also presses a card. So a key counts only if it went down
 * in here, and one that presses only if it did so once the cards are armed. The
 * same goes for a finger, which clicks what it leaves. */
export const createFreshPresses = (armed: () => boolean) => {
  const down = new Set<string>();
  let touched = false;
  return {
    onPointerDownCapture: () => {
      touched = armed();
    },
    onClickCapture: (e: Click) => {
      // A key and the pad click with no count.
      if (e.detail > 0 && !touched) {
        e.preventDefault();
        e.stopPropagation();
      }
      touched = false;
    },
    onKeyDownCapture: (e: Key) => {
      const presses = /Space|Enter/.test(e.code);
      if (!e.repeat && (armed() || !presses)) down.add(e.code);
      // A held Enter presses again, and by then on what took the focus.
      else if (e.code.endsWith("Enter") || !down.has(e.code))
        e.preventDefault();
    },
    onKeyUpCapture: (e: Key) => {
      if (!down.delete(e.code)) e.preventDefault();
    },
  };
};

const STEPS: Partial<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

export const stepFocus = (e: KeyboardEvent<HTMLElement>) => {
  const step = STEPS[e.code];
  if (!step || e.defaultPrevented) return;
  e.preventDefault();
  const cards = [...e.currentTarget.querySelectorAll("button")];
  cards[
    cards.indexOf(document.activeElement as HTMLButtonElement) + step
  ]?.focus();
};

/** What the offer of a path says, here and on the way down. */
export const FORK = {
  title: "Your hull must choose",
  note: "Choose what it becomes. There is no way back.",
};

/** One card for each choice. They light up when they take a pick, so a new offer
 * needs a new grid: give it a key. */
export const OfferCards = ({
  offer,
  onPick,
  picture = "size-24 sm:size-44 short:size-24",
}: {
  offer: readonly OfferId[];
  onPick: (id: OfferId) => void;
  /** The size of a path's picture. */
  picture?: string;
}) => {
  const fork = offer.some(isPath);
  return (
    <div
      style={{ transitionDelay: `${ARM_MS}ms` }}
      className={`grid gap-2 transition-opacity [column-span:all] starting:opacity-50 ${fork ? "sm:grid-cols-2 short:grid-cols-2" : "sm:grid-cols-3 short:grid-cols-3"}`}
    >
      {offer.map((id, i) => {
        const { label, blurb } = isPath(id) ? PATHS[id] : AUGMENTS[id];
        const stat = isPath(id) ? undefined : AUGMENTS[id].stat;
        return (
          <ChoiceCard
            key={id}
            data-pad-first={i === 0 || undefined}
            style={tint(stat && STAT_TINT[stat])}
            onClick={() => onPick(id)}
            className={fork ? "gap-3 sm:flex-col short:flex-row" : ""}
          >
            {isPath(id) && <HullForm path={id} className={picture} />}
            <ChoiceText title={label} blurb={blurb} />
          </ChoiceCard>
        );
      })}
    </div>
  );
};

const OfferView = ({
  store,
  onPick,
}: {
  store: OfferStore;
  onPick: (id: OfferId) => void;
}) => {
  const offer = useSyncExternalStore(store.subscribe, store.get);
  const fork = offer?.some(isPath);
  const [freshPresses] = useState(() => createFreshPresses(store.armed));
  return (
    // Controlled with no change handler: the pick is the only way out.
    <AlertDialog open={offer !== null && offer.length > 0}>
      {/* A pad presses the card itself, so it waits by its own rule. */}
      <AlertDialogContent
        className="max-w-140"
        data-pad-arm={ARM_MS}
        {...freshPresses}
        onKeyDown={stepFocus}
      >
        <DialogHeader>
          <DialogTitle>
            {fork ? FORK.title : "Your hull is growing"}
          </DialogTitle>
          <DialogDescription>
            {fork ? FORK.note : "Choose one. It lasts until the run ends."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody data-pad-scroll>
          <OfferCards
            key={offer?.join()}
            offer={offer ?? []}
            onPick={(id) => store.armed() && onPick(id)}
          />
        </DialogBody>
        <DialogFooter>
          <PadHints />
        </DialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export const mountAugmentOffer = (
  onPick: (id: OfferId) => void,
): AugmentOffer => {
  const store = createOfferStore();
  mountReactDialog(<OfferView store={store} onPick={onPick} />);
  return { sync: (offer) => store.set(offer) };
};
