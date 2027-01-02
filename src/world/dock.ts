// The soft dock: a pad, or the pilot's home base, takes hold of a pilot who lets
// go of the stick over it, and carries the ship along with it. Any push on the
// stick ends the hold and throws the ship clear. The arena only: a stage has
// none of these bodies to rest on. What a dock gives does not depend on the
// hold (tick/interactions/field.ts).

import { deltaX, deltaY, within, wrapX, wrapY } from "./math";
import {
  BASE_MAX_HP,
  BOOST_MULT,
  CENTER_PAD_RADIUS,
  centerPadPhase,
  cruiseFor,
  HOME_RADIUS,
  shipRadius,
} from "./tuning";
import {
  baseByName,
  CENTER_PAD,
  type DockId,
  HEAL_PADS,
  type LightCycle,
  type Mutable,
  type Pad,
  type World,
} from "./types";

const TAKE_GENS = 24; // to close on a ship
const LET_GO_GENS = 9; // to open again
const DRAW = 0.16; // share of the way to the berth, each gen, in a full hold
/** Short of BUFF_GENS, so the hull does not take the shape of a real boost. */
export const LAUNCH_GENS = 14;
/** Room between the star of the center pad and a hull that rests beside it. */
const STAR_BERTH = 1.5;
/** A hold reaches further than the place where it can begin, or the drift of a
 * fast hull would break it. */
const HOLD_REACH = 1.5;

type Keys = World["controlKeys"];

/** The stick is centred, whichever device it is on. */
export const isAtEase = (k: Keys): boolean =>
  !k.sx && !k.sy && k.left === k.right && k.up === k.down;

const PLACES: readonly DockId[] = ["home", "center", "heal0", "heal1"];

/** Where a dock is now. The ring turns, so read it again on each tick. */
export const dockSpot = (
  at: DockId,
  { colorName }: Pick<LightCycle, "colorName">,
): Pad | null => {
  if (at === "center") return CENTER_PAD;
  if (at === "heal0") return HEAL_PADS[0];
  if (at === "heal1") return HEAL_PADS[1];
  const home = baseByName.get(colorName);
  return home ? { x: home.x, y: home.y, r: HOME_RADIUS } : null;
};

const canRest = (
  at: DockId,
  s: LightCycle,
  baseHp: World["baseHp"],
): boolean => {
  if (at === "home" && (baseHp[s.colorName] ?? 0) <= 0) return false;
  // A heal pad gives no fuel, so a dead engine would never leave it.
  if (at.startsWith("heal") && s.fuel <= 0) return false;
  const spot = dockSpot(at, s);
  const reach = s.dock?.at === at ? HOLD_REACH : 1;
  return spot !== null && within(s.x, s.y, spot.x, spot.y, spot.r * reach);
};

/** The way from a ship to its berth: the middle of the dock, or the near side of
 * the star, which is solid. */
const toBerth = (at: DockId, s: LightCycle, spot: Pad): [number, number] => {
  const [dx, dy] = [deltaX(s.x, spot.x), deltaY(s.y, spot.y)];
  if (at !== "center") return [dx, dy];
  const d = Math.hypot(dx, dy) || 1;
  const off = CENTER_PAD_RADIUS + shipRadius(s.level) + STAR_BERTH;
  return [dx * (1 - off / d), dy * (1 - off / d)];
};

const letGo = (s: Mutable<LightCycle>, steps: number): void => {
  if (!s.dock) return;
  const hold = s.dock.hold - steps / LET_GO_GENS;
  s.dock = hold > 0 ? { ...s.dock, hold } : undefined;
};

/** Out of the hold at full speed: the inertial model would take a second to get
 * there from rest. */
const launch = (s: Mutable<LightCycle>, steps: number): void => {
  if (!s.dock) return;
  if (s.dock.hold === 1) s.boostTime = Math.max(s.boostTime, LAUNCH_GENS);
  const speed =
    cruiseFor(s.archetype, s.level) * (s.boostTime > 0 ? BOOST_MULT : 1);
  s.vx = s.dx * speed;
  s.vy = s.dy * speed;
  letGo(s, steps);
};

/** Take hold of the pilot's ship, carry it, or let it go. */
export const holdAtDock = (
  world: World,
  baseHp: World["baseHp"],
  s: Mutable<LightCycle>,
  steps: number,
): void => {
  const piloted = s.id === world.controlledShipId;
  if (!piloted) {
    letGo(s, steps);
    return;
  }
  const resting = isAtEase(world.controlKeys) || s.fuel <= 0;
  if (!resting) {
    launch(s, steps);
    return;
  }
  const at = [...(s.dock ? [s.dock.at] : []), ...PLACES].find((id) =>
    canRest(id, s, baseHp),
  );
  const spot = at && dockSpot(at, s);
  if (!at || !spot) {
    letGo(s, steps);
    return;
  }
  const from = s.dock?.at === at ? s.dock.hold : 0;
  const hold = Math.min(1, from + steps / TAKE_GENS);
  const [dx, dy] = toBerth(at, s, spot);
  const k = 1 - (1 - DRAW * hold) ** steps;
  s.x = wrapX(s.x + dx * k);
  s.y = wrapY(s.y + dy * k);
  s.dock = { at, hold };
};

export type Feed = "hp" | "fuel" | "shield" | "base";

/** What a dock can give. */
export const givesOf = ({ age }: World, at: DockId): readonly Feed[] => {
  if (at === "home") return ["fuel", "shield", "base"];
  return at === "center" ? [centerPadPhase(age)] : ["hp"];
};

/** What the ship in a dock, or its base, still takes from it. */
export const feedsOf = (world: World, s: LightCycle): readonly Feed[] => {
  if (!s.dock) return [];
  const wants: Record<Feed, boolean> = {
    hp: s.hp < s.maxHp,
    fuel: s.fuel < s.maxFuel,
    shield: s.shield < s.maxShield,
    base: (world.baseHp[s.colorName] ?? 0) < BASE_MAX_HP,
  };
  return givesOf(world, s.dock.at).filter((f) => wants[f]);
};
