// The gallery: every asset of the game, one at a time, in the game's renderer,
// and the map of its lore.

import { Button } from "@ganymede/ui/components/button";
import { Slider } from "@ganymede/ui/components/slider";
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import {
  CAMERA_IDENTITY,
  createRenderer,
  loadCycleTextures,
} from "~/render/gpu";
import { acquireGpu } from "~/render/gpu-context";
import { createOverlay } from "~/render/overlay";
import { createQualityStore } from "~/render/quality";
import { chordOf, isTaken } from "~/ui/chords";
import { setOrbitPhase } from "~/world";
import { Bar, KeySheet, Keys, List, Palette } from "./browse";
import {
  type Acts,
  ALL,
  type Command,
  commandsFor,
  groupFrom,
  matching,
  PLACES,
  type Place,
  stepFrom,
} from "./commands";
import type { Exhibit } from "./exhibits";
import { FLIGHTS } from "./flights";
import { chapterOn, isLore, Lore } from "./lore";
import { seekTo, Timeline } from "./timeline";
import { type Turn, turnFrame } from "./turn";

const HIT_MS = 260;
const ZOOM = { min: 0.25, max: 6, step: 1.15 } as const;
/** The share of a stage that one key press flies over. */
const SEEK = 0.02;

interface View {
  exhibit: Exhibit;
  dial: number;
  zoom: number;
  /** How far the view has been dragged, in cells, so a zoom keeps its place. */
  pan: readonly [number, number];
  turn: Turn;
  paused: boolean;
  /** Hold the clock here, in ms, so a frame can be drawn again exactly. */
  still: number | null;
  hitAt: number;
}

const UNMOVED = {
  zoom: 1,
  pan: [0, 0],
  turn: { yaw: 0, pitch: 0 },
} as const;
const TURN_RATE = 0.008; // radians per pixel, as in the drydock

/** `#elder`, or `#elder/0.5/1200` for its dial halfway at 1.2 s, held still. */
const fromHash = () => {
  const [id, dial, ms] = location.hash.slice(1).split("/");
  const still = ms ? Number(ms) : null;
  return {
    exhibit: ALL.find((e) => e.id === id) ?? ALL[0],
    dial: Number(dial) || 0,
    still,
    paused: still !== null,
  };
};

/** The same place, with its dial at `dial`. */
const dialHash = ({ exhibit, still }: View, dial: number): string =>
  [`#${exhibit.id}`, Number(dial.toFixed(4)), still ?? []].flat().join("/");

/** The last stop of its dial, counted from 0. */
const lastStop = ({ dial }: Exhibit): number => (dial?.steps ?? 2) - 1;

const flightOf = (exhibit: Exhibit) => FLIGHTS.find((f) => f === exhibit);

/** Canvas pixels per world cell. */
const cellSize = (canvas: HTMLCanvasElement, { exhibit, zoom }: View): number =>
  (Math.min(canvas.width, canvas.height) / (exhibit.span || 200)) * zoom;

/** The view after a drag of (dx, dy) CSS pixels: it turns the asset, or with
 * Shift moves it, as in the drydock. */
const dragged = (
  canvas: HTMLCanvasElement,
  view: View,
  dx: number,
  dy: number,
  pan: boolean,
): View => {
  if (!pan) {
    const { yaw, pitch } = view.turn;
    return {
      ...view,
      turn: { yaw: yaw - dx * TURN_RATE, pitch: pitch - dy * TURN_RATE },
    };
  }
  const cells =
    canvas.width / canvas.clientWidth / Math.max(1e-6, cellSize(canvas, view));
  const [x, y] = view.pan;
  return { ...view, pan: [x - dx * cells, y - dy * cells] };
};

