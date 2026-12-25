// What a pilot can do besides steer and fire: the one list behind the cockpit
// slots, the touch buttons and the prompts.
import type { AbilityName } from "~/runtime/bindings";
import type { LightCycle } from "~/world";
import { ABILITY_FUEL, carriesMissiles } from "~/world/tuning";
import {
  BoostIcon,
  CloakIcon,
  FieldIcon,
  MineIcon,
  MissileIcon,
  ShieldIcon,
} from "./gameIcons";

/** `dry`: no fuel or no stock for it now. `locked`: this ship cannot do it. */
export type AbilityState = "ready" | "dry" | "locked";

export interface Ability {
  readonly name: AbilityName;
  readonly label: string;
  readonly Icon: typeof MineIcon;
  readonly state: (s: LightCycle) => AbilityState;
}

const fuelled = (s: LightCycle, need: number): AbilityState =>
  s.fuel > need ? "ready" : "dry";

export const ABILITIES: readonly Ability[] = [
  {
    name: "mine",
    label: "Mine",
    Icon: MineIcon,
    state: (s) => (s.mines > 0 ? fuelled(s, 0) : "dry"),
  },
  {
    name: "missile",
    label: "Missile",
    Icon: MissileIcon,
    state: (s) =>
      s.level >= 3 || carriesMissiles(s.archetype)
        ? fuelled(s, ABILITY_FUEL.missile)
        : "locked",
  },
  {
    name: "boost",
    label: "Boost",
    Icon: BoostIcon,
    state: (s) => fuelled(s, ABILITY_FUEL.boost),
  },
  {
    name: "shield",
    label: "Shield",
    Icon: ShieldIcon,
    state: (s) =>
      s.maxShield > 0 ? fuelled(s, ABILITY_FUEL.shield) : "locked",
  },
  {
    name: "cloak",
    label: "Cloak",
    Icon: CloakIcon,
    state: (s) => fuelled(s, ABILITY_FUEL.cloak),
  },
  {
    name: "field",
    label: "Field",
    Icon: FieldIcon,
    state: (s) => fuelled(s, ABILITY_FUEL.field),
  },
];
