import type { AI_Difficulty, GameVariant } from "@/game/constants";
import { GameVariants } from "@/game/constants";
import {
  LADDER_TIERS,
  applyLadderResult,
  createLadder,
  type LadderState,
} from "@/game/ladder";
import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

const keyFor = (guestId: string) => `tic-tac-toe:ladder:${guestId}`;

const isTier = (value: unknown): value is AI_Difficulty =>
  typeof value === "string" && (LADDER_TIERS as readonly string[]).includes(value);

const readVariant = (value: unknown): readonly AI_Difficulty[] => {
  if (!Array.isArray(value)) return [];
  const beaten = new Set(value.filter(isTier));
  const rung: AI_Difficulty[] = [];
  for (const tier of LADDER_TIERS) {
    if (!beaten.has(tier)) break;
    rung.push(tier);
  }
  return rung;
};

const parseLadder = (raw: unknown): LadderState => {
  if (typeof raw !== "object" || raw === null) return createLadder();
  const stored = raw as Record<string, unknown>;
  return {
    [GameVariants.VANISH]: readVariant(stored[GameVariants.VANISH]),
    [GameVariants.MOVE]: readVariant(stored[GameVariants.MOVE]),
    [GameVariants.SLIDE]: readVariant(stored[GameVariants.SLIDE]),
  };
};

const readLadder = (storage: Storage | null): LadderState => {
  if (!storage) return createLadder();
  const raw = storage.getItem(keyFor(getOrCreateGuestIdentity(storage).guestId));
  if (!raw) return createLadder();
  try {
    return parseLadder(JSON.parse(raw));
  } catch {
    return createLadder();
  }
};

export const loadLadder = (
  storage: Storage | null = getBrowserStorage(),
): LadderState => readLadder(storage);

export const saveLadder = (
  ladder: LadderState,
  storage: Storage | null = getBrowserStorage(),
): void => {
  if (!storage) return;
  try {
    storage.setItem(
      keyFor(getOrCreateGuestIdentity(storage).guestId),
      JSON.stringify(ladder),
    );
  } catch {
    return;
  }
};

export const recordLadderResult = (
  variant: GameVariant,
  tier: AI_Difficulty,
  won: boolean,
  storage: Storage | null = getBrowserStorage(),
): LadderState => {
  const next = applyLadderResult(readLadder(storage), variant, tier, won);
  saveLadder(next, storage);
  return next;
};
