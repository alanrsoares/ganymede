// What a pilot can do besides steer and fire: the one list behind the cockpit
// slots, the touch buttons and the prompts.
import { BTN } from "~/runtime/gamepad";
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
  /** The sim's action id, which is also its number key. */
  readonly id: number;
  readonly label: string;
  /** The same action on a pad (runtime/gamepad.ts). */
  readonly pad: readonly number[];
  readonly Icon: typeof MineIcon;
  readonly state: (s: LightCycle) => AbilityState;
}

const fuelled = (s: LightCycle, need: number): AbilityState =>
  s.fuel > need ? "ready" : "dry";

export const ABILITIES: readonly Ability[] = [
  {
    id: 2,
    label: "Mine",
    pad: [BTN.LT, BTN.A],
    Icon: MineIcon,
    state: (s) => (s.mines > 0 ? fuelled(s, 0) : "dry"),
  },
  {
    id: 3,
    label: "Missile",
    pad: [BTN.X],
    Icon: MissileIcon,
    state: (s) =>
      s.level >= 3 || carriesMissiles(s.archetype)
        ? fuelled(s, ABILITY_FUEL.missile)
        : "locked",
  },
  {
    id: 4,
    label: "Boost",
    pad: [BTN.B],
    Icon: BoostIcon,
    state: (s) => fuelled(s, ABILITY_FUEL.boost),
  },
  {
    id: 5,
    label: "Shield",
    pad: [BTN.LT, BTN.B],
    Icon: ShieldIcon,
    state: (s) =>
      s.maxShield > 0 ? fuelled(s, ABILITY_FUEL.shield) : "locked",
  },
  {
    id: 6,
    label: "Cloak",
    pad: [BTN.LT, BTN.X],
    Icon: CloakIcon,
    state: (s) => fuelled(s, ABILITY_FUEL.cloak),
  },
  {
    id: 7,
    label: "Field",
    pad: [BTN.LT, BTN.Y],
    Icon: FieldIcon,
    state: (s) => fuelled(s, ABILITY_FUEL.field),
  },
];
