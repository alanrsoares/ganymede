import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Kv } from "~/drydock/env";
import { createStatusVisibility } from "~/ui/hud";
import { signal } from "~/ui/signal";
import { Hud } from "~/ui/ui";
import type { LightCycle } from "~/world";

const KEY = "ganymede.hud.status";
const TELEMETRY = "ships 5 · wave 3 · 4 enemies";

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

const renderHud = (shown: boolean, lives: number | null = null) =>
  renderToStaticMarkup(
    createElement(Hud, {
      title: signal("Arcade"),
      status: signal(TELEMETRY),
      statusOn: signal(shown),
      arcadeLives: signal(lives),
      controlledShip: signal<LightCycle | null>(null),
    }),
  );

test("status readout defaults to shown and ignores corrupt saved values", () => {
  expect(createStatusVisibility(fakeKv()).val).toBe(true);
  expect(createStatusVisibility(fakeKv("bogus")).val).toBe(true);
});

test("status visibility persists across sessions", () => {
  const storage = fakeKv();
  const shown = createStatusVisibility(storage);
  shown.val = false;
  expect(createStatusVisibility(storage).val).toBe(false);
  shown.val = true;
  expect(createStatusVisibility(storage).val).toBe(true);
});

test("storage errors do not break live toggling", () => {
  const fail = () => {
    throw new Error("quota exceeded");
  };
  const shown = createStatusVisibility({ getItem: fail, setItem: fail });
  expect(shown.val).toBe(true);
  shown.val = false;
  expect(shown.val).toBe(false);
});

test("shown HUD renders telemetry and a direct hide button", () => {
  const html = renderHud(true);
  expect(html).toContain(TELEMETRY);
  expect(html).toContain("Hide status readout");
});

test("hidden HUD removes the panel completely when there are no lives to show", () => {
  expect(renderHud(false, null)).toBe("");
  expect(renderHud(false, 0)).toBe("");
});

test("hidden HUD keeps a compact arcade lives strip with no top margin", () => {
  const html = renderHud(false, 3);
  expect(html).not.toContain(TELEMETRY);
  expect(html).not.toContain("mt-1.5");
  expect(html.match(/<svg/g)).toHaveLength(3);
});
