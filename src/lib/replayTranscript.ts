import {
  GameStatus,
  localIsoDate,
  type GameMode,
  type GameVariant,
} from "../game/constants";
import { variantOf, type GameState, type Move } from "../game/logic";
import { formatTranscript } from "../game/notation";
import { MAX_REPLAY_MOVES } from "./replayCode";
import { projectReplayStates } from "./replayLink";

export interface FinishedRoundReplay {
  variant: GameVariant;
  moves: readonly Move[];
  gameState: GameState;
}

export function finishedRoundReplay(
  gameState: GameState,
  gameMode: GameMode | undefined,
  moves: readonly Move[] | undefined,
): FinishedRoundReplay | null {
  const terminal =
    (gameState.gameStatus !== GameStatus.ACTIVE || gameState.winner !== null) &&
    gameState.gameStatus !== GameStatus.WAITING;
  if (!terminal || gameMode === undefined) return null;
  if (
    moves === undefined ||
    moves.length !== gameState.moveCount ||
    moves.length > MAX_REPLAY_MOVES
  ) {
    return null;
  }
  const variant = variantOf(gameState);
  const states = projectReplayStates(variant, moves);
  const final = states?.[states.length - 1];
  if (!final) return null;
  if (final.board.some((cell, index) => cell !== gameState.board[index])) {
    return null;
  }
  if (
    !gameState.forfeited &&
    gameState.winner !== null &&
    final.winner !== gameState.winner
  ) {
    return null;
  }
  return { variant, moves, gameState };
}

export function roundTranscript(
  gameState: GameState,
  moves: readonly Move[],
  date: string = localIsoDate(),
): string {
  return formatTranscript(
    {
      playerX: gameState.players.X.username,
      playerO: gameState.players.O.username,
      result: gameState.winner === null ? "Draw" : `${gameState.winner} wins`,
      date,
    },
    moves,
    variantOf(gameState),
  );
}
