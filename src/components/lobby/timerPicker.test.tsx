// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameModes } from "@/game/constants";
import { LobbyForm } from "./lobbyForm";
import { loadPreferences } from "@/lib/preferences";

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

describe("LobbyForm turn-timer picker", () => {
  it("shows the timer picker for vs Computer with 10 seconds preselected and an Off tile", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByRole("radiogroup", { name: "Turn timer" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "10 seconds" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "No clock" })).toBeTruthy();
  });

  it("hides the timer picker for Online quick match", () => {
    render(
      <LobbyForm
        onStart={vi.fn()}
        initialOnlineSetup={{ gameMode: GameModes.ONLINE, onlineAction: "quick", onlineRoomId: "" }}
      />,
    );
    expect(screen.queryByRole("radiogroup", { name: "Turn timer" })).toBeNull();
  });

  it("hides the timer picker for Online join", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Join" }));
    expect(screen.queryByRole("radiogroup", { name: "Turn timer" })).toBeNull();
  });

  it("shows the timer picker for Online create without the Off tile", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    expect(screen.getByRole("radiogroup", { name: "Turn timer" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "No clock" })).toBeNull();
  });

  it("threads a 5-second pick into the GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    fireEvent.click(screen.getByRole("radio", { name: "5 seconds" }));
    submitLobby(container);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0][0].turnDurationMs).toBe(5_000);
  });

  it("threads the Off pick as null for a local game", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    fireEvent.click(screen.getByRole("radio", { name: "No clock" }));
    submitLobby(container);
    expect(onStart.mock.calls[0][0].turnDurationMs).toBeNull();
  });

  it("persists the pick in preferences", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "20 seconds" }));
    expect(loadPreferences().turnDurationMs).toBe(20_000);
  });

  it("persists Off as an explicit null in preferences", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "No clock" }));
    expect(loadPreferences().turnDurationMs).toBeNull();
  });

  it("restores a persisted pick on the next visit", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "20 seconds" }));
    cleanup();
    render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "20 seconds" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("timer coercion for online rooms", () => {
  it("an Off pick never reaches an online create payload — coerced to 10s", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    fireEvent.click(screen.getByRole("radio", { name: "No clock" }));
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    submitLobby(container);
    expect(onStart.mock.calls[0][0].turnDurationMs).toBe(10_000);
  });

});
