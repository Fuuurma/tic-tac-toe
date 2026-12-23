"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { bestMoves, challengeStatus } from "@/game/challenge";
import { GameVariants } from "@/game/constants";
import { applyMove, legalMoves, type Move } from "@/game/logic";
import {
  playRushMove,
  rushBudget,
  rushTimeLimitMs,
  startRush,
  type RushState,
} from "@/game/puzzleRush";
import { solve } from "@/game/solver";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { puzzleRushBestKeyFor } from "@/lib/puzzleRushBest";
import { PuzzleRushSurface } from "./puzzleRushSurface";

solve(GameVariants.VANISH);

const GUEST = "guest:rush-surface";
const BEST_KEY = puzzleRushBestKeyFor(GUEST);

const losingMove = (state: RushState): Move | null => {
  const game = state.game;
  if (!game) return null;
  for (const move of legalMoves(game)) {
    const next = applyMove(game, move, 0);
    if (!next || next.winner !== null) continue;
    if (!challengeStatus(next)?.forced) return move;
  }
  return null;
};

const SLIP_SEED =
  [11, 12, 13, 14, 15, 16, 17].find((seed) => losingMove(startRush(seed)) !== null) ?? 11;
const SOLVE_SEED = 21;

const cells = () =>
  within(screen.getByRole("group", { name: "Tic Tac Toe game board" })).getAllByRole("button");
const stat = (testId: string) => screen.getByTestId(testId).textContent;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("PuzzleRushSurface", () => {
  it("starts a run immediately showing streak, solved, moves left and time", () => {
    render(<PuzzleRushSurface onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    expect(stat("rush-streak")).toBe("0");
    expect(stat("rush-solved")).toBe("0");
    expect(stat("rush-moves-left")).toBe(String(rushBudget(0)));
    expect(stat("rush-time")).toBe(`${rushTimeLimitMs(0) / 1000}s`);
    expect(screen.getByText(/One move that lets the forced win slip ends the run/)).toBeTruthy();
    const expected = startRush(SOLVE_SEED).game!.board;
    expect(cells().map((cell) => cell.getAttribute("aria-label")?.endsWith("empty"))).toEqual(
      expected.map((value) => value === null),
    );
  });

  it("advances to the next position when the player solves", () => {
    render(<PuzzleRushSurface onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    let state = startRush(SOLVE_SEED);
    for (let guard = 0; guard < 8 && state.streak === 0; guard += 1) {
      const [move] = bestMoves(state.game!);
      fireEvent.click(cells()[move.to]);
      state = playRushMove(state, move);
    }
    expect(state.streak).toBe(1);
    expect(stat("rush-streak")).toBe("1");
    expect(stat("rush-solved")).toBe("1");
    expect(stat("rush-moves-left")).toBe(String(rushBudget(1)));
  });

  it("ends the run on a slipped win, saves the best streak and offers play again and exit", () => {
    window.localStorage.setItem(BEST_KEY, "3");
    const onExit = vi.fn();
    render(<PuzzleRushSurface onExit={onExit} seedSource={() => SLIP_SEED} />);
    fireEvent.click(cells()[losingMove(startRush(SLIP_SEED))!.to]);
    expect(screen.getByRole("status").textContent).toContain("The forced win slipped away.");
    expect(stat("rush-best")).toBe("3");
    expect(window.localStorage.getItem(BEST_KEY)).toBe("3");
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(stat("rush-streak")).toBe("0");
    expect(screen.queryByRole("status")?.textContent).not.toContain("slipped");
    fireEvent.click(cells()[losingMove(startRush(SLIP_SEED))!.to]);
    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));
    expect(onExit).toHaveBeenCalled();
  });

  it("saves a new best streak when the run beats it", () => {
    render(<PuzzleRushSurface onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    let state = startRush(SOLVE_SEED);
    for (let guard = 0; guard < 8 && state.streak === 0; guard += 1) {
      const [move] = bestMoves(state.game!);
      fireEvent.click(cells()[move.to]);
      state = playRushMove(state, move);
    }
    expect(stat("rush-best")).toBe("1");
    fireEvent.click(cells()[losingMove(state)!.to]);
    expect(window.localStorage.getItem(BEST_KEY)).toBe("1");
    expect(screen.getByRole("status").textContent).toContain("New best streak!");
  });

  it("ends the run when the clock runs out and saves the streak", () => {
    vi.useFakeTimers();
    render(<PuzzleRushSurface onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    act(() => {
      vi.advanceTimersByTime(rushTimeLimitMs(0));
    });
    expect(screen.getByRole("status").textContent).toContain("Time's up.");
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
  });
});
