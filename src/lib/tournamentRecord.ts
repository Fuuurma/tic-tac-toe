import {
  bracketMatches,
  champion,
  createTournament,
  recordMatchResult,
  resetTournament,
  type Tournament,
  type TournamentMatchId,
  type TournamentSeat,
} from "@/game/tournament";
import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

export interface TournamentRecord {
  readonly tournament: Tournament | null;
  readonly lastChampion: TournamentSeat | null;
}

const keyFor = (guestId: string) => `tic-tac-toe:tournament:${guestId}`;

const emptyRecord = (): TournamentRecord => ({
  tournament: null,
  lastChampion: null,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseSeat = (value: unknown): TournamentSeat | null => {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.name !== "string" || value.name.length === 0) return null;
  return { id: value.id, name: value.name };
};

const parseRecord = (raw: unknown): TournamentRecord => {
  if (!isRecord(raw)) return emptyRecord();
  const { seats, results } = raw;
  if (!Array.isArray(seats)) return emptyRecord();
  const seatNames: string[] = [];
  for (const name of seats) {
    if (typeof name !== "string") return emptyRecord();
    seatNames.push(name);
  }
  const seeded = createTournament(seatNames);
  if (!seeded) return emptyRecord();
  if (!isRecord(results)) return emptyRecord();
  const matchIds = bracketMatches(seeded).map((match) => match.id);
  for (const [matchId, winnerSeatId] of Object.entries(results)) {
    if (!matchIds.includes(matchId as TournamentMatchId)) return emptyRecord();
    if (typeof winnerSeatId !== "string") return emptyRecord();
  }
  let current = seeded;
  for (const matchId of matchIds) {
    const winnerSeatId = results[matchId];
    if (typeof winnerSeatId !== "string") continue;
    const next = recordMatchResult(current, matchId, winnerSeatId);
    if (!next) return emptyRecord();
    current = next;
  }
  const derived = champion(current);
  if (raw.lastChampion !== undefined && raw.lastChampion !== null) {
    const stored = parseSeat(raw.lastChampion);
    if (!stored) return emptyRecord();
    if (!derived || stored.id !== derived.id || stored.name !== derived.name) {
      return emptyRecord();
    }
  }
  return { tournament: current, lastChampion: derived };
};

export const loadTournamentRecord = (
  storage: Storage | null = getBrowserStorage(),
): TournamentRecord => {
  if (!storage) return emptyRecord();
  try {
    const raw = storage.getItem(
      keyFor(getOrCreateGuestIdentity(storage).guestId),
    );
    if (raw === null) return emptyRecord();
    return parseRecord(JSON.parse(raw));
  } catch {
    return emptyRecord();
  }
};

export const saveTournamentRecord = (
  record: TournamentRecord,
  storage: Storage | null = getBrowserStorage(),
): void => {
  if (!storage) return;
  try {
    const key = keyFor(getOrCreateGuestIdentity(storage).guestId);
    if (!record.tournament) {
      storage.removeItem(key);
      return;
    }
    storage.setItem(
      key,
      JSON.stringify({
        seats: record.tournament.seats.map((seat) => seat.name),
        results: record.tournament.results,
        lastChampion: champion(record.tournament),
      }),
    );
  } catch {
    return;
  }
};

export const startTournament = (
  seatNames: readonly string[],
  storage: Storage | null = getBrowserStorage(),
): TournamentRecord | null => {
  const tournament = createTournament(seatNames);
  if (!tournament) return null;
  const record: TournamentRecord = { tournament, lastChampion: null };
  saveTournamentRecord(record, storage);
  return record;
};

export const recordTournamentResult = (
  matchId: string,
  winnerSeatId: string,
  storage: Storage | null = getBrowserStorage(),
): TournamentRecord => {
  const record = loadTournamentRecord(storage);
  if (!record.tournament) return record;
  const tournament = recordMatchResult(
    record.tournament,
    matchId,
    winnerSeatId,
  );
  if (!tournament) return record;
  const next: TournamentRecord = {
    tournament,
    lastChampion: champion(tournament),
  };
  saveTournamentRecord(next, storage);
  return next;
};

export const resetTournamentRecord = (
  storage: Storage | null = getBrowserStorage(),
): TournamentRecord => {
  const record = loadTournamentRecord(storage);
  if (!record.tournament) return record;
  const next: TournamentRecord = {
    tournament: resetTournament(record.tournament),
    lastChampion: null,
  };
  saveTournamentRecord(next, storage);
  return next;
};
