"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameVariants } from "@/game/constants";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import {
  emptyGradeCounts,
  recordGameProgress,
  type GameProgressEntry,
  type GameResult,
  type GradeCounts,
} from "@/lib/gameProgress";
import { ProgressInsights } from "./progressInsights";

const BASE = Date.UTC(2026, 11, 1, 12);

const grades = (partial: Partial<GradeCounts> = {}): GradeCounts => ({
  ...emptyGradeCounts(),
  ...partial,
});

const played = (
  at: number,
  overrides: Partial<GameProgressEntry> = {},
): GameProgressEntry => ({
  date: new Date(BASE + at * 1000).toISOString(),
  variant: GameVariants.VANISH,
  result: "win" as GameResult,
  grades: grades({ best: 1 }),
  ...overrides,
});

const panel = () => screen.queryByRole("region", { name: "Your progress" });

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:panel-test");
});

afterEach(cleanup);

describe("ProgressInsights", () => {
  it("prompts for a first game instead of showing zeros", () => {
    render(<ProgressInsights records={[]} />);
    expect(panel()).not.toBeNull();
    expect(
      screen.getByText("Finish a game to start tracking your progress."),
    ).toBeTruthy();
    expect(screen.queryByText("Games played")).toBeNull();
    expect(screen.queryByText("0%")).toBeNull();
  });

  it("summarizes games, mistake rate, best rule and streak", () => {
    render(
      <ProgressInsights
        records={[
          played(0, { result: "win", grades: grades({ best: 1, mistake: 1 }) }),
          played(1, { result: "loss", grades: grades({ best: 1, mistake: 1 }) }),
          played(2, {
            variant: GameVariants.MOVE,
            result: "win",
            grades: emptyGradeCounts(),
          }),
        ]}
      />,
    );

    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.getByText("Move · 100% win rate")).toBeTruthy();
    expect(screen.getByText("Win streak").parentElement?.textContent).toContain(
      "1",
    );
  });

  it("computes the mistake rate from the last 10 graded games", () => {
    const early = Array.from({ length: 2 }, (_, index) =>
      played(index, { grades: grades({ mistake: 5 }) }),
    );
    const recent = Array.from({ length: 10 }, (_, index) =>
      played(index + 2, { grades: grades({ best: 1, mistake: 1 }) }),
    );

    render(<ProgressInsights records={[...early, ...recent]} />);
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.queryByText("67%")).toBeNull();
  });

  it("says when no game has been graded yet", () => {
    render(
      <ProgressInsights
        records={[played(0, { grades: emptyGradeCounts() })]}
      />,
    );
    expect(screen.getByText("No graded games yet")).toBeTruthy();
  });

  it("reads stored history when no records are injected", () => {
    recordGameProgress(
      { variant: GameVariants.VANISH, result: "win", grades: grades({ best: 2 }) },
      window.localStorage,
      new Date(BASE),
    );

    render(<ProgressInsights />);
    expect(screen.getByText("Games played").parentElement?.textContent).toContain(
      "1",
    );
    expect(screen.getByText("Vanish · 100% win rate")).toBeTruthy();
  });

  it("is dismissible without touching the stored history", () => {
    const onDismiss = vi.fn();
    recordGameProgress(
      { variant: GameVariants.VANISH, result: "win", grades: grades({ best: 2 }) },
      window.localStorage,
      new Date(BASE),
    );

    render(<ProgressInsights onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide progress" }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(panel()).toBeNull();
    expect(window.localStorage.getItem(IDENTITY_STORAGE_KEYS.guestId)).toBe(
      "guest:panel-test",
    );
  });
});
