// The map of the lore (src/story/lore.ts): who and what there is, from orbit down
// to the sleeper. Pick one to see how it stands to the others, and the lines and
// texts that tell it. `#lore/elder/stage/3` is the Elder, as a player of the
// stage mode knows it after stage 3.

import { Button } from "@ganymede/ui/components/button";
import { Slider } from "@ganymede/ui/components/slider";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@ganymede/ui/components/toggle-group";
import { tint } from "@ganymede/ui/lib/utils";
import tw from "@styled-cva/react";
import { useEffect, useRef, useState } from "react";
import {
  DEPTHS,
  isLine,
  knownBy,
  type Mode,
  type ProofId,
  proofsOf,
  RELATIONS,
  type Relation,
  THINGS,
  type Thing,
  type ThingId,
  toldIn,
  wordsOf,
} from "~/story/lore";
import { LINKS } from "~/story/plot";
import { CHAPTERS } from "~/story/relay";
import { clipOf, LINES, type Line, type LineId } from "~/ui/lines";
import { CLASS_TINT } from "~/ui/shipStats";
import { ARCHETYPES } from "~/world";

const IDS = Object.keys(THINGS) as ThingId[];
/** The last chapter: chapter 0, then one for each stage. */
const LAST = CHAPTERS.length;
const COLUMNS = 6;

interface View {
  readonly picked: ThingId | null;
  readonly mode: Mode;
  readonly chapter: number;
}

export const isLore = (hash: string): boolean => /^#lore(\/|$)/.test(hash);

export const viewOf = (hash: string): View => {
  const [, id, mode, chapter] = hash.split("/");
  const upTo = Number(chapter ?? LAST);
  return {
    picked: IDS.find((i) => i === id) ?? null,
    mode: mode === "stage" ? "stage" : "story",
    chapter: upTo >= 0 && upTo <= LAST ? Math.floor(upTo) : LAST,
  };
};

export const hashOf = ({ picked, mode, chapter }: View): string =>
  `#lore/${picked ?? ""}/${mode}/${chapter}`;

/** The hash with one chapter more or less known. */
export const chapterOn = (hash: string, by: number): string => {
  const view = viewOf(hash);
  const chapter = Math.min(LAST, Math.max(0, view.chapter + by));
  return hashOf({ ...view, chapter });
};

const KIND: Record<Thing["kind"], { tint: string; name: string }> = {
  power: { tint: "#ffb83f", name: "Power" },
  lock: { tint: "#c9a6ff", name: "Lock" },
  ship: { tint: "#e8e9ec", name: "Ship" },
  pilot: { tint: "#3fd8ff", name: "Pilot" },
  dead: { tint: "#a4a8b1", name: "Dead" },
  servant: { tint: "#f08a8a", name: "Servant" },
  thing: { tint: "#8fdcb0", name: "Thing" },
};

/** A pilot has the colour of the hull. */
const colourOf = (id: ThingId): string => {
  const hull = ARCHETYPES.find((a) => a === id);
  return hull ? CLASS_TINT[hull] : KIND[THINGS[id].kind].tint;
};

const touches = ({ from, to }: Relation, id: ThingId | null): boolean =>
  from === id || to === id;

// --- The map ----------------------------------------------------------------
interface Size {
  readonly w: number;
  readonly h: number;
}
type Point = readonly [x: number, y: number];

/** Half of a card, and the room round it where a line ends. */
const HALF = { w: 54, h: 17 } as const;
const GAP = 4;
/** How far a line bends, as a share of its length. So the two ways between two
 * cards do not lie on each other. */
const BEND = 0.14;

const centre = (id: ThingId, { w, h }: Size): Point => {
  const [depth, across] = THINGS[id].at;
  return [((across + 0.5) / COLUMNS) * w, ((depth + 0.5) / DEPTHS.length) * h];
};

/** Where a line from the middle of a card toward a point leaves the card. */
const rim = ([x, y]: Point, [tx, ty]: Point): Point => {
  const [dx, dy] = [tx - x, ty - y];
  const t = Math.min(
    (HALF.w + GAP) / Math.max(1e-6, Math.abs(dx)),
    (HALF.h + GAP) / Math.max(1e-6, Math.abs(dy)),
  );
  return [x + dx * t, y + dy * t];
};

const curve = ({ from, to }: Relation, size: Size) => {
  const [a, b] = [centre(from, size), centre(to, size)];
  const bend: Point = [
    (a[0] + b[0]) / 2 - (b[1] - a[1]) * BEND,
    (a[1] + b[1]) / 2 + (b[0] - a[0]) * BEND,
  ];
  const [start, end] = [rim(a, bend), rim(b, bend)];
  return `M${start} Q${bend} ${end}`;
};

const Tie = tw.path("fill-none transition-opacity", {
  variants: {
    $known: {
      told: "stroke-foreground/40",
      written: "stroke-foreground/40 [stroke-dasharray:4_4]",
      unknown: "opacity-0",
    },
    $focus: {
      on: "stroke-primary stroke-2",
      off: "opacity-15",
      none: "",
    },
  },
  compoundVariants: [
    { $known: "unknown", $focus: "on", class: "opacity-25" },
    { $known: "unknown", $focus: "off", class: "opacity-0" },
  ],
});

