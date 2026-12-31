"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { localIsoDate } from "@/game/constants";
import { decodePuzzle } from "@/game/puzzleCode";
import { recordDailySolve } from "@/lib/dailyPuzzleRecord";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { LobbyForm } from "./lobbyForm";

const dailyPuzzleMock = vi.hoisted(() => vi.fn());
const solverReadyMock = vi.hoisted(() => ({ ready: true }));

vi.mock("@/game/dailyPuzzle", () => ({ dailyPuzzleMoves: dailyPuzzleMock }));
vi.mock("@/hooks/useSolverReady", () => ({
  useSolverReady: () => solverReadyMock.ready,
}));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const GUEST = "guest:daily-loop-test";
const FORCED_WIN_SEED = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
] as const;

const isoDayBefore = (isoDate: string): string => {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
};

const stubShare = (value: unknown) => {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value,
  });
};

const stubClipboard = (writeText: unknown) => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
  solverReadyMock.ready = true;
  dailyPuzzleMock.mockReset();
  dailyPuzzleMock.mockReturnValue(FORCED_WIN_SEED);
  stubShare(undefined);
  stubClipboard(undefined);
});

afterEach(cleanup);

describe("LobbyForm daily loop", () => {
  it("shows solved streak status and shares today's puzzle link", async () => {
    const today = localIsoDate();
    recordDailySolve(isoDayBefore(today));
    recordDailySolve(today);

    const share = vi.fn().mockResolvedValue(undefined);
    stubShare(share);

    render(<LobbyForm onStart={vi.fn()} />);

    expect(
      screen.getByText("Solved today's puzzle. Streak: 2"),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Share today's puzzle" }),
    );

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const payload = share.mock.calls[0][0] as {
      title: string;
      text: string;
      url: string;
    };
    expect(payload.title).toBe("Tic Tac Toe: daily puzzle");
    expect(payload.text).toContain(today);
    expect(payload.url).toContain("?puzzle=");

    const code = new URL(payload.url).searchParams.get("puzzle");
    expect(code).not.toBeNull();
    expect(decodePuzzle(code as string)).not.toBeNull();
  });

  it("copies the daily puzzle link when share is unavailable", async () => {
    const today = localIsoDate();
    recordDailySolve(today);

    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Share today's puzzle" }),
    );

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const url = writeText.mock.calls[0][0] as string;
    expect(url).toContain("?puzzle=");
    const code = new URL(url).searchParams.get("puzzle");
    expect(code).not.toBeNull();
    expect(decodePuzzle(code as string)).not.toBeNull();
  });

  it("shows unavailable when today's puzzle cannot be encoded", async () => {
    const today = localIsoDate();
    recordDailySolve(today);
    dailyPuzzleMock.mockReturnValue(null);

    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubShare(share);
    stubClipboard(writeText);

    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Share today's puzzle" }),
    );

    expect(share).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe(
      "Today's puzzle isn't available right now.",
    );
  });

  it("returns silently when native share is dismissed", async () => {
    const today = localIsoDate();
    recordDailySolve(today);

    const share = vi.fn().mockRejectedValue(
      Object.assign(new Error("dismissed"), { name: "AbortError" }),
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubShare(share);
    stubClipboard(writeText);

    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Share today's puzzle" }),
    );

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.queryByText("Couldn't copy the link.")).toBeNull();
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("shows copy failure when native share fails", async () => {
    const today = localIsoDate();
    recordDailySolve(today);

    const share = vi.fn().mockRejectedValue(new Error("boom"));
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubShare(share);
    stubClipboard(writeText);

    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Share today's puzzle" }),
    );

    await waitFor(() =>
      expect(screen.getByText("Couldn't copy the link.")).toBeTruthy(),
    );
    expect(writeText).not.toHaveBeenCalled();
  });
});
