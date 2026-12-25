import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { readTextSize } from "~/ui/textSize";

const kept = (value: string | null) => ({
  getItem: () => value,
  setItem: () => {},
});

test("a kept text size is read, and anything else is normal", () => {
  expect(readTextSize(kept("Largest"))).toBe("Largest");
  expect(readTextSize(kept(null))).toBe("Normal");
  expect(readTextSize(kept("toString"))).toBe("Normal");
});

test("no text of the game has a size in px, which the setting cannot reach", async () => {
  for (const dir of ["src/ui", "packages/ui/src/components"]) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
      const px = (await Bun.file(`${dir}/${file}`).text()).match(
        /(text-\[|fontSize: ")[^\]"]*\dpx/,
      );
      expect({ file, px: px?.[0] }).toEqual({ file, px: undefined });
    }
  }
});
