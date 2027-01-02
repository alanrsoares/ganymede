// The timeline of a stage: its length from left to right, its width from top to
// bottom, and on it all that the stage holds. Drag along it to go to a point,
// drag an item to move it, and write the result into world/stages.ts.

import { Button } from "@ganymede/ui/components/button";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { CLASS_TINT } from "~/ui/shipStats";
import {
  SCROLL_FIELD_W,
  type StageEntry,
  type StageScript,
  type StageStructure,
} from "~/world";
import type { Flight } from "./flights";
import { type Move, movesOf } from "./stageSource";

const SNAP = { at: 10, x: 5 } as const;
/** Cells after an item comes in, when it is well in view. */
const IN_VIEW = 90;

type Item = Pick<Move, "list" | "index">;
type Thing = StageEntry | StageStructure;

const clamp = (v: number, max: number, snap: number) =>
  Math.min(max, Math.max(0, Math.round(v / snap) * snap));

const thingAt = (script: StageScript, { list, index }: Item) =>
  script[list]?.[index];

const moved = (
  script: StageScript,
  { list, index }: Item,
  at: number,
  x: number,
): StageScript => {
  const place = {
    at: clamp(at, script.length ?? 0, SNAP.at),
    x: clamp(x, SCROLL_FIELD_W, SNAP.x),
  };
  return {
    ...script,
    [list]: script[list]?.map((t, i) => (i === index ? { ...t, ...place } : t)),
  };
};

const describe = (thing: Thing): string => {
  const place = `At ${thing.at}, ${thing.x} across`;
  if ("kind" in thing) return `${place} · ${thing.kind}`;
  const { count, hull, level, shape, path, emitter, fort, calls, drop } = thing;
  return [
    place,
    fort?.name ?? `${count} ${hull}, rank ${level}`,
    count > 1 && shape,
    path,
    emitter,
    calls && `calls ${calls.name}`,
    drop && `leaves ${drop}`,
  ]
    .filter(Boolean)
    .join(" · ");
};

const Marker = ({
  thing,
  length,
  picked,
  ...on
}: {
  thing: Thing;
  length: number;
  picked: boolean;
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onFocus: () => void;
}) => {
  const structure = "kind" in thing;
  const shape = structure
    ? "size-4 rounded-full border-2 border-muted-foreground"
    : thing.fort
      ? "size-4"
      : "size-3 rounded-full";
  return (
    <button
      type="button"
      aria-label={describe(thing)}
      aria-pressed={picked}
      title={describe(thing)}
      className={`absolute -translate-1/2 cursor-move touch-none outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-gold ${shape}`}
      style={{
        left: `${(thing.at / length) * 100}%`,
        top: `${(thing.x / SCROLL_FIELD_W) * 100}%`,
        background: structure ? undefined : CLASS_TINT[thing.hull],
      }}
      {...on}
    />
  );
};

/** Where the script says that the scroll stops. */
const Stops = ({ script, length }: { script: StageScript; length: number }) =>
  script.flips?.map(({ at, banner }) => (
    <div
      key={at}
      title={`At ${at} the scroll stops: ${banner}`}
      className="absolute inset-y-0 border-l-2 border-dashed border-destructive"
      style={{ left: `${(at / length) * 100}%` }}
    />
  ));

const Playhead = ({ flight }: { flight: Flight }) => {
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      if (line.current) line.current.style.left = `${flight.share() * 100}%`;
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [flight]);
  return (
    <div
      ref={line}
      className="pointer-events-none absolute inset-y-0 w-px bg-primary"
    />
  );
};

/** Only the dev server can write to the source. */
const CAN_WRITE = typeof __BUILD__ === "undefined";

const write = async (stage: string, moves: readonly Move[]) => {
  const res = await fetch("/api/stages", {
    method: "POST",
    body: JSON.stringify({ stage, moves }),
  });
  const { error } = await res.json();
  return error ? `Not written: ${error}.` : "Written to stages.ts.";
};

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-SNAP.at, 0],
  ArrowRight: [SNAP.at, 0],
  ArrowUp: [0, -SNAP.x],
  ArrowDown: [0, SNAP.x],
};

