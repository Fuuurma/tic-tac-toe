import { useCallback, useState } from "react";
import { GameStatus, PlayerSymbol, PlayerTypes } from "@/game/constants";
import type { GameState } from "@/game/logic";
import { bestMoves, challengeStatus } from "@/game/challenge";
import { useSolverReady } from "./useSolverReady";
import { variantOf } from "@/game/logic";

export interface ChallengeHudState {
  forced: boolean;
  movesLeft: number;
  hintIndex: number | null;
  assisted: boolean;
  hintEnabled: boolean;
  requestHint: () => void;
}

export function useChallenge(gameState: GameState, enabled: boolean): ChallengeHudState | null {
  const [hint, setHint] = useState<{ moveCount: number; cell: number } | null>(null);
  const [assisted, setAssisted] = useState(false);
  const [seenMoveCount, setSeenMoveCount] = useState(gameState.moveCount);
  if (gameState.moveCount !== seenMoveCount) {
    setSeenMoveCount(gameState.moveCount);
    if (gameState.moveCount === 0 && assisted) setAssisted(false);
  }

  useSolverReady(variantOf(gameState));
  const status = enabled ? challengeStatus(gameState) : null;
  const humanToMove =
    gameState.gameStatus === GameStatus.ACTIVE &&
    gameState.currentPlayer === PlayerSymbol.X &&
    gameState.players[PlayerSymbol.X].type === PlayerTypes.HUMAN;
  const winningMoves = enabled && humanToMove ? bestMoves(gameState) : [];

  const requestHint = useCallback(() => {
    const winning = bestMoves(gameState);
    if (winning.length === 0) return;
    const pick = winning[Math.floor(Math.random() * winning.length)];
    setHint({ moveCount: gameState.moveCount, cell: pick.to });
    setAssisted(true);
  }, [gameState]);

  if (!enabled) return null;
  return {
    forced: status?.forced ?? false,
    movesLeft: status?.movesLeft ?? 0,
    hintIndex: hint !== null && hint.moveCount === gameState.moveCount ? hint.cell : null,
    assisted,
    hintEnabled: winningMoves.length > 0,
    requestHint,
  };
}
