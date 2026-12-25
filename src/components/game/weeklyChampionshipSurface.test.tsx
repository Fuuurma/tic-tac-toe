"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { bestMoves, challengeStatus } from "@/game/challenge";
import { PlayerSymbol } from "@/game/constants";
import { applyMove, legalMoves, type Move } from "@/game/logic";
import { defenderMove } from "@/game/puzzleRush";
import {
  replayWeeklyPosition,
  weeklyChampionship,
  weeklyPositionScore,
  type WeeklyChampionship as WeeklySet,
  type WeeklyPosition,
} from "@/game/weeklyChampionship";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { weeklyChampionshipKeyFor } from "@/lib/weeklyChampionshipRecord";
import { LobbyForm } from "@/components/lobby/lobbyForm";
import { WeeklyChampionship } from "./weeklyChampionshipSurface";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const GUEST = "guest:weekly-ui";
const KEY = weeklyChampionshipKeyFor(GUEST);
const ISO_DATE = "2026-03-04";
const SET = weeklyChampionship(ISO_DATE) as WeeklySet;
const WEEK_KEY = SET.weekKey;

const cells = () =>
  within(screen.getByRole("group", { name: "Tic Tac Toe game board" })).getAllByRole("button");

const stat = (testId: string) => screen.getByTestId(testId).textContent;

const solvePosition = (position: WeeklyPosition): number => {
  let state = replayWeeklyPosition(position.moves);
  if (!state) throw new Error("position did not replay");
  let used = 0;
  while (state.winner !== PlayerSymbol.X) {
    const [move] = bestMoves(state);
    if (!move) throw new Error("no winning move");
    fireEvent.click(cells()[move.to]);
    used += 1;
    const afterX = applyMove(state, move, 0);
    if (!afterX) throw new Error("move rejected");
    if (afterX.winner === PlayerSymbol.X) break;
    const reply = defenderMove(afterX);
    if (!reply) throw new Error("no defender reply");
    const afterO = applyMove(afterX, reply, 0);
    if (!afterO) throw new Error("defender move rejected");
    state = afterO;
  }
  return used;
};

const losingMove = (position: WeeklyPosition): Move => {
  const state = replayWeeklyPosition(position.moves);
  if (!state) throw new Error("position did not replay");
  for (const move of legalMoves(state)) {
    const next = applyMove(state, move, 0);
    if (!next) continue;
    if (next.winner === PlayerSymbol.X) continue;
    if (!challengeStatus(next)?.forced) return move;
  }
  throw new Error("no losing move in position");
};

const storedRecord = () =>
  JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Record<
    string,
    { best: number; solved: [boolean, boolean, boolean] }
  >;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

afterEach(cleanup);

