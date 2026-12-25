// Wave-clear augment offer: a forced-choice dialog that surfaces the 3
// augments the sim rolled, raised whenever `world.run.offer` is non-null. The
// render loop freezes the frozen field behind it (see main.ts: the offer feeds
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
import { AUGMENTS, type AugmentId, type AugmentStat } from "~/world/augments";
import { ChoiceText, mountReactDialog } from "./dialog";
import { PadHints } from "./padPrompts";

export interface AugmentOffer {
  /** Push the sim's current offer (or null) into the dialog each frame. */
  sync: (offer: readonly AugmentId[] | null) => void;
}

interface OfferStore {
  get: () => readonly AugmentId[] | null;
  subscribe: (cb: () => void) => () => void;
  set: (offer: readonly AugmentId[] | null) => void;
}

const createOfferStore = (): OfferStore => {
  let current: readonly AugmentId[] | null = null;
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
  onPick: (id: AugmentId) => void;
}) => {
  const offer = useSyncExternalStore(store.subscribe, store.get);
  return (
    // Controlled with no change handler: the pick is the only way out.
    <AlertDialog open={offer !== null && offer.length > 0}>
      {/* It opens mid-fight, under a thumb that is still on the fire button. */}
      <AlertDialogContent className="max-w-140" data-pad-arm={700}>
        <DialogHeader>
          <DialogTitle>Your hull is growing</DialogTitle>
          <DialogDescription>
            Choose one. It lasts until the run ends.
          </DialogDescription>
        </DialogHeader>
        <DialogBody data-pad-scroll>
          <div className="grid gap-2 [column-span:all] sm:grid-cols-3 short:grid-cols-3">
            {(offer ?? []).map((id) => {
              const { label, blurb, stat } = AUGMENTS[id];
              return (
                <ChoiceCard
                  key={id}
                  style={tint(stat && STAT_TINT[stat])}
                  onClick={() => onPick(id)}
                >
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
  onPick: (id: AugmentId) => void,
): AugmentOffer => {
  const store = createOfferStore();
  mountReactDialog(<OfferView store={store} onPick={onPick} />);
  return { sync: (offer) => store.set(offer) };
};
