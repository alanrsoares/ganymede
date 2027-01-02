// The page between two stages. Each boss was a lock, and with each one the eye
// opens further. No word explains it. The page waits, and the run is kept. Where
// the next stage asks for a path, the choice is the way on.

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
import tw from "@styled-cva/react";
import { type ReactNode, useId, useRef, useState } from "react";
import { hullSilhouettePath } from "~/hull/silhouette";
import type { ClearedStage } from "~/runtime/report";
import { isPath, type PathId, STAGE_FOUR } from "~/world";
import { PERSON } from "./arcade-lobby";
import {
  ARM_MS,
  createFreshPresses,
  FORK,
  OfferCards,
  stepFocus,
} from "./augmentOffer";
import {
  createDialogStore,
  type DialogStore,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import type { Feat } from "./feats";
import { NEXT_ORDER, shown } from "./lines";
import { PadHints } from "./padPrompts";
import { type Signal, signal, useSignal } from "./signal";
import { type Trial, TrialCard } from "./trialCard";

export interface WayDown {
  show: (
    cleared: ClearedStage,
    feats: readonly Feat[],
    trial: Trial | null,
  ) => void;
  isOpen: () => boolean;
  /** Does the page speak: the trial card with its answer, or CONTROL? */
  speaks: () => boolean;
}

export interface WayDownOpts {
  /** With the path, where the page asked for one. */
  onGo: (from: ClearedStage, path?: PathId) => void;
  onLeave: () => void;
}

interface Page {
  readonly cleared: ClearedStage;
  /** Those that had no time to show in the stage. */
  readonly feats: readonly Feat[];
  readonly since: number;
  readonly trial: Trial | null;
}

/** How far the lids part, by the number of open locks. */
const PARTED = [0, 0.1, 0.5, 1];

const Eye = ({ locks, tight }: { locks: number; tight: boolean }) => {
  const inside = useId();
  const h = 100 * PARTED[locks];
  const lids = `M4 60Q200 ${60 - h} 396 60Q200 ${60 + h} 4 60Z`;
  return (
    <svg
      // The cards need the room over and under the lids.
      viewBox={tight ? "0 30 400 60" : "0 0 400 120"}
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

const Hand = tw.p("grid justify-items-center gap-1", {
  variants: { $goes: { true: "text-signal", false: "text-frost/40" } },
});

/** The ship that stops here, with its light out, and the one that goes on. The
 * reason is that of the codex: who stays too long is grown over. */
const Relay = ({ stays, next }: NonNullable<ClearedStage["relay"]>) => (
  <div className="flex items-center justify-center gap-6 text-sm">
    {[stays, next].map((hull) => (
      <Hand key={hull} $goes={hull === next}>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-12 fill-current short:size-8"
        >
          <path d={hullSilhouettePath(hull)} />
        </svg>
        <span className="text-frost">
          The <span className="capitalize">{hull}</span>{" "}
          {hull === next ? "goes down" : "stays"}
        </span>
        <span className="text-xs text-muted-foreground">
          {hull === next ? PERSON[hull] : "Grown over."}
        </span>
      </Hand>
    ))}
  </div>
);

const Words = ({ cleared, feats, trial }: Omit<Page, "since">) => {
  const { next, locks, said, paths, grade, score, relay } = cleared;
  return (
    <DialogScroll
      data-pad-scroll
      className="grid auto-rows-max gap-4 text-center text-balance short:gap-2"
    >
      <Eye locks={locks} tight={paths.length > 0 || trial !== null} />
      {said && <p className="text-base text-mint">{shown(said)}</p>}
      {relay && <Relay {...relay} />}
      {relay && <p className="text-base text-gold">{shown(NEXT_ORDER)}</p>}
      <div className="grid gap-1">
        <DialogTitle className="text-2xl leading-tight short:text-xl">
          {next.name}
        </DialogTitle>
        <DialogDescription className="text-sm">
          {relay && next === STAGE_FOUR
            ? "The lock is open. They were ordered to open it. The way down goes past the bones."
            : next.subtitle}
        </DialogDescription>
      </div>
      {!relay && (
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
      )}
    </DialogScroll>
  );
};

/** The ways out of the page. A path that is still to choose is the way on. */
export const WaysOut = ({
  cleared: { next, paths },
  card,
  onGo,
  onLeave,
}: Pick<WayDownOpts, "onLeave"> &
  Pick<Page, "cleared"> & {
    onGo: (path?: PathId) => void;
    card?: ReactNode;
  }) => {
  const asked = useId();
  const asks = paths.length > 0;
  const leave = (
    <Button
      $variant="outline"
      $size="lg"
      onClick={onLeave}
      className={
        asks ? "max-sm:px-3 max-sm:text-xs max-sm:tracking-normal" : ""
      }
    >
      Save and quit
    </Button>
  );
  if (asks)
    return (
      <fieldset aria-labelledby={asked} className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div id={asked} className="min-w-0 grow basis-36">
            <h3 className="font-semibold tracking-[0.12em] uppercase max-sm:tracking-normal">
              {FORK.title}
            </h3>
            <p className="text-xs text-muted-foreground">{FORK.note}</p>
          </div>
          {leave}
        </div>
        <OfferCards
          offer={paths}
          onPick={(id) => isPath(id) && onGo(id)}
          picture="size-24 sm:size-44 [@media(max-height:700px)]:size-16"
        />
        <PadHints />
      </fieldset>
    );
  const down = next === STAGE_FOUR ? "Go in" : "Go down";
  return (
    <>
      {card}
      <div className="grid gap-2 sm:grid-cols-[1fr_2fr] short:grid-cols-[1fr_2fr]">
        {leave}
        <Button
          $size="lg"
          data-pad-primary
          data-pad-first
          onClick={() => onGo()}
        >
          {down}
        </Button>
      </div>
      <PadHints start={down} />
    </>
  );
};

const Panel = ({
  page: { since, ...page },
  leaveTo,
  onGo,
  onLeave,
}: WayDownOpts & {
  page: Page;
  leaveTo: (next: () => void) => void;
}) => {
  const armed = () => performance.now() - since >= ARM_MS;
  const [freshPresses] = useState(() => createFreshPresses(armed));
  const ways = useRef<HTMLElement>(null);
  const main = () =>
    ways.current?.querySelector<HTMLElement>("[data-pad-first]");
  const press = (then: () => void) => armed() && leaveTo(then);
  return (
    <AlertDialogContent
      className="max-w-140"
      data-pad-arm={ARM_MS}
      initialFocus={main}
      {...freshPresses}
      onKeyDown={stepFocus}
    >
      <Words {...page} />
      <DialogFooter ref={ways}>
        <WaysOut
          cleared={page.cleared}
          card={
            page.trial && (
              <TrialCard
                trial={page.trial}
                onAnswer={(answer) => {
                  if (!armed()) return;
                  page.trial?.answer(answer);
                  main()?.focus(); // the button that was pressed goes away
                }}
              />
            )
          }
          onGo={(path) => press(() => onGo(page.cleared, path))}
          onLeave={() => press(onLeave)}
        />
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
            // The page still fades: a second press must not start it again.
            if (!store.isOpen()) return;
            store.close();
            page.trial?.end();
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
    show: (cleared, feats, trial) => {
      page.val = { cleared, feats, trial, since: performance.now() };
      store.open();
    },
    isOpen: store.isOpen,
    speaks: () => {
      const { trial, cleared } = page.val ?? {};
      return store.isOpen() && (!!cleared?.relay || !!trial?.said.val.length);
    },
  };
};
