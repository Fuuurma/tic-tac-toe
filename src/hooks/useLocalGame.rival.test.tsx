"@vitest-environment jsdom";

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
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  localIsoDate,
  type GameVariant,
} from "@/game/constants";
import { createInitialGameState } from "@/game/logic";
import { RIVAL_START_LEVEL } from "@/game/rival";
import type { LocalGameSnapshot } from "@/lib/localGameSnapshot";
import { loadRivalLevels, recordRivalResult } from "@/lib/rivalProgress";
import { useLocalGame, type LocalGameInput } from "./useLocalGame";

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
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const input = (
  variant: GameVariant,
  overrides: Partial<LocalGameInput> = {},
): LocalGameInput => ({
  gameMode: GameModes.VS_COMPUTER,
  playerName: "Ada",
  opponentName: "CPU",
  playerColor: Color.BLUE,
  opponentColor: Color.RED,
  aiDifficulty: AI_Difficulty.ADAPTIVE,
  variant,
  ...overrides,
});

const resumeSnapshot = (rivalLevel: number): LocalGameSnapshot => ({
  version: 1,
  savedAtIso: localIsoDate(),
  setup: {
    displayName: "Ada",
    color: Color.BLUE,
    opponentColor: Color.RED,
    playerShape: SymbolShape.X,
    opponentShape: SymbolShape.O,
    gameMode: GameModes.VS_COMPUTER,
    variant: GameVariants.VANISH,
    aiDifficulty: AI_Difficulty.ADAPTIVE,
    opponentName: "CPU",
    opponentType: PlayerTypes.COMPUTER,
    onlineRoomId: "",
    onlineAction: "create",
  },
  humanSymbol: PlayerSymbol.X,
  gameState: createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      playerXName: "Ada",
      playerOName: "CPU",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      aiDifficulty: AI_Difficulty.ADAPTIVE,
      rivalLevel,
      turnDurationMs: null,
    },
    0,
  ),
});

const raiseLevel = (variant: GameVariant, steps: number) => {
  for (let step = 0; step < steps; step += 1) recordRivalResult(variant, true);
};

describe("useLocalGame Rival level", () => {
  it("captures each variant's stored level at round start", () => {
    raiseLevel(GameVariants.VANISH, 2);
    raiseLevel(GameVariants.MOVE, 1);
    const levels = loadRivalLevels();

    const vanish = renderHook(() => useLocalGame(input(GameVariants.VANISH)));
    const move = renderHook(() => useLocalGame(input(GameVariants.MOVE)));
    const slide = renderHook(() => useLocalGame(input(GameVariants.SLIDE)));

    expect(vanish.result.current.gameState.rivalLevel).toBe(
      levels[GameVariants.VANISH],
    );
    expect(vanish.result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL + 2);
    expect(move.result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL + 1);
    expect(slide.result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL);
  });

  it("keeps the round's level when storage changes mid-round and reads it on reset", () => {
    const { result, rerender } = renderHook(
      (props: LocalGameInput) => useLocalGame(props),
      { initialProps: input(GameVariants.VANISH) },
    );
    expect(result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL);

    act(() => {
      raiseLevel(GameVariants.VANISH, 2);
    });
    expect(loadRivalLevels()[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL + 2);

    rerender(input(GameVariants.MOVE));
    expect(result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL);
    rerender(input(GameVariants.VANISH));
    expect(result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL);

    act(() => {
      result.current.handleReset();
    });
    expect(result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL + 2);
  });

  it("keeps variants independent through reset", () => {
    raiseLevel(GameVariants.MOVE, 3);
    const { result } = renderHook(() => useLocalGame(input(GameVariants.SLIDE)));
    expect(result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL);

    act(() => {
      result.current.handleReset();
    });
    expect(result.current.gameState.rivalLevel).toBe(RIVAL_START_LEVEL);
  });

  it("keeps the saved level when a round is resumed from a snapshot", () => {
    raiseLevel(GameVariants.VANISH, 2);
    const resumed = renderHook(() =>
      useLocalGame(input(GameVariants.VANISH, { resume: resumeSnapshot(8) })),
    );
    expect(resumed.result.current.gameState.rivalLevel).toBe(8);
  });

  it("carries no rivalLevel for other tiers or friend games", () => {
    const hard = renderHook(() =>
      useLocalGame(
        input(GameVariants.VANISH, { aiDifficulty: AI_Difficulty.HARD }),
      ),
    );
    expect(hard.result.current.gameState.rivalLevel).toBeUndefined();

    const friend = renderHook(() =>
      useLocalGame(input(GameVariants.VANISH, { gameMode: GameModes.VS_FRIEND })),
    );
    expect(friend.result.current.gameState.rivalLevel).toBeUndefined();
  });
});
