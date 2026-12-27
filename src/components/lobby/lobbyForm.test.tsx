// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AI_Difficulty, GameModes, GameVariants, PlayerTypes } from "@/game/constants";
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

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));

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

describe("LobbyForm opening compass destination", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  const compassCta = () =>
    screen.getByRole("button", { name: "Opening Compass" });

  const submitLobby = (container: HTMLElement) => {
    const form = container.querySelector("form");
    if (!form) throw new Error("lobby form not rendered");
    fireEvent.submit(form);
  };

  it("is hidden behind More modes and absent from the other modes", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Opening Compass" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    expect(compassCta()).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    expect(screen.queryByRole("button", { name: "Opening Compass" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    expect(screen.queryByRole("button", { name: "Opening Compass" })).toBeNull();
  });

  it("opens the compass without changing the start payload", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(compassCta());
    const sheet = screen.getByRole("dialog", { name: "Opening Compass" });
    fireEvent.click(within(sheet).getByRole("radio", { name: "Move" }));
    fireEvent.click(within(sheet).getByTestId("opening-cell-0"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));

    submitLobby(container);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_COMPUTER,
        variant: GameVariants.VANISH,
      }),
    );
  });
});
