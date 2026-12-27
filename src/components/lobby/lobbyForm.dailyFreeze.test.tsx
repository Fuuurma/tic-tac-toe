"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { localIsoDate } from "@/game/constants";
import { setLocale } from "@/i18n/language";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { LobbyForm } from "./lobbyForm";

const dailyPuzzleMock = vi.hoisted(() => vi.fn());

vi.mock("@/game/dailyPuzzle", () => ({ dailyPuzzleMoves: dailyPuzzleMock }));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const GUEST = "guest:daily-freeze-test";

const isoDayBefore = (isoDate: string): string => {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
};

const seed = (value: { solved?: string[]; freeze?: { banked: number; covered: string[] } }) => {
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
  if (value.solved) {
    window.localStorage.setItem(
      `tic-tac-toe:daily-puzzle:${GUEST}`,
      JSON.stringify(value.solved),
    );
  }
  if (value.freeze) {
    window.localStorage.setItem(
      `tic-tac-toe:daily-streak-freeze:${GUEST}`,
      JSON.stringify(value.freeze),
    );
  }
};

beforeEach(() => {
  window.localStorage.clear();
  dailyPuzzleMock.mockReset();
  dailyPuzzleMock.mockReturnValue([{ from: null, to: 4 }]);
  setLocale("en");
});

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe("LobbyForm daily streak freeze copy", () => {
  it("shows the kept-freeze label in the active locale", () => {
    const today = localIsoDate();
    seed({ solved: [today], freeze: { banked: 0, covered: [isoDayBefore(today)] } });

    const { rerender } = render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByText("Streak kept")).toBeTruthy();

    setLocale("es");
    rerender(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByText("Racha conservada")).toBeTruthy();
    expect(screen.queryByText("Streak kept")).toBeNull();
  });

  it("shows the banked-freeze count in the active locale", () => {
    seed({ freeze: { banked: 2, covered: [] } });

    const { rerender } = render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByText("2 streak freezes ready")).toBeTruthy();

    setLocale("es");
    rerender(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByText("2 protectores de racha listos")).toBeTruthy();
    expect(screen.queryByText("2 streak freezes ready")).toBeNull();
  });

  it("shows the singular banked-freeze label in the active locale", () => {
    seed({ freeze: { banked: 1, covered: [] } });

    const { rerender } = render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByText("1 streak freeze ready")).toBeTruthy();

    setLocale("es");
    rerender(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByText("1 protector de racha listo")).toBeTruthy();
    expect(screen.queryByText("1 streak freeze ready")).toBeNull();
  });
});
