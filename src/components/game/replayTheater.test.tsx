"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  COPY_FLASH_MS,
  GameModes,
  GameVariants,
  type GameVariant,
} from "@/game/constants";
import type { Move } from "@/game/logic";
import { formatMove } from "@/game/notation";
import {
  MATCH_HISTORY_STORAGE_KEY,
  encodeReplayCode,
  type ArchivedMatch,
} from "@/lib/matchHistory";
import { ReplayTheater } from "./replayTheater";

const place = (to: number): Move => ({ from: null, to });
const shift = (from: number, to: number): Move => ({ from, to });

interface MatchSeed {
  id: string;
  variant?: GameVariant;
  moves: Move[];
  players?: { X: string; O: string };
  winner?: ArchivedMatch["winner"];
  playedAt?: string;
  forfeited?: boolean;
}

const matchOf = (seed: MatchSeed): ArchivedMatch => ({
  id: seed.id,
  playedAt: seed.playedAt ?? "2026-12-22T10:00:00.000Z",
  variant: seed.variant ?? GameVariants.VANISH,
  mode: GameModes.VS_FRIEND,
  players: seed.players ?? { X: "Ada", O: "Bob" },
  winner: seed.winner ?? null,
  ...(seed.forfeited !== undefined ? { forfeited: seed.forfeited } : {}),
  moves: seed.moves,
});

const winningMoves = [
  place(0),
  place(3),
  place(1),
  place(4),
  place(2),
];
const winningMatch = matchOf({
  id: "win",
  moves: winningMoves,
  winner: "X",
});

const evictionMoves = [
  place(0),
  place(3),
  place(1),
  place(4),
  place(6),
  place(8),
  place(2),
];
const evictionMatch = matchOf({ id: "evict", moves: evictionMoves });

const shiftMoves = [
  place(0),
  place(3),
  place(1),
  place(4),
  place(6),
  place(8),
  shift(6, 7),
];
const moveMatch = matchOf({
  id: "move",
  variant: GameVariants.MOVE,
  moves: shiftMoves,
  players: { X: "Cy", O: "Di" },
});
const slideMatch = matchOf({
  id: "slide",
  variant: GameVariants.SLIDE,
  moves: shiftMoves,
  players: { X: "Eve", O: "Fay" },
});

const stubClipboard = (writeText: ReturnType<typeof vi.fn>) => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
};

const stubReducedMotion = (matches: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (navigator as { clipboard?: unknown }).clipboard;
  delete (document as { execCommand?: unknown }).execCommand;
  window.localStorage.clear();
});

