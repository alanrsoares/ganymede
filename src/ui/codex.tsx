// Codex: a toggle-able full-screen reference for the four class archetypes, the
// creatures, the feats, the best runs and the pilots. Unlike the hover
// inspector (shipCard.ts, which needs a live ship under the cursor), this
// browses all classes at once — comparative stat bars, a selectable rank, the
// rock-paper-scissors counter web, and the shared L1→L5 progression tree. The
// only bespoke art is raw SVG: the schematic hull glyphs and the counter web
// diagram. Reads its flavor, stats and traits from the shipStats.ts read model,
// so this view and the hover card can never drift.

import { Badge } from "@ganymede/ui/components/badge";
import { Card } from "@ganymede/ui/components/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogScroll,
  DialogTitle,
} from "@ganymede/ui/components/dialog";
import { Meter } from "@ganymede/ui/components/meter";
import { RadioGroup, RadioSegment } from "@ganymede/ui/components/radio-group";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@ganymede/ui/components/tabs";
import { tint } from "@ganymede/ui/lib/utils";
import tw from "@styled-cva/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  GREAT_HORRORS,
  HORROR_IDS,
  type HorrorId,
  LESSER_LORDS,
} from "~/hull/horrors";
import type { HullId } from "~/hull/ids";
import { hullSilhouettePath } from "~/hull/silhouette";
import type { Audio } from "~/runtime/audio";
import { BTN } from "~/runtime/gamepad";
import { ARCHETYPES, type Archetype, MAX_LEVEL, MAX_WEAPON } from "~/world";
import { BestRuns } from "./bestRuns";
import { CREATURES, ELDER_SIGN_NOTE, PLACES, PREMISE } from "./creatures";
import {
  createDialogStore,
  type DialogStore,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import { ElderSign } from "./elderSign";
import { earnedFeats, FEATS, featName } from "./feats";
import { BothPaths } from "./hullForm";
import { isTouchPrimary } from "./mobileControls";
import { PadHints, usePrompt } from "./padPrompts";
import { PilotMemos } from "./pilotMemos";
import { metCreature, metPaths } from "./progress";
import {
  ARCHETYPE_INFO,
  CLASS_TINT,
  COUNTERED_BY,
  COUNTERS,
  statsFor,
  TIERS,
} from "./shipStats";
import { type Signal, signal, useSignal } from "./signal";

const cap = (a: string) => a[0].toUpperCase() + a.slice(1);

const Note = tw.p`text-xs leading-normal text-muted-foreground`;
const Eyebrow = tw.h3`text-2xs tracking-[0.08em] text-muted-foreground uppercase`;

// --- Ship glyph badge (raw SVG, kept) ---------------------------------------
// A glyph is a schematic top-down hull (nose up) in a 24×24 viewBox: `hull` is
// the filled silhouette, `detail` the lighter accent strokes. Bracketed by four
// corner ticks in the class tint for a blueprint read.
const CORNERS = [
  "left-0 top-0 border-l border-t",
  "right-0 top-0 border-r border-t",
  "bottom-0 left-0 border-b border-l",
  "bottom-0 right-0 border-b border-r",
];

const GlyphBadge = ({
  a,
  tint,
  facing = "up",
}: {
  a: HullId;
  tint: string;
  facing?: "up" | "down";
}) => {
  const hull = useMemo(() => hullSilhouettePath(a), [a]);
  return (
    <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded bg-white/[0.03]">
      {CORNERS.map((edges) => (
        <span
          key={edges}
          className={`absolute h-2 w-2 ${edges}`}
          style={{ borderColor: tint }}
        />
      ))}
      <svg
        viewBox="0 0 24 24"
        className={`h-7 w-7 ${facing === "down" ? "rotate-180" : ""}`}
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path
          d={hull}
          fill={`${tint}26`}
          stroke={tint}
          strokeWidth={facing === "down" ? "0.6" : "1.4"}
        />
      </svg>
    </div>
  );
};

// --- Class card -------------------------------------------------------------
// One meter per axis: `norm` (0..1, relative to the strongest class) drives the
// fill, `text` is the sim-accurate readout.
const StatBars = ({ a, lvl }: { a: Archetype; lvl: number }) => (
  <div className="flex flex-col gap-2">
    {statsFor(a, lvl).rows.map((r) => (
      <Meter
        key={r.key}
        label={r.key}
        value={Math.round(r.norm * 100)}
        reading={r.text}
        style={tint(CLASS_TINT[a])}
      />
    ))}
  </div>
);

const Traits = ({ a, lvl }: { a: Archetype; lvl: number }) => {
  const traits = statsFor(a, lvl).traits;
  const list = traits.length > 0 ? traits : ["gun only"];
  return (
    <div className="flex flex-wrap gap-1">
      {list.map((t) => (
        <Badge key={t}>{t}</Badge>
      ))}
    </div>
  );
};

const ClassBadge = ({ a, note }: { a: Archetype; note?: string }) => (
  <Badge style={tint(CLASS_TINT[a])}>{note ? `${a}: ${note}` : a}</Badge>
);

// Which class this one counters, and which class counters it.
const Matchup = ({ a }: { a: Archetype }) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
    beats <ClassBadge a={COUNTERS[a]} />
    loses to <ClassBadge a={COUNTERED_BY[a]} />
  </div>
);

