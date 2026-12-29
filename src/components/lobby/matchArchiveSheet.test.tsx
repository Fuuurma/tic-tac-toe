"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import { getLocale } from "@/i18n/language";
import type { ArchivedMatch } from "@/lib/matchHistory";
import { MatchArchiveSheet } from "./matchArchiveSheet";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

afterEach(cleanup);

const playedAtFormat = () =>
  new Intl.DateTimeFormat(getLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  });

const entry = (overrides: Partial<ArchivedMatch> = {}): ArchivedMatch => ({
  id: "m1",
  playedAt: "2026-12-28T15:04:00.000Z",
  variant: GameVariants.VANISH,
  mode: GameModes.VS_FRIEND,
  players: { X: "Ada", O: "Bob" },
  winner: PlayerSymbol.X,
  moves: [{ from: null, to: 0 }],
  ...overrides,
});

describe("MatchArchiveSheet", () => {
  it("lists rounds newest first with players, rules, result and played time", () => {
    const older = entry({
      id: "old",
      playedAt: "2026-12-20T10:00:00.000Z",
    });
    const newer = entry({
      id: "new",
      playedAt: "2026-12-28T15:04:00.000Z",
      variant: GameVariants.MOVE,
      mode: GameModes.VS_COMPUTER,
      aiDifficulty: AI_Difficulty.HARD,
      players: { X: "Zed", O: "CPU" },
      winner: PlayerSymbol.O,
    });
    render(
      <MatchArchiveSheet
        open
        onClose={vi.fn()}
        entries={[older, newer]}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    const rows = within(dialog).getAllByRole("listitem");
    expect(rows).toHaveLength(2);

    const format = playedAtFormat();
    expect(rows[0]!.textContent).toContain("Zed (X) vs CPU (O)");
    expect(rows[0]!.textContent).toContain("Move");
    expect(rows[0]!.textContent).toContain("vs Computer");
    expect(rows[0]!.textContent).toContain("Hard");
    expect(rows[0]!.textContent).toContain("CPU wins");
    expect(rows[0]!.textContent).toContain(format.format(new Date(newer.playedAt)));

    expect(rows[1]!.textContent).toContain("Ada (X) vs Bob (O)");
    expect(rows[1]!.textContent).toContain("Vanish");
    expect(rows[1]!.textContent).toContain("vs Friend");
    expect(rows[1]!.textContent).toContain("Ada wins");
    expect(rows[1]!.textContent).toContain(format.format(new Date(older.playedAt)));
  });

  it("reports a draw and a forfeit without inventing a winner name", () => {
    render(
      <MatchArchiveSheet
        open
        onClose={vi.fn()}
        entries={[
          entry({ id: "draw", winner: null }),
          entry({
            id: "forfeit",
            winner: PlayerSymbol.O,
            forfeited: true,
            playedAt: "2026-12-29T09:00:00.000Z",
          }),
        ]}
      />,
    );

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Bob wins by forfeit");
    expect(rows[1]!.textContent).toContain("Draw");
    expect(rows[1]!.textContent).not.toContain("wins");
  });

  it("shows a calm empty state when nothing is archived", () => {
    render(<MatchArchiveSheet open onClose={vi.fn()} entries={[]} />);

    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    expect(within(dialog).getByText("No finished games yet.")).toBeTruthy();
    expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
    expect(
      within(dialog).queryByRole("button", { name: "Play now" }),
    ).toBeNull();
  });

  it("offers Play now in the empty state when onPlayNow is provided", () => {
    const onPlayNow = vi.fn();
    render(
      <MatchArchiveSheet
        open
        onClose={vi.fn()}
        entries={[]}
        onPlayNow={onPlayNow}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    expect(within(dialog).getByText("No finished games yet.")).toBeTruthy();
    const button = within(dialog).getByRole("button", { name: "Play now" });
    fireEvent.click(button);
    expect(onPlayNow).toHaveBeenCalledTimes(1);
  });

  it("does not offer Play now when the archive has entries", () => {
    render(
      <MatchArchiveSheet
        open
        onClose={vi.fn()}
        entries={[entry()]}
        onPlayNow={vi.fn()}
        onReplayMatch={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    expect(
      within(dialog).queryByRole("button", { name: "Play now" }),
    ).toBeNull();
  });

  it("hands a replayable row to onReplayMatch as an accessible button", () => {
    const onReplayMatch = vi.fn();
    const saved = entry({ id: "m1" });
    render(
      <MatchArchiveSheet
        open
        onClose={vi.fn()}
        entries={[saved]}
        onReplayMatch={onReplayMatch}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    const button = within(dialog).getByRole("button", {
      name: "Watch replay: Ada (X) vs Bob (O)",
    });
    fireEvent.click(button);
    expect(onReplayMatch).toHaveBeenCalledTimes(1);
    expect(onReplayMatch).toHaveBeenCalledWith(saved);
  });

  it("omits entries whose moves cannot be replayed", () => {
    const broken = entry({
      id: "broken",
      players: { X: "Eve", O: "Mallory" },
      moves: [
        { from: null, to: 0 },
        { from: null, to: 0 },
      ],
    });
    const valid = entry({ id: "valid" });
    render(
      <MatchArchiveSheet
        open
        onClose={vi.fn()}
        entries={[broken, valid]}
        onReplayMatch={vi.fn()}
      />,
    );

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("Ada (X) vs Bob (O)");
    expect(rows[0]!.textContent).not.toContain("Eve");
  });
});
