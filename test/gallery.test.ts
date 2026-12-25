import { expect, test } from "bun:test";
import { EXHIBITS } from "~/gallery/exhibits";
import { createOverlay } from "~/render/overlay";

test("every exhibit has its own id and draws something, wherever its dial is", () => {
  expect(new Set(EXHIBITS.map((e) => e.id)).size).toBe(EXHIBITS.length);
  const overlay = createOverlay();
  for (const e of EXHIBITS)
    for (const dial of [0, 0.5, 1]) {
      const { world, x, y } = e.pose({ dial, now: 20, hit: true });
      expect(Number.isFinite(x + y)).toBe(true);
      const f = overlay.build({ cellPx: 8, now: 20, world, showHp: false });
      const hulls = Object.values(f.ships.counts).flat();
      const drawn = hulls.reduce((n, c) => n + c, f.count + f.rockCount);
      if (e.span) expect(drawn, e.id).toBeGreaterThan(0);
      else expect(f.scene.id, e.id).toBeGreaterThan(0);
    }
});
