import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

const keyFor = (guestId: string) => `tic-tac-toe:challenge-best:${guestId}`;

export const readChallengeBest = (storage: Storage | null = getBrowserStorage()): number | null => {
  const raw = storage?.getItem(keyFor(getOrCreateGuestIdentity().guestId)) ?? null;
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
};

export const writeChallengeBest = (moves: number, storage: Storage | null = getBrowserStorage()): void => {
  try {
    storage?.setItem(keyFor(getOrCreateGuestIdentity().guestId), String(moves));
  } catch {
    return;
  }
};
