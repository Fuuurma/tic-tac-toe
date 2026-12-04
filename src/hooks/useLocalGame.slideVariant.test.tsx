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
} from "@/game/constants";
import { useLocalGame, type LocalGameInput } from "./useLocalGame";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
});

afterAll(() => {
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

function makeSlideInput(overrides: Partial<LocalGameInput> = {}): LocalGameInput {
  return {
    gameMode: GameModes.VS_FRIEND,
    playerName: "Ada",
    opponentName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    aiDifficulty: AI_Difficulty.EASY,
    variant: GameVariants.SLIDE,
    ...overrides,
  };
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

const fillThree = (
  result: { current: ReturnType<typeof useLocalGame> },
  xCells: number[],
  oCells: number[],
) => {
  for (let i = 0; i < 3; i += 1) {
    click(result, xCells[i]);
    click(result, oCells[i]);
  }
};

describe("useLocalGame SLIDE variant", () => {
  it("places on an empty cell with nothing selected, evicting the oldest", () => {
    const { result } = renderHook(() => useLocalGame(makeSlideInput()));
    fillThree(result, [0, 1, 5], [3, 6, 8]);

    expect(result.current.selectableIndices).toEqual([0, 1, 5]);
    click(result, 4);
    expect(result.current.gameState.moveCount).toBe(7);
    expect(result.current.gameState.board[0]).toBeNull();
    expect(result.current.gameState.board[4]).toBe(PlayerSymbol.X);
    expect(result.current.gameState.moves[PlayerSymbol.X]).toEqual([1, 5, 4]);
  });

  it("select → adjacent empty commits a slide", () => {
    const { result } = renderHook(() => useLocalGame(makeSlideInput()));
    fillThree(result, [0, 1, 5], [3, 6, 8]);

    click(result, 0);
    expect(result.current.selectedIndex).toBe(0);
    expect(result.current.targetIndices).toEqual([4]);

    click(result, 4);
    expect(result.current.gameState.moveCount).toBe(7);
    expect(result.current.gameState.board[0]).toBeNull();
    expect(result.current.gameState.moves[PlayerSymbol.X]).toEqual([1, 5, 4]);
    expect(result.current.selectedIndex).toBeNull();
  });

  it("a non-adjacent empty cell only clears the selection and never places", () => {
    const { result } = renderHook(() => useLocalGame(makeSlideInput()));
    fillThree(result, [0, 1, 5], [3, 6, 8]);

    click(result, 0);
    expect(result.current.selectedIndex).toBe(0);
    const before = result.current.gameState.moveCount;
    click(result, 7);
    expect(result.current.selectedIndex).toBeNull();
    expect(result.current.gameState.moveCount).toBe(before);
    expect(result.current.gameState.board[7]).toBeNull();
    expect(result.current.gameState.moves[PlayerSymbol.X]).toEqual([0, 1, 5]);
  });

  it("places normally after a cleared selection", () => {
    const { result } = renderHook(() => useLocalGame(makeSlideInput()));
    fillThree(result, [0, 1, 5], [3, 6, 8]);

    click(result, 0);
    click(result, 7);
    expect(result.current.selectedIndex).toBeNull();
    click(result, 2);
    expect(result.current.gameState.moveCount).toBe(7);
    expect(result.current.gameState.board[2]).toBe(PlayerSymbol.X);
  });
});
