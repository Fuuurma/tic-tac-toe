"@vitest-environment jsdom";

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameModes, GameVariants } from "@/game/constants";
import {
  breakdownKey,
  type GameStats,
  type StatsBreakdown,
} from "@/hooks/useGameStats";
import { RecordBreakdown } from "./recordBreakdown";

const stats = (variantBreakdown?: StatsBreakdown): GameStats => ({
  totalGames: 6,
  wins: 4,
  losses: 2,
  currentWinStreak: 0,
  bestWinStreak: 3,
  breakdown: {
    [breakdownKey(GameModes.VS_FRIEND)]: { wins: 4, losses: 2 },
  },
  ...(variantBreakdown === undefined ? {} : { variantBreakdown }),
});

const trigger = () =>
  screen.getByRole("button", { name: "Show record breakdown" });
const panel = () => screen.queryByRole("group", { name: /record by mode/i });

const open = (variantBreakdown?: StatsBreakdown) => {
  render(
    <RecordBreakdown
      stats={stats(variantBreakdown)}
      gameMode={GameModes.VS_FRIEND}
    />,
  );
  fireEvent.click(trigger());
  return panel() as HTMLElement;
};

afterEach(cleanup);

describe("RecordBreakdown rules section", () => {
  it("lists every rule with its own tally under a Rules heading", () => {
    const panelEl = open({
      [GameVariants.VANISH]: { wins: 3, losses: 1 },
      [GameVariants.MOVE]: { wins: 1, losses: 1 },
      [GameVariants.SLIDE]: { wins: 0, losses: 0 },
    });

    expect(panelEl.textContent).toContain("Rules");
    expect(panelEl.textContent).toContain("Vanish");
    expect(panelEl.textContent).toContain("Move");
    expect(panelEl.textContent).toContain("Slide");
    expect(panelEl.textContent).toContain("3W");
    expect(panelEl.textContent).toContain("1L");
    expect(panelEl.textContent).toContain("No games");
  });

  it("keeps the mode rows alongside the rule rows", () => {
    const panelEl = open({
      [GameVariants.VANISH]: { wins: 1, losses: 0 },
    });

    expect(panelEl.textContent).toContain("vs Friend");
    expect(panelEl.textContent).toContain("Rules");
  });

  it("shows no Rules section for a record without rule tallies", () => {
    const panelEl = open(undefined);
    expect(panelEl.textContent).not.toContain("Rules");

    cleanup();
    const emptyEl = open({});
    expect(emptyEl.textContent).not.toContain("Rules");
  });

  it("keeps the rules inside the panel's existing scroll box", () => {
    const panelEl = open({
      [GameVariants.VANISH]: { wins: 1, losses: 0 },
      [GameVariants.MOVE]: { wins: 0, losses: 1 },
    });

    expect(panelEl.className).toContain("overflow-y-auto");
    expect(panelEl.className).toContain("max-h-");
    expect(panelEl.querySelector("section")).not.toBeNull();
  });

  it("still closes on a second press with the rules shown", () => {
    open({ [GameVariants.MOVE]: { wins: 1, losses: 0 } });
    fireEvent.click(trigger());
    expect(panel()).toBeNull();
  });
});
