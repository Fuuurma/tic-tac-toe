"@vitest-environment jsdom";

import { StrictMode } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "@/game/constants";
import { createInitialGameState, type GameState } from "@/game/logic";
import { RIVAL_START_LEVEL } from "@/game/rival";
import { loadRivalLevels, recordRivalResult } from "@/lib/rivalProgress";
import { useRecordLocalResult } from "./useRecordLocalResult";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
});

afterAll(() => {
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

const finished = ({
  variant = GameVariants.VANISH,
  winner = PlayerSymbol.X,
  aiDifficulty = AI_Difficulty.ADAPTIVE,
  challenge,
}: {
  variant?: GameVariant;
  winner?: PlayerSymbol;
  aiDifficulty?: AI_Difficulty;
  challenge?: boolean;
} = {}): GameState => ({
  ...createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      playerXName: "Ada",
      playerOName: "CPU",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      aiDifficulty,
      variant,
      challenge,
    },
    0,
  ),
  gameStatus: GameStatus.COMPLETED,
  winner,
  moveCount: 5,
});

const recorder = () => ({ recordWin: vi.fn(), recordLoss: vi.fn() });

describe("useRecordLocalResult Rival level", () => {
  it("raises the finished round's variant on a human win", () => {
    const game = finished({ variant: GameVariants.MOVE, winner: PlayerSymbol.X });
    renderHook(() => useRecordLocalResult(game, PlayerSymbol.X, recorder()));

    const levels = loadRivalLevels();
    expect(levels[GameVariants.MOVE]).toBe(RIVAL_START_LEVEL + 1);
    expect(levels[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL);
    expect(levels[GameVariants.SLIDE]).toBe(RIVAL_START_LEVEL);
  });

  it("lowers the finished round's variant on a loss", () => {
    recordRivalResult(GameVariants.SLIDE, true);
    recordRivalResult(GameVariants.SLIDE, true);
    const game = finished({ variant: GameVariants.SLIDE, winner: PlayerSymbol.O });
    renderHook(() => useRecordLocalResult(game, PlayerSymbol.X, recorder()));

    expect(loadRivalLevels()[GameVariants.SLIDE]).toBe(RIVAL_START_LEVEL + 1);
  });

  it("moves the level once for a finished state rendered under StrictMode", () => {
    const game = finished();
    renderHook(() => useRecordLocalResult(game, PlayerSymbol.X, recorder()), {
      wrapper: StrictMode,
    });

    expect(loadRivalLevels()[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL + 1);
  });

  it("does not move the level again when the recorder identity re-renders", () => {
    const game = finished();
    const { rerender } = renderHook(
      ({ current }) => useRecordLocalResult(game, PlayerSymbol.X, current),
      { initialProps: { current: recorder() } },
    );
    expect(loadRivalLevels()[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL + 1);

    rerender({ current: recorder() });
    rerender({ current: recorder() });
    expect(loadRivalLevels()[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL + 1);
  });

  it("leaves storage alone for other tiers and challenge games", () => {
    const hard = finished({ aiDifficulty: AI_Difficulty.HARD });
    renderHook(() => useRecordLocalResult(hard, PlayerSymbol.X, recorder()));
    expect(loadRivalLevels()[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL);

    const challenge = finished({ challenge: true });
    renderHook(() => useRecordLocalResult(challenge, PlayerSymbol.X, recorder()));
    expect(loadRivalLevels()[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL);
  });
});
