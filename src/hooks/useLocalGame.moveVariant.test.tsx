// @vitest-environment jsdom

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  TURN_DURATION_MS,
} from "@/game/constants";
import { applyMove, legalMoves } from "@/game/logic";
import { useLocalGame, type LocalGameInput } from "./useLocalGame";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
});

afterAll(() => {
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

function makeMoveInput(overrides: Partial<LocalGameInput> = {}): LocalGameInput {
  return {
    gameMode: GameModes.VS_FRIEND,
    playerName: "Ada",
    opponentName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    aiDifficulty: AI_Difficulty.EASY,
    variant: GameVariants.MOVE,
    ...overrides,
  };
}

function stepSeconds(count: number) {
  for (let i = 0; i < count; i += 1) {
    act(() => {
      vi.advanceTimersByTime(1000);
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const click = (result: { current: ReturnType<typeof useLocalGame> }, index: number) => {
  act(() => {
    result.current.handleCellClick(index);
  });
};

const placePhase = (
  result: { current: ReturnType<typeof useLocalGame> },
  xCells: number[],
  oCells: number[],
) => {
  for (let i = 0; i < 3; i += 1) {
    click(result, xCells[i]);
    click(result, oCells[i]);
  }
};

describe("useLocalGame MOVE variant", () => {
  it("places normally for the first three marks each, then rejects placements", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    expect(result.current.gameState.moveCount).toBe(6);
    expect(result.current.gameState.currentPlayer).toBe(PlayerSymbol.X);
    click(result, 0);
    expect(result.current.gameState.moveCount).toBe(6);
    expect(result.current.gameState.board[0]).toBeNull();
  });

  it("exposes own marks as selectable once the mover must relocate", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    expect(result.current.selectableIndices).toEqual([]);
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    expect(result.current.selectableIndices).toEqual([4, 8, 1]);
    expect(result.current.selectedIndex).toBeNull();
  });

  it("select → empty cell commits a shift", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    click(result, 8);
    expect(result.current.selectedIndex).toBe(8);
    expect(result.current.gameState.moveCount).toBe(6);

    click(result, 6);
    expect(result.current.gameState.moveCount).toBe(7);
    expect(result.current.gameState.board[8]).toBeNull();
    expect(result.current.gameState.board[6]).toBe(PlayerSymbol.X);
    expect(result.current.gameState.moves[PlayerSymbol.X]).toEqual([4, 1, 6]);
    expect(result.current.selectedIndex).toBeNull();
  });

  it("clicking the selected mark deselects; clicking another own mark switches", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    click(result, 1);
    expect(result.current.selectedIndex).toBe(1);
    click(result, 4);
    expect(result.current.selectedIndex).toBe(4);
    click(result, 4);
    expect(result.current.selectedIndex).toBeNull();
  });

  it("empty cell with no selection does nothing", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    click(result, 6);
    expect(result.current.gameState.moveCount).toBe(6);
    expect(result.current.selectedIndex).toBeNull();
  });

  it("cancelSelection drops the pick-up", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    click(result, 8);
    expect(result.current.selectedIndex).toBe(8);
    act(() => {
      result.current.cancelSelection();
    });
    expect(result.current.selectedIndex).toBeNull();
  });

  it("clears the selection when the turn times out", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    click(result, 8);
    expect(result.current.selectedIndex).toBe(8);
    stepSeconds(TURN_DURATION_MS / 1000);
    expect(result.current.gameState.moveCount).toBe(7);
    expect(result.current.selectedIndex).toBeNull();
  });

  it("clears the selection on reset", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    click(result, 8);
    act(() => {
      result.current.handleReset();
    });
    expect(result.current.selectedIndex).toBeNull();
    expect(result.current.gameState.moveCount).toBe(0);
  });

  it("clears the selection while paused", () => {
    const { result } = renderHook(() => useLocalGame(makeMoveInput()));
    placePhase(result, [4, 8, 1], [2, 3, 5]);

    click(result, 8);
    act(() => {
      result.current.setPaused(true);
    });
    expect(result.current.selectedIndex).toBeNull();
  });

  it("the AI plays legal MOVE turns against the computer", () => {
    const { result } = renderHook(
      () => useLocalGame(makeMoveInput({ gameMode: GameModes.VS_COMPUTER, opponentName: "CPU" })),
    );
    const humanCells = [0, 2, 6];
    for (const cell of humanCells) {
      click(result, cell);
      act(() => {
        vi.advanceTimersByTime(2000);
      });
    }
    expect(result.current.gameState.moves[PlayerSymbol.O]).toHaveLength(3);
    for (let turn = 0; turn < 4; turn += 1) {
      const before = result.current.gameState;
      if (before.winner !== null) break;
      expect(before.currentPlayer).toBe(PlayerSymbol.X);
      expect(result.current.selectableIndices.length).toBeGreaterThan(0);
      const from = result.current.selectableIndices[0];
      const to = before.board.findIndex((cell) => cell === null);
      click(result, from);
      click(result, to);
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      const after = result.current.gameState;
      if (after.winner !== null) break;
      expect(after.moveCount).toBe(before.moveCount + 2);
    }
  });

  it("AI moves in MOVE are always legal", () => {
    const { result } = renderHook(
      () => useLocalGame(makeMoveInput({ gameMode: GameModes.VS_COMPUTER, opponentName: "CPU" })),
    );
    click(result, 4);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    click(result, 0);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    const state = result.current.gameState;
    for (const symbol of [PlayerSymbol.X, PlayerSymbol.O] as const) {
      for (const index of state.moves[symbol]) {
        expect(state.board[index]).toBe(symbol);
      }
    }
    expect(legalMoves(state).every((move) => applyMove(state, move) !== null)).toBe(true);
  });
});
