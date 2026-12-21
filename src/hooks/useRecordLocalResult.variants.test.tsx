"@vitest-environment jsdom";

import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  AI_Difficulty,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
  type PlayerSymbol as PlayerSymbolType,
} from "@/game/constants";
import { freshGameState, type GameState } from "@/game/logic";
import { useRecordLocalResult } from "./useRecordLocalResult";

const active = (variant?: GameVariant): GameState => ({
  ...freshGameState(),
  gameMode: GameModes.VS_COMPUTER,
  gameStatus: GameStatus.ACTIVE,
  aiDifficulty: AI_Difficulty.HARD,
  moveCount: 0,
  ...(variant ? { variant } : {}),
});

const finished = (
  variant?: GameVariant,
  winner: PlayerSymbolType = PlayerSymbol.X,
): GameState => ({
  ...active(variant),
  gameStatus: GameStatus.COMPLETED,
  winner,
  moveCount: 5,
});

function setup(initial: GameState, humanSymbol: PlayerSymbolType = PlayerSymbol.X) {
  const record = { recordWin: vi.fn(), recordLoss: vi.fn() };
  const view = renderHook(
    ({ state }: { state: GameState }) =>
      useRecordLocalResult(state, humanSymbol, record),
    { initialProps: { state: initial } },
  );
  return { record, rerender: (state: GameState) => view.rerender({ state }) };
}

describe("useRecordLocalResult rule attribution", () => {
  it.each([
    GameVariants.VANISH,
    GameVariants.MOVE,
    GameVariants.SLIDE,
  ])("records a %s win with its rule", (variant) => {
    const { record, rerender } = setup(active(variant));
    rerender(finished(variant));

    expect(record.recordWin).toHaveBeenCalledTimes(1);
    expect(record.recordWin.mock.calls[0][0]).toMatchObject({ variant });
  });

  it("defaults a state without an explicit rule to Vanish", () => {
    const { record, rerender } = setup(active());
    rerender(finished());

    expect(record.recordWin.mock.calls[0][0]).toMatchObject({
      variant: GameVariants.VANISH,
    });
  });

  it("records a challenge game as Vanish", () => {
    const { record, rerender } = setup({ ...active(GameVariants.VANISH), challenge: true });
    rerender({
      ...finished(GameVariants.VANISH),
      challenge: true,
    });

    expect(record.recordWin.mock.calls[0][0]).toMatchObject({
      challenge: true,
      variant: GameVariants.VANISH,
    });
  });

  it("records the rule on a loss too", () => {
    const { record, rerender } = setup(active(GameVariants.SLIDE));
    rerender(finished(GameVariants.SLIDE, PlayerSymbol.O));

    expect(record.recordLoss).toHaveBeenCalledTimes(1);
    expect(record.recordLoss.mock.calls[0][0]).toMatchObject({
      variant: GameVariants.SLIDE,
    });
    expect(record.recordWin).not.toHaveBeenCalled();
  });
});
