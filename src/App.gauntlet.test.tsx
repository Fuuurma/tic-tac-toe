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

const GUEST_ID = "guest:gauntlet-test";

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
  turnDurationMs: null,
  ...overrides,
});

const initialState = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      playerXName: "Ada",
      playerOName: "CPU",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      aiDifficulty: AI_Difficulty.EASY,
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

const humanToWin = (): GameState =>
  [0, 3, 1, 4].reduce(play, initialState());

const seed = (setup: GameSetup) =>
  saveLocalGameSnapshot({
    version: 1,
    savedAtIso: localIsoDate(),
    setup,
    humanSymbol: PlayerSymbol.X,
    gameState: humanToWin(),
  });

const settleLazySurfaces = () =>
  act(async () => {
    await vi.dynamicImportSettled();
  });

const winResumedGameAndExit = async () => {
  await settleLazySurfaces();
  fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));
  fireEvent.click(screen.getByRole("button", { name: "Exit game" }));
};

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

describe("a resumed gauntlet rung", () => {
  it("advances the ladder when the resumed gauntlet game is won", async () => {
    seed(setupFixture({ gauntlet: true }));
    render(<App />);

    await winResumedGameAndExit();
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));

    expect(screen.getByText("Vanish · next: Normal")).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Play Vanish gauntlet against Normal",
      }),
    ).toBeTruthy();
  });

  it("leaves the rung unchanged when the same game has no gauntlet flag", async () => {
    seed(setupFixture());
    render(<App />);

    await winResumedGameAndExit();
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));

    expect(screen.getByText("Vanish · next: Easy")).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Play Vanish gauntlet against Easy",
      }),
    ).toBeTruthy();
  });
});
