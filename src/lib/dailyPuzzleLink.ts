import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import { dailyPuzzleMoves } from "@/game/dailyPuzzle";
import {
  createInitialGameState,
  isGameActive,
  type GameState,
} from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";

export const dailyPuzzlePosition = (isoDate: string): GameState | null => {
  const moves = dailyPuzzleMoves(isoDate);
  if (moves === null) return null;
  const state = createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      challenge: true,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
      initialMoves: moves,
    },
    0,
  );
  return isGameActive(state) && state.currentPlayer === PlayerSymbol.X
    ? state
    : null;
};

export const dailyPuzzleCode = (isoDate: string): string | null => {
  const position = dailyPuzzlePosition(isoDate);
  return position === null ? null : encodePuzzle(position);
};

export const dailyPuzzleShareUrl = (
  isoDate: string,
  origin: string,
  pathname: string,
): string => {
  const code = dailyPuzzleCode(isoDate);
  return code === null
    ? `${origin}${pathname}`
    : `${origin}${pathname}?puzzle=${encodeURIComponent(code)}`;
};