const Card = tw.button(
  [
    "absolute h-[34px] w-[108px] -translate-1/2 cursor-pointer rounded-md border px-1.5 text-center",
    "border-(--tint)/50 bg-card text-xs leading-tight text-(--tint) transition-opacity",
    "outline-none hover:border-(--tint) focus-visible:ring-2 focus-visible:ring-ring",
  ],
  {
    variants: {
      $state: {
        picked: "border-(--tint) bg-popover font-bold",
        near: "",
        far: "opacity-30",
        unknown: "border-dashed opacity-40",
      },
    },
  },
);

const useSize = () => {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  useEffect(() => {
    if (!box.current) return;
    const seen = new ResizeObserver(([{ contentRect: r }]) =>
      setSize({ w: r.width, h: r.height }),
    );
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);
  return { box, size };
};

const knownIn =
  ({ mode, chapter }: View) =>
  (r: Relation) =>
    knownBy(r, mode, chapter);

const stateOf = (id: ThingId, view: View) => {
  if (id === view.picked) return "picked";
  const mine = RELATIONS.filter((r) => touches(r, id));
  if (view.picked && !mine.some((r) => touches(r, view.picked))) return "far";
  const known = knownIn(view);
  return mine.some((r) => known(r) !== "unknown") ? "near" : "unknown";
};

const Ties = ({ view, size }: { view: View; size: Size }) => {
  const known = knownIn(view);
  const focus = (r: Relation) =>
    view.picked ? (touches(r, view.picked) ? "on" : "off") : "none";
  // The chosen ones are drawn last, so that they lie over the others.
  const ties = RELATIONS.toSorted(
    (a, b) => +touches(a, view.picked) - +touches(b, view.picked),
  );
  return (
    <svg className="absolute inset-0 size-full" aria-hidden="true">
      <defs>
        <marker
          id="lore-tip"
          viewBox="0 0 6 6"
          refX="5"
          refY="3"
          markerWidth="7"
          markerHeight="7"
          markerUnits="userSpaceOnUse"
          orient="auto"
        >
          <path d="M0 0L6 3L0 6Z" fill="context-stroke" />
        </marker>
      </defs>
      {ties.map((r) => (
        <Tie
          key={`${r.from} ${r.does} ${r.to}`}
          d={curve(r, size)}
          $known={known(r)}
          $focus={focus(r)}
          markerEnd="url(#lore-tip)"
        />
      ))}
    </svg>
  );
};

const LoreMap = ({
  view,
  onPick,
}: {
  view: View;
  onPick: (id: ThingId | null) => void;
}) => {
  const { box, size } = useSize();
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div
        ref={box}
        data-lore={size.w > 0 || undefined}
        className="relative h-full min-h-[560px] min-w-[690px]"
      >
        {DEPTHS.map((name, i) => (
          <div
            key={name}
            className="absolute inset-x-0 border-t px-2 py-1 text-2xs text-muted-foreground first:border-t-0"
            style={{ top: `${(i / DEPTHS.length) * 100}%` }}
          >
            {name}
          </div>
        ))}
        {size.w > 0 && <Ties view={view} size={size} />}
        {IDS.map((id) => {
          const [left, top] = centre(id, { w: 100, h: 100 });
          return (
            <Card
              key={id}
              type="button"
              $state={stateOf(id, view)}
              aria-pressed={id === view.picked}
              onClick={() => onPick(id === view.picked ? null : id)}
              style={{
                ...tint(colourOf(id)),
                left: `${left}%`,
                top: `${top}%`,
              }}
            >
              {THINGS[id].name}
            </Card>
          );
        })}
      </div>
    </div>
  );
};

// --- What is known of one thing ---------------------------------------------
let voice: HTMLAudioElement | null = null;
/** One clip at a time. */
const play = (id: LineId) => {
  const line: Line = LINES[id];
  const hull =
    line.hull ??
    CHAPTERS.find((c) => c.stage.name === line.stage.name)?.hull ??
    "fighter";
  voice?.pause();
  voice = new Audio(`assets/audio/voice/${clipOf(id, hull)}.ogg`);
  void voice.play();
};

const chapterName = (n: number): string =>
  n === 0 ? "Chapter 0" : `${n}. ${DEPTHS[n]}`;

/** Where a player finds it, in this mode. */
const placeOf = (id: ProofId, mode: Mode): string => {
  if (!isLine(id)) return id.startsWith("codex:") ? "Codex" : "Name of a stage";
  const told = toldIn(id, mode);
  if (told !== null) return `${chapterName(told)} · ${LINES[id].by}`;
  const other = toldIn(id, mode === "story" ? "stage" : "story");
  return other === null
    ? "Only to some pilots"
    : `Only in the ${mode === "story" ? "stage" : "story"} mode`;
};

const Small = tw.p`text-2xs text-muted-foreground`;

