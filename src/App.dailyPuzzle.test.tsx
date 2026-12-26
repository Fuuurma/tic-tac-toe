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
  localIsoDate,
} from "@/game/constants";
import {
  createInitialGameState,
  isGameActive,
  legalMoves,
  type GameState,
} from "@/game/logic";
import { decodePuzzle } from "@/game/puzzleCode";
import { solve } from "@/game/solver";
import { dailyStreak, hasSolvedDaily, recordDailySolve } from "@/lib/dailyPuzzleRecord";

const dailyPuzzleMock = vi.hoisted(() => vi.fn());
const getAIMoveMock = vi.hoisted(() => vi.fn());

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

vi.mock("@/game/dailyPuzzle", () => ({ dailyPuzzleMoves: dailyPuzzleMock }));

vi.mock("@/lib/shareCard", () => ({
  shareCardBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

vi.mock("@/game/ai", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/game/ai")>();
  return { ...mod, getAIMove: getAIMoveMock };
});

const DAILY_SEED = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
];

const { default: App } = await import("./App");

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

const todayIso = () => localIsoDate();
const yesterdayIso = () => {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return localIsoDate(date);
};

const dailyKeyPresent = () => {
  for (let index = 0; index < window.localStorage.length; index += 1) {
    if (window.localStorage.key(index)?.startsWith("tic-tac-toe:daily-puzzle:")) {
      return true;
    }
  }
  return false;
};

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:daily-test");
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  dailyPuzzleMock.mockReset();
  dailyPuzzleMock.mockImplementation(() =>
    DAILY_SEED.map((move) => ({ ...move })),
  );
  getAIMoveMock.mockReset();
  getAIMoveMock.mockImplementation((state: GameState) =>
    legalMoves(state).at(-1) ?? null,
  );
  setVisibility("visible");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setVisibility("visible");
  Reflect.deleteProperty(window.navigator, "share");
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

describe("daily puzzle solve record", () => {
  it("records an unassisted daily win and shows the streak", async () => {
    recordDailySolve(yesterdayIso());
    const shareMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "share", {
      configurable: true,
      value: shareMock,
    });

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));
    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));

    expect(hasSolvedDaily(todayIso())).toBe(true);
    expect(dailyStreak(todayIso())).toBe(2);
    expect(
      screen.getByText("Solved today's puzzle — streak: 2"),
    ).toBeTruthy();

    for (const button of screen.getAllByRole("button", { name: "Share board" })) {
      fireEvent.click(button);
    }
    await act(async () => {});
    expect(shareMock).toHaveBeenCalled();
    const payload = shareMock.mock.calls
      .map(
        (call) =>
          call[0] as {
            files?: File[];
            title: string;
            text: string;
            url: string;
          },
      )
      .find((entry) => entry.title === "Tic Tac Toe — daily puzzle");
    expect(payload).toBeDefined();
    if (!payload) return;
    expect(payload.title).toBe("Tic Tac Toe — daily puzzle");
    expect(payload.files).toHaveLength(1);
    expect(payload.files?.[0].type).toBe("image/png");
    expect(payload.text).toContain(todayIso());
    expect(payload.text).toContain("2");
    const shareUrl = new URL(payload.url);
    expect(shareUrl.origin).toBe(window.location.origin);
    expect(shareUrl.pathname).toBe(window.location.pathname);
    const code = shareUrl.searchParams.get("puzzle");
    expect(code).not.toBeNull();
    const decoded = decodePuzzle(code as string);
    expect(decoded).not.toBeNull();
    expect(decoded !== null && isGameActive(decoded)).toBe(true);
    expect(decoded?.currentPlayer).toBe(PlayerSymbol.X);
    expect(decoded?.variant).toBe(GameVariants.VANISH);
    const expected = createInitialGameState(
      {
        gameMode: GameModes.VS_COMPUTER,
        variant: GameVariants.VANISH,
        challenge: true,
        playerXName: "Human",
        playerOName: "Master",
        playerColor: Color.BLUE,
        opponentColor: Color.RED,
        humanSymbol: PlayerSymbol.X,
        opponentType: PlayerTypes.COMPUTER,
        aiDifficulty: AI_Difficulty.MASTER,
        turnDurationMs: null,
        initialMoves: DAILY_SEED.map((move) => ({ ...move })),
      },
      0,
    );
    expect(decoded?.board).toEqual(expected.board);
    expect(decoded?.moves).toEqual(expected.moves);
  });

  it("does not record an assisted daily win", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));
    fireEvent.click(screen.getByRole("button", { name: "Hint" }));
    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));

    expect(hasSolvedDaily(todayIso())).toBe(false);
    expect(dailyKeyPresent()).toBe(false);
    expect(screen.getByText("Solved with hints")).toBeTruthy();
  });

  it("records no daily entry for a Master Challenge win", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(screen.getByRole("button", { name: "Master Challenge" }));
    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 1, empty/ }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 2, empty/ }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));

    expect(hasSolvedDaily(todayIso())).toBe(false);
    expect(dailyKeyPresent()).toBe(false);
    expect(screen.getByText("Solved in 3 moves (best: 3)")).toBeTruthy();
  });
});
