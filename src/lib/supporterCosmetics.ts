import { AVAILABLE_COLORS, type Color } from "@/game/constants";
import { PALETTE_THEMES, hexToRgb, type PaletteTheme } from "@/game/palette";
import {
  isPackUnlocked,
  readSelectedSupporterTheme,
  readSupporterEntitlement,
} from "@/lib/supporterPacks";
import { getBrowserStorage } from "@/lib/storage";

export interface SupporterCosmetics {
  theme: PaletteTheme;
  colorRgb: Record<Color, string>;
}

function colorRgbForTheme(theme: PaletteTheme): Record<Color, string> {
  return Object.fromEntries(
    AVAILABLE_COLORS.map((color) => [
      color,
      hexToRgb(theme.colors[color].chip).join(" "),
    ]),
  ) as Record<Color, string>;
}

export function resolveSupporterCosmetics(
  storage: Storage | null = getBrowserStorage(),
): SupporterCosmetics {
  const entitlement = readSupporterEntitlement(storage);
  const candidate = PALETTE_THEMES[readSelectedSupporterTheme(storage)];
  const allowed =
    !candidate.premium || isPackUnlocked(entitlement, "premium-themes");
  const theme = allowed ? candidate : PALETTE_THEMES.classic;
  return { theme, colorRgb: colorRgbForTheme(theme) };
}
