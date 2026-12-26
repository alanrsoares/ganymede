// Arcade lobby: a streamlined pre-run screen that picks a ship archetype and
// launches a pilot-first wave-survival run. Sibling to setup.tsx (autobattle);
// shares the same dialog chrome. Also shows the persisted best runs for
// the selected difficulty (see ui/highscores.ts).

import { useEffect, useState } from "react";
import { hullSilhouettePath } from "~/hull/silhouette";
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
import { type Board, boardOf, type HighScore, topScores } from "./highscores";
import { BothPaths } from "./hullForm";
import { stageReached } from "./progress";
import { CLASS_TINT } from "./shipStats";

// The hull's top-down silhouette in its class tint — the arcade picker's glyph.
const HullGlyph = ({ a }: { a: Archetype }) => (
  <svg
    viewBox="0 0 24 24"
    className="h-6 w-6 sm:h-7 sm:w-7 shrink-0"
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

/** Which shape of run the lobby launches. */
export type RunFormat = "arena" | "stage" | "daily";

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

const HULLS: readonly Choice<Archetype>[] = ARCHETYPES.map((a) => ({
  value: a,
  title: a,
  blurb: HULL_BLURB[a],
  tint: CLASS_TINT[a],
  icon: <HullGlyph a={a} />,
}));

// A stage run ends at the last boss, so it has no Endless tier.
const DIFFICULTIES: Record<RunFormat, readonly ArcadeDifficulty[]> = {
  arena: ["easy", "normal", "hard", "endless"],
  stage: ["easy", "normal", "hard"],
  // One board a day, so one difficulty.
  daily: ["normal"],
};

// Stages are authored, so a tier there sets lives and aim assist, not waves.
const tierBlurb = (key: ArcadeDifficulty, shape: RunFormat): string => {
  const tier = ARCADE_TIERS[key];
  if (shape !== "stage") return tier.blurb;
  return `${tier.lives} lives · ${key === "hard" ? "no aim assist" : "aim assist"}`;
};

// One banked run: rank, points, and the wave or stage/kills it got there on, glyphed
// with the hull that flew it.
const ScoreRow = ({
  rank,
  run,
  shape,
}: {
  rank: number;
  run: HighScore;
  shape: RunFormat;
}) => (
  <li className="flex min-w-0 items-center gap-2 text-2xs text-muted-foreground tabular-nums">
    <span className="w-4 shrink-0">{rank + 1}</span>
    <HullGlyph a={run.archetype} />
    <span className="text-xs font-bold text-foreground">
      {run.score.toLocaleString()}
    </span>
    <span className="ml-auto">
      {shape === "stage" ? "stage" : "wave"} {run.wave} · {run.kills} kills
    </span>
  </li>
);

// Best runs for the selected tier. Absent until there is something to show —
// an empty board is just noise above the launch button.
const ScoreBoard = ({
  runs,
  shape,
}: {
  runs: readonly HighScore[];
  shape: RunFormat;
}) =>
  runs.length === 0 ? null : (
    <MenuSection title={shape === "daily" ? "Best runs today" : "Best runs"}>
      <ol className="flex flex-col gap-1.5">
        {runs.map((run, i) => (
          <ScoreRow
            key={`${run.at}-${run.score}`}
            rank={i}
            run={run}
            shape={shape}
          />
        ))}
      </ol>
    </MenuSection>
  );

// The late subtitles give the story away, so until the pilot has been that far
// the lobby says less. The last boss goes unnamed too.
const UNFLOWN: Readonly<Record<string, string>> = {
  [STAGE_THREE.name]: `The light is close now. It moves when you do. · ${STAGE_THREE.boss?.name}`,
  [STAGE_FOUR.name]: "No chart shows this place. You have orders for it.",
};

export const stageBlurb = (st: StageScript, reached: number): string => {
  const unflown = STAGES.indexOf(st) >= reached ? UNFLOWN[st.name] : undefined;
  if (unflown) return unflown;
  const boss = st.boss?.name ?? `${st.entries.length} waves`;
  return st.subtitle ? `${st.subtitle} · ${boss}` : boss;
};

const stageChoices = (reached: number): readonly Choice<string>[] =>
  STAGES.map((st, i) => ({
    value: st.name,
    title: `${i + 1}. ${st.name}`,
    blurb: stageBlurb(st, reached),
  }));

const stageNamed = (name: string): StageScript =>
  STAGES.find((st) => st.name === name) ?? STAGE_ONE;

const StagePicker = ({
  stage,
  onSelect,
}: {
  stage: StageScript;
  onSelect: (stage: StageScript) => void;
}) => (
  <MenuSection title="Starting stage">
    <ChoiceGroup
      label="Starting stage"
      value={stage.name}
      choices={stageChoices(stageReached())}
      onSelect={(name) => onSelect(stageNamed(name))}
      className="grid-cols-1"
    />
  </MenuSection>
);

const difficultyChoices = (
  shape: RunFormat,
): readonly Choice<ArcadeDifficulty>[] =>
  DIFFICULTIES[shape].map((key) => ({
    value: key,
    title: ARCADE_TIERS[key].label,
    blurb: tierBlurb(key, shape),
  }));

// Re-read every time the lobby opens: the run that just ended was banked by the
// loop between the two openings.
const useTopRuns = (store: DialogStore, board: Board): readonly HighScore[] => {
  const [runs, setRuns] = useState<readonly HighScore[]>([]);
  const open = useDialogOpen(store);
  useEffect(() => setRuns(open ? topScores(board) : []), [open, board]);
  return runs;
};

const LobbyView = ({
  store,
  onStart,
  onClose,
}: {
  store: DialogStore;
  onStart: (config: MatchConfig) => void;
  onClose: () => void;
}) => {
  const [selected, setSelected] = useState<Archetype>(ARCHETYPES[1]); // fighter
  const [difficulty, setDifficulty] = useState<ArcadeDifficulty>("normal");
  const [shape, setShape] = useState<RunFormat>("stage");
  const [stage, setStage] = useState<StageScript>(STAGE_ONE);
  const config = () => buildRunConfig(selected, difficulty, shape, stage);
  const runs = useTopRuns(store, boardOf(config().run));
  const pickShape = (next: RunFormat) => {
    setShape(next);
    if (!DIFFICULTIES[next].includes(difficulty)) setDifficulty("normal");
  };
  const start = () => {
    store.close();
    onStart(config());
  };
  const close = () => {
    store.close();
    onClose();
  };
  return (
    <DialogShell
      store={store}
      title="Arcade"
      subtitle="Pilot one ship. Fly down into the moon, or hold the arena against rising waves."
      onClose={close}
      action={{ label: "Start run", run: start }}
      wide
    >
      <MenuSection title="Flight plan">
        <ChoiceGroup
          label="Flight plan"
          value={shape}
          choices={SHAPES}
          onSelect={pickShape}
          className="grid-cols-3"
        />
      </MenuSection>
      {shape === "stage" && <StagePicker stage={stage} onSelect={setStage} />}
      <MenuSection title="Ship">
        <ChoiceGroup
          label="Ship"
          value={selected}
          choices={HULLS}
          onSelect={setSelected}
          // Two in a row, while the longest name fits.
          className="grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))]"
        />
      </MenuSection>
      {/* Only a campaign is long enough to choose a path. */}
      {shape === "stage" && (
        <MenuSection title="What it can become">
          {/* A short screen keeps the names and drops the notes. */}
          <BothPaths
            hull={selected}
            className="short:grid-cols-2 short:[&_p]:hidden"
          />
        </MenuSection>
      )}
      {shape !== "daily" && (
        <MenuSection title="Difficulty">
          <ChoiceGroup
            label="Difficulty"
            value={difficulty}
            choices={difficultyChoices(shape)}
            onSelect={setDifficulty}
            className={shape === "stage" ? "grid-cols-3" : "grid-cols-2"}
          />
        </MenuSection>
      )}
      <ScoreBoard runs={runs} shape={shape} />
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
    />,
  );
  return {
    show: () => store.open(),
    hide: () => store.close(),
    isOpen: () => store.isOpen(),
  };
};
