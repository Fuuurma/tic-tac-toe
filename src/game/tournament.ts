export const MIN_TOURNAMENT_SEATS = 2;
export const MAX_TOURNAMENT_SEATS = 4;

export const TOURNAMENT_MATCH_IDS = {
  semifinal1: "semifinal-1",
  semifinal2: "semifinal-2",
  final: "final",
} as const;

export type TournamentMatchId =
  (typeof TOURNAMENT_MATCH_IDS)[keyof typeof TOURNAMENT_MATCH_IDS];

export type TournamentRound = "semifinal" | "final";

export interface TournamentSeat {
  readonly id: string;
  readonly name: string;
}

export interface TournamentMatch {
  readonly id: TournamentMatchId;
  readonly round: TournamentRound;
  readonly seatIds: readonly [string | null, string | null];
  readonly winnerSeatId: string | null;
}

export interface Tournament {
  readonly seats: readonly TournamentSeat[];
  readonly results: Readonly<Partial<Record<TournamentMatchId, string>>>;
}

const seatId = (index: number): string => `seat-${index + 1}`;

const acceptedWinner = (match: TournamentMatch): string | null =>
  match.winnerSeatId !== null && match.seatIds.includes(match.winnerSeatId)
    ? match.winnerSeatId
    : null;

const isPlayable = (match: TournamentMatch): boolean =>
  match.winnerSeatId === null &&
  match.seatIds[0] !== null &&
  match.seatIds[1] !== null;

const semifinalMatch = (
  id: TournamentMatchId,
  tournament: Tournament,
  first: TournamentSeat | undefined,
  second: TournamentSeat | undefined,
): TournamentMatch => ({
  id,
  round: "semifinal",
  seatIds: [first?.id ?? null, second?.id ?? null],
  winnerSeatId: tournament.results[id] ?? null,
});

export const createTournament = (
  names: readonly string[],
): Tournament | null => {
  if (
    names.length < MIN_TOURNAMENT_SEATS ||
    names.length > MAX_TOURNAMENT_SEATS
  ) {
    return null;
  }
  const trimmed: string[] = [];
  for (const name of names) {
    if (typeof name !== "string") return null;
    const value = name.trim();
    if (value.length === 0) return null;
    trimmed.push(value);
  }
  if (new Set(trimmed).size !== trimmed.length) return null;
  return {
    seats: trimmed.map((name, index) => ({ id: seatId(index), name })),
    results: {},
  };
};

export const bracketMatches = (
  tournament: Tournament,
): readonly TournamentMatch[] => {
  const { seats } = tournament;
  const semifinals: TournamentMatch[] = [];
  if (seats.length >= 3) {
    semifinals.push(
      semifinalMatch(
        TOURNAMENT_MATCH_IDS.semifinal1,
        tournament,
        seats[0],
        seats[1],
      ),
    );
    if (seats.length >= 4) {
      semifinals.push(
        semifinalMatch(
          TOURNAMENT_MATCH_IDS.semifinal2,
          tournament,
          seats[2],
          seats[3],
        ),
      );
    }
  }
  const [firstSemifinal, secondSemifinal] = semifinals;
  const finalists: [string | null, string | null] =
    seats.length === 2
      ? [seats[0]?.id ?? null, seats[1]?.id ?? null]
      : seats.length === 3
        ? [
            firstSemifinal ? acceptedWinner(firstSemifinal) : null,
            seats[2]?.id ?? null,
          ]
        : [
            firstSemifinal ? acceptedWinner(firstSemifinal) : null,
            secondSemifinal ? acceptedWinner(secondSemifinal) : null,
          ];
  return [
    ...semifinals,
    {
      id: TOURNAMENT_MATCH_IDS.final,
      round: "final",
      seatIds: finalists,
      winnerSeatId: tournament.results[TOURNAMENT_MATCH_IDS.final] ?? null,
    },
  ];
};

export const playableMatches = (
  tournament: Tournament,
): readonly TournamentMatch[] =>
  bracketMatches(tournament).filter(isPlayable);

export const nextMatch = (tournament: Tournament): TournamentMatch | null =>
  playableMatches(tournament)[0] ?? null;

export const recordMatchResult = (
  tournament: Tournament,
  matchId: string,
  winnerSeatId: string,
): Tournament | null => {
  const match = bracketMatches(tournament).find(
    (candidate) => candidate.id === matchId,
  );
  if (!match || !isPlayable(match)) return null;
  if (!match.seatIds.includes(winnerSeatId)) return null;
  const results: Readonly<Partial<Record<TournamentMatchId, string>>> = {
    ...tournament.results,
    [match.id]: winnerSeatId,
  };
  return { ...tournament, results };
};

export const champion = (tournament: Tournament): TournamentSeat | null => {
  const final = bracketMatches(tournament).find(
    (match) => match.id === TOURNAMENT_MATCH_IDS.final,
  );
  if (!final) return null;
  const winnerSeatId = acceptedWinner(final);
  if (winnerSeatId === null) return null;
  return tournament.seats.find((seat) => seat.id === winnerSeatId) ?? null;
};

export const isTournamentComplete = (tournament: Tournament): boolean =>
  champion(tournament) !== null;

export const resetTournament = (tournament: Tournament): Tournament => ({
  seats: tournament.seats,
  results: {},
});
