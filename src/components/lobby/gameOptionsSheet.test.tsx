// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameVariants } from "@/game/constants";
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

const openOptions = () => {
  fireEvent.click(screen.getByRole("button", { name: "Game options" }));
};

describe("LobbyForm game options summary", () => {
  it("reflects the current rules and clock", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    const summary = screen.getByRole("button", { name: "Game options" });
    expect(summary.textContent).toContain("Vanish");
    expect(summary.textContent).toContain("10s");
    expect(summary.textContent).toContain("Rules & clock");
  });

  it("a clock change made in the sheet lands in the summary and the GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "20 seconds" }));
    const summary = screen.getByRole("button", { name: "Game options" });
    expect(summary.textContent).toContain("20s");
    submitLobby(container);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ turnDurationMs: 20_000 }),
    );
  });

  it("a rules change made in the sheet lands in the GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "Slide" }));
    expect(screen.getByRole("button", { name: "Game options" }).textContent).toContain("Slide");
    submitLobby(container);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ variant: GameVariants.SLIDE }),
    );
  });

  it("offers Off for local modes but never for Online create", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "No clock" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    openOptions();
    expect(screen.queryByRole("radio", { name: "No clock" })).toBeNull();
    expect(screen.getByRole("radio", { name: "10 seconds" }).getAttribute("aria-checked")).toBe("true");
    const summary = screen.getByRole("button", { name: "Game options" });
    expect(summary.textContent).toContain("10s");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("radio", { name: "vs Computer" }));
    expect(summary.textContent).toContain("No clock");
  });

  it("turning the clock off lands null in the GameSetup", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    openOptions();
    fireEvent.click(screen.getByRole("radio", { name: "No clock" }));
    expect(screen.getByRole("button", { name: "Game options" }).textContent).toContain("No clock");
    submitLobby(container);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ turnDurationMs: null }),
    );
  });

  it("the sheet is titled Game options", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openOptions();
    expect(screen.getByText("Game options", { selector: "h2, [role='heading']" })).toBeTruthy();
  });
});
