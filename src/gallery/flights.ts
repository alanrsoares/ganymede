// The stages, flown. Each one is an exhibit with a timeline: go to any point,
// watch from there, and move what stands on it (timeline.tsx).

import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  DEFAULT_GRID_H,
  initArcadeWorld,
  SCROLL_FIELD_W,
  STAGES,
  type StageScript,
  stageTravelled,
  type World,
} from "~/world";
import { syncField } from "~/world/field";
import { spare, weave } from "./autopilot";
import { type Exhibit, VOID } from "./exhibits";

/** Cells of stage between two kept worlds. */
const STEP = 5;
const MAX_GENS = 30_000;
/** Ticks for one picture at most, after the page was away. */
const MAX_TICKS = 8;

export interface Flight extends Exhibit {
  /** The stage as it stands in the source. */
  readonly source: StageScript;
  /** Fly `script` from now on, from wherever the flight is. */
  fly(script: StageScript): void;
  /** Go to a share of the stage's length. */
  seek(share: number): void;
  /** The share of the stage's length that is flown. */
  share(): number;
}

const inOrder = <T extends { readonly at: number }>(items: readonly T[] = []) =>
  items.toSorted((a, b) => a.at - b.at);

/** The world every `STEP` cells of the stage. */
export const flown = (script: StageScript): readonly World[] => {
  const stage = {
    ...script,
    cruise: undefined,
    entries: inOrder(script.entries),
    structures: inOrder(script.structures),
  };
  const config = buildRunConfig("fighter", "normal", "stage", stage);
  const kept: World[] = [];
  let world = initArcadeWorld(5, config);
  for (let i = 0; i < MAX_GENS; i++) {
    const next = kept.length * STEP;
    if (next > (script.length ?? 0)) break;
    if (stageTravelled(world) >= next) kept.push(world);
    else world = weave(spare(world));
  }
  syncField(VOID);
  // Their blasts are timed by a clock that is not the gallery's.
  return kept.map((w) => ({ ...w, bursts: { ...w.bursts, items: [] } }));
};

const createFlight = (source: StageScript, i: number): Flight => {
  const length = source.length ?? 1;
  let kept: readonly World[] = [];
  let world: World | null = null;
  let clock: number | null = null;
  const share = () => (world ? Math.min(1, stageTravelled(world) / length) : 0);
  const seek = (to: number) => {
    if (kept.length === 0) kept = flown(source);
    world = kept[Math.round(to * (kept.length - 1))];
    clock = null;
  };
  return {
    id: `stage-${i + 1}`,
    group: "Stages",
    name: source.name,
    span: DEFAULT_GRID_H,
    source,
    seek,
    share,
    fly(script) {
      const here = share();
      kept = flown(script);
      seek(here);
    },
    pose({ now }) {
      if (!world) seek(0);
      let w = world ?? VOID;
      clock ??= now;
      const gen = 1000 / w.config.tempo;
      const due = Math.floor((now - clock) / gen);
      for (let n = 0; n < Math.min(due, MAX_TICKS); n++)
        w = weave(spare(w), now);
      clock += due * gen;
      world = w;
      syncField(VOID);
      return {
        world,
        x: SCROLL_FIELD_W / 2,
        y: w.scrollY + DEFAULT_GRID_H / 2,
      };
    },
  };
};

export const FLIGHTS: readonly Flight[] = STAGES.map(createFlight);
