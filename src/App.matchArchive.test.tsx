"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  GameModes,
  GameVariants,
  PlayerSymbol,
  localIsoDate,
} from "@/game/constants";
import type { Move } from "@/game/logic";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import {
  MATCH_HISTORY_STORAGE_KEY,
  saveMatch,
} from "@/lib/matchHistory";
import { decodeReplayCode, encodeReplayCode } from "@/lib/replayCode";

vi.mock("@/components/backgroundPattern", () => ({ BackgroundPattern: () => null }));

vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({
    count: null,
    refresh: vi.fn(),
    serverDown: false,
    online: true,
  }),
}));

vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const { default: App } = await import("./App");

const ARCHIVED_MOVES: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
  { from: null, to: 2 },
];

const ARCHIVED_PLAYED_AT = "2026-12-20T10:00:00.000Z";

const cellLabel = (index: number) => {
  const cells = screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label")?.startsWith("Row "));
  return cells[index]?.getAttribute("aria-label");
};

const seedArchive = () => {
  saveMatch({
    id: "arc-1",
    playedAt: ARCHIVED_PLAYED_AT,
    variant: GameVariants.VANISH,
    mode: GameModes.VS_FRIEND,
    players: { X: "Ada", O: "Bob" },
    winner: PlayerSymbol.X,
    moves: ARCHIVED_MOVES,
  });
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:archive");
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

describe("archived rounds in the Replay Theater", () => {
  it("replays a saved round on the real board and shares it like a finished round", async () => {
    seedArchive();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<App />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Match archive" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Match archive" });
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Watch replay: Ada (X) vs Bob (O)",
      }),
    );

    expect(await screen.findByText("Step 0 of 5")).toBeTruthy();
    expect(cellLabel(0)).toContain("empty");
    expect(
      screen.queryByRole("button", { name: "Watch replay" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Copy replay link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy transcript" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(cellLabel(0)).toContain("occupied by X");

    fireEvent.click(screen.getByRole("button", { name: "Previous step" }));
    expect(screen.getByText("Step 0 of 5")).toBeTruthy();
    expect(cellLabel(0)).toContain("empty");

    fireEvent.click(screen.getByRole("button", { name: "Copy replay link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const link = String(writeText.mock.calls[0]?.[0] ?? "");
    expect(link).toContain("?replay=");
    const decoded = decodeReplayCode(
      new URL(link).searchParams.get("replay") ?? "",
    );
    expect(decoded?.variant).toBe(GameVariants.VANISH);
    expect(decoded?.moves).toEqual(ARCHIVED_MOVES);

    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy transcript" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    const transcript = String(writeText.mock.calls[1]?.[0] ?? "");
    expect(transcript).toContain("Variant: VANISH");
    expect(transcript).toContain("Players: Ada (X) vs Bob (O)");
    expect(transcript).toContain("Result: X wins");
    expect(transcript).toContain(
      `Date: ${localIsoDate(new Date(ARCHIVED_PLAYED_AT))}`,
    );
    expect(transcript).toContain("1. a1 a2");
    expect(transcript).toContain("3. c1");

    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));
    expect(
      await screen.findByRole("button", { name: "Start Game" }),
    ).toBeTruthy();
    expect(screen.queryByText(/Step \d+ of \d+/)).toBeNull();
  });

  it("offers share copy actions without a second Watch replay on a direct ?replay= arrival", async () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: ARCHIVED_MOVES,
    });
    window.history.replaceState({}, "", `/?replay=${code}`);

    render(<App />);

    expect(await screen.findByText("Step 0 of 5")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Watch replay" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Copy replay link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy transcript" }),
    ).toBeTruthy();
  });

  it("lays archive row metadata out with spacing instead of middot separators", async () => {
    seedArchive();
    render(<App />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Match archive" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Match archive" });
    const row = within(dialog).getAllByRole("listitem")[0]!;
    expect(row.textContent).not.toContain("·");
    expect(row.textContent).toContain("Vanish");
    expect(row.textContent).toContain("vs Friend");
    expect(row.textContent).toContain("Ada wins");
  });

  it("caps a long archive at ten rows behind a Show more toggle", async () => {
    window.localStorage.setItem(
      MATCH_HISTORY_STORAGE_KEY,
      JSON.stringify(
        Array.from({ length: 12 }, (_, index) => ({
          id: `bulk-${index}`,
          playedAt: new Date(
            Date.parse(ARCHIVED_PLAYED_AT) + index * 60 * 60 * 1000,
          ).toISOString(),
          variant: GameVariants.VANISH,
          mode: GameModes.VS_FRIEND,
          players: { X: "Ada", O: "Bob" },
          winner: PlayerSymbol.X,
          moves: ARCHIVED_MOVES,
        })),
      ),
    );

    render(<App />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Match archive" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Match archive" });

    expect(within(dialog).getAllByRole("listitem")).toHaveLength(10);
    expect(within(dialog).getByText("12 games")).toBeTruthy();

    const showMore = within(dialog).getByRole("button", { name: "Show more" });
    expect(showMore.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(showMore);

    expect(within(dialog).getAllByRole("listitem")).toHaveLength(12);
    const showLess = within(dialog).getByRole("button", { name: "Show less" });
    expect(showLess.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(showLess);
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(10);
  });

  it("ignores an archived entry whose moves cannot be replayed", async () => {
    window.localStorage.setItem(
      MATCH_HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          id: "broken",
          playedAt: ARCHIVED_PLAYED_AT,
          variant: GameVariants.VANISH,
          mode: GameModes.VS_FRIEND,
          players: { X: "Eve", O: "Mallory" },
          winner: PlayerSymbol.X,
          moves: [
            { from: null, to: 0 },
            { from: null, to: 0 },
          ],
        },
      ]),
    );

    render(<App />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Match archive" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Match archive" });
    expect(
      await within(dialog).findByText("No finished games yet."),
    ).toBeTruthy();
    expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
    expect(
      within(dialog).queryByRole("button", { name: /Eve/ }),
    ).toBeNull();
  });
});
