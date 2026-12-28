// The bodies that a match draws, built before it begins. The bosses and the
// pilots' own hulls are most of the work, and a match needs one of each.

import { inSlices } from "~/engine/slices";
import { SHIP_CLASSES } from "~/hull/catalog";
import { GREAT_HORRORS, LESSER_LORDS } from "~/hull/horrors";
import { HULL_IDS, type HullId, tiersOf } from "~/hull/ids";
import type { Cast, Renderer } from "~/render/gpu";
import { bodyOf } from "~/render/overlay/ships";
import type { Loader } from "~/ui/loader";
import type { World } from "~/world";
import { isTitle } from "./title";

const allTiers = (ids: readonly HullId[]): Cast["hulls"] =>
  ids.flatMap((id) => tiersOf(id).map((tier) => [id, tier] as const));

const BOSSES: readonly HullId[] = [...GREAT_HORRORS, ...LESSER_LORDS];
const SMALL = HULL_IDS.filter((id) => !BOSSES.includes(id));

export const castOf = (world: World): Cast => {
  const { run } = world.config;
  const pilot = run?.playerArchetype ?? null;
  // Nothing dies or changes behind the title.
  if (isTitle(world)) return { hulls: world.ships.items.map(bodyOf), pilot };
  const { boss, flips = [], entries = [] } = run?.stage ?? {};
  const bosses = [boss, ...[...flips, ...entries].map((e) => e.mini)].flatMap(
    (b) => b?.skin ?? [],
  );
  const fly = run ? [...SMALL, ...bosses] : SHIP_CLASSES;
  return { hulls: allTiers(fly), pilot };
};

export type Curtain = ReturnType<typeof createCurtain>;

/** Holds a match back until its bodies are there. */
export const createCurtain = (
  { missing }: Pick<Renderer, "missing">,
  loader: Loader,
) => {
  let of: World["config"] | null = null;
  let busy = false;
  const raise = async (world: World): Promise<void> => {
    of = world.config;
    const jobs = missing(castOf(world));
    if (jobs.length === 0) return;
    busy = true;
    loader.at(0);
    try {
      await inSlices(jobs, loader.at);
    } finally {
      busy = false;
      loader.done();
    }
  };
  return {
    raise,
    /** Build them with no loader, behind a page. The page is drawn first. */
    prepare: async (world: World): Promise<void> => {
      await new Promise((done) => setTimeout(done, 100));
      await inSlices(missing(castOf(world)));
    },
    /** Ask on each frame: a new match lowers it. */
    isDown: (world: World): boolean => {
      if (!busy && world.config !== of) void raise(world);
      return busy;
    },
  };
};