describe("WeeklyChampionship", () => {
  it("shows the stored best and solved progress, falling back when storage is corrupt", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ [WEEK_KEY]: { best: 190, solved: [true, true, false] } }),
    );
    render(<WeeklyChampionship onExit={vi.fn()} todayIso={ISO_DATE} />);
    expect(stat("weekly-best")).toBe("190");
    expect(stat("weekly-solved")).toBe("2/3");
    expect(screen.getByRole("button", { name: "Start set" })).toBeTruthy();
    cleanup();

    window.localStorage.setItem(KEY, "{broken");
    render(<WeeklyChampionship onExit={vi.fn()} todayIso={ISO_DATE} />);
    expect(stat("weekly-best")).toBe("0");
    expect(stat("weekly-solved")).toBe("0/3");
  });

  it("plays the three weekly positions back to back and persists the completed set score", () => {
    render(<WeeklyChampionship onExit={vi.fn()} todayIso={ISO_DATE} />);
    fireEvent.click(screen.getByRole("button", { name: "Start set" }));

    const used: number[] = [];
    SET.positions.forEach((position, index) => {
      expect(stat("weekly-position")).toBe(`${index + 1}/3`);
      const initial = replayWeeklyPosition(position.moves);
      if (!initial) throw new Error("position did not replay");
      expect(cells().map((cell) => cell.getAttribute("aria-label")?.endsWith("empty"))).toEqual(
        initial.board.map((value) => value === null),
      );
      expect(screen.getByRole("status").textContent).toContain(
        `Win in ${position.movesLeft} moves or fewer.`,
      );
      used.push(solvePosition(position));
      expect(stat("weekly-score")).toBe(
        String(used.reduce((sum, moves) => sum + weeklyPositionScore(moves), 0)),
      );
      expect(screen.getByRole("status").textContent).toContain(
        `Solved in ${used[index]} moves (+${weeklyPositionScore(used[index])}).`,
      );
      expect(stat("weekly-solved")).toBe(`${index + 1}/3`);
      fireEvent.click(
        screen.getByRole("button", { name: index < 2 ? "Next position" : "See results" }),
      );
    });

    const total = used.reduce((sum, moves) => sum + weeklyPositionScore(moves), 0);
    expect(screen.getByRole("status").textContent).toContain(
      `Set complete: ${total} points.`,
    );
    expect(screen.getByRole("status").textContent).toContain("New best set score!");
    expect(stat("weekly-score")).toBe(String(total));
    expect(stat("weekly-best")).toBe(String(total));
    expect(stat("weekly-solved")).toBe("3/3");
    expect(storedRecord()).toEqual({
      [WEEK_KEY]: { best: total, solved: [true, true, true] },
    });
    expect(window.localStorage.getItem(`tic-tac-toe:daily-puzzle:${GUEST}`)).toBeNull();
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
  });

  it("lets a solved position be replayed without lowering the stored best", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ [WEEK_KEY]: { best: 999, solved: [true, true, true] } }),
    );
    render(<WeeklyChampionship onExit={vi.fn()} todayIso={ISO_DATE} />);
    expect(stat("weekly-best")).toBe("999");
    expect(stat("weekly-solved")).toBe("3/3");

    fireEvent.click(screen.getByRole("button", { name: "Start set" }));
    fireEvent.click(cells()[losingMove(SET.positions[0]).to]);
    expect(screen.getByRole("status").textContent).toContain("The forced win slipped away.");
    expect(stat("weekly-solved")).toBe("3/3");
    fireEvent.click(screen.getByRole("button", { name: "Next position" }));

    const second = solvePosition(SET.positions[1]);
    fireEvent.click(screen.getByRole("button", { name: "Next position" }));
    const third = solvePosition(SET.positions[2]);
    fireEvent.click(screen.getByRole("button", { name: "See results" }));

    const lower = weeklyPositionScore(second) + weeklyPositionScore(third);
    expect(lower).toBeLessThan(999);
    expect(screen.getByRole("status").textContent).toContain(
      `Set complete: ${lower} points.`,
    );
    expect(screen.getByRole("status").textContent).not.toContain("New best set score!");
    expect(stat("weekly-best")).toBe("999");
    expect(stat("weekly-solved")).toBe("3/3");
    expect(storedRecord()).toEqual({
      [WEEK_KEY]: { best: 999, solved: [true, true, true] },
    });
  });

  it("raises the stored best when a later completed set scores higher", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ [WEEK_KEY]: { best: 10, solved: [false, false, false] } }),
    );
    render(<WeeklyChampionship onExit={vi.fn()} todayIso={ISO_DATE} />);
    fireEvent.click(screen.getByRole("button", { name: "Start set" }));
    const used = SET.positions.map((position, index) => {
      const moves = solvePosition(position);
      fireEvent.click(
        screen.getByRole("button", { name: index < 2 ? "Next position" : "See results" }),
      );
      return moves;
    });
    const total = used.reduce((sum, moves) => sum + weeklyPositionScore(moves), 0);
    expect(total).toBeGreaterThan(10);
    expect(stat("weekly-best")).toBe(String(total));
    expect(screen.getByRole("status").textContent).toContain("New best set score!");
    expect(storedRecord()[WEEK_KEY].best).toBe(total);
  });
});

describe("LobbyForm weekly championship entry", () => {
  it("opens the weekly championship from the vs Computer lobby without starting a game", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(screen.getByRole("button", { name: "Weekly Championship" }));
    expect(screen.getByRole("button", { name: "Start set" })).toBeTruthy();
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));
    expect(screen.queryByRole("button", { name: "Start set" })).toBeNull();
  });

  it("hides the weekly championship row outside vs Computer", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    expect(screen.queryByRole("button", { name: "Weekly Championship" })).toBeNull();
  });
});
