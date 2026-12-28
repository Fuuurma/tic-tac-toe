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
import { buildTables, solve, type SolverTables } from "@/game/solver";
import { setLocale } from "@/i18n/language";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { saveLocalGameSnapshot } from "@/lib/localGameSnapshot";
import { readMistakeDrills } from "@/lib/mistakeDrills";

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

interface StubWorker {
  onmessage: ((event: { data: { variant: GameVariant; tables: SolverTables } }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  posted: unknown[];
}

const stubWorkers = (): StubWorker[] => {
  const instances: StubWorker[] = [];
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
  return instances;
};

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

const review = (name = "Solver review") => screen.queryByRole("region", { name });
const reviewToggle = (name = "Solver review") =>
  within(review(name)!).getByRole("button", { name });
const openReview = (name = "Solver review") => {
  const toggle = reviewToggle(name);
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
  return toggle;
};
const reviewPanel = (name = "Solver review") => {
  const id = reviewToggle(name).getAttribute("aria-controls");
  return id === null ? null : document.getElementById(id);
};
const counts = () => {
  const list = within(review()!).getByRole("list", { name: "Grade counts" });
  return within(list)
    .getAllByRole("listitem")
    .map((item) => item.textContent);
};
const clickCell = (cell: number) =>
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(`Row ${Math.floor(cell / 3) + 1} column ${(cell % 3) + 1}`),
    }),
  );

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
  vi.stubGlobal("Worker", undefined);
  setLocale("en");
});

describe("SolverReviewStrip", () => {
  it("names the decisive blunder and counts every grade", () => {
    renderStrip(newGame(), BLUNDER_GAME);
    openReview();
    expect(
      within(reviewPanel()!).getByText("Decisive move: #3 by Ada (Blunder)"),
    ).toBeTruthy();
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 1"]);
  });

  it("says so when every move held the solver line", () => {
    renderStrip(newGame(), CLEAN_GAME);
    openReview();
    expect(
      within(reviewPanel()!).getByText("Every move held the solver line"),
    ).toBeTruthy();
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 0"]);
  });

  it("reads in Spanish", () => {
    setLocale("es");
    renderStrip(newGame(), BLUNDER_GAME);
    const region = screen.getByRole("region", { name: "Análisis de la partida" });
    openReview("Análisis de la partida");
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
    openReview();
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 1"]);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss solver review" }));
    expect(review()).toBeNull();

    let next = newGame();
    rerender(<SolverReviewStrip gameState={next} />);
    for (const cell of CLEAN_GAME) {
      next = after(next, cell);
      rerender(<SolverReviewStrip gameState={next} />);
    }
    openReview();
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
    openReview();
    const verdict = within(reviewPanel()!).getByText(
      `Decisive move: #3 by ${longName} (Blunder)`,
    );
    expect(verdict.className).not.toContain("line-clamp");
  });

  it("fills the review and saves drills once the Worker delivers tables", async () => {
    const instances = stubWorkers();
    vi.resetModules();
    const { SolverReviewStrip: FreshStrip } = await import("./solverReview");

    const start = newGame(GameVariants.VANISH, GameModes.VS_COMPUTER);
    start.players[PlayerSymbol.O].type = PlayerTypes.COMPUTER;
    const view = render(<FreshStrip gameState={start} />);
    let state = start;
    for (const cell of BLUNDER_GAME) {
      state = after(state, cell);
      view.rerender(<FreshStrip gameState={state} />);
    }

    expect(review()).toBeNull();
    expect(readMistakeDrills()).toEqual([]);

    const { tables } = buildTables(GameVariants.VANISH);
    act(() => {
      instances[0]?.onmessage?.({
        data: { variant: GameVariants.VANISH, tables },
      });
    });

    openReview();
    expect(
      within(reviewPanel()!).getByText("Decisive move: #3 by Ada (Blunder)"),
    ).toBeTruthy();
    expect(
      within(reviewPanel()!).getByText(/Missed wins saved to drills/),
    ).toBeTruthy();
    expect(readMistakeDrills().length).toBeGreaterThan(0);
  }, 30_000);
});

