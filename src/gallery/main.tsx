// The gallery: every asset of the game, one at a time, in the game's renderer,
// and the map of its lore.

import { Slider } from "@ganymede/ui/components/slider";
import {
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
import { type Camera, ZOOM_LIMITS, zoomBy } from "~/workbench/camera";
import {
  type Command,
  commandIn,
  listen,
  type Sheet,
} from "~/workbench/commands";
import { wireView } from "~/workbench/pointer";
import { KeyButton, NoGpu, Sheets } from "~/workbench/ui";
import { setOrbitPhase } from "~/world";
import { Bar, List } from "./browse";
import {
  type Acts,
  ALL,
  commandsFor,
  findable,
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
import { turnFrame } from "./turn";

const HIT_MS = 260;
/** The share of a stage that one key press flies over. */
const SEEK = 0.02;

/** The camera turns the asset from the way it lies in play. */
interface View extends Camera {
  exhibit: Exhibit;
  dial: number;
  paused: boolean;
  /** Hold the clock here, in ms, so a frame can be drawn again exactly. */
  still: number | null;
  hitAt: number;
}

const UNMOVED: Camera = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 };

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
    const { exhibit, dial, paused, still, hitAt } = view.current;
    if (still !== null) clock = still;
    else if (!paused) clock += t - last;
    last = t;
    const { world, x, y, passage } = exhibit.pose({
      dial,
      now: clock,
      hit: t - hitAt < HIT_MS,
    });
    setOrbitPhase(world.age);
    const { zoom, panX, panY } = view.current;
    const side = Math.min(canvas.width, canvas.height);
    const cellPx = (side / (exhibit.span || 200)) * zoom;
    renderer.setCamera(
      (x + 0.5) * cellPx - canvas.width / 2 - panX * side,
      (y + 0.5) * cellPx - canvas.height / 2 - panY * side,
    );
    const frame = overlay.build({
      cellPx,
      now: clock,
      world,
      passage,
      showHp: false,
    });
    turnFrame(frame, view.current);
    renderer.render(frame, clock / 1000, CAMERA_IDENTITY);
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(raf);
};

const Controls = ({
  state: { exhibit, dial, zoom, paused },
  set,
  acts,
  command,
}: Pick<Desk, "state" | "set" | "acts" | "command">) => {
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
        min={ZOOM_LIMITS[0]}
        max={ZOOM_LIMITS[1]}
        step={0.05}
        value={zoom}
        format={(v) => `${v.toFixed(2)}×`}
        onValueChange={(v) => acts.zoom(v / zoom)}
      />
      <div className="flex gap-2">
        <KeyButton command={command("play")}>
          {paused ? "Play" : "Pause"}
        </KeyButton>
        {exhibit.hittable && (
          <KeyButton command={command("hit")}>Hit</KeyButton>
        )}
        <KeyButton command={command("home")}>Reset</KeyButton>
      </div>
    </section>
  );
};

interface Desk {
  state: View;
  /** The state of this moment, also between two renders. */
  view: { readonly current: View };
  set: (patch: Partial<View>) => void;
  acts: Acts;
  command: (id: string) => Command;
}

const Assets = ({ state, view, set, acts, command }: Desk) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  const latest = useRef(set);
  latest.current = set;

  useEffect(() => {
    if (!canvas.current) return;
    const loop = startLoop(canvas.current, view);
    loop.catch((e) => setError(e instanceof Error ? e.message : String(e)));
    const letGo = wireView(canvas.current, {
      camera: () => view.current,
      move: (patch) => latest.current(patch),
    });
    return () => {
      letGo();
      void loop.then((stop) => stop()).catch(() => {});
    };
  }, [view]);

  const flight = flightOf(state.exhibit);
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <canvas
            ref={canvas}
            className="absolute inset-0 h-full w-full cursor-grab touch-none data-dragging:cursor-grabbing"
            onDoubleClick={acts.home}
          />
          {error && (
            <div className="absolute inset-0">
              <NoGpu tool="gallery" reason={error} />
            </div>
          )}
        </div>
        <Controls state={state} set={set} acts={acts} command={command} />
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
  const view = useRef(state);
  // Two drags can come before one render, and the second needs the first.
  const set = (patch: Partial<View>) => {
    view.current = { ...view.current, ...patch };
    setState(view.current);
    // A copied link, or a reload, opens at the same stop.
    if (patch.dial !== undefined)
      history.replaceState(null, "", dialHash(view.current, patch.dial));
  };
  useEffect(() => {
    const onHash = () => {
      view.current = { ...view.current, ...fromHash(), ...UNMOVED };
      setState(view.current);
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  return { state, view, set };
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

const useDesk = (active: string) => {
  const { state, view, set } = useView();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => matching(query), [query]);
  const field = useRef<HTMLInputElement>(null);
  // A step leaves no entry behind, so Back goes to the last place picked.
  const walk = (to: Place | undefined) => to && location.replace(`#${to.id}`);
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
        : stepDial({ state: view.current, set }, by),
    zoom: (factor) => set(zoomBy(view.current, factor)),
    play: () => set({ paused: !view.current.paused, still: null }),
    hit: () => set({ hitAt: performance.now() }),
    home: () => set(UNMOVED),
    show: setSheet,
    // A phone shows no list.
    filter: () =>
      field.current?.checkVisibility()
        ? field.current.focus()
        : setSheet("palette"),
  };
  const filter = { field, query, set: setQuery };
  return { state, view, set, acts, sheet, setSheet, shown, filter };
};

const dialOf = (lore: boolean, exhibit: Exhibit): string | undefined => {
  if (lore) return "Known after";
  return flightOf(exhibit) ? "Way flown" : exhibit.dial?.label;
};

const watchHash = (changed: () => void) => {
  addEventListener("hashchange", changed);
  return () => removeEventListener("hashchange", changed);
};

const HINTS = [["Double-click", "reset the view"]] as const;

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
  const latest = useRef(commands);
  latest.current = commands;
  useEffect(() => listen(() => latest.current), []);
  const command = (id: string) => commandIn(commands, id);
  const [find, help] = [command("palette"), command("help")];
  const place = PLACES.find((p) => p.id === active);
  useEffect(() => {
    document.title = `${place?.name} · ${place?.group} — Ganymede gallery`;
  }, [place]);
  return (
    <div className="flex h-full w-full phone:flex-col">
      <List {...{ active, shown, filter, acts, find, help }} />
      <Bar place={place} acts={acts} find={find} />
      {lore ? <Lore hash={hash} /> : <Assets {...desk} command={command} />}
      <Sheets
        sheet={sheet}
        onSheet={setSheet}
        commands={commands}
        found={findable(commands, acts.go)}
        hints={HINTS}
      />
    </div>
  );
};

createRoot(document.getElementById("ui-root") as HTMLElement).render(<App />);
