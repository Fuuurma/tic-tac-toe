"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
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

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

const hasStatusMatching = (text: string) =>
  screen
    .queryAllByRole("status")
    .some((element) => element.textContent?.includes(text));

const settleLazySurfaces = () =>
  act(async () => {
    await vi.dynamicImportSettled();
  });

const playMove = (state: GameState, cell: number): GameState => {
  const next = makeMove(state, cell);
  if (!next) throw new Error(`fixture move ${cell} rejected`);
  return next;
};

const oneMoveFromWin = (): GameState =>
  [0, 3, 1, 4].reduce(playMove, createInitialGameState({
    gameMode: GameModes.VS_COMPUTER,
    playerXName: "Ada",
    playerOName: "CPU",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    humanSymbol: PlayerSymbol.X,
    aiDifficulty: AI_Difficulty.NORMAL,
    opponentType: PlayerTypes.COMPUTER,
    variant: GameVariants.VANISH,
    turnDurationMs: null,
  }));

const seedNearWin = () =>
  saveLocalGameSnapshot({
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
      aiDifficulty: AI_Difficulty.NORMAL,
      opponentName: "CPU",
      opponentType: PlayerTypes.COMPUTER,
      onlineRoomId: "",
      onlineAction: "create",
      turnDurationMs: null,
    } satisfies GameSetup,
    humanSymbol: PlayerSymbol.X,
    gameState: oneMoveFromWin(),
  });

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:returning");
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  setVisibility("visible");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setVisibility("visible");
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

describe("live coach strip in local Vanish games", () => {
  it("appears after starting a default vs Computer game and toggles", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();

    const coach = screen.getByRole("button", { name: "Coach" });
    expect(coach.getAttribute("aria-pressed")).toBe("true");
    expect(hasStatusMatching("Perfect play:")).toBe(true);

    fireEvent.click(coach);
    expect(coach.getAttribute("aria-pressed")).toBe("false");
    expect(hasStatusMatching("Perfect play:")).toBe(false);

    fireEvent.click(coach);
    expect(coach.getAttribute("aria-pressed")).toBe("true");
    expect(hasStatusMatching("Perfect play:")).toBe(true);
  });

  it("keeps the Master Challenge strip without a duplicate Coach strip", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(screen.getByRole("button", { name: "Master Challenge" }));
    await settleLazySurfaces();

    expect(screen.getByRole("button", { name: "Hint" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Coach" })).toBeNull();
    expect(hasStatusMatching("Perfect play:")).toBe(false);
  });

  it("drops the Coach strip once the round completes and restores it on Play again", async () => {
    seedNearWin();
    render(<App />);
    await settleLazySurfaces();

    expect(screen.getByRole("button", { name: "Coach" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Row 1 column 3, empty/ }),
    );

    expect(screen.queryByRole("button", { name: "Coach" })).toBeNull();
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.getByRole("button", { name: "Coach" })).toBeTruthy();
  });
});
