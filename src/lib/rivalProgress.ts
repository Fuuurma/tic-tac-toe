import type { GameVariant } from "@/game/constants";
import { GameVariants } from "@/game/constants";
import {
  RIVAL_START_LEVEL,
  isRivalLevel,
  nextRivalLevel,
} from "@/game/rival";
import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

export type RivalLevels = Readonly<Record<GameVariant, number>>;

const keyFor = (guestId: string) => `tic-tac-toe:rival:${guestId}`;

const startLevels = (): RivalLevels => ({
  [GameVariants.VANISH]: RIVAL_START_LEVEL,
  [GameVariants.MOVE]: RIVAL_START_LEVEL,
  [GameVariants.SLIDE]: RIVAL_START_LEVEL,
});

const readLevel = (value: unknown): number =>
  isRivalLevel(value) ? value : RIVAL_START_LEVEL;

const parseLevels = (raw: unknown): RivalLevels => {
  if (typeof raw !== "object" || raw === null) return startLevels();
  const stored = raw as Record<string, unknown>;
  return {
    [GameVariants.VANISH]: readLevel(stored[GameVariants.VANISH]),
    [GameVariants.MOVE]: readLevel(stored[GameVariants.MOVE]),
    [GameVariants.SLIDE]: readLevel(stored[GameVariants.SLIDE]),
  };
};

const readLevels = (storage: Storage | null): RivalLevels => {
  if (!storage) return startLevels();
  try {
    const raw = storage.getItem(keyFor(getOrCreateGuestIdentity(storage).guestId));
    if (!raw) return startLevels();
    return parseLevels(JSON.parse(raw));
  } catch {
    return startLevels();
  }
};

const saveLevels = (levels: RivalLevels, storage: Storage | null): void => {
  if (!storage) return;
  try {
    storage.setItem(
      keyFor(getOrCreateGuestIdentity(storage).guestId),
      JSON.stringify(levels),
    );
  } catch {
    return;
  }
};

export const loadRivalLevels = (
  storage: Storage | null = getBrowserStorage(),
): RivalLevels => readLevels(storage);

export const recordRivalResult = (
  variant: GameVariant,
  playerWon: boolean,
  storage: Storage | null = getBrowserStorage(),
): RivalLevels => {
  const current = readLevels(storage);
  const next: RivalLevels = {
    ...current,
    [variant]: nextRivalLevel(current[variant], playerWon),
  };
  saveLevels(next, storage);
  return next;
};
