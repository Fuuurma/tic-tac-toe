"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { bestMoves } from "@/game/challenge";
import { PlayerSymbol } from "@/game/constants";
import { legalMoves, type GameState } from "@/game/logic";
import { dailyStreak, recordDailySolve } from "@/lib/dailyPuzzleRecord";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { archivePracticeMove, archivePuzzlePosition } from "@/lib/dailyArchive";
import { DailyArchive } from "./dailyArchive";

const TODAY = "2026-12-21";
const REPLAY_DATE = "2026-12-20";
const GUEST = "guest:archive-ui";
const DAILY_KEY = `tic-tac-toe:daily-puzzle:${GUEST}`;

const weakAi = (state: GameState) => legalMoves(state)[0] ?? null;

const openArchive = () =>
  fireEvent.click(screen.getByRole("button", { name: "Past puzzles" }));

const boardCells = () =>
  within(screen.getByRole("group", { name: "Tic Tac Toe game board" })).getAllByRole(
    "button",
  );

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

afterEach(cleanup);

describe("DailyArchive", () => {
  it("shows the last 28 days with solved flags from the daily record", () => {
    recordDailySolve(REPLAY_DATE);
    recordDailySolve("2026-12-01");
    recordDailySolve("2020-01-01");

    render(<DailyArchive todayIso={TODAY} />);
    openArchive();

    const grid = screen.getByRole("group", { name: "Daily archive calendar" });
    expect(within(grid).getAllByRole("button")).toHaveLength(28);
    expect(
      within(grid).getByRole("button", { name: "2026-12-20, solved" }),
    ).toBeTruthy();
    expect(
      within(grid).getByRole("button", { name: "2026-12-19, not solved" }),
    ).toBeTruthy();
    expect(
      within(grid).queryByRole("button", { name: /2020-01-01/ }),
    ).toBeNull();
    expect(
      within(grid).getByRole("button", { name: "2026-12-21, not solved" }).getAttribute(
        "aria-current",
      ),
    ).toBe("date");
  });

  it("labels a replay as practice before any move", () => {
    render(<DailyArchive todayIso={TODAY} />);
    openArchive();
    fireEvent.click(screen.getByRole("button", { name: "2026-12-20, not solved" }));

    expect(screen.getByText("Practice")).toBeTruthy();
    expect(
      screen.getByText("Practice replay. Your streak and record stay untouched."),
    ).toBeTruthy();
    expect(screen.getByText("Practice: 2026-12-20")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your move.");
  });

  it("finishes a replay without writing the official record", () => {
    recordDailySolve("2026-12-01");
    const before = window.localStorage.getItem(DAILY_KEY);
    const streakBefore = dailyStreak(TODAY);

    render(<DailyArchive todayIso={TODAY} aiMove={weakAi} />);
    openArchive();
    fireEvent.click(screen.getByRole("button", { name: "2026-12-20, not solved" }));

    let state = archivePuzzlePosition(REPLAY_DATE) as GameState;
    for (let guard = 0; guard < 12 && state.winner === null; guard += 1) {
      const [move] = bestMoves(state);
      expect(move).toBeDefined();
      fireEvent.click(boardCells()[move.to]);
      state = archivePracticeMove(state, move.to, weakAi);
    }

    expect(state.winner).toBe(PlayerSymbol.X);
    expect(screen.getByRole("status").textContent).toBe(
      "Solved. Practice only, nothing was recorded.",
    );
    expect(window.localStorage.getItem(DAILY_KEY)).toBe(before);
    expect(dailyStreak(TODAY)).toBe(streakBefore);
  });

  it("returns to the calendar from a replay", () => {
    render(<DailyArchive todayIso={TODAY} />);
    openArchive();
    fireEvent.click(screen.getByRole("button", { name: "2026-12-20, not solved" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to archive" }));
    expect(
      screen.getByRole("group", { name: "Daily archive calendar" }),
    ).toBeTruthy();
  });
});
