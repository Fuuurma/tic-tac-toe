"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  localIsoDate,
  type GameMode,
  type GameVariant,
} from "@/game/constants";
import { createInitialGameState, isGameActive, makeMove, type GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { solve, type SolverTables } from "@/game/solver";
import { setLocale } from "@/i18n/language";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { saveLocalGameSnapshot } from "@/lib/localGameSnapshot";

vi.mock("@/components/backgroundPattern", () => ({ BackgroundPattern: () => null }));
vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({ count: null, refresh: vi.fn(), serverDown: false, online: true }),
}));
vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

const DAILY_SEED = [0, 3, 1, 4].map((to) => ({ from: null, to }));
vi.mock("@/game/dailyPuzzle", () => ({ dailyPuzzleMoves: () => DAILY_SEED }));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const { SolverReviewStrip } = await import("./solverReview");
const { default: App } = await import("../App");

const BLUNDER_GAME = [1, 4, 3, 2, 0, 6];
const CLEAN_GAME = [1, 3, 0, 4, 2];

const newGame = (
  variant: GameVariant = GameVariants.VANISH,
  gameMode: GameMode = GameModes.VS_FRIEND,
): GameState => ({
  ...createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant,
    playerXName: "Ada",
    playerOName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  }),
  gameMode,
});

const after = (state: GameState, cell: number): GameState => {
  const next = makeMove(state, cell);
  if (!next) throw new Error(`illegal fixture move ${cell}`);
  return next;
};

const renderStrip = (start: GameState, cells: number[]) => {
  const view = render(<SolverReviewStrip gameState={start} />);
  let state = start;
  for (const cell of cells) {
    state = after(state, cell);
    view.rerender(<SolverReviewStrip gameState={state} />);
  }
  return { ...view, state };
};

const review = () => screen.queryByRole("region", { name: "Solver review" });
const counts = () =>
  within(review()!)
    .getAllByRole("listitem")
    .map((item) => item.textContent);
const clickCell = (cell: number) =>
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(`Row ${Math.floor(cell / 3) + 1} column ${(cell % 3) + 1}`),
    }),
  );

interface StubWorker {
  onmessage: ((event: { data: { variant: GameVariant; tables: SolverTables } }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  posted: unknown[];
}

const stubWorker = () => {
  const instances: StubWorker[] = [];
  const original = (globalThis as { Worker?: unknown }).Worker;
  class MockWorker implements StubWorker {
    onmessage: StubWorker["onmessage"] = null;
    onerror: StubWorker["onerror"] = null;
    posted: unknown[] = [];
    constructor() {
      instances.push(this);
    }
    postMessage(message: unknown) {
      this.posted.push(message);
    }
  }
  vi.stubGlobal("Worker", MockWorker);
  const restore = () => {
    if (original === undefined) {
      delete (globalThis as { Worker?: unknown }).Worker;
    } else {
      (globalThis as { Worker?: unknown }).Worker = original;
    }
  };
  return { instances, restore };
};

const seedRound = (cells: number[], variant: GameVariant = GameVariants.VANISH) =>
  saveLocalGameSnapshot({
    version: 1,
    savedAtIso: localIsoDate(),
    humanSymbol: PlayerSymbol.X,
    setup: {
      displayName: "Ada",
      color: Color.BLUE,
      opponentColor: Color.RED,
      playerShape: SymbolShape.X,
      opponentShape: SymbolShape.O,
      gameMode: GameModes.VS_FRIEND,
      variant,
      aiDifficulty: AI_Difficulty.EASY,
      opponentName: "Bob",
      opponentType: PlayerTypes.HUMAN,
      onlineRoomId: "",
      onlineAction: "create",
    },
    gameState: cells.reduce(after, newGame(variant)),
  });

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:review-test");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setLocale("en");
});

describe("SolverReviewStrip", () => {
  it("names the decisive blunder and counts every grade", () => {
    renderStrip(newGame(), BLUNDER_GAME);
    expect(within(review()!).getByText("Decisive move: #3 by Ada (Blunder)")).toBeTruthy();
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 1"]);
  });

  it("says so when every move held the solver line", () => {
    renderStrip(newGame(), CLEAN_GAME);
    expect(within(review()!).getByText("Every move held the solver line")).toBeTruthy();
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 0"]);
  });

  it("reads in Spanish", () => {
    setLocale("es");
    renderStrip(newGame(), BLUNDER_GAME);
    const region = screen.getByRole("region", { name: "Análisis de la partida" });
    expect(region.textContent).toContain("Jugada decisiva: n.º 3 de Ada (Error grave)");
  });

  it("stays out of unfinished, Move, Slide and online games", () => {
    expect(renderStrip(newGame(), [1, 4, 3]).container.childElementCount).toBe(0);
    for (const start of [
      newGame(GameVariants.MOVE),
      newGame(GameVariants.SLIDE),
      newGame(GameVariants.VANISH, GameModes.ONLINE),
    ]) {
      const { container, state } = renderStrip(start, CLEAN_GAME);
      expect(isGameActive(state)).toBe(false);
      expect(container.childElementCount).toBe(0);
    }
  });

  it("ignores clock ticks and starts over with the next round", () => {
    const { rerender, state } = renderStrip(newGame(), BLUNDER_GAME);
    rerender(<SolverReviewStrip gameState={{ ...state }} />);
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 1"]);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss solver review" }));
    expect(review()).toBeNull();

    let next = newGame();
    rerender(<SolverReviewStrip gameState={next} />);
    for (const cell of CLEAN_GAME) {
      next = after(next, cell);
      rerender(<SolverReviewStrip gameState={next} />);
    }
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 0"]);
  });

  it("leaves no hidden focus target when dismissed from the keyboard", () => {
    renderStrip(newGame(), BLUNDER_GAME);
    const dismiss = screen.getByRole("button", { name: "Dismiss solver review" });
    dismiss.focus();
    fireEvent.click(dismiss);
    expect(review()).toBeNull();
    expect(document.activeElement).not.toBe(dismiss);
    expect(document.querySelector("[tabindex]")).toBeNull();
  });

  it("wraps a long decisive name instead of clipping it", () => {
    const longName = "Alexandrina Featherstonehaugh-WilloughbyTheThird";
    const start = {
      ...newGame(),
      players: {
        X: { ...newGame().players.X, username: longName },
        O: newGame().players.O,
      },
    };
    renderStrip(start, BLUNDER_GAME);
    const verdict = within(review()!).getByText(
      `Decisive move: #3 by ${longName} (Blunder)`,
    );
    expect(verdict.className).not.toContain("line-clamp");
  });
});

