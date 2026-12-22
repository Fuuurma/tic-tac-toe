import { GameVariants, PlayerSymbol } from "@/game/constants";
import {
  makeMove,
  makeShift,
  variantOf,
  type GameState,
  type Move,
} from "@/game/logic";
import { decodePuzzle, encodePuzzle } from "@/game/puzzleCode";
import { reviewGame } from "@/game/review";
import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

export const MAX_MISTAKE_DRILLS = 20;

export interface MistakeDrill {
  code: string;
  addedAt: string;
}

export const MISTAKE_DRILLS_STORAGE_PREFIX = "tic-tac-toe:mistake-drills:";

const storageKey = (storage: Storage | null): string =>
  `${MISTAKE_DRILLS_STORAGE_PREFIX}${getOrCreateGuestIdentity(storage).guestId}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isValidDate = (value: string): boolean => !Number.isNaN(Date.parse(value));

const parseDrill = (value: unknown): MistakeDrill | null => {
  if (!isRecord(value)) return null;
  const { code, addedAt } = value;
  if (typeof code !== "string" || code.length === 0) return null;
  if (typeof addedAt !== "string" || !isValidDate(addedAt)) return null;
  if (decodePuzzle(code) === null) return null;
  return { code, addedAt };
};

const dedupeAndCap = (drills: readonly MistakeDrill[]): MistakeDrill[] => {
  const seen = new Set<string>();
  const out: MistakeDrill[] = [];
  for (const drill of drills) {
    if (seen.has(drill.code)) continue;
    seen.add(drill.code);
    out.push(drill);
    if (out.length === MAX_MISTAKE_DRILLS) break;
  }
  return out;
};

const newestFirst = (drills: readonly MistakeDrill[]): MistakeDrill[] =>
  [...drills].sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));

const writeMistakeDrills = (
  drills: readonly MistakeDrill[],
  storage: Storage | null,
): void => {
  if (storage === null) return;
  try {
    storage.setItem(storageKey(storage), JSON.stringify(drills));
  } catch {
    return;
  }
};

export const readMistakeDrills = (
  storage: Storage | null = getBrowserStorage(),
): MistakeDrill[] => {
  if (storage === null) return [];
  try {
    const raw = storage.getItem(storageKey(storage));
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const drills: MistakeDrill[] = [];
    for (const entry of parsed) {
      const drill = parseDrill(entry);
      if (drill !== null) drills.push(drill);
    }
    return dedupeAndCap(newestFirst(drills));
  } catch {
    return [];
  }
};

export const addMistakeDrills = (
  codes: readonly string[],
  storage: Storage | null = getBrowserStorage(),
  now: Date = new Date(),
): MistakeDrill[] => {
  const existing = readMistakeDrills(storage);
  const seen = new Set(existing.map((drill) => drill.code));
  const addedAt = Number.isNaN(now.getTime())
    ? new Date().toISOString()
    : now.toISOString();
  const added: MistakeDrill[] = [];
  for (const code of codes) {
    if (typeof code !== "string" || seen.has(code)) continue;
    if (decodePuzzle(code) === null) continue;
    seen.add(code);
    added.push({ code, addedAt });
  }
  if (added.length === 0) return existing;
  const next = dedupeAndCap([...added, ...existing]);
  writeMistakeDrills(next, storage);
  return next;
};

export const removeMistakeDrill = (
  code: string,
  storage: Storage | null = getBrowserStorage(),
): MistakeDrill[] => {
  const existing = readMistakeDrills(storage);
  const next = existing.filter((drill) => drill.code !== code);
  if (next.length === existing.length) return existing;
  writeMistakeDrills(next, storage);
  return next;
};

export const extractMissedWinCodes = (
  initial: GameState,
  moves: readonly Move[],
  humanSymbol: PlayerSymbol,
): string[] => {
  if (variantOf(initial) !== GameVariants.VANISH) return [];
  const review = reviewGame(initial, moves);
  if (!review.supported) return [];
  const codes: string[] = [];
  const seen = new Set<string>();
  let current = initial;
  for (const ply of review.plies) {
    if (
      ply.mover === humanSymbol &&
      ply.outcomeBefore === "win" &&
      (ply.grade === "mistake" || ply.grade === "blunder")
    ) {
      const code = encodePuzzle(current);
      if (code !== null && !seen.has(code)) {
        seen.add(code);
        codes.push(code);
      }
    }
    const next =
      ply.move.from === null
        ? makeMove(current, ply.move.to, 0)
        : makeShift(current, ply.move.from, ply.move.to, 0);
    if (!next) break;
    current = next;
  }
  return codes;
};
