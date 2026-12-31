"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  COLOR_RGB,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { projectReplayStates } from "@/lib/replayLink";
import { setLocale } from "@/i18n/language";
import { ReplayShareActions } from "./replayShareActions";
import { PlayersPanel } from "./playersPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

afterEach(() => {
  setLocale("en");
  cleanup();
});

const place = (to: number): Move => ({ from: null, to });

const VANISH_EVICTION: Move[] = [
  place(0),
  place(4),
  place(8),
  place(2),
  place(6),
  place(3),
  place(7),
];

const finishedState = (): GameState => {
  const states = projectReplayStates(GameVariants.VANISH, VANISH_EVICTION);
  const final = states?.[states.length - 1];
  if (final === undefined) throw new Error("expected projected final state");
  final.gameMode = GameModes.ONLINE;
  final.players[PlayerSymbol.X] = {
    ...final.players[PlayerSymbol.X],
    username: "Ada",
    color: Color.PURPLE,
    shape: SymbolShape.CRESCENT,
  };
  final.players[PlayerSymbol.O] = {
    ...final.players[PlayerSymbol.O],
    username: "Bo",
    color: Color.GREEN,
    shape: SymbolShape.HEART,
  };
  return final;
};

const renderShareActions = (
  gameState: GameState = finishedState(),
  hideWatchReplay = false,
) =>
  render(
    <ReplayShareActions
      variant={GameVariants.VANISH}
      moves={VANISH_EVICTION}
      gameState={gameState}
      hideWatchReplay={hideWatchReplay}
    />,
  );

const theaterCells = () =>
  screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label")?.startsWith("Row "));

const expectFinalBoard = (gameState: GameState) => {
  const cells = theaterCells();
  expect(cells).toHaveLength(9);
  for (let index = 0; index < 9; index += 1) {
    const mark = gameState.board[index];
    const label = cells[index].getAttribute("aria-label") ?? "";
    if (mark === null) {
      expect(label).toContain("empty");
    } else {
      const shape =
        mark === PlayerSymbol.X ? "Crescent" : "Heart";
      expect(label).toContain(`occupied by ${shape}`);
      const rgb = cells[index].style.getPropertyValue("--cell-rgb");
      expect(rgb).toBe(
        COLOR_RGB[mark === PlayerSymbol.X ? Color.PURPLE : Color.GREEN],
      );
    }
  }
};

describe("ReplayShareActions watch replay", () => {
  it("offers Watch replay beside the copy actions on a finished round", () => {
    renderShareActions();

    expect(
      screen.getByRole("button", { name: "Watch replay" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy replay link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy transcript" }),
    ).toBeTruthy();
  });

  it("hides Watch replay when hideWatchReplay is set and keeps copy actions working", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderShareActions(finishedState(), true);

    expect(
      screen.queryByRole("button", { name: "Watch replay" }),
    ).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Replay" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Copy replay link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy transcript" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy replay link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0] ?? "")).toContain("?replay=");
    await waitFor(() => expect(screen.getByText("Copied")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Copy transcript" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(String(writeText.mock.calls[1]?.[0] ?? "")).toContain(
      "Variant: VANISH",
    );
    expect(screen.queryByRole("dialog", { name: "Replay" })).toBeNull();
  });

  it("opens the theater at ply 0 and lands on the finished board at the last ply", async () => {
    const gameState = finishedState();
    renderShareActions(gameState);

    fireEvent.click(screen.getByRole("button", { name: "Watch replay" }));

    expect(await screen.findByText("Step 0 of 7")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "First step" }),
    ).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "Last step" }));

    const theater = screen.getByRole("dialog", { name: "Replay" });
    expect(within(theater).getByText("Step 7 of 7")).toBeTruthy();
    expect(within(theater).getByText("Ada wins!")).toBeTruthy();
    expectFinalBoard(gameState);
  });

  it("returns to the finished round when the theater exits", async () => {
    renderShareActions();

    fireEvent.click(screen.getByRole("button", { name: "Watch replay" }));
    expect(await screen.findByText("Step 0 of 7")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Back to game" }));

    expect(screen.queryByText(/Step \d+ of \d+/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Copy replay link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy transcript" }),
    ).toBeTruthy();
  });
});

describe("ReplayShareActions share replay link", () => {
  const stubShare = (value: unknown) => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value,
      writable: true,
    });
  };

  afterEach(() => {
    stubShare(undefined);
  });

  it("uses the native share sheet with the replay url when share is available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubShare(share);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderShareActions();

    fireEvent.click(screen.getByRole("button", { name: "Share replay link" }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const shared = share.mock.calls[0]?.[0] as { url?: string };
    expect(String(shared.url)).toContain("?replay=");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("falls back to copying the replay link when native share is unavailable", async () => {
    stubShare(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderShareActions();

    fireEvent.click(screen.getByRole("button", { name: "Copy replay link" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0] ?? "")).toContain("?replay=");
    await waitFor(() => expect(screen.getByText("Copied")).toBeTruthy());
  });

  it("falls back to copying the replay link when native share rejects", async () => {
    const abortError = Object.assign(new Error("cancelled"), { name: "AbortError" });
    const share = vi
      .fn()
      .mockRejectedValueOnce(abortError)
      .mockRejectedValueOnce(new Error("share failed"));
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubShare(share);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderShareActions();

    fireEvent.click(screen.getByRole("button", { name: "Share replay link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0] ?? "")).toContain("?replay=");
    await waitFor(() => expect(screen.getByText("Copied")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Share replay link" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(String(writeText.mock.calls[1]?.[0] ?? "")).toContain("?replay=");
  });
});

describe("PlayersPanel finished round", () => {
  it("keeps rematch and copy actions after leaving the in-place theater", async () => {
    const gameState = finishedState();
    render(
      <PlayersPanel
        moves={VANISH_EVICTION}
        gameState={gameState}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={vi.fn()}
        onNewGame={vi.fn()}
        onRequestRematch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Watch replay" }));
    expect(await screen.findByText("Step 0 of 7")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Last step" }));
    expect(
      within(screen.getByRole("dialog", { name: "Replay" })).getByText(
        "Ada wins!",
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Back to game" }));

    expect(screen.queryByText(/Step \d+ of \d+/)).toBeNull();
    expect(screen.getByRole("button", { name: "Rematch" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy replay link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy transcript" }),
    ).toBeTruthy();
  });

  it("never offers Watch replay while the round is unfinished", () => {
    const inProgress = VANISH_EVICTION.slice(0, -1);
    const states = projectReplayStates(GameVariants.VANISH, inProgress);
    const gameState = states?.[states.length - 1];
    if (gameState === undefined) throw new Error("expected in-progress state");
    gameState.gameMode = GameModes.VS_FRIEND;

    render(
      <PlayersPanel
        moves={inProgress}
        gameState={gameState}
        gameMode={GameModes.VS_FRIEND}
        message=""
        onExit={vi.fn()}
        onNewGame={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Watch replay" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Copy replay link" }),
    ).toBeNull();
  });
});
