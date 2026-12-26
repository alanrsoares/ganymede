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
import { useSyncExternalStore } from "react";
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
  subscribe: (cb: () => void) => () => void;
  set: (offer: readonly OfferId[] | null) => void;
}

const createOfferStore = (): OfferStore => {
  let current: readonly OfferId[] | null = null;
  const subs = new Set<() => void>();
  return {
    get: () => current,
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

const OfferView = ({
  store,
  onPick,
}: {
  store: OfferStore;
  onPick: (id: OfferId) => void;
}) => {
  const offer = useSyncExternalStore(store.subscribe, store.get);
  const fork = offer?.some(isPath);
  return (
    // Controlled with no change handler: the pick is the only way out.
    <AlertDialog open={offer !== null && offer.length > 0}>
      {/* It opens mid-fight, under a thumb that is still on the fire button. */}
      <AlertDialogContent className="max-w-140" data-pad-arm={700}>
        <DialogHeader>
          <DialogTitle>
            {fork ? "Your hull must choose" : "Your hull is growing"}
          </DialogTitle>
          <DialogDescription>
            {fork
              ? "Choose what it becomes. There is no way back."
              : "Choose one. It lasts until the run ends."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody data-pad-scroll>
          <div
            className={`grid gap-2 [column-span:all] ${fork ? "sm:grid-cols-2 short:grid-cols-2" : "sm:grid-cols-3 short:grid-cols-3"}`}
          >
            {(offer ?? []).map((id) => {
              const { label, blurb } = isPath(id) ? PATHS[id] : AUGMENTS[id];
              const stat = isPath(id) ? undefined : AUGMENTS[id].stat;
              return (
                <ChoiceCard
                  key={id}
                  style={tint(stat && STAT_TINT[stat])}
                  onClick={() => onPick(id)}
                  className={fork ? "gap-3 sm:flex-col short:flex-row" : ""}
                >
                  {isPath(id) && (
                    <HullForm
                      path={id}
                      className="size-24 sm:size-44 short:size-24"
                    />
                  )}
                  {/* You must choose, so every word shows. */}
                  <ChoiceText
                    title={label}
                    blurb={blurb}
                    className="line-clamp-none"
                  />
                </ChoiceCard>
              );
            })}
          </div>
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
