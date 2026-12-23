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
import { readPuzzleRushBest } from "@/lib/puzzleRushBest";
import { puzzleRushKeyFor } from "@/lib/puzzleRushRecord";
import { PuzzleRushSurface } from "./puzzleRushSurface";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

solve(GameVariants.VANISH);

const GUEST = "guest:rush-surface";
const RUSH_KEY = puzzleRushKeyFor(GUEST);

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

const SLIP_SEED = [11, 12, 13, 14, 15, 16, 17].find((seed) => losingMove(startRush(seed)) !== null) ?? 11;
const SOLVE_SEED = 21;

const cells = () =>
  within(screen.getByRole("group", { name: "Tic Tac Toe game board" })).getAllByRole("button");

const stat = (testId: string) => screen.getByTestId(testId).textContent;

const start = (onExit = vi.fn()) => {
  render(<PuzzleRushSurface onExit={onExit} seedSource={() => SOLVE_SEED} />);
  return onExit;
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("PuzzleRushSurface", () => {
  it("states the one-mistake rule and the stored best before starting", () => {
    window.localStorage.setItem(RUSH_KEY, JSON.stringify({ best: 6, last: 2 }));
    start();
    expect(screen.getByText(/One mistake that loses the forced win ends the run/)).toBeTruthy();
    expect(stat("rush-best")).toBe("6");
    expect(screen.getByRole("button", { name: "Start rush" })).toBeTruthy();
  });

  it("starts a seeded Vanish run with streak, moves left and the machine clock", () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    expect(stat("rush-streak")).toBe("0");
    expect(stat("rush-moves-left")).toBe(String(rushBudget(0)));
    expect(stat("rush-time")).toBe(`${rushTimeLimitMs(0) / 1000}s`);
    const expected = startRush(SOLVE_SEED).game!.board;
    expect(cells().map((cell) => cell.getAttribute("aria-label")?.endsWith("empty"))).toEqual(
      expected.map((value) => value === null),
    );
  });

  it("advances to the next position when the player solves with keyboard-focusable cells", () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    let state = startRush(SOLVE_SEED);
    for (let guard = 0; guard < 8 && state.streak === 0; guard += 1) {
      const [move] = bestMoves(state.game!);
      const cell = cells()[move.to] as HTMLButtonElement;
      cell.focus();
      expect(document.activeElement).toBe(cell);
      fireEvent.click(cell);
      state = playRushMove(state, move);
    }
    expect(state.streak).toBe(1);
    expect(stat("rush-streak")).toBe("1");
    expect(stat("rush-moves-left")).toBe(String(rushBudget(1)));
  });

  it("supports arrow-key navigation between cells like the other board surfaces", () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    const tabbable = cells().filter((el) => el.getAttribute("tabindex") === "0");
    expect(tabbable).toHaveLength(1);
    (tabbable[0] as HTMLButtonElement).focus();
    fireEvent.keyDown(tabbable[0], { key: "ArrowRight" });
    expect(document.activeElement).not.toBe(tabbable[0]);
  });

  it("ends the run on a mistake, saves the best streak, and offers Play again and exit", () => {
    window.localStorage.setItem(RUSH_KEY, JSON.stringify({ best: 4, last: 1 }));
    const onExit = vi.fn();
    render(<PuzzleRushSurface onExit={onExit} seedSource={() => SLIP_SEED} />);
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    fireEvent.click(cells()[losingMove(startRush(SLIP_SEED))!.to]);
    expect(screen.getByRole("status").textContent).toContain("The forced win slipped away.");
    expect(screen.getByRole("status").textContent).toContain("Positions solved: 0");
    expect(stat("rush-best")).toBe("4");
    expect(readPuzzleRushBest()).toBe(4);
    expect(JSON.parse(window.localStorage.getItem(RUSH_KEY)!)).toEqual({ best: 4, last: 0 });

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(stat("rush-streak")).toBe("0");
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("records a new best streak when a run ends above it", () => {
    render(<PuzzleRushSurface onExit={vi.fn()} seedSource={() => SLIP_SEED} />);
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    let state = startRush(SLIP_SEED);
    for (let guard = 0; guard < 8 && state.streak === 0; guard += 1) {
      const [move] = bestMoves(state.game!);
      fireEvent.click(cells()[move.to]);
      state = playRushMove(state, move);
    }
    expect(state.streak).toBe(1);
    const slip = losingMove(state);
    if (slip) fireEvent.click(cells()[slip.to]);
    expect(readPuzzleRushBest()).toBe(1);
    expect(stat("rush-best")).toBe("1");
  });

  it("ends the run when the per-position clock runs out", () => {
    vi.useFakeTimers();
    start();
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    act(() => {
      vi.advanceTimersByTime(rushTimeLimitMs(0) - 10_000);
    });
    expect(stat("rush-time")).toBe("10s");
    act(() => {
      vi.advanceTimersByTime(rushTimeLimitMs(0));
    });
    expect(screen.getByRole("status").textContent).toContain("Time's up.");
    expect(readPuzzleRushBest()).toBe(0);
    expect(JSON.parse(window.localStorage.getItem(RUSH_KEY)!)).toEqual({ best: 0, last: 0 });
  });
});
