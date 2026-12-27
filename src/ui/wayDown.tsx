// The page between two stages. Each boss was a lock, and with each one the eye
// opens further. No word explains it. The page waits, and the run is kept.

import {
  AlertDialog,
  AlertDialogContent,
} from "@ganymede/ui/components/alert-dialog";
import { Button } from "@ganymede/ui/components/button";
import {
  DialogDescription,
  DialogFooter,
  DialogScroll,
  DialogTitle,
} from "@ganymede/ui/components/dialog";
import { useId, useRef, useState } from "react";
import type { ClearedStage } from "~/runtime/report";
import { STAGE_FOUR } from "~/world";
import { ARM_MS, createFreshKeys, stepFocus } from "./augmentOffer";
import {
  createDialogStore,
  type DialogStore,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import type { Feat } from "./feats";
import { shown } from "./lines";
import { PadHints } from "./padPrompts";
import { type Signal, signal, useSignal } from "./signal";

export interface WayDown {
  show: (cleared: ClearedStage, feats: readonly Feat[]) => void;
  isOpen: () => boolean;
}

export interface WayDownOpts {
  onGo: () => void;
  onLeave: () => void;
}

interface Page {
  readonly cleared: ClearedStage;
  /** Those that had no time to show in the stage. */
  readonly feats: readonly Feat[];
  readonly since: number;
}

/** How far the lids part, by the number of open locks. */
const PARTED = [0, 0.1, 0.5, 1];

const Eye = ({ locks }: { locks: number }) => {
  const inside = useId();
  const h = 100 * PARTED[locks];
  const lids = `M4 60Q200 ${60 - h} 396 60Q200 ${60 + h} 4 60Z`;
  return (
    <svg
      viewBox="0 0 400 120"
      className="mx-auto w-full max-w-100 text-gold short:max-w-56"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <clipPath id={inside}>
        <path d={lids} />
      </clipPath>
      <g clipPath={`url(#${inside})`}>
        {/* In a narrow gap the iris is no more than two marks. */}
        {locks > 1 && <circle cx="200" cy="60" r="44" />}
        <path
          fill="currentColor"
          stroke="none"
          d="M200 20C190 44 190 76 200 100C210 76 210 44 200 20Z"
        />
      </g>
      <path d={lids} />
    </svg>
  );
};

const Panel = ({
  page: { cleared, feats, since },
  leaveTo,
  onGo,
  onLeave,
}: WayDownOpts & {
  page: Page;
  leaveTo: (next: () => void) => void;
}) => {
  const { next, locks, said, grade, score } = cleared;
  const armed = () => performance.now() - since >= ARM_MS;
  const [freshKeys] = useState(() => createFreshKeys(armed));
  const go = useRef<HTMLButtonElement>(null);
  const press = (then: () => void) => () => armed() && leaveTo(then);
  const down = next === STAGE_FOUR ? "Go in" : "Go down";
  return (
    <AlertDialogContent
      className="max-w-140"
      data-pad-arm={ARM_MS}
      initialFocus={go}
      {...freshKeys}
      onKeyDown={stepFocus}
    >
      <DialogScroll
        data-pad-scroll
        className="grid gap-4 text-center text-balance short:gap-2"
      >
        <Eye locks={locks} />
        {said && <p className="text-base text-mint">{shown(said)}</p>}
        <div className="grid gap-1">
          <DialogTitle className="text-2xl leading-tight short:text-xl">
            {next.name}
          </DialogTitle>
          <DialogDescription className="text-sm">
            {next.subtitle}
          </DialogDescription>
        </div>
        <div className="grid gap-1">
          <p className="text-muted-foreground tabular-nums">
            <span className="max-sm:hidden">Stage clear · </span>
            Grade <b className="text-gold">{grade}</b> ·{" "}
            {score.toLocaleString()}
          </p>
          {feats.length > 0 && (
            <p className="text-gold">
              {feats.length > 1 ? "Feats" : "Feat"}:{" "}
              {feats.map((f) => f.name).join(", ")}
            </p>
          )}
        </div>
      </DialogScroll>
      <DialogFooter>
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr] short:grid-cols-[1fr_2fr]">
          <Button $variant="outline" $size="lg" onClick={press(onLeave)}>
            Save and quit
          </Button>
          <Button
            ref={go}
            $size="lg"
            data-pad-primary
            data-pad-first
            onClick={press(onGo)}
          >
            {down}
          </Button>
        </div>
        <PadHints start={down} />
      </DialogFooter>
    </AlertDialogContent>
  );
};

const View = ({
  store,
  page: source,
  ...opts
}: WayDownOpts & { store: DialogStore; page: Signal<Page | null> }) => {
  const page = useSignal(source);
  const open = useDialogOpen(store);
  return (
    // Controlled with no change handler: the two buttons are the only ways out.
    <AlertDialog open={open}>
      {page && (
        <Panel
          key={page.since}
          page={page}
          leaveTo={(next) => {
            store.close();
            next();
          }}
          {...opts}
        />
      )}
    </AlertDialog>
  );
};

export const mountWayDown = (opts: WayDownOpts): WayDown => {
  const store = createDialogStore(false);
  const page = signal<Page | null>(null);
  mountReactDialog(<View store={store} page={page} {...opts} />);
  return {
    show: (cleared, feats) => {
      page.val = { cleared, feats, since: performance.now() };
      store.open();
    },
    isOpen: store.isOpen,
  };
};