describe("ReplayTheater", () => {
  it("shows a calm empty state when no matches are archived", () => {
    render(<ReplayTheater initialMatches={[]} />);
    expect(
      screen.getByRole("heading", { name: "Replay Theater" }),
    ).toBeTruthy();
    expect(screen.getByText(/No saved matches yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("reads the archive from storage when no initial matches are given", () => {
    window.localStorage.setItem(
      MATCH_HISTORY_STORAGE_KEY,
      JSON.stringify([winningMatch]),
    );
    render(<ReplayTheater />);
    expect(screen.getByRole("button", { name: "Ply 1: a1" })).toBeTruthy();
    expect(screen.getByText("Ply 0 of 5")).toBeTruthy();
  });

  it("filters saved matches by variant with picker pills", () => {
    render(
      <ReplayTheater
        initialMatches={[winningMatch, moveMatch, slideMatch]}
        initialMatchId="win"
      />,
    );
    expect(
      screen.getByRole("button", { name: /Ada \(X\) vs Bob \(O\)/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Cy \(X\) vs Di \(O\)/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Eve \(X\) vs Fay \(O\)/ }),
    ).toBeTruthy();

    const movePill = screen.getByRole("button", { name: "Move" });
    expect(movePill.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(movePill);
    expect(movePill.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /Ada \(X\)/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Cy \(X\)/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Eve \(X\)/ })).toBeNull();
    expect(
      screen.getByRole("heading", { name: /Cy \(X\) vs Di \(O\)/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByRole("button", { name: /Ada \(X\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Eve \(X\)/ })).toBeTruthy();
  });

  it("shows a per-variant empty message when the filter hides every match", () => {
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Slide" }));
    expect(screen.getByText("No Slide matches saved.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("steps through plies and jumps from the algebraic move tape", () => {
    render(
      <ReplayTheater
        initialMatches={[winningMatch]}
        initialMatchId="win"
      />,
    );
    expect(screen.getByText("Ply 0 of 5")).toBeTruthy();
    expect(screen.getByRole("gridcell", { name: "a1: empty" })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "First" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Ply 1 of 5")).toBeTruthy();
    expect(screen.getByRole("gridcell", { name: /a1: X/ })).toBeTruthy();

    const plyTwo = screen.getByRole("button", { name: "Ply 2: a2" });
    fireEvent.click(plyTwo);
    expect(screen.getByText("Ply 2 of 5")).toBeTruthy();
    expect(plyTwo.getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("gridcell", { name: /a2: O/ })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Ply 0: Start position" })
        .getAttribute("aria-current"),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Last" }));
    expect(screen.getByText("Ply 5 of 5")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByText("Ply 4 of 5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    expect(screen.getByText("Ply 0 of 5")).toBeTruthy();
  });

  it("exposes the board as a grid of three rows that each own three gridcells", () => {
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Last" }));
    const grid = screen.getByRole("grid", { name: "Replay board" });
    expect(
      Array.from(grid.children, (row) => [
        row.getAttribute("role"),
        Array.from(row.children, (cell) => [
          cell.getAttribute("role"),
          cell.getAttribute("aria-label")?.slice(0, 2),
        ]),
      ]),
    ).toEqual(
      ["1", "2", "3"].map((rank) => [
        "row",
        ["a", "b", "c"].map((file) => ["gridcell", `${file}${rank}`]),
      ]),
    );
  });

  it("highlights the winning line and the last moved cell", () => {
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Last" }));
    const winningCells = screen.getAllByRole("gridcell", {
      name: /winning line/,
    });
    expect(winningCells.map((cell) => cell.getAttribute("data-cell"))).toEqual([
      "0",
      "1",
      "2",
    ]);
    const last = screen.getByRole("gridcell", {
      name: "c1: X, winning line, last move",
    });
    expect(last.getAttribute("data-winning-line")).toBe("true");
    expect(last.getAttribute("data-last-move")).toBe("true");
    expect(
      screen.getByRole("gridcell", { name: "a2: O" }).getAttribute("data-winning-line"),
    ).toBeNull();
  });

  it("marks the next mark to vanish and shows evictions", () => {
    render(<ReplayTheater initialMatches={[evictionMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Ply 5: a3" }));
    const expiring = screen.getByRole("gridcell", {
      name: "a1: X, next to vanish",
    });
    expect(expiring.getAttribute("data-next-to-remove")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Ply 7: c1xa1" }));
    expect(screen.getByRole("gridcell", { name: "a1: empty" })).toBeTruthy();
    expect(
      screen.getByRole("gridcell", { name: "c1: X, last move" }),
    ).toBeTruthy();
    expect(screen.getByText("Evicted a1")).toBeTruthy();
  });

  it("shows Move and Slide shifts on the board", () => {
    const token = formatMove(shift(6, 7));
    render(
      <ReplayTheater
        initialMatches={[moveMatch, slideMatch]}
        initialMatchId="move"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: `Ply 7: ${token}` }));
    expect(screen.getByRole("gridcell", { name: "a3: empty" })).toBeTruthy();
    expect(
      screen.getByRole("gridcell", { name: "b3: X, last move" }),
    ).toBeTruthy();
    expect(screen.getByText(`Last move ${token}`)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Fay \(O\)/ }));
    expect(
      screen.getByRole("heading", { name: /Eve \(X\) vs Fay \(O\)/ }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Ply 7: ${token}` }));
    expect(
      screen.getByRole("gridcell", { name: "b3: X, last move" }),
    ).toBeTruthy();
  });

  it("supports keyboard shortcuts and autoplay, stopping at the last ply", () => {
    vi.useFakeTimers();
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    const theater = screen.getByRole("region", { name: "Replay theater" });
    theater.focus();
    fireEvent.keyDown(theater, { key: "ArrowRight" });
    expect(screen.getByText("Ply 1 of 5")).toBeTruthy();
    fireEvent.keyDown(theater, { key: "End" });
    expect(screen.getByText("Ply 5 of 5")).toBeTruthy();
    fireEvent.keyDown(theater, { key: "ArrowLeft" });
    expect(screen.getByText("Ply 4 of 5")).toBeTruthy();
    fireEvent.keyDown(theater, { key: "Home" });
    expect(screen.getByText("Ply 0 of 5")).toBeTruthy();

    fireEvent.keyDown(theater, { key: " " });
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(screen.getByText("Ply 1 of 5")).toBeTruthy();
    fireEvent.keyDown(theater, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.getByText("Ply 1 of 5")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(700 * 10);
    });
    expect(screen.getByText("Ply 5 of 5")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("disables autoplay when the user prefers reduced motion", () => {
    vi.useFakeTimers();
    stubReducedMotion(true);
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    const play = screen.getByRole("button", {
      name: "Play",
    }) as HTMLButtonElement;
    expect(play.disabled).toBe(true);
    const theater = screen.getByRole("region", { name: "Replay theater" });
    fireEvent.keyDown(theater, { key: " " });
    act(() => {
      vi.advanceTimersByTime(700 * 3);
    });
    expect(screen.getByText("Ply 0 of 5")).toBeTruthy();
  });

  it("copies the transcript and replay link with a timed confirmation", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async (_text: string) => {});
    stubClipboard(writeText);
    render(
      <ReplayTheater
        initialMatches={[winningMatch]}
        initialMatchId="win"
      />,
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Copy transcript" }),
      );
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    const transcript = writeText.mock.calls[0][0];
    expect(transcript).toContain("Variant: VANISH");
    expect(transcript).toContain("Players: Ada (X) vs Bob (O)");
    expect(transcript).toContain("1. a1 a2");
    expect(transcript).toContain("3. c1 ...");
    expect(screen.getByRole("status").textContent).toBe("Transcript copied.");
    act(() => {
      vi.advanceTimersByTime(COPY_FLASH_MS);
    });
    expect(screen.getByRole("status").textContent).toBe("");

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Copy replay link" }),
      );
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    const code = encodeReplayCode(winningMatch);
    const link = writeText.mock.calls[1][0];
    expect(link).toBe(
      `${window.location.origin}${window.location.pathname}?replay=${code}`,
    );
    expect(link).toContain(`?replay=${code}`);
    expect(screen.getByRole("status").textContent).toBe(
      "Replay link copied.",
    );
  });

  it("falls back to a textarea copy when the clipboard API refuses", async () => {
    stubClipboard(
      vi.fn(async () => {
        throw new Error("denied");
      }),
    );
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy transcript" }));
    expect(await screen.findByText("Transcript copied.")).toBeTruthy();
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("works without a clipboard API when execCommand copies", async () => {
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy replay link" }));
    expect(await screen.findByText("Replay link copied.")).toBeTruthy();
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("shows selectable text when every clipboard path fails", async () => {
    stubClipboard(
      vi.fn(async () => {
        throw new Error("denied");
      }),
    );
    Object.defineProperty(document, "execCommand", {
      value: vi.fn(() => false),
      configurable: true,
    });
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy transcript" }));
    expect(
      await screen.findByText("Couldn't copy. Select the text below."),
    ).toBeTruthy();
    const field = screen.getByLabelText(
      "Transcript text",
    ) as HTMLTextAreaElement;
    expect(field.readOnly).toBe(true);
    expect(field.value).toContain("Variant: VANISH");
  });

  it("deletes the selected match and falls back to the next one", () => {
    vi.useFakeTimers();
    render(
      <ReplayTheater
        initialMatches={[winningMatch, moveMatch]}
        initialMatchId="win"
      />,
    );
    expect(
      screen.getByRole("heading", { name: /Ada \(X\) vs Bob \(O\)/ }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("button", { name: /Ada \(X\)/ })).toBeNull();
    expect(
      screen.getByRole("heading", { name: /Cy \(X\) vs Di \(O\)/ }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: /Cy \(X\) vs Di \(O\)/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Match deleted.");
    act(() => {
      vi.advanceTimersByTime(COPY_FLASH_MS);
    });
    expect(screen.getByRole("status").textContent).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText(/No saved matches yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("confirms deleting the final match for the flash window and keeps focus", () => {
    vi.useFakeTimers();
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    const remove = screen.getByRole("button", { name: "Delete" });
    remove.focus();
    fireEvent.click(remove);
    expect(screen.getByText(/No saved matches yet/)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Match deleted.");
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: "Replay theater" }),
    );
    act(() => {
      vi.advanceTimersByTime(COPY_FLASH_MS - 1);
    });
    expect(screen.getByRole("status").textContent).toBe("Match deleted.");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("confirms deleting the last match of the filtered variant", () => {
    vi.useFakeTimers();
    render(<ReplayTheater initialMatches={[winningMatch, moveMatch]} />);
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("No Move matches saved.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Match deleted.");
    act(() => {
      vi.advanceTimersByTime(COPY_FLASH_MS);
    });
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("removes the deleted match from the stored archive", () => {
    window.localStorage.setItem(
      MATCH_HISTORY_STORAGE_KEY,
      JSON.stringify([winningMatch, moveMatch]),
    );
    render(<ReplayTheater initialMatchId="win" />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const stored = JSON.parse(
      window.localStorage.getItem(MATCH_HISTORY_STORAGE_KEY) ?? "[]",
    ) as ArchivedMatch[];
    expect(stored.map((match) => match.id)).toEqual(["move"]);
  });

  it("restores focus after the textarea copy so shortcuts keep working", async () => {
    Object.defineProperty(document, "execCommand", {
      value: vi.fn(() => true),
      configurable: true,
    });
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    const copy = screen.getByRole("button", { name: "Copy transcript" });
    copy.focus();
    fireEvent.click(copy);
    expect(await screen.findByText("Transcript copied.")).toBeTruthy();
    expect(document.activeElement).toBe(copy);
  });

  it("cleans up and offers selectable text when execCommand throws", async () => {
    Object.defineProperty(document, "execCommand", {
      value: vi.fn(() => {
        throw new Error("unsupported");
      }),
      configurable: true,
    });
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    const copy = screen.getByRole("button", { name: "Copy replay link" });
    copy.focus();
    fireEvent.click(copy);
    const field = (await screen.findByLabelText(
      "Replay link",
    )) as HTMLTextAreaElement;
    expect(field.value).toContain(`?replay=${encodeReplayCode(winningMatch)}`);
    expect(document.querySelectorAll("textarea")).toHaveLength(1);
    expect(document.activeElement).toBe(copy);
  });

  it("drops a pending copy result after another match is selected", async () => {
    let refuse = () => {};
    stubClipboard(
      vi.fn(
        () =>
          new Promise<void>((_resolve, reject) => {
            refuse = () => reject(new Error("denied"));
          }),
      ),
    );
    render(
      <ReplayTheater
        initialMatches={[winningMatch, moveMatch]}
        initialMatchId="win"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy transcript" }));
    fireEvent.click(screen.getByRole("button", { name: /Cy \(X\)/ }));
    await act(async () => {
      refuse();
    });
    expect(screen.queryByLabelText("Transcript text")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("keeps focus in the theater when a transport control becomes disabled", () => {
    render(<ReplayTheater initialMatches={[winningMatch]} />);
    const theater = screen.getByRole("region", { name: "Replay theater" });
    for (const [name, ply] of [["Last", 5], ["First", 0]] as const) {
      const control = screen.getByRole("button", { name });
      control.focus();
      fireEvent.click(control);
      expect(screen.getByText(`Ply ${ply} of 5`)).toBeTruthy();
      expect(document.activeElement).toBe(theater);
    }
  });
});
