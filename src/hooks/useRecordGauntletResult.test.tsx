"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  type GameSetup,
  type PlayerSymbol as PlayerSymbolType,
} from "@/game/constants";
import { freshGameState, type GameState } from "@/game/logic";
import { nextOpponent } from "@/game/ladder";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { loadLadder } from "@/lib/ladderProgress";
import { useRecordGauntletResult } from "./useRecordGauntletResult";

const GUEST = "guest:gauntlet-result";

const setupFixture = (overrides: Partial<GameSetup> = {}): GameSetup => ({
  displayName: "Ada",
  color: Color.BLUE,
  opponentColor: Color.RED,
  playerShape: SymbolShape.X,
  opponentShape: SymbolShape.O,
  gameMode: GameModes.VS_COMPUTER,
  variant: GameVariants.VANISH,
  aiDifficulty: AI_Difficulty.EASY,
  opponentName: "CPU",
  opponentType: PlayerTypes.COMPUTER,
  onlineRoomId: "",
  onlineAction: "create",
  gauntlet: true,
  ...overrides,
});

const active = (overrides: Partial<GameState> = {}): GameState => ({
  ...freshGameState(),
  gameMode: GameModes.VS_COMPUTER,
  gameStatus: GameStatus.ACTIVE,
  variant: GameVariants.VANISH,
  aiDifficulty: AI_Difficulty.EASY,
  moveCount: 0,
  ...overrides,
});

const finished = (
  winner: PlayerSymbolType,
  moveCount = 5,
  overrides: Partial<GameState> = {},
): GameState => ({
  ...active(overrides),
  gameStatus: GameStatus.COMPLETED,
  winner,
  moveCount,
});

function setup(
  initial: GameState,
  gameSetup: GameSetup = setupFixture(),
  humanSymbol: PlayerSymbolType = PlayerSymbol.X,
) {
  const view = renderHook(
    ({ state }: { state: GameState }) =>
      useRecordGauntletResult(state, humanSymbol, gameSetup),
    { initialProps: { state: initial } },
  );
  return { rerender: (state: GameState) => view.rerender({ state }) };
}

const vanishRung = () => loadLadder()[GameVariants.VANISH];

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

describe("useRecordGauntletResult", () => {
  it("records the rung when the human wins the gauntlet game", () => {
    const { rerender } = setup(active());
    rerender(finished(PlayerSymbol.X));

    expect(vanishRung()).toEqual([AI_Difficulty.EASY]);
    expect(nextOpponent(loadLadder(), GameVariants.MOVE)).toBe(
      AI_Difficulty.EASY,
    );
  });

  it("records nothing when the computer wins", () => {
    const { rerender } = setup(active());
    rerender(finished(PlayerSymbol.O));

    expect(vanishRung()).toEqual([]);
  });

  it("records nothing while the game is unfinished or after an exit", () => {
    const { rerender } = setup(active());
    rerender({ ...active(), moveCount: 3 });
    rerender(freshGameState());

    expect(vanishRung()).toEqual([]);
  });

  it("records nothing for a setup without the gauntlet flag", () => {
    const { rerender } = setup(
      active(),
      setupFixture({ gauntlet: undefined }),
    );
    rerender(finished(PlayerSymbol.X));

    expect(vanishRung()).toEqual([]);
  });

  it("records nothing when the finished game is another variant", () => {
    const { rerender } = setup(active());
    rerender(finished(PlayerSymbol.X, 5, { variant: GameVariants.MOVE }));

    expect(loadLadder()[GameVariants.MOVE]).toEqual([]);
    expect(vanishRung()).toEqual([]);
  });

  it("records nothing when the finished game is another tier", () => {
    const { rerender } = setup(active());
    rerender(
      finished(PlayerSymbol.X, 5, { aiDifficulty: AI_Difficulty.HARD }),
    );

    expect(vanishRung()).toEqual([]);
  });

  it("does not skip a rung when the same tier is won again", () => {
    const { rerender } = setup(active());
    rerender(finished(PlayerSymbol.X));
    rerender(active());
    rerender(finished(PlayerSymbol.X));

    expect(vanishRung()).toEqual([AI_Difficulty.EASY]);
    expect(nextOpponent(loadLadder(), GameVariants.VANISH)).toBe(
      AI_Difficulty.NORMAL,
    );
  });

  it("attributes the win to the symbol the human actually holds", () => {
    const { rerender } = setup(
      active(),
      setupFixture(),
      PlayerSymbol.O,
    );
    rerender(finished(PlayerSymbol.O));

    expect(vanishRung()).toEqual([AI_Difficulty.EASY]);
  });
});