const TintedCard = tw(Card)`
  flex flex-col gap-3 border-(--tint)/35 bg-(--tint)/8 sm:p-4
`;

const ClassCard = ({ a, lvl }: { a: Archetype; lvl: number }) => {
  const info = ARCHETYPE_INFO[a];
  return (
    <TintedCard style={tint(CLASS_TINT[a])}>
      <div className="flex items-center gap-3">
        <GlyphBadge a={a} tint={CLASS_TINT[a]} />
        <div>
          <h3 className="text-sm font-bold text-(--tint)">{info.label}</h3>
          <Note>{info.tagline}</Note>
        </div>
      </div>
      <Matchup a={a} />
      <Note>{info.blurb}</Note>
      <StatBars a={a} lvl={lvl} />
      <Traits a={a} lvl={lvl} />
    </TintedCard>
  );
};

// --- Counter web (raw SVG, kept) --------------------------------------------
// Nodes sit at the corners of a square in cycle order, so every `a → counters(a)`
// arrow runs the same way around the ring. Positions in a 240×188 viewBox.
const NODE_POS: Record<Archetype, readonly [number, number]> = {
  scout: [120, 26],
  interceptor: [214, 94],
  heavy: [120, 162],
  fighter: [26, 94],
};

// Shorten an arrow at both ends so it starts/stops at the node rim, not center.
const arrowSegment = (
  from: readonly [number, number],
  to: readonly [number, number],
) => {
  const [x1, y1] = from;
  const [x2, y2] = to;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const r = 22; // node radius + gap
  return { x1: x1 + ux * r, y1: y1 + uy * r, x2: x2 - ux * r, y2: y2 - uy * r };
};

const CounterArrow = ({ a }: { a: Archetype }) => {
  const seg = arrowSegment(NODE_POS[a], NODE_POS[COUNTERS[a]]);
  return (
    <line
      x1={seg.x1}
      y1={seg.y1}
      x2={seg.x2}
      y2={seg.y2}
      stroke={`${CLASS_TINT[a]}cc`}
      strokeWidth="1.6"
      markerEnd="url(#codex-arrow)"
    />
  );
};

// HTML node (positioned over the SVG arrow layer), so a press on it selects that
// class. The node for the active tab is ringed.
const NodeButton = tw.button(
  [
    "absolute grid size-10 -translate-1/2 cursor-pointer place-items-center rounded-full border",
    "border-(--tint)/50 bg-(--tint)/12 transition-transform hover:scale-110",
    "outline-none focus-visible:ring-2 focus-visible:ring-ring",
  ],
  {
    variants: {
      $active: "border-(--tint) shadow-[0_0_10px_-1px_var(--tint)]",
    },
  },
);

const CounterNode = ({
  a,
  active,
  onSelect,
}: {
  a: Archetype;
  active: Archetype;
  onSelect: (a: Archetype) => void;
}) => {
  const [left, top] = NODE_POS[a];
  return (
    <NodeButton
      type="button"
      $active={active === a}
      aria-label={`${cap(a)}: beats ${COUNTERS[a]}, loses to ${COUNTERED_BY[a]}`}
      onClick={() => onSelect(a)}
      style={{ ...tint(CLASS_TINT[a]), left, top }}
    >
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
        <path
          d={hullSilhouettePath(a)}
          fill={`${CLASS_TINT[a]}3a`}
          stroke={CLASS_TINT[a]}
          strokeWidth="1.4"
        />
      </svg>
    </NodeButton>
  );
};

