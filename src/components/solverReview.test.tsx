"@vitest-environment jsdom";

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import {
  createInitialGameState,
  makeMove,
  type GameState,
  type Move,
} from "@/game/logic";
import { solve } from "@/game/solver";
import { setLocale } from "@/i18n/language";
import {
  SolverReviewStrip,
  advanceMoveRecord,
  initialMoveRecord,
} from "./solverReview";

function buildStartState(
  variant: (typeof GameVariants)[keyof typeof GameVariants] = GameVariants.VANISH,
): GameState {
  return createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant,
    playerXName: "Alice",
    playerOName: "Bob",
    playerColor: Color.RED,
    opponentColor: Color.BLUE,
  });
}

function replayMoves(initial: GameState, cells: number[]): { finalState: GameState; moves: Move[] } {
  const moves: Move[] = cells.map((to) => ({ from: null, to }));
  let current = initial;
  for (const move of moves) {
    const next = makeMove(current, move.to, 0);
    if (!next) {
      throw new Error(`Illegal move ${move.to}`);
    }
    current = next;
  }
  return { finalState: current, moves };
}

beforeAll(() => {
  solve(GameVariants.VANISH);
});

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe("SolverReviewStrip", () => {
  it("shows grade counts and the decisive blunder ply for a finished Vanish game", () => {
    const initial = buildStartState(GameVariants.VANISH);
    const { finalState, moves } = replayMoves(initial, [1, 4, 3, 2, 0, 6]);
    expect(finalState.gameStatus).toBe(GameStatus.COMPLETED);
    expect(finalState.winner).toBe(PlayerSymbol.O);

    render(
      <SolverReviewStrip
        gameState={finalState}
        initialState={initial}
        moves={moves}
      />,
    );

    const region = screen.getByRole("region", { name: "Solver review" });
    expect(region).toBeTruthy();
    expect(region.textContent).toContain("Decisive move: #3 (Alice) — Blunder");
    expect(region.textContent).toContain("Blunder");
    expect(region.textContent).toContain("Best");
    expect(region.textContent).toContain("Good");
    expect(region.textContent).toContain("1");
  });

  it("shows the clean message when every move held the solver line", () => {
    const initial = buildStartState(GameVariants.VANISH);
    const { finalState, moves } = replayMoves(initial, [1, 3, 0, 4, 2]);
    expect(finalState.gameStatus).toBe(GameStatus.COMPLETED);
    expect(finalState.winner).toBe(PlayerSymbol.X);

    render(
      <SolverReviewStrip
        gameState={finalState}
        initialState={initial}
        moves={moves}
      />,
    );

    const region = screen.getByRole("region", { name: "Solver review" });
    expect(region.textContent).toContain("Every move held the line.");
    expect(region.textContent).toContain("Best");
    expect(region.textContent).toContain("Good");
  });

  it("renders Spanish copy when locale is es", () => {
    setLocale("es");
    const initial = buildStartState(GameVariants.VANISH);
    const { finalState, moves } = replayMoves(initial, [1, 4, 3, 2, 0, 6]);

    render(
      <SolverReviewStrip
        gameState={finalState}
        initialState={initial}
        moves={moves}
      />,
    );

    const region = screen.getByRole("region", { name: "Análisis del solver" });
    expect(region.textContent).toContain("Jugada decisiva: #3 (Alice) — Error grave");
  });

  it("renders nothing for an unfinished Vanish game", () => {
    const initial = buildStartState(GameVariants.VANISH);
    const { finalState, moves } = replayMoves(initial, [1, 4, 3]);
    expect(finalState.gameStatus).toBe(GameStatus.ACTIVE);

    const { container } = render(
      <SolverReviewStrip
        gameState={finalState}
        initialState={initial}
        moves={moves}
      />,
    );

    expect(container.firstChild).toBeNull();
  });

  it("renders nothing for a finished Move-variant game", () => {
    const initial = buildStartState(GameVariants.MOVE);
    const { finalState, moves } = replayMoves(initial, [0, 3, 1, 4, 2]);
    expect(finalState.gameStatus).toBe(GameStatus.COMPLETED);

    const { container } = render(
      <SolverReviewStrip
        gameState={finalState}
        initialState={initial}
        moves={moves}
      />,
    );

    expect(container.firstChild).toBeNull();
  });

  it("renders nothing for an online game", () => {
    const initial = buildStartState(GameVariants.VANISH);
    const { finalState, moves } = replayMoves(initial, [1, 4, 3, 2, 0, 6]);

    const { container } = render(
      <SolverReviewStrip
        gameState={finalState}
        initialState={initial}
        moves={moves}
        isOnline
      />,
    );

    expect(container.firstChild).toBeNull();
  });

  it("dismisses when the dismiss button is clicked and does not steal focus", () => {
    const initial = buildStartState(GameVariants.VANISH);
    const { finalState, moves } = replayMoves(initial, [1, 4, 3, 2, 0, 6]);

    render(
      <div>
        <button type="button">Play again</button>
        <SolverReviewStrip
          gameState={finalState}
          initialState={initial}
          moves={moves}
        />
      </div>,
    );

    const playAgain = screen.getByRole("button", { name: "Play again" });
    playAgain.focus();
    expect(document.activeElement).toBe(playAgain);

    const dismiss = screen.getByRole("button", { name: "Dismiss review" });
    fireEvent.click(dismiss);
    expect(screen.queryByRole("region", { name: "Solver review" })).toBeNull();
  });
});

describe("move recording helpers", () => {
  it("records sequential Vanish moves and resets cleanly when a new game starts", () => {
    const initial = buildStartState(GameVariants.VANISH);
    let record = initialMoveRecord(initial);
    expect(record.complete).toBe(true);
    expect(record.moves).toEqual([]);

    let state = initial;
    for (const to of [1, 4, 3]) {
      state = makeMove(state, to, 0)!;
      record = advanceMoveRecord(record, state);
    }

    expect(record.complete).toBe(true);
    expect(record.moves).toEqual([
      { from: null, to: 1 },
      { from: null, to: 4 },
      { from: null, to: 3 },
    ]);

    const restarted = buildStartState(GameVariants.VANISH);
    record = advanceMoveRecord(record, restarted);
    expect(record.complete).toBe(true);
    expect(record.moves).toEqual([]);
    expect(record.lastMoveCount).toBe(0);
  });

  it("marks resumed mid-game Vanish states incomplete when no seed matches", () => {
    const initial = buildStartState(GameVariants.VANISH);
    const mid = makeMove(makeMove(initial, 1, 0)!, 4, 0)!;
    const record = initialMoveRecord(mid);
    expect(record.complete).toBe(false);
    expect(record.initial).toBeNull();
    expect(record.moves).toEqual([]);
  });

  it("seeds daily puzzle records from the initial move list and resets to the seed", () => {
    const seed: Move[] = [
      { from: null, to: 0 },
      { from: null, to: 3 },
      { from: null, to: 1 },
      { from: null, to: 4 },
    ];
    const start = createInitialGameState({
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Alice",
      playerOName: "AI",
      playerColor: Color.RED,
      opponentColor: Color.BLUE,
      initialMoves: seed,
    });
    let record = initialMoveRecord(start, seed);
    expect(record.complete).toBe(true);
    expect(record.moves).toEqual(seed);

    const afterWin = makeMove(start, 2, 0)!;
    record = advanceMoveRecord(record, afterWin, seed);
    expect(record.moves).toEqual([...seed, { from: null, to: 2 }]);

    record = advanceMoveRecord(record, start, seed);
    expect(record.complete).toBe(true);
    expect(record.moves).toEqual(seed);
  });
});