describe("solver readiness transitions", () => {
  it("fills the opening compass once the Worker builds the variant tables", async () => {
    vi.resetModules();
    const { instances, restore } = stubWorker();
    try {
      const solver = await import("@/game/solver");
      const { OpeningCompass } = await import("./game/openingCompass");
      render(<OpeningCompass />);
      expect(
        within(screen.getByTestId("opening-grid")).queryAllByRole("button"),
      ).toHaveLength(0);
      expect(instances[0]?.posted).toEqual([[GameVariants.VANISH]]);

      const { tables } = solver.buildTables(GameVariants.VANISH);
      act(() => {
        instances[0].onmessage?.({ data: { variant: GameVariants.VANISH, tables } });
      });

      expect(
        await within(screen.getByTestId("opening-grid")).findAllByRole("button"),
      ).toHaveLength(9);
      fireEvent.click(screen.getByTestId("opening-cell-4"));
      expect(
        within(screen.getByTestId("reply-panel")).getAllByTestId(/^reply-\d+$/),
      ).toHaveLength(8);
    } finally {
      restore();
      vi.resetModules();
    }
  }, 30_000);

  it("shows the post-game review once the Worker finishes building tables", async () => {
    vi.resetModules();
    const { instances, restore } = stubWorker();
    try {
      const solver = await import("@/game/solver");
      const { SolverReviewStrip: FreshStrip } = await import("./solverReview");
      let state = newGame();
      const view = render(<FreshStrip gameState={state} />);
      for (const cell of BLUNDER_GAME) {
        state = after(state, cell);
        view.rerender(<FreshStrip gameState={state} />);
      }
      expect(review()).toBeNull();
      expect(instances[0]?.posted).toContainEqual([GameVariants.VANISH]);

      const { tables } = solver.buildTables(GameVariants.VANISH);
      act(() => {
        instances[0].onmessage?.({ data: { variant: GameVariants.VANISH, tables } });
      });

      expect(await screen.findByRole("region", { name: "Solver review" })).toBeTruthy();
      expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 1"]);
    } finally {
      restore();
      vi.resetModules();
    }
  }, 30_000);
});

describe("the local game-over surface", () => {
  it("places the final board ahead of the solver review", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    BLUNDER_GAME.forEach(clickCell);

    const board = screen.getByRole("group", { name: "Tic Tac Toe game board" });
    const strip = review()!;
    expect(
      board.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("reviews a pass-and-play game and leaves focus on Play again", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    BLUNDER_GAME.slice(0, -1).forEach(clickCell);
    expect(review()).toBeNull();
    clickCell(6);
    expect(review()?.textContent).toMatch(/Decisive move: #3 by .+ \(Blunder\)/);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play again" }));

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(review()).toBeNull();
  });

  it("moves focus to Play again when the strip is dismissed from the keyboard", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    BLUNDER_GAME.forEach(clickCell);
    const dismiss = screen.getByRole("button", { name: "Dismiss solver review" });
    dismiss.focus();
    fireEvent.click(dismiss);
    expect(review()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play again" }));
  });

  it("still reviews the whole game after a page reload mid-round", () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    BLUNDER_GAME.slice(0, 4).forEach(clickCell);
    first.unmount();

    render(<App />);
    BLUNDER_GAME.slice(4).forEach(clickCell);
    expect(review()?.textContent).toMatch(/Decisive move: #3 by .+ \(Blunder\)/);
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 1"]);
  });

  it("shows no review when the resumed game has no matching move log", () => {
    seedRound(BLUNDER_GAME.slice(0, 5));
    render(<App />);
    clickCell(6);
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(review()).toBeNull();
  });

  it("shows no review after a Move game", () => {
    seedRound(CLEAN_GAME.slice(0, 4), GameVariants.MOVE);
    render(<App />);
    clickCell(2);
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(review()).toBeNull();
  });

  it("grades only the moves played in a daily puzzle", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));
    clickCell(2);
    expect(counts()).toEqual(["Best 1", "Good 0", "Mistake 0", "Blunder 0"]);
  });

  it("reviews a shared puzzle against the computer", () => {
    const puzzle = DAILY_SEED.map((move) => move.to).reduce(after, {
      ...newGame(),
      challenge: true,
    });
    window.history.replaceState({}, "", `/?puzzle=${encodePuzzle(puzzle)}`);
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Play this puzzle" }));
    act(() => clickCell(2));
    expect(counts()).toEqual(["Best 1", "Good 0", "Mistake 0", "Blunder 0"]);
  });
});
