// The end of a run: what it was worth, and one press to fly again.
import { Button } from "@ganymede/ui/components/button";
import { useEffect, useRef, useState } from "react";
import type { Audio } from "~/runtime/audio";
import { keepFlight } from "~/runtime/lastFlight";
import { placeOf, type RunReport, type WhatIsLeft } from "~/runtime/report";
import type { StageScript } from "~/world";
import { ARM_MS, createFreshPresses } from "./augmentOffer";
import { useCountUp } from "./countUp";
import {
  createDialogStore,
  DialogShell,
  MenuSection,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import { ElderSign } from "./elderSign";
import type { Feat } from "./feats";
import { HullPicture } from "./hullForm";
import { clipOf, type LineId, shown as spoken } from "./lines";
import { type Signal, signal, useSignal } from "./signal";

export interface Results {
  show: (report: RunReport, feats: readonly Feat[]) => void;
  isOpen: () => boolean;
}

export interface ResultsOpts {
  onAgain: () => void;
  /** The same pilot again, down from a later stage. */
  onFrom: (stage: StageScript) => void;
  onLobby: () => void;
  onQuit: () => void;
  audio: Pick<Audio, "recall" | "hush">;
}

const Best = ({ report, landed }: { report: RunReport; landed: boolean }) => (
  <p
    className={`text-sm tabular-nums ${report.newBest && landed ? "results-best font-bold text-gold" : "text-muted-foreground"}`}
  >
    {report.newBest && landed
      ? "New best"
      : report.best > 0
        ? `Best ${report.best.toLocaleString()}`
        : "The first score to beat"}
  </p>
);

const Score = ({ report }: { report: RunReport }) => {
  const shown = useCountUp(report.score, 0);
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
      <div className="grid gap-2">
        <p className="text-5xl leading-none font-bold text-gold-ink tabular-nums">
          {shown.toLocaleString()}
        </p>
        <Best report={report} landed={shown === report.score} />
      </div>
      {report.grade && (
        <p className="text-right">
          <span className="block text-xs text-muted-foreground">Grade</span>
          <span className="text-5xl leading-none font-bold text-gold">
            {report.grade}
          </span>
        </p>
      )}
    </div>
  );
};

const Rows = ({ rows }: { rows: RunReport["rows"] }) => (
  <dl className="grid gap-1.5 text-sm">
    {rows.map(([label, value]) => (
      <div
        key={label}
        className="flex justify-between gap-4 border-b border-border/50 pb-1.5"
      >
        <dt className="whitespace-nowrap text-muted-foreground">{label}</dt>
        <dd className="text-right font-bold tabular-nums">{value}</dd>
      </div>
    ))}
  </dl>
);

const Feats = ({ feats }: { feats: readonly Feat[] }) =>
  feats.length === 0 ? null : (
    <MenuSection title="Feats earned">
      <ul className="grid gap-2">
        {feats.map((f) => (
          <li key={f.id}>
            <p className="text-sm font-bold text-gold">{f.name}</p>
            <p className="text-xs text-muted-foreground">{f.note}</p>
          </li>
        ))}
      </ul>
    </MenuSection>
  );

/** The pilot of a stage run: dead where it fell, or lit inside the sign. */
const Pilot = ({
  left: { flight, gear, fell, remembers },
  grade,
}: {
  left: WhatIsLeft;
  grade: RunReport["grade"];
}) => (
  <section className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 short:gap-y-1.5">
    <div
      className={`relative grid size-[min(8rem,33vw)] place-items-center sm:size-40 short:size-28 ${remembers.length > 0 ? "sm:row-span-2" : ""}`}
    >
      {flight.won && (
        <ElderSign className="absolute inset-0 size-full text-gold/45" />
      )}
      <HullPicture
        hull={flight.hull}
        gear={gear}
        dead={!flight.won}
        className={flight.won ? "relative size-3/5" : "size-full"}
      />
    </div>
    <div className="grid min-w-0 gap-1 text-sm leading-relaxed short:gap-0 short:leading-snug">
      <h3 className="text-base font-bold uppercase">The {flight.hull}</h3>
      {fell.map((sentence) => (
        <p key={sentence}>{sentence}</p>
      ))}
      {grade && (
        <p className="text-muted-foreground">
          Grade <b className="text-2xl text-gold">{grade}</b>
        </p>
      )}
    </div>
    {remembers.length > 0 && (
      <div className="self-start text-sm leading-relaxed max-sm:col-span-2 sm:text-xs sm:leading-relaxed short:leading-snug">
        <MenuSection title="it remembers">
          <div>
            {remembers.map((deed) => (
              <p key={deed}>{deed}</p>
            ))}
          </div>
        </MenuSection>
      </div>
    )}
  </section>
);

/** What the wreck will say in the next run. No voice starts by itself here: it
 * waits for the press that picks another memo, and that also keeps the pick. */