/** Draw whatever `view` holds, every frame, until the returned stop is called. */
const startLoop = async (
  canvas: HTMLCanvasElement,
  view: { readonly current: View },
): Promise<() => void> => {
  const gpu = await acquireGpu(canvas);
  const { textureView, sampler } = await loadCycleTextures(gpu.device);
  const quality = createQualityStore("high");
  const renderer = createRenderer(gpu, canvas, textureView, sampler, quality);
  const overlay = createOverlay();
  new ResizeObserver(() => renderer.resize()).observe(canvas);
  renderer.resize();

  let clock = 0;
  let last = performance.now();
  let raf = 0;
  const draw = (t: number) => {
    const { exhibit, dial, pan, turn, paused, still, hitAt } = view.current;
    if (still !== null) clock = still;
    else if (!paused) clock += t - last;
    last = t;
    const { world, x, y, passage } = exhibit.pose({
      dial,
      now: clock,
      hit: t - hitAt < HIT_MS,
    });
    setOrbitPhase(world.age);
    const cellPx = cellSize(canvas, view.current);
    renderer.setCamera(
      (x + pan[0] + 0.5) * cellPx - canvas.width / 2,
      (y + pan[1] + 0.5) * cellPx - canvas.height / 2,
    );
    const frame = overlay.build({
      cellPx,
      now: clock,
      world,
      passage,
      showHp: false,
    });
    turnFrame(frame, turn);
    renderer.render(frame, clock / 1000, CAMERA_IDENTITY);
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(raf);
};

const zoomed = (zoom: number): number =>
  Math.min(ZOOM.max, Math.max(ZOOM.min, zoom));

const Controls = ({
  state: { exhibit, dial, zoom, paused },
  set,
  acts,
}: {
  state: View;
  set: (patch: Partial<View>) => void;
  acts: Acts;
}) => {
  const last = lastStop(exhibit);
  return (
    <section
      aria-label="Controls"
      className="absolute right-3 bottom-3 flex w-80 flex-col gap-3 rounded-lg bg-card p-3 max-sm:static max-sm:w-full max-sm:rounded-none"
    >
      <header className="max-sm:hidden">
        <p className="text-2xs text-muted-foreground">{exhibit.group}</p>
        <h1 className="text-sm font-bold">{exhibit.name}</h1>
      </header>
      {exhibit.dial && (
        <Slider
          label={exhibit.dial.label}
          min={0}
          max={last}
          step={1}
          value={Math.round(dial * last)}
          format={(v) => `${v + (last < 5 ? 1 : 0)}`}
          onValueChange={(v) => set({ dial: v / last })}
        />
      )}
      <Slider
        label="Zoom"
        min={ZOOM.min}
        max={ZOOM.max}
        step={0.05}
        value={zoom}
        format={(v) => `${v.toFixed(2)}×`}
        onValueChange={(v) => set({ zoom: v })}
      />
      <div className="flex gap-2">
        <Button $variant="outline" $size="sm" onClick={acts.play}>
          {paused ? "Play" : "Pause"} <Keys chord="space" />
        </Button>
        {exhibit.hittable && (
          <Button $variant="outline" $size="sm" onClick={acts.hit}>
            Hit <Keys chord="h" />
          </Button>
        )}
        <Button $variant="outline" $size="sm" onClick={acts.reset}>
          Reset <Keys chord="0" />
        </Button>
      </div>
    </section>
  );
};

interface Desk {
  state: View;
  setState: Dispatch<SetStateAction<View>>;
  set: (patch: Partial<View>) => void;
  acts: Acts;
}

const Assets = ({ state, setState, set, acts }: Desk) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  const view = useRef(state);
  view.current = state;

  useEffect(() => {
    if (!canvas.current) return;
    const loop = startLoop(canvas.current, view);
    loop.catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => void loop.then((stop) => stop()).catch(() => {});
  }, []);

  const flight = flightOf(state.exhibit);
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <canvas
            ref={canvas}
            className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing"
            onPointerDown={(e) =>
              e.currentTarget.setPointerCapture(e.pointerId)
            }
            onPointerMove={(e) => {
              const el = e.currentTarget;
              const { movementX: dx, movementY: dy, shiftKey } = e;
              if (el.hasPointerCapture(e.pointerId))
                setState((s) => dragged(el, s, dx, dy, shiftKey));
            }}
            onDoubleClick={acts.reset}
            onWheel={({ deltaY }) =>
              setState((s) => ({
                ...s,
                zoom: zoomed(s.zoom * Math.exp(-deltaY * 0.002)),
              }))
            }
          />
          {error && (
            <p role="alert" className="absolute inset-x-0 top-1/2 text-center">
              {error}
            </p>
          )}
        </div>
        <Controls state={state} set={set} acts={acts} />
      </div>
      {flight && (
        <Timeline key={flight.id} flight={flight} start={state.dial} />
      )}
    </main>
  );
};

