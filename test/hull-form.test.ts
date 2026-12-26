import { expect, test } from "bun:test";
import { drawForms } from "~/ui/hullForm";
import { ARCHETYPES } from "~/world";

test("each hull has two last forms that look apart and fit the picture", () => {
  const size = 48;
  for (const hull of ARCHETYPES) {
    const [a, b] = drawForms(hull, size, [0.2, 0.8, 1]).map((rgba) =>
      Array.from({ length: size * size }, (_, i) => rgba[i * 4 + 3] > 0),
    );
    const both = a.filter((on, i) => on || b[i]).length;
    const apart = a.filter((on, i) => on !== b[i]).length;
    expect(apart / both).toBeGreaterThan(0.2);
    for (const drawn of [a, b]) {
      expect(drawn.filter(Boolean).length).toBeGreaterThan(100);
      expect(drawn.slice(0, size)).not.toContain(true);
    }
  }
});
