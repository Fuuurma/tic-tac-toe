import { useEffect } from "react";
import { GameStatus, type GameMode } from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { archiveEntryForFinishedRound, saveMatch } from "@/lib/matchHistory";
import {
  clearOnlineArchiveRecorded,
  isOnlineArchiveRecorded,
  markOnlineArchiveRecorded,
} from "@/lib/onlineArchiveSession";

export function useRecordOnlineMatchArchive(
  gameState: GameState,
  moves: readonly Move[] | undefined,
  gameMode: GameMode,
  roomId: string | null | undefined,
): void {
  const roomKey = roomId ?? "";
  useEffect(() => {
    if (roomKey.length === 0) return;
    if (
      gameState.gameStatus === GameStatus.ACTIVE &&
      gameState.moveCount === 0
    ) {
      clearOnlineArchiveRecorded(roomKey);
      return;
    }
    if (isOnlineArchiveRecorded(roomKey)) return;
    if (moves === undefined) return;
    const entry = archiveEntryForFinishedRound(gameState, gameMode, moves);
    if (entry === null) return;
    saveMatch(entry);
    markOnlineArchiveRecorded(roomKey);
  }, [gameState, moves, gameMode, roomKey]);
}