describe("the local game-over surface", () => {
  const settleLazySurfaces = () =>
    act(async () => {
      await vi.dynamicImportSettled();
    });

  it("places the final board ahead of the solver review", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();
    BLUNDER_GAME.forEach(clickCell);

    const board = screen.getByRole("group", { name: "Tic Tac Toe game board" });
    const strip = await screen.findByRole("region", { name: "Solver review" });
    expect(
      board.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("reviews a pass-and-play game and leaves focus on Play again", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();
    BLUNDER_GAME.slice(0, -1).forEach(clickCell);
    expect(review()).toBeNull();
    clickCell(6);
    openReview();
    expect(reviewPanel()!.textContent).toMatch(
      /Decisive move: #3 by .+ \(Blunder\)/,
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play again" }));

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(review()).toBeNull();
  });

  it("moves focus to Play again when the strip is dismissed from the keyboard", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();
    BLUNDER_GAME.forEach(clickCell);
    const dismiss = screen.getByRole("button", { name: "Dismiss solver review" });
    dismiss.focus();
    fireEvent.click(dismiss);
    expect(review()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play again" }));
  });

  it("still reviews the whole game after a page reload mid-round", async () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();
    BLUNDER_GAME.slice(0, 4).forEach(clickCell);
    first.unmount();

    render(<App />);
    BLUNDER_GAME.slice(4).forEach(clickCell);
    openReview();
    expect(reviewPanel()!.textContent).toMatch(
      /Decisive move: #3 by .+ \(Blunder\)/,
    );
    expect(counts()).toEqual(["Best 1", "Good 4", "Mistake 0", "Blunder 1"]);
  });

  it("shows no review when the resumed game has no matching move log", async () => {
    seedRound(BLUNDER_GAME.slice(0, 5));
    render(<App />);
    await settleLazySurfaces();
    clickCell(6);
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(review()).toBeNull();
  });

  it("shows no review after a Move game", async () => {
    seedRound(CLEAN_GAME.slice(0, 4), GameVariants.MOVE);
    render(<App />);
    await settleLazySurfaces();
    clickCell(2);
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(review()).toBeNull();
  });

  it("grades only the moves played in a daily puzzle", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));
    await settleLazySurfaces();
    clickCell(2);
    openReview();
    expect(counts()).toEqual(["Best 1", "Good 0", "Mistake 0", "Blunder 0"]);
  });

  it("reviews a shared puzzle against the computer", async () => {
    const puzzle = DAILY_SEED.map((move) => move.to).reduce(after, {
      ...newGame(),
      challenge: true,
    });
    window.history.replaceState({}, "", `/?puzzle=${encodePuzzle(puzzle)}`);
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Play this puzzle" }));
    await settleLazySurfaces();
    act(() => clickCell(2));
    openReview();
    expect(counts()).toEqual(["Best 1", "Good 0", "Mistake 0", "Blunder 0"]);
  });

  it("keeps verdict, counts, retry and sharing behind one Solver review toggle", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();
    [0, 3, 1, 4, 2].forEach(clickCell);

    const region = await screen.findByRole("region", { name: "Solver review" });
    expect(
      within(region).getAllByRole("button", { name: "Solver review" }),
    ).toHaveLength(1);
    const toggle = reviewToggle();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(reviewPanel()).toBeNull();
    expect(
      within(region).queryByText(
        /Decisive move|held the solver line|could not be graded/,
      ),
    ).toBeNull();
    expect(within(region).queryAllByRole("listitem")).toHaveLength(0);
    expect(
      within(region).queryByRole("button", { name: /Try that move again/ }),
    ).toBeNull();
    expect(
      within(region).queryByRole("button", { name: "Share this puzzle" }),
    ).toBeNull();
    expect(
      within(region).queryByRole("button", { name: /Share board|Download board/ }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Dismiss solver review" }),
    ).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const panel = reviewPanel();
    expect(panel).not.toBeNull();
    const inside = within(panel!);
    expect(inside.getAllByText(/Decisive move: #1 by .+ \(/)).toHaveLength(1);
    expect(counts()).toEqual(["Best 1", "Good 2", "Mistake 2", "Blunder 0"]);
    expect(
      inside.getByRole("button", { name: /Try that move again/ }),
    ).toBeTruthy();
    expect(
      inside.getByRole("button", { name: "Share this puzzle" }),
    ).toBeTruthy();
    expect(
      inside.getByRole("button", { name: /Share board|Download board/ }),
    ).toBeTruthy();
    expect(
      inside.getByRole("list", { name: "Solver review" }).querySelectorAll("li"),
    ).toHaveLength(5);
  });

  it("collapses the review again when the next round finishes", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();
    [0, 3, 1, 4, 2].forEach(clickCell);
    await screen.findByRole("region", { name: "Solver review" });
    openReview();
    expect(reviewPanel()).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(review()).toBeNull();
    [0, 3, 1, 4, 2].forEach(clickCell);
    await screen.findByRole("region", { name: "Solver review" });
    expect(reviewToggle().getAttribute("aria-expanded")).toBe("false");
    expect(reviewPanel()).toBeNull();
  });
});
