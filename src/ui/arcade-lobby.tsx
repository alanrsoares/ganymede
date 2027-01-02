// The lobby, "Who goes down": four pilots, and the plan of the run. It opens on
// the last choice (flightPlan.ts) with the focus on "Start run", so a run is two
// presses from the title. A phone keeps the plan behind "Change". Sibling to
// setup.tsx (autobattle).

import { Button } from "@ganymede/ui/components/button";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { Kv } from "~/drydock/env";
import { hullSilhouettePath } from "~/hull/silhouette";
import { lastFall } from "~/runtime/lastFlight";
import { placeOf } from "~/runtime/report";
import {
  ARCHETYPES,
  type ArcadeDifficulty,
  type Archetype,
  type MatchConfig,
  type RunConfig,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_THREE,
  STAGES,
  type StageScript,
} from "~/world";
import { ARCADE_TIERS } from "~/world/tuning";
import {
  type Choice,
  ChoiceGroup,
  createDialogStore,
  DialogShell,
  type DialogStore,
  MenuSection,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import {
  DIFFICULTIES,
  type FlightPlan,
  flyable,
  keepPlan,
  keptPlan,
  type RunFormat,
} from "./flightPlan";
import { boardOf, topScores } from "./highscores";
import { BothPaths } from "./hullForm";
import { metCreature, metPaths, stageReached } from "./progress";
import { CLASS_TINT } from "./shipStats";

// The hull's top-down silhouette in its class tint — the arcade picker's glyph.
const HullGlyph = ({ a }: { a: Archetype }) => (
  <svg
    viewBox="0 0 24 24"
    className="size-9 shrink-0 sm:size-12 phone:size-9"
    aria-hidden="true"
  >
    <path
      d={hullSilhouettePath(a)}
      fill={`${CLASS_TINT[a]}3a`}
      stroke={CLASS_TINT[a]}
      strokeWidth="1.4"
    />
  </svg>
);

// Arcade tempo runs a touch faster than the autobattle default — one ship, so
// the field can move quicker without becoming unreadable.
const ARCADE_TEMPO = 52;

/** The day on the pilot's own calendar, as a number: every zone's 1 May is one. */
export const dayOf = (now: Date): number =>
  Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;

/**
 * The MatchConfig for a pilot run with the chosen hull + difficulty tier.
 * The arena run is the wave survival mode; the stage run is the scroller, which
 * has no wave director — its enemies come from the stage, so its difficulty is
 * authored rather than adaptive. The daily run is an arena run that today deals.
 */
export const buildRunConfig = (
  archetype: Archetype,
  difficulty: ArcadeDifficulty,
  shape: RunFormat = "arena",
  stage: StageScript = STAGE_ONE,
): MatchConfig & { readonly run: RunConfig } => {
  const tier = ARCADE_TIERS[difficulty];
  // A stage is one pilot against one hostile force: a second enemy team would
  // spend the stage fighting the first one, which reads as somebody else's war
  // rather than a wave coming at you.
  const enemyTeams = shape === "stage" ? ["orange"] : ["orange", "emerald"];
  return {
    teams: enemyTeams.length + 1, // the player's team plus its opposition
    initialShips: 0,
    reinforceRate: 0,
    tempo: ARCADE_TEMPO,
    reinforceGens: 0,
    format: shape === "stage" ? "scroll" : "arcade",
    run: {
      playerRole: "pilot",
      difficulty,
      playerTeam: "cyan",
      playerArchetype: archetype,
      victory: { kind: "none" },
      defeat: { kind: "lives", count: tier.lives },
      ...(shape === "stage"
        ? { stage }
        : {
            waves: {
              intermissionMinGens: tier.intermissionGens,
              spawn: tier.spawn,
            },
          }),
      ...(shape === "daily" ? { daily: dayOf(new Date()) } : {}),
      enemyTeams,
    },
  };
};

export interface Lobby {
  show: () => void;
  hide: () => void;
  isOpen: () => boolean;
}

export interface LobbyOpts {
  startHidden?: boolean;
  /** Called when the player dismisses the dialog (✕ / Escape / backdrop). */
  onClose?: () => void;
  /** Raise the codex above the lobby, at the page of this pilot. */
  onCodex?: (hull: Archetype) => void;
}

const SHAPES: readonly Choice<RunFormat>[] = [
  { value: "stage", title: "Stage", blurb: "Down into the moon" },
  { value: "arena", title: "Arena", blurb: "Open field · rising waves" },
  { value: "daily", title: "Daily", blurb: "New waves every day" },
];

const HULL_BLURB: Record<Archetype, string> = {
  scout: "Fastest · light armor",
  fighter: "Balanced · rapid fire",
  heavy: "Armored · mines · fuel support",
  interceptor: "Nimble · guided missiles",
};

/** The one sentence of each pilot. */
export const PERSON: Record<Archetype, string> = {
  scout: "Afraid. Goes anyway.",
  fighter: "Has done this before.",
  heavy: "Wants to bring somebody home.",
  interceptor: "Counts everything.",
};

/** Who the pilot is, and where the last one of that hull fell. */
const About = ({ hull }: { hull: Archetype }) => {
  const fell = lastFall(hull);
  return (
    <>
      {PERSON[hull]}
      {fell && (
        <span className="block text-xs leading-snug">
          The last one fell in {placeOf(fell)}.
        </span>
      )}
    </>
  );
};

const pilotChoices = (): readonly Choice<Archetype>[] =>
  ARCHETYPES.map((a) => ({
    value: a,
    title: a,
    said: <About hull={a} />,
    blurb: HULL_BLURB[a],
    tint: CLASS_TINT[a],
    icon: <HullGlyph a={a} />,
  }));

// Stages are authored, so a tier there sets lives and aim assist, not waves.
const tierBlurb = (key: ArcadeDifficulty, shape: RunFormat): string => {
  const tier = ARCADE_TIERS[key];
  if (shape !== "stage") return tier.blurb;
  return `${tier.lives} lives · ${key === "hard" ? "no aim assist" : "aim assist"}`;
};

// The late subtitles give the story away, so until the pilot has been that far
// the lobby says less.
const UNFLOWN: Readonly<Record<string, string>> = {
  [STAGE_THREE.name]: `The light is close now. It moves when you do.`,
  [STAGE_FOUR.name]: "No chart shows this place. You have orders for it.",
};

/** A boss has no name here until the pilot has met it. */
const endOf = ({ boss, entries }: StageScript, storage?: Kv) => {
  if (!boss) return `${entries.length} waves`;
  const hidden = boss.skin && !metCreature(boss.skin, storage);
  return hidden ? undefined : boss.name;
};

export const stageBlurb = (
  st: StageScript,
  reached: number,
  storage?: Kv,
): string => {
  const unflown = STAGES.indexOf(st) >= reached ? UNFLOWN[st.name] : undefined;
  return [unflown ?? st.subtitle, endOf(st, storage)]
    .filter(Boolean)
    .join(" · ");
};

const stageChoices = (reached: number): readonly Choice<string>[] =>
  STAGES.map((st, i) => ({
    value: st.name,
    title: `${i + 1}. ${st.name}`,
    blurb: stageBlurb(st, reached),
  }));

const stageNamed = (name: string): StageScript =>
  STAGES.find((st) => st.name === name) ?? STAGE_ONE;

const difficultyChoices = (
  shape: RunFormat,
): readonly Choice<ArcadeDifficulty>[] =>
  DIFFICULTIES[shape].map((key) => ({
    value: key,
    title: ARCADE_TIERS[key].label,
    blurb: tierBlurb(key, shape),
  }));

/** The plan in a few words, for a phone that keeps the rest behind "Change". */
export const planInShort = ({
  shape,
  stage,
  difficulty,
}: FlightPlan): string => {
  if (shape === "daily") return "Daily";
  const where =
    shape === "stage" ? `Stage ${STAGES.indexOf(stage) + 1}` : "Arena";
  return `${where} · ${ARCADE_TIERS[difficulty].label}`;
};

interface PageProps {
  plan: FlightPlan;
  change: (part: Partial<FlightPlan>) => void;
  className?: string;
}

/** Large text can put a card below the edge, but not the chosen one. */
const showChosen = (page: HTMLElement | null) =>
  page?.querySelector("[data-checked]")?.scrollIntoView({ block: "nearest" });

export const Pilots = ({ plan, change, className = "" }: PageProps) => (
  <div ref={showChosen} className={`flex flex-col gap-5 ${className}`}>
    <MenuSection title="Pilot" className="grow">
      <ChoiceGroup
        label="Pilot"
        value={plan.hull}
        choices={pilotChoices()}
        onSelect={(hull) => change({ hull })}
        className="grow grid-cols-1 short:grid-cols-2"
      />
    </MenuSection>
    {/* Only a campaign is long enough to choose a path. A phone has the bodies
        in the codex. */}
    {plan.shape === "stage" && metPaths() && (
      <MenuSection title="What it can become" className="phone:hidden">
        <BothPaths hull={plan.hull} className="lg:grid-cols-2" />
      </MenuSection>
    )}
  </div>
);

const Plan = ({
  plan: { shape, stage, ...plan },
  change,
  className = "",
}: PageProps) => (
  <div
    className={`grid content-start gap-5 short:grid-cols-2 short:gap-y-1.5 ${className}`}
  >
    <MenuSection title="Flight plan">
      <ChoiceGroup
        label="Flight plan"
        value={shape}
        choices={SHAPES}
        onSelect={(next) => change({ shape: next })}
        className="grid-cols-3"
      />
    </MenuSection>
    {shape === "stage" && (
      <MenuSection
        title="Starting stage"
        className="short:col-start-2 short:row-span-2 short:row-start-1"
      >
        <ChoiceGroup
          label="Starting stage"
          value={stage.name}
          choices={stageChoices(stageReached())}
          onSelect={(name) => change({ stage: stageNamed(name) })}
          className="grid-cols-1 short:grid-cols-2"
        />
      </MenuSection>
    )}
    {shape !== "daily" && (
      <MenuSection title="Difficulty">
        <ChoiceGroup
          label="Difficulty"
          value={plan.difficulty}
          choices={difficultyChoices(shape)}
          onSelect={(difficulty) => change({ difficulty })}
          className={shape === "stage" ? "grid-cols-3" : "grid-cols-2"}
        />
      </MenuSection>
    )}
  </div>
);

/** Two halves on a wide screen. A phone has one page at a time. */
const HALVES =
  "grid gap-x-5 [column-span:all] sm:grid-cols-[9fr_8fr] phone:grid-cols-1";

/** The line over "Start run". */
const PlanLine = ({
  plan,
  best,
  turn,
  onCodex,
}: {
  plan: FlightPlan;
  best: number;
  /** The button to the other page of a phone. */
  turn: {
    label: string;
    run: () => void;
    ref: RefObject<HTMLButtonElement | null>;
  };
  onCodex: () => void;
}) => (
  <div className={HALVES}>
    <div className="flex flex-wrap items-center gap-2 sm:col-start-2 phone:col-start-1">
      <p className="mr-auto hidden phone:block">{planInShort(plan)}</p>
      <p className="mr-auto text-muted-foreground tabular-nums phone:hidden">
        {best > 0 && `Best ${best.toLocaleString()}`}
      </p>
      <div className="ml-auto flex gap-2">
        <span className="hidden phone:contents">
          <Button $variant="outline" ref={turn.ref} onClick={turn.run}>
            {turn.label}
          </Button>
        </span>
        <Button $variant="outline" onClick={onCodex}>
          Codex
        </Button>
      </div>
    </div>
  </div>
);

const usePlan = () => {
  const [plan, setPlan] = useState(keptPlan);
  const change = (part: Partial<FlightPlan>) => {
    const next = flyable({ ...plan, ...part });
    setPlan(next);
    keepPlan(next);
  };
  return [plan, change] as const;
};

const LobbyView = ({
  store,
  onStart,
  onClose,
  onCodex,
}: {
  store: DialogStore;
  onStart: (config: MatchConfig) => void;
  onClose: () => void;
  onCodex: (hull: Archetype) => void;
}) => {
  const [plan, change] = usePlan();
  // On a phone the plan is a page of its own. A wide screen shows both.
  const [planning, setPlanning] = useState(false);
  const turn = useRef<HTMLButtonElement>(null);
  const open = useDialogOpen(store);
  useEffect(() => {
    if (open) setPlanning(false);
  }, [open]);
  // At the press, and not before: a daily run asks for the day.
  const config = () =>
    buildRunConfig(plan.hull, plan.difficulty, plan.shape, plan.stage);
  const start = () => {
    store.close();
    onStart(config());
  };
  const close = (way: string) => {
    if (planning && way === "escape-key") {
      setPlanning(false);
      turn.current?.focus(); // what had it goes away with the page
      return;
    }
    store.close();
    onClose();
  };
  return (
    <DialogShell
      store={store}
      title="Who goes down"
      onClose={close}
      focusAction
      page={planning ? "plan" : "pilots"}
      aside={
        <PlanLine
          plan={plan}
          best={topScores(boardOf(config().run))[0]?.score ?? 0}
          turn={{
            label: planning ? "Back" : "Change",
            run: () => setPlanning(!planning),
            ref: turn,
          }}
          onCodex={() => onCodex(plan.hull)}
        />
      }
      action={{ label: "Start run", run: start }}
      wide
    >
      <div className={HALVES}>
        <Pilots
          plan={plan}
          change={change}
          className={planning ? "phone:hidden" : ""}
        />
        <Plan
          plan={plan}
          change={change}
          className={planning ? "" : "phone:hidden"}
        />
      </div>
    </DialogShell>
  );
};

export const mountArcadeLobby = (
  onStart: (config: MatchConfig) => void,
  opts: LobbyOpts = {},
): Lobby => {
  const store = createDialogStore(!opts.startHidden);
  mountReactDialog(
    <LobbyView
      store={store}
      onStart={onStart}
      onClose={() => opts.onClose?.()}
      onCodex={(hull) => opts.onCodex?.(hull)}
    />,
  );
  return {
    show: () => store.open(),
    hide: () => store.close(),
    isOpen: () => store.isOpen(),
  };
};
