import { describe, expect, it } from "vitest";
import { GameStatus, GameVariants, PlayerSymbol } from "./constants";
import {
  applyMove,
  freshGameState,
  legalMoves,
  type GameState,
} from "./logic";
import { buildTables, canonicalKeyOf } from "./solver";

const reconstruct = (
  variant: (typeof GameVariants)[keyof typeof GameVariants],
  sideToMove: number,
  xLedger: readonly number[],
  oLedger: readonly number[],
): GameState => {
  const state = freshGameState();
  const board = state.board.slice();
  for (const cell of xLedger) board[cell] = PlayerSymbol.X;
  for (const cell of oLedger) board[cell] = PlayerSymbol.O;
  return {
    ...state,
    variant,
    board,
    currentPlayer: sideToMove === 0 ? PlayerSymbol.X : PlayerSymbol.O,
    moves: {
      [PlayerSymbol.X]: xLedger.slice(),
      [PlayerSymbol.O]: oLedger.slice(),
    },
    gameStatus: GameStatus.ACTIVE,
  };
};

describe("solver equivalence with the engine", () => {
  for (const variant of [GameVariants.VANISH, GameVariants.MOVE, GameVariants.SLIDE]) {
    it(
      `matches applyMove on every reachable ${variant} state`,
      { timeout: 120_000 },
      () => {
        const solution = buildTables(variant);
        let checked = 0;
        for (const state of solution.states) {
          if (state.terminal) continue;
          const gs = reconstruct(variant, state.sideToMove, state.xLedger, state.oLedger);
          const engineKeys = legalMoves(gs)
            .map((move) => {
              const next = applyMove(gs, move);
              if (!next) throw new Error("engine rejected its own legal move");
              return canonicalKeyOf(next);
            })
            .sort((a, b) => a - b);
          const solverKeys = state.successorKeys.slice().sort((a, b) => a - b);
          expect(solverKeys).toEqual(engineKeys);
          checked += 1;
        }
        expect(checked).toBeGreaterThan(0);
      },
    );
  }
});