const LastWords = ({
  left: { flight, memos },
  say,
  armed,
}: {
  left: WhatIsLeft;
  say: (clip: string) => void;
  armed: () => boolean;
}) => {
  const [memo, setMemo] = useState<LineId | undefined>(memos.at(-1));
  if (!memo) return null;
  const another = () => {
    if (!armed()) return;
    // Back from the last one that was heard, then round again.
    const next = memos.at(memos.indexOf(memo) - 1) ?? memo;
    setMemo(next);
    keepFlight({ ...flight, memo: next });
    say(clipOf(next, flight.hull));
  };
  return (
    <MenuSection title="your wreck will say">
      <div className="flex items-center justify-between gap-4">
        <p
          aria-live="polite"
          className="text-sm leading-relaxed short:leading-snug"
        >
          {spoken(memo)}
        </p>
        {memos.length > 1 && (
          <Button $variant="outline" $size="sm" onClick={another}>
            Another
          </Button>
        )}
      </div>
    </MenuSection>
  );
};

/** Said small: the pilot is the point here, and not the points. */
const Worth = ({
  report,
  tally,
  feats,
}: {
  report: RunReport;
  tally: string;
  feats: readonly Feat[];
}) => {
  const shown = useCountUp(report.score, 0);
  if (report.isChapter) return null; // the story has no score to beat
  return (
    <section className="grid gap-1 border-t border-border/50 pt-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="text-2xl leading-none font-bold text-gold-ink tabular-nums">
          {shown.toLocaleString()}
        </p>
        <Best report={report} landed={shown === report.score} />
      </div>
      {/* A phone has no room for the count. */}
      <p className="text-xs text-muted-foreground tabular-nums max-sm:hidden short:hidden">
        {tally}
      </p>
      {feats.length > 0 && (
        <p className="text-sm text-gold">
          {feats.length > 1 ? "New feats" : "New feat"}:{" "}
          {feats.map((f) => f.name).join(", ")}
        </p>
      )}
    </section>
  );
};

/** Where the lobby button leads. */
const backTo = ({ isChapter, left }: RunReport): string => {
  if (isChapter) return "Chapters";
  return left ? "Change pilot" : "Change ship";
};

const ResultsView = ({
  store,
  report: source,
  onAgain,
  onFrom,
  onLobby,
  onQuit,
  audio,
}: ResultsOpts & {
  store: ReturnType<typeof createDialogStore>;
  report: Signal<{ run: RunReport; feats: readonly Feat[] } | null>;
}) => {
  const report = useSignal(source);
  const open = useDialogOpen(store);
  const openedAt = useRef(0);
  useEffect(() => {
    if (open) openedAt.current = performance.now();
  }, [open]);
  const armed = () => performance.now() - openedAt.current >= ARM_MS;
  // The run ends with a thumb still on the stick, and it lifts on a button.
  const [freshPresses] = useState(() => createFreshPresses(armed));
  const leaveTo = (next: () => void) => () => {
    if (!armed()) return;
    store.close();
    audio.hush();
    next();
  };
  if (!report) return null;
  const { run, feats } = report;
  const { left } = run;
  const goOn = left?.goOn;
  return (
    <DialogShell
      store={store}
      title={run.title}
      subtitle={run.story}
      keepSubtitle
      onClose={leaveTo(onLobby)}
      ignore={["outside-press"]}
      padArm={ARM_MS}
      presses={freshPresses}
      focusAction
      action={{
        label: "Fly again",
        note: goOn && `from ${placeOf(goOn.start)}`,
        run: leaveTo(onAgain),
      }}
    >
      {left && <Pilot left={left} grade={run.grade} />}
      {left && open && (
        <>
          <LastWords left={left} say={audio.recall} armed={armed} />
          <Worth report={run} tally={left.tally} feats={feats} />
        </>
      )}
      {!left && open && <Score report={run} />}
      {!left && <Rows rows={run.rows} />}
      {!left && <Feats feats={feats} />}
      <div className="grid grid-cols-2 gap-2">
        {goOn && (
          <Button
            $variant="outline"
            className="col-span-2"
            onClick={leaveTo(() => onFrom(goOn.from))}
          >
            From {placeOf(goOn.from)}
          </Button>
        )}
        <Button $variant="outline" onClick={leaveTo(onLobby)}>
          {backTo(run)}
        </Button>
        <Button $variant="outline" onClick={leaveTo(onQuit)}>
          Quit to title
        </Button>
      </div>
      {/* The last word of the story is an order, and the press below obeys it. */}
      {left?.flight.won && (
        <p className="text-center text-sm">{spoken(left.lastWord)}</p>
      )}
    </DialogShell>
  );
};

export const mountResults = (opts: ResultsOpts): Results => {
  const store = createDialogStore(false);
  const report = signal<{ run: RunReport; feats: readonly Feat[] } | null>(
    null,
  );
  mountReactDialog(<ResultsView store={store} report={report} {...opts} />);
  return {
    show: (run, feats) => {
      report.val = { run, feats };
      store.open();
    },
    isOpen: () => store.isOpen(),
  };
};
