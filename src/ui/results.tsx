// The end of a run: what it was worth, and one press to fly again.
import { Button } from "@ganymede/ui/components/button";
import { useEffect, useRef } from "react";
import type { RunReport } from "~/runtime/report";
import { useCountUp } from "./countUp";
import {
  createDialogStore,
  DialogShell,
  MenuSection,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import type { Feat } from "./feats";
import { type Signal, signal, useSignal } from "./signal";

export interface Results {
  show: (report: RunReport, feats: readonly Feat[]) => void;
  isOpen: () => boolean;
}

export interface ResultsOpts {
  onAgain: () => void;
  onLobby: () => void;
  onQuit: () => void;
}

// The run ends with a thumb still on the fire button.
const ARM_MS = 700;

const Score = ({ report }: { report: RunReport }) => {
  const shown = useCountUp(report.score, 0);
  const landed = shown === report.score;
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
      <div>
        <p className="text-5xl leading-none font-bold text-gold-ink tabular-nums">
          {shown.toLocaleString()}
        </p>
        <p
          className={`mt-2 text-sm tabular-nums ${report.newBest && landed ? "results-best font-bold text-gold" : "text-muted-foreground"}`}
        >
          {report.newBest && landed
            ? "New best"
            : report.best > 0
              ? `Best ${report.best.toLocaleString()}`
              : "The first score to beat"}
        </p>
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

const ResultsView = ({
  store,
  report: source,
  onAgain,
  onLobby,
  onQuit,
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
  const leaveTo = (next: () => void) => () => {
    if (performance.now() - openedAt.current < ARM_MS) return;
    store.close();
    next();
  };
  if (!report) return null;
  const { run, feats } = report;
  return (
    <DialogShell
      store={store}
      title={run.title}
      subtitle={run.story}
      keepSubtitle
      onClose={leaveTo(onLobby)}
      ignore={["outside-press"]}
      padArm={ARM_MS}
      focusAction
      action={{ label: "Fly again", run: leaveTo(onAgain) }}
    >
      {open && <Score report={run} />}
      <Rows rows={run.rows} />
      <Feats feats={feats} />
      <div className="grid grid-cols-2 gap-2">
        <Button $variant="outline" onClick={leaveTo(onLobby)}>
          Change ship
        </Button>
        <Button $variant="outline" onClick={leaveTo(onQuit)}>
          Quit to title
        </Button>
      </div>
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
