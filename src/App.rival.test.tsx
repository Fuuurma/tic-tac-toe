"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  localIsoDate,
  type GameSetup,
} from "@/game/constants";
import { createInitialGameState, makeMove, type GameState } from "@/game/logic";
import { saveLocalGameSnapshot } from "@/lib/localGameSnapshot";
import { solve } from "@/game/solver";

vi.mock("@/components/backgroundPattern", () => ({ BackgroundPattern: () => null }));

vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({
    count: null,
    refresh: vi.fn(),
    serverDown: false,
    online: true,
  }),
}));

vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const { default: App } = await import("./App");

const GUEST_ID = "guest:rival-test";

const setupFixture = (aiDifficulty: AI_Difficulty): GameSetup => ({
  displayName: "Ada",
  color: Color.BLUE,
  opponentColor: Color.RED,
  playerShape: SymbolShape.X,
  opponentShape: SymbolShape.O,
  gameMode: GameModes.VS_COMPUTER,
  variant: GameVariants.VANISH,
  aiDifficulty,
  opponentName: "CPU",
  opponentType: PlayerTypes.COMPUTER,
  onlineRoomId: "",
  onlineAction: "create",
  turnDurationMs: null,
});

const initialState = (
  aiDifficulty: AI_Difficulty,
  rivalLevel?: number,
): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      playerXName: "Ada",
      playerOName: "CPU",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      aiDifficulty,
      rivalLevel,
      opponentType: PlayerTypes.COMPUTER,
      variant: GameVariants.VANISH,
      turnDurationMs: null,
    },
    0,
  );

const play = (state: GameState, index: number): GameState => {
  const next = makeMove(state, index);
  if (!next) throw new Error(`fixture move ${index} rejected`);
  return next;
};

const humanToWin = (rivalLevel: number): GameState =>
  [0, 3, 1, 4].reduce(play, initialState(AI_Difficulty.ADAPTIVE, rivalLevel));

const computerToWin = (rivalLevel: number): GameState =>
  [3, 0, 4, 1, 6].reduce(play, initialState(AI_Difficulty.ADAPTIVE, rivalLevel));

const hardToWin = (): GameState =>
  [0, 3, 1, 4].reduce(play, initialState(AI_Difficulty.HARD));

const seed = (gameState: GameState, aiDifficulty: AI_Difficulty) =>
  saveLocalGameSnapshot({
    version: 1,
    savedAtIso: localIsoDate(),
    setup: setupFixture(aiDifficulty),
    humanSymbol: PlayerSymbol.X,
    gameState,
  });

const RIVAL_MESSAGES =
  /moves up to level|drops to level|top level|stays at level/;

const settleLazySurfaces = () =>
  act(async () => {
    await vi.dynamicImportSettled();
  });

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST_ID);
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

describe("Rival level announcement at the end of a round", () => {
  it("says where the Rival moves after a won round, then clears on the next game", async () => {
    seed(humanToWin(3), AI_Difficulty.ADAPTIVE);
    render(<App />);
    await settleLazySurfaces();

    expect(screen.queryByText(RIVAL_MESSAGES)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));

    expect(screen.getByText("Rival moves up to level 4")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.queryByText(RIVAL_MESSAGES)).toBeNull();
  });

  it("says where the Rival drops after a lost round", async () => {
    seed(computerToWin(5), AI_Difficulty.ADAPTIVE);
    render(<App />);
    await settleLazySurfaces();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText("Rival drops to level 4")).toBeTruthy();
  });

  it("marks a win at the Rival's top level", async () => {
    seed(humanToWin(10), AI_Difficulty.ADAPTIVE);
    render(<App />);
    await settleLazySurfaces();

    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));

    expect(
      screen.getByText("You beat the Rival at its top level"),
    ).toBeTruthy();
  });

  it("marks a loss at the Rival's floor level", async () => {
    seed(computerToWin(1), AI_Difficulty.ADAPTIVE);
    render(<App />);
    await settleLazySurfaces();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText("Rival stays at level 1")).toBeTruthy();
  });

  it("stays silent for other tiers", async () => {
    seed(hardToWin(), AI_Difficulty.HARD);
    render(<App />);
    await settleLazySurfaces();

    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));

    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(screen.queryByText(RIVAL_MESSAGES)).toBeNull();
  });
});
