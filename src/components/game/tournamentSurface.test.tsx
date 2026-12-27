"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { savePreferences } from "@/lib/preferences";
import { LobbyForm } from "@/components/lobby/lobbyForm";
import { TournamentSurface } from "./tournamentSurface";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const GUEST = "guest:tournament-ui";
const KEY = `tic-tac-toe:tournament:${GUEST}`;

interface StoredTournament {
  seats: string[];
  results: Record<string, string>;
  lastChampion: { id: string; name: string } | null;
}

const stored = (): StoredTournament | null =>
  JSON.parse(window.localStorage.getItem(KEY) ?? "null") as StoredTournament | null;

const cells = () =>
  within(screen.getByRole("group", { name: "Tic Tac Toe game board" })).getAllByRole(
    "button",
  );

const setSeat = (index: number, name: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: `Seat ${index}` }), {
    target: { value: name },
  });
};

const startFour = (names: readonly string[] = ["Ana", "Ben", "Cyd", "Dee"]) => {
  names.forEach((name, index) => setSeat(index + 1, name));
  fireEvent.click(screen.getByRole("button", { name: "Start tournament" }));
};

const startMatch = (name: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  expect(screen.getByTestId("tournament-handoff")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start match" }));
};

const playMoves = (indexes: readonly number[]) => {
  for (const index of indexes) fireEvent.click(cells()[index]);
};

const xWin = [0, 3, 1, 4, 2] as const;
const oWin = [0, 3, 1, 4, 8, 5] as const;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.displayName, "Ada");
  savePreferences({ opponentName: "Ben" });
});

afterEach(cleanup);

