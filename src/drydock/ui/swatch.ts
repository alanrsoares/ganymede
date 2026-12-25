import { PALETTE, type PaletteKey } from "~/hull/catalog";

const css = (rgb: readonly number[], peak = 1): string =>
  `rgb(${rgb.map((c) => Math.round((c / peak) * 255)).join(",")})`;

/**
 * The palette is linear and goes straight to a non-sRGB swapchain, so a plain
 * 0-255 conversion is what the hull shows. A colour that glows overshoots 1:
 * scale it back to its hue, or it clips to white.
 */
export const swatch = (key: PaletteKey): string =>
  css(PALETTE[key], Math.max(1, ...PALETTE[key]));

export const glows = (key: PaletteKey): boolean =>
  PALETTE[key].some((c) => c > 1);

export const teamSwatch = (rgb: readonly number[]): string => css(rgb);