const Proof = ({ id, mode }: { id: ProofId; mode: Mode }) => {
  const leans = isLine(id)
    ? (LINKS[id] ?? []).flatMap(({ from }) => Object.keys(from))
    : [];
  return (
    <li className="flex items-start gap-2 border-l-2 py-0.5 pl-2">
      <div className="min-w-0 flex-1">
        <p className="text-xs">{wordsOf(id)}</p>
        <Small>
          {placeOf(id, mode)} · {id}
        </Small>
        {leans.length > 0 && <Small>Leans on {leans.join(", ")}</Small>}
      </div>
      {isLine(id) && (
        <Button
          $variant="outline"
          $size="sm"
          aria-label={`Play: ${wordsOf(id)}`}
          onClick={() => play(id)}
        >
          Play
        </Button>
      )}
    </li>
  );
};

const Name = ({
  id,
  onPick,
}: {
  id: ThingId;
  onPick: (id: ThingId) => void;
}) => (
  <button
    type="button"
    onClick={() => onPick(id)}
    style={tint(colourOf(id))}
    className="cursor-pointer font-semibold text-(--tint) hover:underline"
  >
    {THINGS[id].name}
  </button>
);

const HOW_KNOWN = {
  told: "",
  written: "Only written, no voice says it.",
  unknown: "Not known yet.",
} as const;

const Ways = ({
  relations,
  view,
  onPick,
}: {
  relations: readonly Relation[];
  view: View;
  onPick: (id: ThingId) => void;
}) =>
  relations.map((r) => {
    const how = HOW_KNOWN[knownBy(r, view.mode, view.chapter)];
    return (
      <section key={`${r.from} ${r.does} ${r.to}`} className="grid gap-1">
        <h3 className="text-sm">
          <Name id={r.from} onPick={onPick} /> {r.does}{" "}
          <Name id={r.to} onPick={onPick} />
        </h3>
        {how && <p className="text-2xs text-primary">{how}</p>}
        <ul className="grid gap-1">
          {proofsOf(r).map(([id]) => (
            <Proof key={id} id={id} mode={view.mode} />
          ))}
        </ul>
      </section>
    );
  });

const Legend = ({ view }: { view: View }) => {
  const known = RELATIONS.map(knownIn(view));
  const count = (how: string) => known.filter((k) => k === how).length;
  return (
    <>
      <h1 className="text-base font-bold">Lore</h1>
      <p className="text-xs text-muted-foreground">
        Pick a card to see how it stands to the others, and which words of the
        game tell it.
      </p>
      <ul className="grid gap-1 text-xs">
        <li>Solid: a voice tells it ({count("told")})</li>
        <li>Dashed: it is only written ({count("written")})</li>
        <li>Not drawn: not known yet ({count("unknown")})</li>
      </ul>
      <ul className="grid grid-cols-2 gap-1 text-xs">
        {Object.values(KIND).map(({ name, tint: colour }) => (
          <li key={name} style={tint(colour)} className="text-(--tint)">
            {name}
          </li>
        ))}
      </ul>
    </>
  );
};

const About = ({
  id,
  view,
  onPick,
}: {
  id: ThingId;
  view: View;
  onPick: (id: ThingId) => void;
}) => {
  const { name, what, kind } = THINGS[id];
  return (
    <>
      <div style={tint(colourOf(id))}>
        <h1 className="text-base font-bold text-(--tint)">{name}</h1>
        <p className="text-xs text-muted-foreground">
          {KIND[kind].name}. {what}
        </p>
      </div>
      <Ways
        relations={RELATIONS.filter((r) => touches(r, id))}
        view={view}
        onPick={onPick}
      />
    </>
  );
};

const Settings = ({
  view: { mode, chapter },
  set,
}: {
  view: View;
  set: (patch: Partial<View>) => void;
}) => (
  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 bg-card px-4 py-2">
    <ToggleGroup<Mode>
      aria-label="Mode"
      value={mode}
      onValueChange={(next) => set({ mode: next })}
    >
      <ToggleGroupItem value="story">Story</ToggleGroupItem>
      <ToggleGroupItem value="stage">Stage</ToggleGroupItem>
    </ToggleGroup>
    <div className="w-72">
      <Slider
        label="Known after"
        min={0}
        max={LAST}
        step={1}
        value={chapter}
        format={chapterName}
        onValueChange={(v) => set({ chapter: v })}
      />
    </div>
  </div>
);

export const Lore = ({ hash }: { hash: string }) => {
  const view = viewOf(hash);
  const set = (patch: Partial<View>) => {
    location.hash = hashOf({ ...view, ...patch });
  };
  const pick = (picked: ThingId | null) => set({ picked });
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Settings view={view} set={set} />
        <LoreMap view={view} onPick={pick} />
      </div>
      <aside
        key={view.picked}
        aria-label="About"
        className="grid max-h-[45%] shrink-0 auto-rows-max gap-4 overflow-y-auto bg-card p-4 lg:max-h-none lg:w-80"
      >
        {view.picked ? (
          <About id={view.picked} view={view} onPick={pick} />
        ) : (
          <Legend view={view} />
        )}
      </aside>
    </main>
  );
};
