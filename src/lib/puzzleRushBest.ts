import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

export const puzzleRushBestKeyFor = (guestId: string) => `tic-tac-toe:puzzle-rush-best:${guestId}`;

const keyFor = (): string => puzzleRushBestKeyFor(getOrCreateGuestIdentity().guestId);

export const readPuzzleRushBest = (
  storage: Storage | null = getBrowserStorage(),
): number | null => {
  try {
    const raw = storage?.getItem(keyFor()) ?? null;
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
};

export const writePuzzleRushBest = (
  streak: number,
  storage: Storage | null = getBrowserStorage(),
): void => {
  if (!Number.isInteger(streak) || streak <= 0) return;
  const best = readPuzzleRushBest(storage) ?? 0;
  if (streak <= best) return;
  try {
    storage?.setItem(keyFor(), String(streak));
  } catch {
    return;
  }
};