/** The script on the timeline, and the ways to change it. */
const useEdits = (flight: Flight, go: (share: number) => void) => {
  const { source } = flight;
  const [script, setScript] = useState(source);
  const [picked, setPicked] = useState<Item | null>(null);
  const show = (thing: Thing | undefined) =>
    thing && go((thing.at + IN_VIEW) / (source.length ?? 1));
  const fly = (next: StageScript, item: Item | null) => {
    setScript(next);
    flight.fly(next);
    if (item) show(thingAt(next, item));
  };
  return {
    script,
    picked,
    pick(item: Item) {
      setPicked(item);
      show(thingAt(script, item));
    },
    /** While the item is under the pointer, only its mark moves. */
    drag: (item: Item, at: number, x: number) =>
      setScript(moved(script, item, at, x)),
    drop: (item: Item) => fly(script, item),
    nudge(item: Item, e: KeyboardEvent) {
      const by = ARROWS[e.key];
      const thing = thingAt(script, item);
      if (!by || !thing) return;
      e.preventDefault();
      fly(moved(script, item, thing.at + by[0], thing.x + by[1]), item);
    },
    undo: () => fly(source, null),
  };
};

const Footer = ({
  script,
  moves,
  thing,
  onUndo,
}: {
  script: StageScript;
  moves: readonly Move[];
  thing: Thing | null | undefined;
  onUndo: () => void;
}) => {
  // What the last write said holds until the next change.
  const [note, setNote] = useState({ text: "", script });
  const say = (text: unknown) => setNote({ text: String(text), script });
  return (
    <div className="mt-3 flex min-h-9 flex-wrap items-center gap-3 text-xs">
      <p className="min-w-0 flex-1 text-muted-foreground" role="status">
        {(note.script === script && note.text) ||
          (thing ? describe(thing) : `${script.name}, ${script.length} cells`)}
      </p>
      {moves.length > 0 && (
        <>
          <Button $variant="outline" onClick={onUndo}>
            Undo all
          </Button>
          {CAN_WRITE && (
            <Button onClick={() => write(script.name, moves).then(say, say)}>
              Write {moves.length} to stages.ts
            </Button>
          )}
        </>
      )}
    </div>
  );
};

/** Go to a share of the stage. The page loads again after a write, and the hash
 * brings it back here. */
export const seekTo = (flight: Flight, share: number) => {
  const to = Math.min(1, Math.max(0, share));
  flight.seek(to);
  history.replaceState(null, "", `#${flight.id}/${to.toFixed(3)}`);
};

/** The pointer's place on the rail, as shares of its two sides. */
const placeOf = (e: PointerEvent, rail: HTMLElement | null) => {
  const box = rail?.getBoundingClientRect() ?? new DOMRect(0, 0, 1, 1);
  return {
    along: (e.clientX - box.left) / box.width,
    across: (e.clientY - box.top) / box.height,
  };
};

export const Timeline = ({
  flight,
  start,
}: {
  flight: Flight;
  /** The share of the stage to open at. */
  start: number;
}) => {
  const length = flight.source.length ?? 1;
  const rail = useRef<HTMLDivElement>(null);
  const go = (share: number) => seekTo(flight, share);
  const edits = useEdits(flight, go);
  const { script, picked } = edits;
  useEffect(() => flight.seek(start), [flight, start]);

  const scrub = (e: PointerEvent) => go(placeOf(e, rail.current).along);
  const items = (["structures", "entries"] as const).flatMap((list) =>
    (script[list] ?? []).map((t, index) => ({ t, item: { list, index } })),
  );
  return (
    <section aria-label="Timeline" className="shrink-0 bg-card p-4">
      <div
        ref={rail}
        className="relative h-32 touch-none rounded bg-background"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          scrub(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e);
        }}
      >
        <Stops script={script} length={length} />
        {items.map(({ t, item }) => (
          <Marker
            key={`${item.list}-${item.index}`}
            thing={t}
            length={length}
            picked={picked?.list === item.list && picked.index === item.index}
            onFocus={() => edits.pick(item)}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              e.stopPropagation();
              const { along, across } = placeOf(e, rail.current);
              edits.drag(item, along * length, across * SCROLL_FIELD_W);
            }}
            onPointerUp={() => edits.drop(item)}
            onKeyDown={(e) => edits.nudge(item, e)}
          />
        ))}
        <Playhead flight={flight} />
      </div>
      <Footer
        script={script}
        moves={movesOf(flight.source, script)}
        thing={picked && thingAt(script, picked)}
        onUndo={edits.undo}
      />
    </section>
  );
};
