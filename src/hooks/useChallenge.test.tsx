// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useChallenge } from "./useChallenge";
import {
  applyMove,
  createInitialGameState,
  type GameState,
} from "@/game/logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import { solve } from "@/game/solver";

solve(GameVariants.VANISH);
solve(GameVariants.MOVE);
solve(GameVariants.SLIDE);

const start = (): GameState =>
  createInitialGameState({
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
  });

describe("useChallenge", () => {
  it("reports the start as not forced, with the hint already live for the openings", () => {
    const { result } = renderHook(() => useChallenge(start(), true));
    expect(result.current?.forced).toBe(false);
    expect(result.current?.hintEnabled).toBe(true);
    expect(result.current?.hintIndex).toBeNull();
    expect(result.current?.assisted).toBe(false);
  });

  it("a hint request sets the hint cell on a fastest-winning target and marks the round assisted", () => {
    const { result } = renderHook(() => useChallenge(start(), true));
    act(() => result.current?.requestHint());
    expect(result.current?.hintIndex).not.toBeNull();
    expect([1, 3, 5, 7]).toContain(result.current?.hintIndex);
    expect(result.current?.assisted).toBe(true);
  });

  it("the hint retires when a move commits", () => {
    let state = start();
    const { result, rerender } = renderHook(
      ({ s }: { s: GameState }) => useChallenge(s, true),
      { initialProps: { s: state } },
    );
    act(() => result.current?.requestHint());
    expect(result.current?.hintIndex).not.toBeNull();
    const cell = result.current?.hintIndex;
    state = applyMove(state, { from: null, to: cell ?? 1 }) ?? state;
    rerender({ s: state });
    expect(result.current?.hintIndex).toBeNull();
    expect(result.current?.assisted).toBe(true);
  });

  it("is disabled while it is not the human's turn", () => {
    const state = applyMove(start(), { from: null, to: 1 });
    if (!state) throw new Error("move rejected");
    const { result } = renderHook(() => useChallenge(state, true));
    expect(result.current?.forced).toBe(true);
    expect(result.current?.hintEnabled).toBe(false);
  });

  it("returns null when not enabled", () => {
    const { result } = renderHook(() => useChallenge(start(), false));
    expect(result.current).toBeNull();
  });
});