const CounterWeb = ({
  active,
  onSelect,
}: {
  active: Archetype;
  onSelect: (a: Archetype) => void;
}) => (
  <div className="flex flex-col items-center gap-2">
    <Eyebrow>Class counters</Eyebrow>
    <div className="relative h-47 w-60">
      <svg
        viewBox="0 0 240 188"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <marker
            id="codex-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10 z" fill="#cfeee2aa" />
          </marker>
        </defs>
        {ARCHETYPES.map((a) => (
          <CounterArrow key={`arrow-${a}`} a={a} />
        ))}
      </svg>
      {ARCHETYPES.map((a) => (
        <CounterNode
          key={`node-${a}`}
          a={a}
          active={active}
          onSelect={onSelect}
        />
      ))}
    </div>
    <Note>An arrow points to the class it beats.</Note>
  </div>
);

// --- Progression ladder -----------------------------------------------------
// A vertical timeline: nodes fill with the accent up to the selected rank, the
// current rank glows, and the connecting spine tracks how far you've climbed.
const LAST_LEVEL = TIERS[TIERS.length - 1].level;

const TierNode = tw.span("mt-1 size-2.5 shrink-0 rounded-full", {
  variants: {
    $state: {
      ahead: "border border-foreground/25",
      reached: "bg-primary",
      here: "bg-primary shadow-[0_0_8px_var(--primary)]",
    },
  },
});

const TierSpine = tw.span("w-px flex-1", {
  variants: { $climbed: { true: "bg-primary", false: "bg-foreground/25" } },
});

const TierName = tw.span("text-xs font-semibold", {
  variants: {
    $state: {
      ahead: "opacity-60",
      reached: "",
      here: "font-bold text-primary",
    },
  },
});

const TierRow = ({ t, lvl }: { t: (typeof TIERS)[number]; lvl: number }) => {
  const state = t.level === lvl ? "here" : t.level < lvl ? "reached" : "ahead";
  return (
    <li className="flex gap-3">
      <div className="flex w-3 shrink-0 flex-col items-center">
        <TierNode $state={state} />
        {t.level !== LAST_LEVEL && <TierSpine $climbed={t.level < lvl} />}
      </div>
      <div className="flex flex-1 flex-wrap items-baseline gap-x-2 gap-y-1 pb-3">
        <TierName $state={state}>
          Rank {t.level} · {t.title}
        </TierName>
        <Note>{t.note}</Note>
        {(t.gated ?? []).map((g) => (
          <ClassBadge key={g.archetype} a={g.archetype} note={g.note} />
        ))}
      </div>
    </li>
  );
};

const Progression = ({ lvl }: { lvl: number }) => (
  <section className="flex flex-col gap-3">
    <Eyebrow>Ranks · the same for every class</Eyebrow>
    <ol>
      {TIERS.map((t) => (
        <TierRow key={t.level} t={t} lvl={lvl} />
      ))}
    </ol>
  </section>
);

// --- Cores and paths --------------------------------------------------------
export const Growing = ({ a }: { a: Archetype }) => (
  <section className="flex flex-col gap-3">
    <Eyebrow>Cores and paths · in the stages</Eyebrow>
    <Note>
      A formation with a green light carries a core. Shoot all of it down, and
      the core raises your gun one level, up to {MAX_WEAPON}. If one ship gets
      away, a later formation brings the core. You keep the gun when you die. On
      the third stage your hull takes one of two paths, for good.
    </Note>
    {metPaths() && <BothPaths hull={a} />}
  </section>
);

// --- Rank picker ------------------------------------------------------------
const RankControl = ({
  lvl,
  setLvl,
}: {
  lvl: number;
  setLvl: (n: number) => void;
}) => (
  <RadioGroup
    $layout="segments"
    aria-label="Rank"
    value={lvl}
    onValueChange={(next) => setLvl(next as number)}
  >
    {TIERS.map(({ level }) => (
      <RadioSegment key={level} value={level}>
        L{level}
      </RadioSegment>
    ))}
  </RadioGroup>
);

// --- Creatures --------------------------------------------------------------
const CREATURE_TINT = "#b79cff";
const BOSS_TINT = "#ffb545";

