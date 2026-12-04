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

const submitLobby = (container: HTMLElement) => {
  const form = container.querySelector("form");
  if (!form) throw new Error("lobby form not rendered");
  fireEvent.submit(form);
};

describe("LobbyForm rules picker", () => {
  it("shows the rules picker for vs Computer with Vanish preselected", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    const group = screen.getByRole("radiogroup", { name: "Rules" });
    expect(group).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Your oldest mark disappears on your 4th move")).toBeTruthy();
    expect(screen.getByText("After 3 marks, move one of yours to any empty cell")).toBeTruthy();
  });

  it("shows the rules picker for vs Friend", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    expect(screen.getByRole("radiogroup", { name: "Rules" })).toBeTruthy();
  });

  it("hides the rules picker for Online", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    expect(screen.queryByRole("radiogroup", { name: "Rules" })).toBeNull();
  });

  it("threads the picked variant into the submitted GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);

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
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    first.unmount();

    render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "Move" }).getAttribute("aria-checked")).toBe("true");
  });
});