describe("TournamentSurface", () => {
  it("seeds seats from existing player names and creates a four-seat bracket", () => {
    render(<TournamentSurface onExit={vi.fn()} />);

    expect(
      (screen.getByRole("textbox", { name: "Seat 1" }) as HTMLInputElement).value,
    ).toBe("Ada");
    expect(
      (screen.getByRole("textbox", { name: "Seat 2" }) as HTMLInputElement).value,
    ).toBe("Ben");
    expect(
      (screen.getByRole("textbox", { name: "Seat 3" }) as HTMLInputElement).value,
    ).toBe("Player 3");
    expect(
      (screen.getByRole("textbox", { name: "Seat 4" }) as HTMLInputElement).value,
    ).toBe("Player 4");

    startFour();

    const semifinal1 = screen.getByTestId("tournament-match-semifinal-1");
    const semifinal2 = screen.getByTestId("tournament-match-semifinal-2");
    const final = screen.getByTestId("tournament-match-final");
    expect(semifinal1.textContent).toContain("Semifinal 1");
    expect(semifinal1.textContent).toContain("Ana vs Ben");
    expect(semifinal2.textContent).toContain("Semifinal 2");
    expect(semifinal2.textContent).toContain("Cyd vs Dee");
    expect(final.textContent).toContain("Final");
    expect(final.textContent).toContain("To be decided vs To be decided");
    expect(
      screen.getByRole("button", { name: "Play Semifinal 1: Ana vs Ben" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Play Semifinal 2: Cyd vs Dee" }),
    ).toBeTruthy();
    expect(within(final).queryByRole("button")).toBeNull();
    expect(stored()).toEqual({
      seats: ["Ana", "Ben", "Cyd", "Dee"],
      results: {},
      lastChampion: null,
    });
  });

  it("rejects duplicate or blank seats without starting a bracket", () => {
    render(<TournamentSurface onExit={vi.fn()} />);
    setSeat(1, "Ana");
    setSeat(2, "Ana");
    fireEvent.click(screen.getByRole("button", { name: "Start tournament" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "Give each seat a unique name.",
    );
    expect(screen.queryByTestId("tournament-bracket")).toBeNull();
    expect(stored()).toBeNull();
  });

  it("narrates the handoff and records a winner only after the board game finishes", () => {
    render(<TournamentSurface onExit={vi.fn()} />);
    startFour();
    fireEvent.click(
      screen.getByRole("button", { name: "Play Semifinal 1: Ana vs Ben" }),
    );

    expect(screen.getByRole("status").textContent).toBe(
      "Ana vs Ben — pass the device to Ana to play X.",
    );
    expect(screen.getByText("Ana plays X · Ben plays O")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start match" }));
    expect(cells().every((cell) => cell.getAttribute("aria-label")?.endsWith("empty"))).toBe(
      true,
    );

    playMoves([0]);
    expect(stored()?.results).toEqual({});
    playMoves([3, 1, 4, 2]);

    expect(screen.getByRole("status").textContent).toBe("Ana wins!");
    expect(stored()?.results).toEqual({ "semifinal-1": "seat-1" });

    fireEvent.click(screen.getByRole("button", { name: "Back to bracket" }));
    expect(
      within(screen.getByTestId("tournament-match-semifinal-1")).getByText(
        "Winner: Ana",
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId("tournament-match-final")).queryByRole("button"),
    ).toBeNull();
  });

  it("abandons an in-progress match without recording a result", () => {
    render(<TournamentSurface onExit={vi.fn()} />);
    startFour();
    startMatch(/^Play Semifinal 1/);

    playMoves([0, 3, 1]);
    expect(stored()?.results).toEqual({});

    fireEvent.click(screen.getByRole("button", { name: "Leave match" }));

    expect(screen.getByTestId("tournament-bracket")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Play Semifinal 1: Ana vs Ben" }),
    ).toBeTruthy();
    expect(stored()).toEqual({
      seats: ["Ana", "Ben", "Cyd", "Dee"],
      results: {},
      lastChampion: null,
    });
  });

  it("advances both semifinals, persists the champion and restores it on reopen", () => {
    render(<TournamentSurface onExit={vi.fn()} />);
    startFour();

    startMatch(/^Play Semifinal 1/);
    playMoves(xWin);
    fireEvent.click(screen.getByRole("button", { name: "Back to bracket" }));

    startMatch(/^Play Semifinal 2/);
    playMoves(xWin);
    fireEvent.click(screen.getByRole("button", { name: "Back to bracket" }));

    startMatch(/^Play Final: Ana vs Cyd$/);
    playMoves(oWin);
    expect(screen.getByRole("status").textContent).toBe("Cyd wins!");
    expect(stored()?.lastChampion).toEqual({ id: "seat-3", name: "Cyd" });

    fireEvent.click(screen.getByRole("button", { name: "Back to bracket" }));
    expect(screen.getByTestId("tournament-champion").textContent).toContain(
      "Cyd is the champion!",
    );

    cleanup();
    render(<TournamentSurface onExit={vi.fn()} />);
    expect(screen.getByTestId("tournament-champion").textContent).toContain(
      "Cyd is the champion!",
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset bracket" }));
    expect(screen.queryByTestId("tournament-champion")).toBeNull();
    expect(stored()).toEqual({
      seats: ["Ana", "Ben", "Cyd", "Dee"],
      results: {},
      lastChampion: null,
    });
    expect(
      screen.getByRole("button", { name: "Play Semifinal 1: Ana vs Ben" }),
    ).toBeTruthy();
  });

  it("clears persisted state for a new tournament and supports a two-seat final", () => {
    render(<TournamentSurface onExit={vi.fn()} />);
    startFour();
    expect(stored()).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "New tournament" }));
    expect(screen.getByTestId("tournament-setup")).toBeTruthy();
    expect(window.localStorage.getItem(KEY)).toBeNull();

    fireEvent.change(screen.getByRole("combobox", { name: "Number of seats" }), {
      target: { value: "2" },
    });
    setSeat(1, "Ana");
    setSeat(2, "Ben");
    fireEvent.click(screen.getByRole("button", { name: "Start tournament" }));

    expect(
      screen.getByRole("button", { name: "Play Final: Ana vs Ben" }),
    ).toBeTruthy();
    expect(stored()).toEqual({
      seats: ["Ana", "Ben"],
      results: {},
      lastChampion: null,
    });
  });

  it("opens from the lobby entry with the existing player names prefilled", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(screen.getByRole("button", { name: "Tournament" }));

    const dialog = screen.getByRole("dialog", { name: "Tournament" });
    expect(
      (within(dialog).getByRole("textbox", { name: "Seat 1" }) as HTMLInputElement)
        .value,
    ).toBe("Ada");
    expect(
      (within(dialog).getByRole("textbox", { name: "Seat 2" }) as HTMLInputElement)
        .value,
    ).toBe("Ben");

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Start tournament" }),
    );
    expect(within(dialog).getByTestId("tournament-bracket")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Tournament" })).toBeTruthy();
  });
});