/** What is open, and how to change it. */
const useView = () => {
  const [state, setState] = useState<View>(() => ({
    ...fromHash(),
    ...UNMOVED,
    hitAt: Number.NEGATIVE_INFINITY,
  }));
  useEffect(() => {
    const onHash = () => setState((s) => ({ ...s, ...fromHash(), ...UNMOVED }));
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  const set = (patch: Partial<View>) => {
    setState((s) => ({ ...s, ...patch }));
    // A copied link, or a reload, opens at the same stop.
    if (patch.dial !== undefined)
      history.replaceState(null, "", dialHash(state, patch.dial));
  };
  return { state, setState, set };
};

const stepDial = ({ state, set }: Pick<Desk, "state" | "set">, by: 1 | -1) => {
  const { exhibit, dial } = state;
  const flight = flightOf(exhibit);
  if (flight) seekTo(flight, flight.share() + by * SEEK);
  else {
    const last = lastStop(exhibit);
    const to = Math.round(dial * last) + by;
    set({ dial: Math.min(last, Math.max(0, to)) / last });
  }
};

type Sheet = "palette" | "keys" | null;

const useDesk = (active: string) => {
  const { state, setState, set } = useView();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => matching(query), [query]);
  const field = useRef<HTMLInputElement>(null);
  // A step leaves no entry behind, so Back goes to the last place picked.
  const walk = (to: Place | undefined) => to && location.replace(`#${to.id}`);
  const find = () => setSheet((s) => (s === "palette" ? null : "palette"));
  const acts: Acts = {
    go(id) {
      setQuery("");
      location.hash = id;
    },
    step: (by) => walk(stepFrom(shown, active, by)),
    stepGroup: (by) => walk(groupFrom(shown, active, by)),
    stepDial: (by) =>
      active === "lore"
        ? location.replace(chapterOn(location.hash, by))
        : stepDial({ state, set }, by),
    stepZoom: (by) =>
      setState((s) => ({ ...s, zoom: zoomed(s.zoom * ZOOM.step ** by) })),
    play: () => set({ paused: !state.paused, still: null }),
    hit: () => set({ hitAt: performance.now() }),
    reset: () => set(UNMOVED),
    find,
    // A phone shows no list.
    filter: () =>
      field.current?.checkVisibility() ? field.current.focus() : find(),
    help: () => setSheet("keys"),
  };
  const filter = { field, query, set: setQuery };
  return { state, setState, set, acts, sheet, setSheet, shown, filter };
};

/** One listener for all the keys. An element that used the key has said so. */
const useKeys = (commands: readonly Command[]) => {
  const latest = useRef(commands);
  latest.current = commands;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const chord = chordOf(e);
      const command = latest.current.find((c) => c.keys?.includes(chord));
      if (!command || e.defaultPrevented || isTaken(e, command.always)) return;
      e.preventDefault();
      if (!command.off && (command.repeats || !e.repeat)) command.run();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
};

const dialOf = (lore: boolean, exhibit: Exhibit): string | undefined => {
  if (lore) return "Known after";
  return flightOf(exhibit) ? "Way flown" : exhibit.dial?.label;
};

const watchHash = (changed: () => void) => {
  addEventListener("hashchange", changed);
  return () => removeEventListener("hashchange", changed);
};

const App = () => {
  const hash = useSyncExternalStore(watchHash, () => location.hash);
  const lore = isLore(hash);
  // The state follows the hash one event later, so the hash names the place.
  const active = lore ? "lore" : fromHash().exhibit.id;
  const desk = useDesk(active);
  const { state, acts, sheet, setSheet, shown, filter } = desk;
  const { exhibit, paused } = state;
  const commands = commandsFor(
    {
      lore,
      dial: dialOf(lore, exhibit),
      hittable: !lore && !!exhibit.hittable,
      paused,
    },
    acts,
  );
  useKeys(commands);
  const place = PLACES.find((p) => p.id === active);
  useEffect(() => {
    document.title = `${place?.name} · ${place?.group} — Ganymede gallery`;
  }, [place]);
  const dialog = (name: Sheet) => ({
    open: sheet === name,
    onOpenChange: (open: boolean) => setSheet(open ? name : null),
    commands,
  });
  return (
    <div className="flex h-full w-full phone:flex-col">
      <List active={active} shown={shown} filter={filter} acts={acts} />
      <Bar place={place} acts={acts} />
      {lore ? <Lore hash={hash} /> : <Assets {...desk} />}
      <Palette {...dialog("palette")} go={acts.go} />
      <KeySheet {...dialog("keys")} />
    </div>
  );
};

createRoot(document.getElementById("ui-root") as HTMLElement).render(<App />);
