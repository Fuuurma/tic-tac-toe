import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

export interface PuzzleRushRecord {
  best: number;
  last: number | null;
}

export const EMPTY_RUSH_RECORD: PuzzleRushRecord = { best: 0, last: null };

export const puzzleRushKeyFor = (guestId: string) => `tic-tac-toe:puzzle-rush:${guestId}`;

const isScore = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

const storageKey = (): string => puzzleRushKeyFor(getOrCreateGuestIdentity().guestId);

export const readPuzzleRushRecord = (
  storage: Storage | null = getBrowserStorage(),
): PuzzleRushRecord => {
  try {
    const raw = storage?.getItem(storageKey());
    if (!raw) return EMPTY_RUSH_RECORD;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return EMPTY_RUSH_RECORD;
    const { best, last } = parsed as Record<string, unknown>;
    const safeBest = isScore(best) ? best : 0;
    const safeLast = isScore(last) ? last : null;
    return { best: Math.max(safeBest, safeLast ?? 0), last: safeLast };
  } catch {
    return EMPTY_RUSH_RECORD;
  }
};

export const recordPuzzleRushRun = (
  score: number,
  storage: Storage | null = getBrowserStorage(),
): PuzzleRushRecord => {
  const previous = readPuzzleRushRecord(storage);
  if (!isScore(score)) return previous;
  const next: PuzzleRushRecord = { best: Math.max(previous.best, score), last: score };
  try {
    storage?.setItem(storageKey(), JSON.stringify(next));
  } catch {
    return next;
  }
  return next;
};
