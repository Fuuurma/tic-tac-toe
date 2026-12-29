// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AI_Difficulty, GameModes, GameVariants, PlayerSymbol, PlayerTypes } from "@/game/constants";
import {
  MATCH_HISTORY_STORAGE_KEY,
  saveMatch,
} from "@/lib/matchHistory";
import { roomInvite } from "@/lib/roomId";
import { LobbyForm } from "./lobbyForm";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

afterEach(cleanup);

describe("LobbyForm online options", () => {
  it("marks Quick Match unavailable on tap and keeps Create working", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));

    const quick = screen.getByRole("radio", { name: "Quick" });
    expect(quick.getAttribute("aria-disabled")).toBe("true");
    expect(
      screen.queryByText("Quick Match isn't available. Create or join a room instead."),
    ).toBeNull();

    fireEvent.click(quick);
    expect(
      screen.getByText("Quick Match isn't available. Create or join a room instead."),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    expect((screen.getByRole("button", { name: "Create Room" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("LobbyForm opponent type follows the game mode", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  const submitLobby = (container: HTMLElement) => {
    const form = container.querySelector("form");
    if (!form) throw new Error("lobby form not rendered");
    fireEvent.submit(form);
  };

  it("submits vs Computer with the computer opponent after opponent edits", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit opponent settings" }));
    const dialog = screen.getByRole("dialog", { name: "Players" });
    expect(
      within(dialog).queryByRole("radiogroup", { name: "Opponent type" }),
    ).toBeNull();

    fireEvent.change(within(dialog).getByRole("textbox", { name: "Opponent name" }), {
      target: { value: "Rex" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    submitLobby(container);

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_COMPUTER,
        opponentType: PlayerTypes.COMPUTER,
        opponentName: "Rex",
      }),
    );
  });

  it("submits vs Friend with the human opponent after opponent edits", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit opponent settings" }));
    const dialog = screen.getByRole("dialog", { name: "Players" });
    expect(
      within(dialog).queryByRole("radiogroup", { name: "Opponent type" }),
    ).toBeNull();
    expect(
      within(dialog).queryByRole("radiogroup", { name: "AI difficulty" }),
    ).toBeNull();

    fireEvent.change(within(dialog).getByRole("textbox", { name: "Opponent name" }), {
      target: { value: "Rex" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    submitLobby(container);

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_FRIEND,
        opponentType: PlayerTypes.HUMAN,
        opponentName: "Rex",
      }),
    );
  });
});

describe("LobbyForm phone journey actions", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("presents Play now, Play a friend and Daily puzzle in journey order before custom setup", () => {
    render(<LobbyForm onStart={vi.fn()} />);

    const playNow = screen.getByRole("button", { name: "Play now" });
    const playFriend = screen.getByRole("button", { name: "Play a friend" });
    const daily = screen.getByRole("button", { name: "Daily puzzle" });
    const customSetup = screen.getByRole("button", { name: "Custom setup" });

    expect(playNow.compareDocumentPosition(playFriend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(playFriend.compareDocumentPosition(daily) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(daily.compareDocumentPosition(customSetup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(customSetup.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(customSetup);
    expect(customSetup.getAttribute("aria-expanded")).toBe("true");
  });

  it("starts the saved local computer game in one tap from Play now", () => {
    window.localStorage.setItem(
      "tic-tac-toe:preferences",
      JSON.stringify({
        variant: GameVariants.MOVE,
        aiDifficulty: AI_Difficulty.HARD,
        turnDurationMs: 10000,
      }),
    );
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    const play = screen.getByRole("button", { name: "Play now" });
    expect(play.textContent).toContain("Move · 10s");
    fireEvent.click(play);

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_COMPUTER,
        opponentType: PlayerTypes.COMPUTER,
        variant: GameVariants.MOVE,
        aiDifficulty: AI_Difficulty.HARD,
        turnDurationMs: 10000,
      }),
    );
  });

  it("offers Same device and Create invite behind Play a friend", () => {
    render(<LobbyForm onStart={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "Same device" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play a friend" }));

    expect(screen.getByRole("button", { name: "Same device" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create invite" })).toBeTruthy();
  });

  it("starts the saved local friend game from Same device", () => {
    window.localStorage.setItem(
      "tic-tac-toe:preferences",
      JSON.stringify({ opponentName: "Rex" }),
    );
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Play a friend" }));
    fireEvent.click(screen.getByRole("button", { name: "Same device" }));

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_FRIEND,
        opponentType: PlayerTypes.HUMAN,
        opponentName: "Rex",
      }),
    );
  });

  it("falls back to Player 2 for Same device when no valid opponent name is saved", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Play a friend" }));
    fireEvent.click(screen.getByRole("button", { name: "Same device" }));

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_FRIEND,
        opponentType: PlayerTypes.HUMAN,
        opponentName: "Player 2",
      }),
    );
  });

  it("starts an online create room from Create invite", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Play a friend" }));
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.ONLINE,
        onlineAction: "create",
        opponentType: PlayerTypes.HUMAN,
        onlineRoomId: "",
      }),
    );
  });

  it("never degrades a room invite into the generic journeys", () => {
    render(<LobbyForm roomInvite={roomInvite("friday-game")} onStart={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "Play now" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Play a friend" })).toBeNull();
    expect(
      (screen.getByRole("textbox", { name: /Room code/ }) as HTMLInputElement).value,
    ).toBe("friday-game");
    expect(screen.getByRole("button", { name: "Join Room" })).toBeTruthy();
  });
});

describe("LobbyForm match archive", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  const archiveFields = {
    variant: GameVariants.VANISH,
    mode: GameModes.VS_FRIEND,
    players: { X: "Ada", O: "Bob" },
    winner: PlayerSymbol.X,
    moves: [{ from: null, to: 0 }],
  };

  it("opens the archive sheet from a masthead control above the journeys", () => {
    render(<LobbyForm onStart={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: "Match archive" });
    const playNow = screen.getByRole("button", { name: "Play now" });
    expect(
      trigger.compareDocumentPosition(playNow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    expect(within(dialog).getByText("No finished games yet.")).toBeTruthy();
  });

  it("lists stored rounds newest first inside the sheet", () => {
    saveMatch({ ...archiveFields, playedAt: "2026-12-20T10:00:00.000Z" });
    saveMatch({
      ...archiveFields,
      variant: GameVariants.MOVE,
      mode: GameModes.VS_COMPUTER,
      aiDifficulty: AI_Difficulty.HARD,
      players: { X: "Zed", O: "CPU" },
      winner: PlayerSymbol.O,
      playedAt: "2026-12-28T15:04:00.000Z",
    });
    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Match archive" }));
    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    const rows = within(dialog).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Zed (X) vs CPU (O)");
    expect(rows[0]!.textContent).toContain("CPU wins");
    expect(rows[1]!.textContent).toContain("Ada (X) vs Bob (O)");
    expect(rows[1]!.textContent).toContain("Ada wins");
  });

  it("still opens the sheet when stored history is corrupt", () => {
    window.localStorage.setItem(MATCH_HISTORY_STORAGE_KEY, "{not json");
    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Match archive" }));
    const dialog = screen.getByRole("dialog", { name: "Match archive" });
    expect(within(dialog).getByText("No finished games yet.")).toBeTruthy();
  });
});

describe("LobbyForm online population indicator", () => {
  it("shows Quick Match demand beside a single static dot", async () => {
    vi.resetModules();
    const { LobbyForm: FreshLobbyForm } = await import("./lobbyForm");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, game: "tictactoe", waiting: 2, matches: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    try {
      render(
        <FreshLobbyForm
          onStart={vi.fn()}
          initialOnlineSetup={{ gameMode: GameModes.ONLINE, onlineAction: "quick", onlineRoomId: "" }}
        />,
      );

      const readout = await screen.findByText("2 players are looking for a quick match");
      expect(readout.getAttribute("role")).toBe("status");
      expect(readout.querySelectorAll("span")).toHaveLength(1);
      const indicator = readout.querySelector('[aria-hidden="true"]');
      expect(indicator).not.toBeNull();
      expect(indicator!.childElementCount).toBe(0);
    } finally {
      fetchMock.mockRestore();
    }
  });
});
