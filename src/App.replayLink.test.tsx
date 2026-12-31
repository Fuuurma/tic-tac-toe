"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GameVariants, localIsoDate } from "@/game/constants";
import { freshGameState, type Move } from "@/game/logic";
import { parseTranscriptMoves } from "@/game/notation";
import { classifyBootRoute } from "@/lib/bootRoute";
import { NO_CHALLENGE_LINK } from "@/lib/challengeLink";
import { NO_PLAY_LINK } from "@/lib/moveLink";
import { readReplayLink } from "@/lib/replayLink";
import { NO_ROOM_INVITE } from "@/lib/roomId";
import { encodeReplayCode } from "@/lib/replayCode";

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

const FINISHED_MOVES: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
  { from: null, to: 2 },
];

const finishedCode = () =>
  encodeReplayCode({
    variant: GameVariants.VANISH,
    moves: FINISHED_MOVES,
  });

const cellLabel = (index: number) => {
  const cells = screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label")?.startsWith("Row "));
  return cells[index]?.getAttribute("aria-label");
};

const expectFinalBoard = () => {
  for (const index of [0, 1, 2]) {
    expect(cellLabel(index)).toContain("occupied by X");
  }
  for (const index of [3, 4]) {
    expect(cellLabel(index)).toContain("occupied by O");
  }
  for (const index of [5, 6, 7, 8]) {
    expect(cellLabel(index)).toContain("empty");
  }
};

describe("replay link routing", () => {
  it("routes a ready replay link to the replay view payload", () => {
    const replayLink = readReplayLink(`?replay=${finishedCode()}`);
    const route = classifyBootRoute({
      search: `?replay=${finishedCode()}`,
      solverReady: false,
      onlineAvailable: true,
      readRoomInvite: () => NO_ROOM_INVITE,
      readChallengeLink: () => NO_CHALLENGE_LINK,
      readPlayLink: () => NO_PLAY_LINK,
      readReplayLink,
      readOnlineSession: () => null,
      loadHostSnapshot: () => null,
      loadLocalGameSnapshot: () => null,
      shouldShowOnboarding: () => false,
    });

    expect(replayLink.kind).toBe("ready");
    expect(route).toMatchObject({ kind: "replay-link", replayLink: { kind: "ready" } });
  });

  it("routes an invalid replay link to lobby notice state", () => {
    const replayLink = readReplayLink("?replay=not-a-real-code");
    const route = classifyBootRoute({
      search: "?replay=not-a-real-code",
      solverReady: false,
      onlineAvailable: true,
      readRoomInvite: () => NO_ROOM_INVITE,
      readChallengeLink: () => NO_CHALLENGE_LINK,
      readPlayLink: () => NO_PLAY_LINK,
      readReplayLink,
      readOnlineSession: () => null,
      loadHostSnapshot: () => null,
      loadLocalGameSnapshot: () => null,
      shouldShowOnboarding: () => false,
    });

    expect(replayLink).toEqual({ kind: "invalid" });
    expect(route).toMatchObject({ kind: "replay-link", replayLink: { kind: "invalid" } });
  });

  it("gives a ready replay link precedence over resume and onboarding", () => {
    const route = classifyBootRoute({
      search: `?replay=${finishedCode()}`,
      solverReady: false,
      onlineAvailable: true,
      readRoomInvite: () => NO_ROOM_INVITE,
      readChallengeLink: () => NO_CHALLENGE_LINK,
      readPlayLink: () => NO_PLAY_LINK,
      readReplayLink,
      readOnlineSession: () => ({
        version: 1,
        roomId: "ROOM42",
        role: "guest",
        onlineAction: "join",
        displayName: "Ada",
        color: "blue",
        playerShape: "X",
        resultRecorded: false,
      }) as never,
      loadHostSnapshot: () => ({ version: 1, roomId: "ROOM42", hostSymbol: "X", gameState: freshGameState() }),
      loadLocalGameSnapshot: () => ({
        version: 1,
        savedAtIso: "2026-12-28",
        setup: {} as never,
        humanSymbol: "X",
        gameState: freshGameState(),
      }),
      shouldShowOnboarding: () => true,
    });

    expect(route.kind).toBe("replay-link");
  });
});

describe("replay link share actions", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState({}, "", "/");
  });

  it("lands a ready replay link on the finished board with Play vs Computer first", async () => {
    window.history.replaceState({}, "", `/?replay=${finishedCode()}`);

    render(<App />);

    expect(await screen.findByText("Player X wins!")).toBeTruthy();
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expectFinalBoard();

    const play = screen.getByRole("button", { name: "Play vs Computer" });
    const board = screen.getByRole("group", {
      name: "Tic Tac Toe game board",
    });
    expect(
      play.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("offers copy transcript and copy replay link but no Watch replay on a ready link", async () => {
    window.history.replaceState({}, "", `/?replay=${finishedCode()}`);

    render(<App />);

    expect(await screen.findByText("Step 5 of 5")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy replay link" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy transcript" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Watch replay" }),
    ).toBeNull();
  });

  it("reopens the same final board and result line from a copied replay link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    window.history.replaceState({}, "", `/?replay=${finishedCode()}`);

    render(<App />);

    expect(await screen.findByText("Player X wins!")).toBeTruthy();
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expectFinalBoard();

    fireEvent.click(screen.getByRole("button", { name: "Copy replay link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const link = String(writeText.mock.calls[0]?.[0] ?? "");
    expect(link).toContain("?replay=");

    const url = new URL(link);
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
    cleanup();
    render(<App />);

    expect(await screen.findByText("Player X wins!")).toBeTruthy();
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expectFinalBoard();
  });

  it("copies a transcript that describes the same finished round", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    window.history.replaceState({}, "", `/?replay=${finishedCode()}`);

    render(<App />);

    expect(await screen.findByText("Step 5 of 5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy transcript" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));

    const transcript = String(writeText.mock.calls[0]?.[0] ?? "");
    expect(transcript).toContain("Variant: VANISH");
    expect(transcript).toContain("Players: Player X (X) vs Player O (O)");
    expect(transcript).toContain("Result: X wins");
    expect(transcript).toContain(`Date: ${localIsoDate()}`);
    expect(transcript).toContain("1. a1 a2");
    expect(transcript).toContain("2. b1 b2");
    expect(transcript).toContain("3. c1");
    expect(parseTranscriptMoves(transcript)).toEqual(FINISHED_MOVES);
  });

  it("shows the invalid-link notice without copy actions for a bad replay param", async () => {
    window.history.replaceState({}, "", "/?replay=not-a-real-code");

    render(<App />);

    expect(
      await screen.findByText("This replay link isn't valid"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy replay link" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy transcript" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Watch replay" })).toBeNull();
  });
});
