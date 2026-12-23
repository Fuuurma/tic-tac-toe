"@vitest-environment jsdom";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  AI_Difficulty,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import { freshGameState, type GameState } from "@/game/logic";
import type { GameReview } from "@/game/review";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { emptyGradeCounts, readGameProgress } from "@/lib/gameProgress";
import { useRecordLocalResult } from "./useRecordLocalResult";

const active = (): GameState => ({
  ...freshGameState(),
  gameMode: GameModes.VS_COMPUTER,
  gameStatus: GameStatus.ACTIVE,
  aiDifficulty: AI_Difficulty.HARD,
  moveCount: 0,
});

const finished = (overrides: Partial<GameState> = {}): GameState => ({
  ...active(),
  gameStatus: GameStatus.COMPLETED,
  winner: PlayerSymbol.X,
  moveCount: 5,
  ...overrides,
});

const review = (overrides: Partial<GameReview> = {}): GameReview => ({
  supported: true,
  variant: GameVariants.VANISH,
  plies: [],
  counts: { best: 2, good: 1, mistake: 3, blunder: 1, unknown: 0 },
  biggestSwing: null,
  ...overrides,
});

function setup(initial: GameState, gameReview?: GameReview | null) {
  const record = { recordWin: vi.fn(), recordLoss: vi.fn() };
  const view = renderHook(
    ({ state }: { state: GameState }) =>
      useRecordLocalResult(state, PlayerSymbol.X, record, gameReview),
    { initialProps: { state: initial } },
  );
  return { record, rerender: (state: GameState) => view.rerender({ state }) };
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:hook-test");
});

describe("useRecordLocalResult progress history", () => {
  it("appends a finished Vanish game once with no grades when no review is at hand", () => {
    const { rerender } = setup(active());
    const state = finished();
    rerender(state);
    rerender({ ...state, turnTimeRemaining: 4000 });

    const history = readGameProgress();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      variant: GameVariants.VANISH,
      result: "win",
      grades: emptyGradeCounts(),
    });
  });

  it("reuses the review the caller already computed", () => {
    const { rerender } = setup(active(), review());
    rerender(finished());
    expect(readGameProgress()).toHaveLength(1);
    expect(readGameProgress()[0].grades).toEqual(review().counts);
  });

  it("ignores a review that is unsupported or belongs to another rule", () => {
    const unsupported = setup(
      active(),
      review({
        supported: false,
        counts: { best: 9, good: 0, mistake: 0, blunder: 0, unknown: 0 },
      }),
    );
    unsupported.rerender(finished());
    expect(readGameProgress()[0].grades).toEqual(emptyGradeCounts());

    const mismatched = renderHook(
      ({ state }: { state: GameState }) =>
        useRecordLocalResult(
          state,
          PlayerSymbol.X,
          { recordWin: vi.fn(), recordLoss: vi.fn() },
          review({ variant: GameVariants.MOVE }),
        ),
      { initialProps: { state: active() } },
    );
    mismatched.rerender({ state: finished({ moveCount: 8 }) });
    expect(readGameProgress()[1].grades).toEqual(emptyGradeCounts());
  });

  it("files the computer's win as a loss and a finished draw as a draw", () => {
    const { rerender } = setup(active());
    rerender(finished({ winner: PlayerSymbol.O }));
    expect(readGameProgress()[0].result).toBe("loss");

    rerender(active());
    rerender(finished({ winner: null, moveCount: 6 }));
    expect(readGameProgress()[1].result).toBe("draw");
  });

  it("records local games for every rule, including friend games", () => {
    const { rerender } = setup(active());
    rerender(finished({ variant: GameVariants.MOVE }));
    rerender(active());
    rerender(finished({ variant: GameVariants.SLIDE, moveCount: 7 }));
    rerender(active());
    rerender(
      finished({
        gameMode: GameModes.VS_FRIEND,
        variant: GameVariants.VANISH,
        moveCount: 9,
      }),
    );

    const history = readGameProgress();
    expect(history.map((item) => item.variant)).toEqual([
      GameVariants.MOVE,
      GameVariants.SLIDE,
      GameVariants.VANISH,
    ]);
  });

  it("does not record online games or games still in progress", () => {
    const { rerender } = setup(active());
    rerender(finished({ gameMode: GameModes.ONLINE }));
    expect(readGameProgress()).toEqual([]);

    rerender(active());
    rerender({ ...finished(), gameStatus: GameStatus.ACTIVE, winner: null });
    expect(readGameProgress()).toEqual([]);
  });

  it("still records wins and losses in the stats recorder", () => {
    const { record, rerender } = setup(active());
    rerender(finished());
    expect(record.recordWin).toHaveBeenCalledTimes(1);
    expect(record.recordLoss).not.toHaveBeenCalled();

    rerender(active());
    rerender(finished({ winner: PlayerSymbol.O, moveCount: 7 }));
    expect(record.recordLoss).toHaveBeenCalledTimes(1);
  });

  it("records a rematch of the same length and ignores per-tick copies", () => {
    const { rerender } = setup(active());
    const state = finished();
    rerender(state);
    rerender({ ...state, turnTimeRemaining: 3000 });
    expect(readGameProgress()).toHaveLength(1);

    rerender(active());
    rerender(finished({ winner: PlayerSymbol.O }));
    expect(readGameProgress()).toHaveLength(2);
  });
});
