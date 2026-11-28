import type { Locale } from "@/lib/preferences";
import { translate } from "./dictionary";
import type { StringKey } from "./en";

const COUNT_KEYS = {
  wins: { one: "game.wins_one", other: "game.wins" },
  losses: { one: "game.losses_one", other: "game.losses" },
  gamesTotal: { one: "game.gamesTotal_one", other: "game.gamesTotal" },
} as const satisfies Record<string, { one: StringKey; other: StringKey }>;

function formatCount(
  count: number,
  locale: Locale,
  keys: { one: StringKey; other: StringKey },
): string {
  const key =
    new Intl.PluralRules(locale).select(count) === "one" ? keys.one : keys.other;
  return translate(locale, key, { count });
}

export function formatWins(count: number, locale: Locale): string {
  return formatCount(count, locale, COUNT_KEYS.wins);
}

export function formatLosses(count: number, locale: Locale): string {
  return formatCount(count, locale, COUNT_KEYS.losses);
}

export function formatGamesTotal(count: number, locale: Locale): string {
  return formatCount(count, locale, COUNT_KEYS.gamesTotal);
}
