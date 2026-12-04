import { describe, expect, it } from "vitest";
import { AI_Difficulty, Color, GameModes, GameVariants, PlayerSymbol, PlayerTypes } from "./constants";
import { getAIMove } from "./ai";
import { createInitialGameState, legalMoves, applyMove } from "./logic";

describe("MASTER without installed solver tables", () => {
  it("still returns a legal move via the HARD fallback", () => {
    const state = createInitialGameState({
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
    });
    const move = getAIMove(state, AI_Difficulty.MASTER, PlayerSymbol.X);
    expect(move).not.toBeNull();
    const legal = legalMoves(state).some(
      (candidate) => candidate.to === move?.to && (candidate.from ?? null) === (move?.from ?? null),
    );
    expect(legal).toBe(true);
    expect(applyMove(state, move!)).not.toBeNull();
  });
});
