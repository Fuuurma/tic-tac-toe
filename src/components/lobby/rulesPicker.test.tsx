// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameModes, GameVariants, PlayerTypes } from "@/game/constants";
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

beforeEach(() => {
  window.localStorage.clear();
});

const openOptions = () => {
  fireEvent.click(screen.getByRole("button", { name: "Game options" }));
};

const submitLobby = (container: HTMLElement) => {
  const form = container.querySelector("form");
  if (!form) throw new Error("lobby form not rendered");
  fireEvent.submit(form);
};

describe("LobbyForm rules picker", () => {
  it("shows the rules picker for vs Computer with Vanish preselected", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openOptions();
    const group = screen.getByRole("radiogroup", { name: "Rules" });
    expect(group).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Your oldest mark disappears on your 4th move")).toBeTruthy();
    expect(screen.getByText("After 3 marks, move one of yours to any empty cell")).toBeTruthy();
  });

  it("shows the rules picker for vs Friend", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    openOptions();
    expect(screen.getByRole("radiogroup", { name: "Rules" })).toBeTruthy();
  });

  it("hides the game options row for Online quick match", () => {
    render(
      <LobbyForm
        onStart={vi.fn()}
        initialOnlineSetup={{ gameMode: GameModes.ONLINE, onlineAction: "quick", onlineRoomId: "" }}
      />,
    );
    expect(screen.queryByRole("button", { name: "Game options" })).toBeNull();
  });

  it("hides the game options row for Online join — the host's rules govern", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Join" }));
    expect(screen.queryByRole("button", { name: "Game options" })).toBeNull();
  });

  it("shows the rules picker for Online create", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    openOptions();
    expect(screen.getByRole("radiogroup", { name: "Rules" })).toBeTruthy();
  });

  it("forces VANISH into the GameSetup for join even after a Move pick", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("radio", { name: "Join" }));
    fireEvent.change(screen.getByLabelText(/room code/i), { target: { value: "abc-defg" } });
    submitLobby(container);

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.ONLINE,
        onlineAction: "join",
        variant: GameVariants.VANISH,
      }),
    );
  });

  it("threads the picked variant into an Online create GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    submitLobby(container);

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.ONLINE,
        variant: GameVariants.MOVE,
      }),
    );
  });

  it("threads the picked variant into the submitted GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);

    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    submitLobby(container);

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_COMPUTER,
        opponentType: PlayerTypes.COMPUTER,
        variant: GameVariants.MOVE,
      }),
    );
  });

  it("defaults to VANISH in the submitted GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    submitLobby(container);

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ variant: GameVariants.VANISH }),
    );
  });

  it("persists the choice and preselects it on the next visit", () => {
    const onStart = vi.fn();
    const first = render(<LobbyForm onStart={onStart} />);
    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    first.unmount();

    render(<LobbyForm onStart={vi.fn()} />);
    openOptions();
    expect(screen.getByRole("radio", { name: "Move" }).getAttribute("aria-checked")).toBe("true");
  });
});
