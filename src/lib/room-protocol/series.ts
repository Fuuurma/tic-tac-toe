import type { PlayerSymbol } from "@/game/constants";

export interface SeriesTally {
  hostWins: number;
  guestWins: number;
}

export const EMPTY_SERIES: SeriesTally = { hostWins: 0, guestWins: 0 };

export function recordSeriesRound(
  tally: SeriesTally | undefined,
  round: {
    hostSymbol: PlayerSymbol | null;
    guestSymbol: PlayerSymbol | null;
    winner: PlayerSymbol | null;
  },
): SeriesTally {
  const current = tally ?? EMPTY_SERIES;
  const { hostSymbol, guestSymbol, winner } = round;
  if (winner === null || hostSymbol === null || guestSymbol === null) return current;
  if (winner === hostSymbol) return { ...current, hostWins: current.hostWins + 1 };
  if (winner === guestSymbol) return { ...current, guestWins: current.guestWins + 1 };
  return current;
}
