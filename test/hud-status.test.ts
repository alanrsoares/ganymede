import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Kv } from "~/drydock/env";
import { createStatusVisibility } from "~/ui/hud-status";
import { signal } from "~/ui/signal";
import { Hud } from "~/ui/ui";
import type { LightCycle } from "~/world";

const KEY = "ganymede.hud.status";

const fakeKv = (seed?: string): Kv => {
  const map = new Map<string, string>();
  if (seed !== undefined) map.set(KEY, seed);
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
};

const telemetry = "ships 5 · wave 3 · 4 enemies";

const renderHud = (shown: boolean, lives: number | null = null) =>
  renderToStaticMarkup(
    createElement(Hud, {
      title: signal("Arcade"),
      status: signal(telemetry),
      statusOn: signal(shown),
      arcadeLives: signal(lives),
      controlledShip: signal<LightCycle | null>(null),
    }),
  );

test("status is shown by default and for an unrecognized saved value", () => {
  expect(createStatusVisibility(fakeKv()).val).toBe(true);
  expect(createStatusVisibility(fakeKv("invalid")).val).toBe(true);
});

test("hiding and showing the status both survive a new session", () => {
  const storage = fakeKv();
  const shown = createStatusVisibility(storage);
  shown.val = false;
  expect(createStatusVisibility(storage).val).toBe(false);
  shown.val = true;
  expect(createStatusVisibility(storage).val).toBe(true);
});

test("a storage failure does not prevent changing the live preference", () => {
  const fail = () => {
    throw new Error("storage unavailable");
  };
  const shown = createStatusVisibility({ getItem: fail, setItem: fail });
  expect(shown.val).toBe(true);
  shown.val = false;
  expect(shown.val).toBe(false);
});

test("the HUD shows telemetry when enabled", () => {
  expect(renderHud(true)).toContain(telemetry);
});

test("hiding status removes the empty panel outside arcade", () => {
  expect(renderHud(false)).toBe("");
});

test("hiding status preserves the arcade life stock, even at zero lives", () => {
  const html = renderHud(false, 3);
  expect(html).not.toContain(telemetry);
  expect(html.match(/<svg/g)).toHaveLength(3);
  expect(renderHud(false, 0)).toContain("hud-status");
});
