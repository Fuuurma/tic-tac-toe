import { GAME_RULES, GameStatus, PlayerSymbol } from "@/game/constants";
import { isPlayerConfig, validRoundMoves } from "@/lib/peer.wire";
import type { GameState, Move } from "@/game/logic";
import { ROOM_ID_PATTERN } from "@/lib/roomId";
import { getBrowserStorage } from "@/lib/storage";
import {
  ONLINE_RESUME_WINDOW_MS,
  isWithinResumeWindow,
} from "@/lib/onlineResumeWindow";

export interface HostSnapshot {
  version: 1;
  roomId: string;
  hostSymbol: PlayerSymbol;
  gameState: GameState;
  roundMoves?: readonly Move[];
  savedAt?: number;
}

interface StoredHostSnapshot extends HostSnapshot {
  savedAt: number;
}

export const HOST_SNAPSHOT_STORAGE_KEY = "tic-tac-toe:host-snapshot";
export const HOST_SNAPSHOT_RESUME_MS = ONLINE_RESUME_WINDOW_MS;

const isPlayerSymbol = (value: unknown): value is PlayerSymbol =>
  value === PlayerSymbol.X || value === PlayerSymbol.O;

const isBoardCell = (value: unknown): boolean =>
  value === null || isPlayerSymbol(value);

const isGameStatusValue = (value: unknown): value is GameStatus =>
  value === GameStatus.WAITING ||
  value === GameStatus.ACTIVE ||
  value === GameStatus.COMPLETED;

const hasValidPlayers = (value: unknown): boolean => {
  if (!value || typeof value !== "object") return false;
  const players = value as Record<string, unknown>;
  return (
    isPlayerConfig(players[PlayerSymbol.X], PlayerSymbol.X) &&
    isPlayerConfig(players[PlayerSymbol.O], PlayerSymbol.O)
  );
};

const isHostSnapshot = (value: unknown): value is StoredHostSnapshot => {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Record<string, unknown>;
  if (snapshot.version !== 1) return false;
  if (
    typeof snapshot.savedAt !== "number" ||
    !Number.isFinite(snapshot.savedAt)
  ) {
    return false;
  }
  if (
    typeof snapshot.roomId !== "string" ||
    !ROOM_ID_PATTERN.test(snapshot.roomId)
  ) {
    return false;
  }
  if (!isPlayerSymbol(snapshot.hostSymbol)) return false;
  const gameState = snapshot.gameState;
  if (!gameState || typeof gameState !== "object") return false;
  const state = gameState as Record<string, unknown>;
  if (
    !Array.isArray(state.board) ||
    state.board.length !== GAME_RULES.BOARD_SIZE ||
    !state.board.every(isBoardCell)
  ) {
    return false;
  }
  if (!isGameStatusValue(state.gameStatus)) return false;
  return hasValidPlayers(state.players) && validRoundMoves(snapshot.roundMoves, state.moveCount);
};

export function saveHostSnapshot(
  snapshot: HostSnapshot,
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      HOST_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ ...snapshot, savedAt: Date.now() }),
    );
  } catch {
    return;
  }
}

export function loadHostSnapshot(
  storage: Storage | null = getBrowserStorage(),
): HostSnapshot | null {
  if (!storage) return null;
  let rawText: string | null;
  try {
    rawText = storage.getItem(HOST_SNAPSHOT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (rawText === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    clearHostSnapshot(storage);
    return null;
  }
  if (!isHostSnapshot(raw)) {
    clearHostSnapshot(storage);
    return null;
  }
  if (!isWithinResumeWindow(raw.savedAt, Date.now())) {
    clearHostSnapshot(storage);
    return null;
  }
  const snapshot: HostSnapshot = { ...raw };
  delete snapshot.savedAt;
  return snapshot;
}

export function isExpiredHostSnapshotStored(
  storage: Storage | null = getBrowserStorage(),
): boolean {
  if (!storage) return false;
  let rawText: string | null;
  try {
    rawText = storage.getItem(HOST_SNAPSHOT_STORAGE_KEY);
  } catch {
    return false;
  }
  if (rawText === null) return false;
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return false;
  }
  if (!isHostSnapshot(raw)) return false;
  return !isWithinResumeWindow(raw.savedAt, Date.now());
}

export function clearHostSnapshot(
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(HOST_SNAPSHOT_STORAGE_KEY);
  } catch {
    return;
  }
}