const CreatureRow = ({ id, met }: { id: HorrorId; met: boolean }) => {
  const boss = GREAT_HORRORS.includes(id) || LESSER_LORDS.includes(id);
  const color = boss ? BOSS_TINT : CREATURE_TINT;
  const entry = CREATURES[id];
  // Not even its shape, until it has been met.
  if (!met)
    return (
      <li className="flex items-center gap-3">
        <span className="size-11 shrink-0 rounded bg-white/[0.03]" />
        <Note>No record.</Note>
      </li>
    );
  return (
    <li className="flex items-center gap-3">
      {/* Creatures come at the pilot nose down. */}
      <GlyphBadge a={id} tint={color} facing="down" />
      <div>
        <h3 className="text-sm font-bold" style={{ color }}>
          {entry.name}
        </h3>
        <Note>{entry.note}</Note>
      </div>
    </li>
  );
};

const CreaturePage = () => {
  const met = useMemo(() => HORROR_IDS.filter((id) => metCreature(id)), []);
  return (
    <>
      <p className="text-sm leading-relaxed">{PREMISE}</p>
      <section className="flex items-center gap-4 text-gold">
        <ElderSign className="h-16 w-18 shrink-0" />
        <div>
          <h3 className="text-sm font-bold">The elder sign</h3>
          <Note>{ELDER_SIGN_NOTE}</Note>
        </div>
      </section>
      <ul className="grid gap-4 sm:grid-cols-2">
        {HORROR_IDS.map((id) => (
          <CreatureRow key={id} id={id} met={met.includes(id)} />
        ))}
      </ul>
      <section className="flex flex-col gap-3">
        <Eyebrow>Places</Eyebrow>
        <ul className="grid gap-3 sm:grid-cols-3">
          {PLACES.map((p) => (
            <li key={p.name}>
              <h3 className="text-sm font-bold">{p.name}</h3>
              <Note>{p.note}</Note>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
};

const FeatPage = () => {
  const earned = useMemo(() => earnedFeats(), []);
  const count = FEATS.filter((f) => earned.has(f.id)).length;
  return (
    <>
      <p className="text-sm">
        {count} of {FEATS.length} earned
      </p>
      <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {FEATS.map((f) => {
          const has = earned.has(f.id);
          return (
            <li key={f.id} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`mt-1 size-2.5 shrink-0 rotate-45 border ${has ? "border-gold bg-gold" : "border-muted-foreground"}`}
              />
              <div>
                <h3
                  className={`text-sm font-bold ${has ? "text-gold" : "text-muted-foreground"}`}
                >
                  {featName(f, has)}
                  {has && <span className="sr-only"> (earned)</span>}
                </h3>
                <Note>{f.note}</Note>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
};

type Page = "ships" | "creatures" | "feats" | "runs" | "pilots";

const PAGE_NOTE = {
  ships: "Four classes. Each beats one and fears one.",
  creatures: "What grew here.",
  feats: "Goals that outlive a run.",
  runs: "Your best five of each kind.",
  pilots: "What they left on the recorder.",
} satisfies Record<Page, string>;

const PageControl = ({
  page,
  setPage,
}: {
  page: Page;
  setPage: (p: Page) => void;
}) => (
  <RadioGroup
    $layout="segments"
    className="flex-wrap"
    aria-label="Codex page"
    value={page}
    onValueChange={(next) => setPage(next as Page)}
  >
    <RadioSegment value="ships">Ships</RadioSegment>
    <RadioSegment value="creatures">Creatures</RadioSegment>
    <RadioSegment value="feats">Feats</RadioSegment>
    <RadioSegment value="runs">Runs</RadioSegment>
    <RadioSegment value="pilots">Pilots</RadioSegment>
  </RadioGroup>
);

/** The hull that is chosen, on the two pages that have one. */
interface Chosen {
  hull: Archetype;
  setHull: (a: Archetype) => void;
}

const HullTabs = ({
  label,
  hull,
  setHull,
  children,
}: Chosen & { label: string; children: ReactNode }) => (
  <Tabs value={hull} onValueChange={(a) => setHull(a as Archetype)}>
    <TabsList activateOnFocus aria-label={label}>
      {ARCHETYPES.map((a) => (
        <TabsTrigger key={a} value={a} style={tint(CLASS_TINT[a])}>
          <span className="size-2 rounded-full bg-(--tint)" />
          {cap(a)}
        </TabsTrigger>
      ))}
    </TabsList>
    {children}
  </Tabs>
);

const ShipPage = ({ lvl, hull, setHull }: Chosen & { lvl: number }) => (
  <>
    <HullTabs label="Ship class" hull={hull} setHull={setHull}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        {ARCHETYPES.map((a) => (
          <TabsContent tabIndex={-1} key={a} value={a} className="flex-1">
            <ClassCard a={a} lvl={lvl} />
          </TabsContent>
        ))}
        <CounterWeb active={hull} onSelect={setHull} />
      </div>
    </HullTabs>
    <Growing a={hull} />
    <Progression lvl={lvl} />
  </>
);

const PilotPage = ({ say, ...chosen }: Chosen & { say: Audio["recall"] }) => (
  <HullTabs label="Pilot" {...chosen}>
    {ARCHETYPES.map((a) => (
      <TabsContent tabIndex={-1} key={a} value={a}>
        <PilotMemos hull={a} say={say} />
      </TabsContent>
    ))}
  </HullTabs>
);

// --- Panel ------------------------------------------------------------------
// ←/→ cycles rank from anywhere while the ship page is up. A focused rank or tab
// keeps its own arrow keys, so its focus ring and its choice move together.
const useRankKeys = (
  active: boolean,
  setLvl: (step: (n: number) => number) => void,
) => {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (document.activeElement?.matches('[role="radio"], [role="tab"]'))
        return;
      setLvl((n) =>
        Math.min(MAX_LEVEL, Math.max(1, n + (e.key === "ArrowRight" ? 1 : -1))),
      );
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [active, setLvl]);
};

/** How the shown page is worked, for whoever holds a pad or has keys. */
const useTip = (page: Page): string => {
  const lb = usePrompt("", BTN.LB);
  const rb = usePrompt("", BTN.RB);
  const swap = (what: string) => (lb ? ` ${lb} / ${rb} change ${what}.` : "");
  if (page === "pilots") return swap("pilot");
  if (page !== "ships") return "";
  // A finger has the rank buttons, and no arrow keys.
  return swap("class") || (isTouchPrimary() ? "" : " ←/→ change rank.");
};

/** What the codex is open at. It stays there until the next time. */
interface Place {
  readonly page: Page;
  readonly hull: Archetype;
}

const CodexPanel = ({
  store,
  place,
  say,
}: {
  store: DialogStore;
  place: Signal<Place>;
  say: Audio["recall"];
}) => {
  const open = useDialogOpen(store);
  const [lvl, setLvl] = useState(3);
  const { page, hull } = useSignal(place);
  const tip = useTip(page);
  const go = (to: Partial<Place>) => {
    place.val = { ...place.val, ...to };
  };
  const chosen: Chosen = { hull, setHull: (a) => go({ hull: a }) };
  useRankKeys(open && page === "ships", setLvl);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && store.close()}>
      <DialogContent $size="wide">
        <DialogHeader>
          <DialogTitle>Codex</DialogTitle>
          <DialogDescription>
            {PAGE_NOTE[page]}
            {tip}
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-wrap justify-between gap-2 pb-3">
          <PageControl page={page} setPage={(to) => go({ page: to })} />
          {page === "ships" && <RankControl lvl={lvl} setLvl={setLvl} />}
        </div>
        <DialogScroll data-pad-scroll className="flex flex-col gap-5">
          {page === "ships" && <ShipPage lvl={lvl} {...chosen} />}
          {page === "creatures" && <CreaturePage />}
          {page === "feats" && <FeatPage />}
          {page === "runs" && <BestRuns />}
          {page === "pilots" && <PilotPage say={say} {...chosen} />}
        </DialogScroll>
        <DialogFooter>
          <PadHints back="Close" />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export interface Codex {
  toggle: () => void;
  /** Opens at the page of this pilot. */
  showPilot: (hull: Archetype) => void;
  hide: () => void;
  isOpen: () => boolean;
}

export type CodexVoice = Pick<Audio, "recall" | "hush">;

export const mountCodex = ({ recall, hush }: CodexVoice): Codex => {
  const store = createDialogStore(false);
  const place = signal<Place>({ page: "ships", hull: "fighter" });
  let spoke = false;
  const say = (clip: string) => {
    spoke = true;
    recall(clip);
  };
  // A memo goes with its page. A line of the stage that still speaks does not.
  store.subscribe(() => {
    if (!store.isOpen() && spoke) hush();
    spoke = false;
  });
  mountReactDialog(<CodexPanel store={store} place={place} say={say} />);
  return {
    toggle: () => (store.isOpen() ? store.close() : store.open()),
    showPilot: (hull) => {
      place.val = { page: "pilots", hull };
      store.open();
    },
    hide: () => store.close(),
    isOpen: () => store.isOpen(),
  };
};
