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
  const base = tally ?? EMPTY_SERIES;
  const { hostSymbol, guestSymbol, winner } = round;
  if (
    winner === null ||
    hostSymbol === null ||
    guestSymbol === null ||
    hostSymbol === guestSymbol
  ) {
    return { ...base };
  }
  if (winner === hostSymbol) {
    return { ...base, hostWins: base.hostWins + 1 };
  }
  if (winner === guestSymbol) {
    return { ...base, guestWins: base.guestWins + 1 };
  }
  return { ...base };
}
