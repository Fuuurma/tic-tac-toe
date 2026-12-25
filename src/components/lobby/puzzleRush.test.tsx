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
import { puzzleRushKeyFor } from "@/lib/puzzleRushRecord";
import { LobbyForm } from "./lobbyForm";
import { PuzzleRush } from "./puzzleRush";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

solve(GameVariants.VANISH);

const GUEST = "guest:rush-ui";
const RUSH_KEY = puzzleRushKeyFor(GUEST);
const DAILY_KEY = `tic-tac-toe:daily-puzzle:${GUEST}`;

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

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("PuzzleRush", () => {
  it("shows the stored best streak and last run before starting", () => {
    window.localStorage.setItem(RUSH_KEY, JSON.stringify({ best: 6, last: 2 }));
    render(<PuzzleRush onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    expect(stat("rush-best")).toBe("6");
    expect(stat("rush-last")).toBe("2");
    expect(screen.getByRole("button", { name: "Start rush" })).toBeTruthy();
  });

  it("falls back to defaults when the stored record is corrupt", () => {
    window.localStorage.setItem(RUSH_KEY, "{broken");
    render(<PuzzleRush onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    expect(stat("rush-best")).toBe("0");
    expect(stat("rush-last")).toBe("—");
  });

  it("starts a run on a seeded position with streak, budget and clock", () => {
    render(<PuzzleRush onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    expect(stat("rush-streak")).toBe("0");
    expect(stat("rush-moves-left")).toBe(String(rushBudget(0)));
    expect(stat("rush-time")).toBe(`${rushTimeLimitMs(0) / 1000}s`);
    const expected = startRush(SOLVE_SEED).game!.board;
    expect(cells().map((cell) => cell.getAttribute("aria-label")?.endsWith("empty"))).toEqual(
      expected.map((value) => value === null),
    );
  });

  it("advances the streak when the player solves the position", () => {
    render(<PuzzleRush onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    let state = startRush(SOLVE_SEED);
    for (let guard = 0; guard < 8 && state.streak === 0; guard += 1) {
      const [move] = bestMoves(state.game!);
      fireEvent.click(cells()[move.to]);
      state = playRushMove(state, move);
    }
    expect(state.streak).toBe(1);
    expect(stat("rush-streak")).toBe("1");
    expect(stat("rush-moves-left")).toBe(String(rushBudget(1)));
  });

  it("ends the run on a slipped win, records it locally and never touches the daily record", () => {
    window.localStorage.setItem(RUSH_KEY, JSON.stringify({ best: 4, last: 1 }));
    render(<PuzzleRush onExit={vi.fn()} seedSource={() => SLIP_SEED} />);
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    const move = losingMove(startRush(SLIP_SEED))!;
    fireEvent.click(cells()[move.to]);
    expect(screen.getByRole("status").textContent).toContain("The forced win slipped away.");
    expect(screen.getByRole("status").textContent).toContain("Positions solved: 0");
    expect(stat("rush-best")).toBe("4");
    expect(JSON.parse(window.localStorage.getItem(RUSH_KEY)!)).toEqual({ best: 4, last: 0 });
    expect(window.localStorage.getItem(DAILY_KEY)).toBeNull();
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
  });

  it("ends the run when the clock runs out", () => {
    vi.useFakeTimers();
    render(<PuzzleRush onExit={vi.fn()} seedSource={() => SOLVE_SEED} />);
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    act(() => {
      vi.advanceTimersByTime(rushTimeLimitMs(0) - 10_000);
    });
    expect(stat("rush-time")).toBe("10s");
    act(() => {
      vi.advanceTimersByTime(rushTimeLimitMs(0));
    });
    expect(screen.getByRole("status").textContent).toContain("Time's up.");
    expect(JSON.parse(window.localStorage.getItem(RUSH_KEY)!)).toEqual({ best: 0, last: 0 });
  });

  it("restarts a fresh run from Play again", () => {
    render(<PuzzleRush onExit={vi.fn()} seedSource={() => SLIP_SEED} />);
    fireEvent.click(screen.getByRole("button", { name: "Start rush" }));
    fireEvent.click(cells()[losingMove(startRush(SLIP_SEED))!.to]);
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(stat("rush-streak")).toBe("0");
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
  });
});

describe("LobbyForm Puzzle Rush entry", () => {
  it("opens Puzzle Rush from the vs Computer lobby without starting a game", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(screen.getByRole("button", { name: "Puzzle Rush" }));
    expect(screen.getByRole("button", { name: "Start rush" })).toBeTruthy();
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));
    expect(screen.queryByRole("button", { name: "Start rush" })).toBeNull();
  });

  it("hides the Puzzle Rush row outside vs Computer", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    expect(screen.queryByRole("button", { name: "Puzzle Rush" })).toBeNull();
  });
});
