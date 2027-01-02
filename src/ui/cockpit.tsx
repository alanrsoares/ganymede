// The pilot's instruments, on one strip at the bottom edge: what is left of the
// ship, and what it can do now. On touch the abilities are buttons under the
// thumb (mobileControls.tsx), so only the reserves show, beside the menu button.
import { HudMeter, HudPanel } from "@ganymede/ui/components/hud";
import { memo } from "react";
import { hullSilhouettePath } from "~/hull/silhouette";
import { MAX_WEAPON } from "~/world";
import { LOW_HULL } from "~/world/tuning";
import { ABILITIES, type Ability, type AbilityState } from "./abilities";
import { SPECIAL_ICON } from "./gameIcons";
import type { CockpitHud, SpecialHud } from "./hudState";
import { useBindName } from "./padPrompts";
import { type Signal, useSignal } from "./signal";

const MAX_LIFE_ICONS = 5;

const Lives = ({ c, lives }: { c: CockpitHud; lives: number }) => (
  <div
    role="img"
    aria-label={`${lives} ${lives === 1 ? "life" : "lives"} left`}
    className="hud-lives flex items-center gap-1"
    style={{ color: c.color }}
  >
    {/* A row of ships while it is short, then one ship and the count. */}
    {Array.from({ length: lives > MAX_LIFE_ICONS ? 1 : lives }, (_, i) => (
      <svg
        // biome-ignore lint/suspicious/noArrayIndexKey: a life has no identity but its place.
        key={i}
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="size-4 shrink-0 fill-current drop-shadow-[0_0_3px_currentColor]"
      >
        <path d={hullSilhouettePath(c.archetype)} />
      </svg>
    ))}
    <span
      className="text-xs font-bold tabular-nums"
      hidden={lives <= MAX_LIFE_ICONS}
    >
      ×{lives}
    </span>
  </div>
);

/** One mark for each level, in the colour of the cores that raise it. */
const Gun = ({ level }: { level: number }) => (
  <div
    role="img"
    aria-label={`Gun level ${level} of ${MAX_WEAPON}`}
    className="flex items-center gap-0.75"
  >
    <span className="hud-reserve-name mr-1 text-2xs leading-none text-frost">
      Gun
    </span>
    {Array.from({ length: MAX_WEAPON }, (_, i) => (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: a mark is its place.
        key={i}
        className={`h-2.5 w-0.75 -skew-x-12 rounded-[1px] ${i < level ? "bg-[#73ffe0] shadow-[0_0_5px_#73ffe0]" : "bg-white/20"}`}
      />
    ))}
  </div>
);

const Bar = ({
  label,
  value,
  fill,
}: {
  label: string;
  value: number;
  fill: string;
}) => (
  <div className="flex items-center gap-2">
    <span className="hud-reserve-name w-11 text-2xs leading-none text-frost">
      {label}
    </span>
    <HudMeter aria-label={label} value={value} className="h-2 flex-1">
      <div
        className={`h-full origin-left transition-transform duration-150 ${fill}`}
        style={{ transform: `scaleX(${value / 100})` }}
      />
    </HudMeter>
  </div>
);

const Reserves = ({ c }: { c: CockpitHud }) => (
  <div className="flex w-full flex-col gap-1">
    <Bar
      label="Hull"
      value={c.hull}
      fill={c.hull <= LOW_HULL ? "bg-[#ff5a5f]" : "bg-mint"}
    />
    {c.shield !== null && (
      <Bar label="Shield" value={c.shield} fill="bg-signal" />
    )}
    <Bar label="Fuel" value={c.fuel} fill="bg-gold" />
  </div>
);

const SLOT = {
  ready: "border-signal/45 bg-signal/12 text-mint",
  dry: "border-white/12 bg-black/40 text-frost/45",
  locked: "border-dashed border-white/12 text-frost/25",
} satisfies Record<AbilityState, string>;

const STATE_WORD = {
  ready: "ready",
  dry: "not enough fuel",
  locked: "locked",
} satisfies Record<AbilityState, string>;

const Slot = ({
  a,
  state,
  count,
}: {
  a: Ability;
  state: AbilityState;
  count?: number;
}) => {
  const key = useBindName(a.name);
  return (
    <li
      aria-label={`${a.label}, ${state === "dry" && count === 0 ? "none left" : STATE_WORD[state]}`}
      className="flex w-11 flex-col items-center gap-0.5"
    >
      <span
        className={`relative grid size-7 place-items-center rounded-md border transition-colors ${SLOT[state]}`}
      >
        <a.Icon className="size-4.5" />
        {count !== undefined && (
          <span className="absolute right-0.5 bottom-0 text-3xs leading-none font-bold tabular-nums">
            {count}
          </span>
        )}
      </span>
      <span className="text-3xs leading-tight whitespace-nowrap text-frost">
        {key}
      </span>
    </li>
  );
};

const Special = ({ special }: { special: SpecialHud }) => {
  const key = useBindName("special");
  const ready = special.charge >= 100;
  const Icon = SPECIAL_ICON[special.name];
  return (
    <div className="flex flex-col items-center gap-0.5">
      <HudMeter
        aria-label={`${special.name} charge`}
        value={special.charge}
        className={`grid size-7 place-items-center rounded-full border ${ready ? "special-ready border-gold text-gold-ink" : "border-gold/30 text-frost/55"}`}
      >
        <span
          className="absolute inset-0 origin-bottom bg-gold/35 transition-transform duration-150"
          style={{ transform: `scaleY(${special.charge / 100})` }}
        />
        <Icon className="relative size-5" />
      </HudMeter>
      <span
        className={`text-3xs leading-tight whitespace-nowrap ${ready ? "font-bold text-gold" : "text-frost"}`}
      >
        {special.name} {key}
      </span>
    </div>
  );
};

const growths = (n: number): string =>
  n > 0 ? ` · ${n} ${n === 1 ? "growth" : "growths"}` : "";

const rankText = (c: CockpitHud): string =>
  `Rank ${c.level}${c.path && ` · ${c.path}`}${growths(c.mk)}`;

export const Cockpit = memo(function Cockpit({
  cockpit,
}: {
  cockpit: Signal<CockpitHud | null>;
}) {
  const c = useSignal(cockpit);
  if (!c) return null;
  return (
    <>
      {c.lives !== null && c.hull <= LOW_HULL && (
        <div className="hud-danger" aria-hidden="true" />
      )}
      <HudPanel className="hud-cockpit pointer-events-none">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-3">
            {c.lives !== null && <Lives c={c} lives={c.lives} />}
            {c.gun !== null && <Gun level={c.gun} />}
          </div>
          <span className="hud-cockpit-rank text-2xs whitespace-nowrap text-frost">
            {rankText(c)}
          </span>
        </div>
        <Reserves c={c} />
        <ul className="hud-cockpit-slots flex">
          {ABILITIES.map((a, i) => (
            <Slot
              key={a.name}
              a={a}
              state={c.abilities[i]}
              count={a.name === "mine" ? c.mines : undefined}
            />
          ))}
        </ul>
        {c.special && (
          <div className="hud-cockpit-slots">
            <Special special={c.special} />
          </div>
        )}
      </HudPanel>
    </>
  );
});
