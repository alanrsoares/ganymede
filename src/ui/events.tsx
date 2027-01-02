// What the HUD announces: the big line of a wave or a chain, a feat earned, and
// the first-flight hints. Each shows one thing at a time.
import { HudPanel } from "@ganymede/ui/components/hud";
import tw from "@styled-cva/react";
import { memo } from "react";
import type { Feat } from "./feats";
import { LINES, type LineId, shown } from "./lines";
import { type Signal, useSignal } from "./signal";

export interface Callout {
  readonly id: number;
  readonly text: string;
  readonly note: string;
  readonly tone: "gold" | "mint" | "cyan" | "blood";
  readonly weight: number;
}

/** How long a line holds its slot against a lighter one. */
const HOLD_MS = 1100;

/** Writes callouts into the slot. A lighter line never cuts a heavier one. */
export const createAnnouncer = (slot: Signal<Callout | null>) => {
  let id = 0;
  let until = 0;
  return (next: Omit<Callout, "id">, now = performance.now()): void => {
    if (now < until && next.weight < (slot.val?.weight ?? 0)) return;
    id += 1;
    until = now + HOLD_MS;
    slot.val = { ...next, id };
  };
};

const FEAT_MS = 3600;

export interface FeatQueue {
  push: (feat: Feat) => void;
  /** Hands over those not yet read, for a page that says them itself. */
  take: () => readonly Feat[];
}

/** Shows feats one after another, so two at once are both read. Nothing new comes
 * up while `held`: the last words have the screen, and the page after them has
 * the feats. */
export const createFeatQueue = (
  slot: Signal<Feat | null>,
  held: () => boolean = () => false,
): FeatQueue => {
  const waiting: Feat[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = () => {
    clearTimeout(timer);
    slot.val = held() ? null : (waiting[0] ?? null);
    if (!slot.val) return;
    timer = setTimeout(() => {
      waiting.shift();
      show();
    }, FEAT_MS);
  };
  return {
    push: (feat) => {
      waiting.push(feat);
      if (!slot.val) show();
    },
    take: () => {
      const unread = waiting.splice(0);
      show();
      return unread;
    },
  };
};

const TONE = {
  gold: "text-gold",
  mint: "text-mint",
  cyan: "text-signal",
  blood: "text-destructive",
} satisfies Record<Callout["tone"], string>;

export const CalloutLine = memo(function CalloutLine({
  callout,
}: {
  callout: Signal<Callout | null>;
}) {
  const c = useSignal(callout);
  if (!c) return null;
  return (
    <div className="hud-callout" aria-live="polite">
      <div key={c.id} className={`callout ${TONE[c.tone]}`}>
        <span className="text-[clamp(1.375rem,min(4.4vw,6vh),2.5rem)] leading-none font-bold tracking-[0.08em] uppercase">
          {c.text}
        </span>
        {c.note && (
          <span className="text-[clamp(0.75rem,1.8vw,1.0625rem)] tracking-[0.24em] uppercase">
            {c.note}
          </span>
        )}
      </div>
    </div>
  );
});

const LastWord = tw.p("hud-epilogue", {
  variants: { $from: { home: "text-gold", below: "text-mint" } },
});

export const EpilogueLine = memo(function EpilogueLine({
  line,
}: {
  line: Signal<LineId | "">;
}) {
  const id = useSignal(line);
  if (!id) return null;
  return (
    <LastWord
      key={id}
      role="status"
      $from={LINES[id].by === "home" ? "home" : "below"}
    >
      {shown(id)}
    </LastWord>
  );
});

export const CruiseLine = memo(function CruiseLine({
  line,
}: {
  line: Signal<string>;
}) {
  const text = useSignal(line);
  if (!text) return null;
  return (
    <p key={text} aria-hidden="true" className="hud-cruise text-mint">
      {text}
    </p>
  );
});

/** For a screen reader only. The panels at the top show the same words, but
 * among numbers that change all the time. */
export const SpokenLine = memo(function SpokenLine({
  line,
}: {
  line: Signal<string>;
}) {
  const text = useSignal(line);
  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
});

export const FeatToast = memo(function FeatToast({
  feat,
}: {
  feat: Signal<Feat | null>;
}) {
  const f = useSignal(feat);
  if (!f) return null;
  return (
    <HudPanel
      key={f.id}
      $accent="amber"
      role="status"
      className="hud-toast pointer-events-none px-3.5 py-2.5"
    >
      <p className="text-2xs text-gold">Feat earned</p>
      <p className="text-sm font-bold text-gold-ink">{f.name}</p>
      <p className="text-xs text-frost">{f.note}</p>
    </HudPanel>
  );
});

export const CoachLine = memo(function CoachLine({
  hint,
}: {
  hint: Signal<string>;
}) {
  const text = useSignal(hint);
  if (!text) return null;
  return (
    <p key={text} role="status" className="hud-coach text-sm text-mint">
      {text}
    </p>
  );
});
