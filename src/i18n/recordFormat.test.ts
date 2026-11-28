import { describe, expect, it } from "vitest";
import type { Locale } from "@/lib/preferences";
import { formatGamesTotal, formatLosses, formatWins } from "./recordFormat";

const cases: Array<{
  locale: Locale;
  count: number;
  wins: string;
  losses: string;
  games: string;
}> = [
  { locale: "en", count: 0, wins: "0 wins", losses: "0 losses", games: "0 games" },
  { locale: "en", count: 1, wins: "1 win", losses: "1 loss", games: "1 game" },
  { locale: "en", count: 2, wins: "2 wins", losses: "2 losses", games: "2 games" },
  { locale: "es", count: 0, wins: "0 victorias", losses: "0 derrotas", games: "0 partidas" },
  { locale: "es", count: 1, wins: "1 victoria", losses: "1 derrota", games: "1 partida" },
  { locale: "es", count: 2, wins: "2 victorias", losses: "2 derrotas", games: "2 partidas" },
];

describe("recordFormat", () => {
  for (const { locale, count, wins, losses, games } of cases) {
    it(`formats ${count} in ${locale}`, () => {
      expect(formatWins(count, locale)).toBe(wins);
      expect(formatLosses(count, locale)).toBe(losses);
      expect(formatGamesTotal(count, locale)).toBe(games);
    });
  }
});
