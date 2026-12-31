import { useEffect, useRef } from "react";
import { GameStatus, type GameModes } from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import {
  archiveEntryForFinishedRound,
  loadMatchHistory,
  onlineArchiveEntryId,
  saveMatch,
} from "@/lib/matchHistory";
import {
  isOnlineArchiveRecorded,
  setOnlineArchiveRecorded,
} from "@/lib/onlineArchiveSession";

export function useRecordOnlineMatchArchive(
  gameState: GameState,
  moves: readonly Move[] | undefined,
  gameMode: typeof GameModes.ONLINE,
  roomId: string,
): void {
  const recordedRoom = useRef<string | null>(null);

  useEffect(() => {
    if (!roomId) return;
    if (gameState.gameStatus === GameStatus.ACTIVE && gameState.moveCount === 0) {
      recordedRoom.current = null;
      setOnlineArchiveRecorded(roomId, false);
      return;
    }
    if (
      gameState.gameStatus !== GameStatus.COMPLETED ||
      !moves ||
      recordedRoom.current === roomId
    ) return;
    if (isOnlineArchiveRecorded(roomId)) {
      recordedRoom.current = roomId;
      return;
    }

    const entry = archiveEntryForFinishedRound(gameState, gameMode, moves);
    if (!entry) return;
    const [saved] = saveMatch({
      ...entry,
      id: onlineArchiveEntryId(roomId, entry),
    });
    if (saved && loadMatchHistory().some((match) => match.id === saved.id)) {
      recordedRoom.current = roomId;
      setOnlineArchiveRecorded(roomId, true);
    }
  }, [gameState, moves, gameMode, roomId]);
}
