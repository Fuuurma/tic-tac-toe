import type { Color } from "./constants";

/**
 * The one definition of every player colour. `index.css` carries the same hex
 * values as tokens (`--color-<name>-500`, `--color-mark-<name>`); a test
 * parses the stylesheet and fails if the two drift, which is how the marks,
 * the HUD chips and the canvas background used to end up three shades apart.
 *
 * - `chip` is the identity colour: HUD chips, tints, the canvas field, and the
 *   mark in dark mode, where every colour clears 3:1 on the dark well.
 * - `markLight` is the mark on the light well. Hue-matched to `chip` (yellow
 *   was hue 71 there, which read as orange) and no darker than it needs to be.
 */
interface PaletteEntry {
  chip: string;
  markLight: string;
}

export const PALETTE: Record<Color, PaletteEntry> = {
  blue: { chip: "#007df3", markLight: "#155dfc" },
  red: { chip: "#f53131", markLight: "#e7000b" },
  green: { chip: "#45ba50", markLight: "#059a46" },
  yellow: { chip: "#e5c226", markLight: "#ddbc0b" },
  orange: { chip: "#f37513", markLight: "#dc7106" },
  pink: { chip: "#fb5c99", markLight: "#e60076" },
  purple: { chip: "#8047e1", markLight: "#9810fa" },
  gray: { chip: "#6b7376", markLight: "#4a5565" },
};

/**
 * A pale yellow cannot reach 3:1 on a near-white tile without turning olive
 * (the fill alone is 1.7:1), so on light it carries a darker edge instead and
 * keeps its hue. Dark needs none.
 */
export const CASING_LIGHT: Partial<Record<Color, string>> = {
  yellow: "#977502",
};

export type PaletteThemeId = "classic" | "sunset" | "ocean";

export interface PaletteTheme {
  id: PaletteThemeId;
  name: string;
  premium: boolean;
  colors: Record<Color, PaletteEntry>;
  casingLight: Partial<Record<Color, string>>;
}

export const PALETTE_THEMES: Record<PaletteThemeId, PaletteTheme> = {
  classic: {
    id: "classic",
    name: "Classic",
    premium: false,
    colors: PALETTE,
    casingLight: CASING_LIGHT,
  },
  sunset: {
    id: "sunset",
    name: "Sunset",
    premium: true,
    colors: {
      blue: { chip: "#3b6fd4", markLight: "#2f5fc4" },
      red: { chip: "#e84a3a", markLight: "#d63a2a" },
      green: { chip: "#5a9e6f", markLight: "#3f8558" },
      yellow: { chip: "#f0b429", markLight: "#d89a10" },
      orange: { chip: "#ef6a3c", markLight: "#d95424" },
      pink: { chip: "#e85d8a", markLight: "#d04676" },
      purple: { chip: "#8a5cc8", markLight: "#7447b5" },
      gray: { chip: "#7a746d", markLight: "#5f5952" },
    },
    casingLight: {
      yellow: "#8a6208",
    },
  },
  ocean: {
    id: "ocean",
    name: "Ocean",
    premium: true,
    colors: {
      blue: { chip: "#1a8fb5", markLight: "#127a9c" },
      red: { chip: "#e06a6a", markLight: "#cc5555" },
      green: { chip: "#2fa87a", markLight: "#1f8f66" },
      yellow: { chip: "#d9c24a", markLight: "#c4a91e" },
      orange: { chip: "#e08a4a", markLight: "#c96f2d" },
      pink: { chip: "#d97a9a", markLight: "#c46284" },
      purple: { chip: "#6a7fd4", markLight: "#556ac0" },
      gray: { chip: "#6f7f86", markLight: "#55656c" },
    },
    casingLight: {
      yellow: "#8a7408",
    },
  },
};

export const FREE_PALETTE_THEME_IDS: readonly PaletteThemeId[] = ["classic"];
export const PREMIUM_PALETTE_THEME_IDS: readonly PaletteThemeId[] = ["sunset", "ocean"];


export const hexToRgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
