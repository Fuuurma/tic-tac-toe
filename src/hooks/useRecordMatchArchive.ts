import { useEffect, useRef } from "react";
import type { GameMode } from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { archiveEntryForFinishedRound, saveMatch } from "@/lib/matchHistory";

export function useRecordMatchArchive(
  gameState: GameState,
  moves: readonly Move[],
  gameMode: GameMode,
  roundId: number,
): void {
  const archivedRoundId = useRef<number | null>(null);

  useEffect(() => {
    if (archivedRoundId.current === roundId) return;
    const entry = archiveEntryForFinishedRound(gameState, gameMode, moves);
    if (entry === null) return;
    saveMatch(entry);
    archivedRoundId.current = roundId;
  }, [gameState, moves, gameMode, roundId]);
}
