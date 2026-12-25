// The gallery: every asset of the game, one at a time, in the game's renderer.

import { Button } from "@ganymede/ui/components/button";
import { Slider } from "@ganymede/ui/components/slider";
import { useEffect, useRef, useState } from "react";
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

const HIT_MS = 260;
const ZOOM = { min: 0.25, max: 6 } as const;

interface View {
  exhibit: Exhibit;
  dial: number;
  zoom: number;
  paused: boolean;
  hitAt: number;
}

const fromHash = (): Exhibit =>
  EXHIBITS.find((e) => e.id === location.hash.slice(1)) ?? EXHIBITS[0];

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
    const { exhibit, dial, zoom, paused, hitAt } = view.current;
    if (!paused) clock += t - last;
    last = t;
    const { world, x, y } = exhibit.pose({
      dial,
      now: clock,
      hit: t - hitAt < HIT_MS,
    });
    setOrbitPhase(world.age);
    const side = Math.min(canvas.width, canvas.height);
    const cellPx = (side / (exhibit.span || 200)) * zoom;
    renderer.setCamera(
      (x + 0.5) * cellPx - canvas.width / 2,
      (y + 0.5) * cellPx - canvas.height / 2,
    );
    const frame = overlay.build({ cellPx, now: clock, world, showHp: false });
    renderer.render(frame, clock / 1000, CAMERA_IDENTITY);
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(raf);
};

const GROUPS = [...new Set(EXHIBITS.map((e) => e.group))];

const List = ({
  active,
  onPick,
}: {
  active: Exhibit;
  onPick: (e: Exhibit) => void;
}) => (
  <nav
    aria-label="Assets"
    className="max-h-40 w-full shrink-0 overflow-y-auto bg-card p-3 sm:max-h-none sm:w-52"
  >
    {GROUPS.map((group) => (
      <section key={group} className="mb-4">
        <h2 className="mb-1 px-2 text-xs text-muted-foreground">{group}</h2>
        {EXHIBITS.filter((e) => e.group === group).map((e) => (
          <button
            key={e.id}
            type="button"
            aria-current={e === active}
            onClick={() => onPick(e)}
            className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-accent aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground"
          >
            {e.name}
          </button>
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
        <Button onClick={() => set({ paused: !paused })}>
          {paused ? "Play" : "Pause"}
        </Button>
        {exhibit.hittable && (
          <Button onClick={() => set({ hitAt: performance.now() })}>Hit</Button>
        )}
      </div>
    </section>
  );
};

const App = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  const [state, setState] = useState<View>(() => ({
    exhibit: fromHash(),
    dial: 0,
    zoom: 1,
    paused: false,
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
    const onHash = () =>
      setState((s) => ({ ...s, exhibit: fromHash(), dial: 0, zoom: 1 }));
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  const { exhibit, zoom } = state;
  return (
    <div className="flex h-full w-full flex-col sm:flex-row">
      <List
        active={exhibit}
        onPick={(e) => {
          location.hash = e.id;
        }}
      />
      <main className="relative min-h-0 min-w-0 flex-1">
        <canvas
          ref={canvas}
          className="absolute inset-0 h-full w-full"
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
      </main>
    </div>
  );
};

createRoot(document.getElementById("ui-root") as HTMLElement).render(<App />);
