// Catalog-only tests: the hull data must stay plain serializable JSON so the
// drydock can edit, persist and clipboard it. No mesh code imported here.
import { describe, expect, test } from "bun:test";
import {
  classEnginesForLevel,
  ENGINES,
  HULL_TIERS,
  hullTierForLevel,
  PALETTE,
  RECIPES,
  recipeForLevel,
  SHIP_CLASSES,
  TIER_LEVELS,
} from "~/hull/catalog";

describe("hull catalog", () => {
  test("SHIP_CLASSES mirrors the recipe keys, each with engine anchors", () => {
    expect(SHIP_CLASSES).toEqual(Object.keys(RECIPES) as typeof SHIP_CLASSES);
    for (const cls of SHIP_CLASSES) {
      expect(ENGINES[cls].length).toBeGreaterThan(0);
    }
  });

  test("recipes and engine anchors survive a JSON round-trip verbatim", () => {
    expect(JSON.parse(JSON.stringify(RECIPES))).toEqual(RECIPES);
    expect(JSON.parse(JSON.stringify(ENGINES))).toEqual(ENGINES);
  });

  test("every part references a palette colour that exists", () => {
    for (const cls of SHIP_CLASSES) {
      for (const part of RECIPES[cls]) {
        expect(PALETTE[part.color]).toBeDefined();
      }
    }
  });

  test("each class gains visual parts and/or engines across level tiers", () => {
    expect(hullTierForLevel(1)).toBe(0);
    expect(hullTierForLevel(2)).toBe(0);
    expect(hullTierForLevel(3)).toBe(1);
    expect(hullTierForLevel(4)).toBe(1);
    expect(hullTierForLevel(5)).toBe(2);

    for (const cls of SHIP_CLASSES) {
      const l1 = recipeForLevel(cls, TIER_LEVELS[0]).length;
      const l3 = recipeForLevel(cls, TIER_LEVELS[1]).length;
      const l5 = recipeForLevel(cls, TIER_LEVELS[2]).length;
      expect(l3).toBeGreaterThan(l1);
      expect(l5).toBeGreaterThan(l3);

      for (const tier of HULL_TIERS) {
        expect(
          classEnginesForLevel(cls, TIER_LEVELS[tier]).length,
        ).toBeGreaterThan(0);
      }
      expect(classEnginesForLevel(cls, 5).length).toBeGreaterThan(
        classEnginesForLevel(cls, 1).length,
      );
    }
  });
});
