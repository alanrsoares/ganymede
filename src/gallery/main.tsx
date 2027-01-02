// The gallery: every asset of the game, one at a time, in the game's renderer,
// and the map of its lore.

import { Button } from "@ganymede/ui/components/button";
import { Slider } from "@ganymede/ui/components/slider";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import {
  CAMERA_IDENTITY,
  createRenderer,
  loadCycleTextures,
} from "~/render/gpu";
import { acquireGpu } from "~/render/gpu-context";
import { createOverlay } from "~/render/overlay";
import { createQualityStore } from "~/render/quality";
import { setOrbitPhase } from "~/world";
import { EXHIBITS, type Exhibit } from "./exhibits";
import { FLIGHTS } from "./flights";
import { isLore, Lore } from "./lore";
import { Timeline } from "./timeline";
import { type Turn, turnFrame } from "./turn";

const ALL: readonly Exhibit[] = [...EXHIBITS, ...FLIGHTS];
const HIT_MS = 260;
const ZOOM = { min: 0.25, max: 6 } as const;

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

const GROUPS = [...new Set(ALL.map((e) => e.group))];

const Entry = ({
  id,
  name,
  active,
}: {
  id: string;
  name: string;
  active: string;
}) => (
  <a
    href={`#${id}`}
    aria-current={id === active}
    className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-accent aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground"
  >
    {name}
  </a>
);

const List = ({ active }: { active: string }) => (
  <nav
    aria-label="Assets"
    className="max-h-40 w-full shrink-0 overflow-y-auto bg-card p-3 sm:max-h-none sm:w-52"
  >
    <section className="mb-4">
      <h2 className="mb-1 px-2 text-xs text-muted-foreground">Story</h2>
      <Entry id="lore" name="Lore" active={active} />
    </section>
    {GROUPS.map((group) => (
      <section key={group} className="mb-4">
        <h2 className="mb-1 px-2 text-xs text-muted-foreground">{group}</h2>
        {ALL.filter((e) => e.group === group).map((e) => (
          <Entry key={e.id} id={e.id} name={e.name} active={active} />
        ))}
      </section>
    ))}
  </nav>
);

const Controls = ({
  state: { exhibit, dial, zoom, paused },
  set,
}: {
  state: View;
  set: (patch: Partial<View>) => void;
}) => {
  const last = (exhibit.dial?.steps ?? 2) - 1;
  return (
    <section
      aria-label="Controls"
      className="absolute right-3 bottom-3 flex w-64 flex-col gap-3 rounded-lg bg-card p-3"
    >
      <h1 className="text-sm font-bold">{exhibit.name}</h1>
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
        <Button onClick={() => set({ paused: !paused, still: null })}>
          {paused ? "Play" : "Pause"}
        </Button>
        {exhibit.hittable && (
          <Button onClick={() => set({ hitAt: performance.now() })}>Hit</Button>
        )}
      </div>
    </section>
  );
};

const Assets = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  const [state, setState] = useState<View>(() => ({
    ...fromHash(),
    ...UNMOVED,
    hitAt: Number.NEGATIVE_INFINITY,
  }));
  const view = useRef(state);
  view.current = state;
  const set = (patch: Partial<View>) => setState((s) => ({ ...s, ...patch }));

  useEffect(() => {
    if (!canvas.current) return;
    const loop = startLoop(canvas.current, view);
    loop.catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => void loop.then((stop) => stop()).catch(() => {});
  }, []);

  useEffect(() => {
    const onHash = () => setState((s) => ({ ...s, ...fromHash(), ...UNMOVED }));
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  const { exhibit, zoom } = state;
  const flight = FLIGHTS.find((f) => f === exhibit);
  return (
    <>
      <List active={exhibit.id} />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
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
            onDoubleClick={() => set(UNMOVED)}
            onWheel={(e) =>
              set({
                zoom: Math.min(
                  ZOOM.max,
                  Math.max(ZOOM.min, zoom * Math.exp(-e.deltaY * 0.002)),
                ),
              })
            }
          />
          {error && (
            <p role="alert" className="absolute inset-x-0 top-1/2 text-center">
              {error}
            </p>
          )}
          <Controls state={state} set={set} />
        </div>
        {flight && (
          <Timeline key={flight.id} flight={flight} start={state.dial} />
        )}
      </main>
    </>
  );
};

const watchHash = (changed: () => void) => {
  addEventListener("hashchange", changed);
  return () => removeEventListener("hashchange", changed);
};

const App = () => {
  const hash = useSyncExternalStore(watchHash, () => location.hash);
  return (
    <div className="flex h-full w-full flex-col sm:flex-row">
      {isLore(hash) ? (
        <>
          <List active="lore" />
          <Lore hash={hash} />
        </>
      ) : (
        <Assets />
      )}
    </div>
  );
};

createRoot(document.getElementById("ui-root") as HTMLElement).render(<App />);
