import { useEffect, useRef } from "react";
import {
  GameStatus,
  type GameSetup,
  type PlayerSymbol,
} from "@/game/constants";
import { variantOf, type GameState } from "@/game/logic";
import { recordLadderResult } from "@/lib/ladderProgress";

export function useRecordGauntletResult(
  gameState: GameState,
  humanSymbol: PlayerSymbol,
  setup: GameSetup,
) {
  const recordedMoveCount = useRef(-1);
  const { gameStatus, moveCount, winner, aiDifficulty } = gameState;
  const variant = variantOf(gameState);
  const { gauntlet, variant: setupVariant, aiDifficulty: setupTier } = setup;

  useEffect(() => {
    if (gameStatus === GameStatus.ACTIVE && moveCount === 0) {
      recordedMoveCount.current = -1;
    }
    if (gauntlet !== true) return;
    if (winner === null || winner !== humanSymbol) return;
    if (variant !== setupVariant) return;
    if (aiDifficulty === undefined || aiDifficulty !== setupTier) return;
    if (moveCount === recordedMoveCount.current) return;
    recordedMoveCount.current = moveCount;
    recordLadderResult(variant, aiDifficulty, true);
  }, [
    gameStatus,
    moveCount,
    winner,
    aiDifficulty,
    variant,
    humanSymbol,
    gauntlet,
    setupVariant,
    setupTier,
  ]);
}
