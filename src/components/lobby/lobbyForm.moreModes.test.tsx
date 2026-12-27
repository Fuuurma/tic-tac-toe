"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LobbyForm } from "./lobbyForm";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const SECONDARY_ROWS = [
  "Master Challenge",
  "Past puzzles",
  "Puzzle Rush",
  "Weekly Championship",
  "Tournament",
] as const;

const moreModesTrigger = () =>
  screen.getByRole("button", { name: "More modes" });

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(cleanup);

describe("LobbyForm more modes disclosure", () => {
  it("keeps only the daily puzzle row visible by default", () => {
    render(<LobbyForm onStart={vi.fn()} />);

    expect(screen.queryByRole("button", { name: /gauntlet/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Opening Compass" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Daily puzzle" }),
    ).toBeTruthy();
    expect(moreModesTrigger().getAttribute("aria-expanded")).toBe("false");

    for (const name of SECONDARY_ROWS) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("toggles aria-expanded and reveals the panel its aria-controls names", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    const trigger = moreModesTrigger();
    const panelId = trigger.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId!)).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(panelId!);
    expect(panel).not.toBeNull();
    expect(
      within(panel as HTMLElement).getByRole("button", { name: /gauntlet/i }),
    ).toBeTruthy();
    expect(
      within(panel as HTMLElement).getByRole("button", { name: "Opening Compass" }),
    ).toBeTruthy();
    for (const name of SECONDARY_ROWS) {
      expect(
        within(panel as HTMLElement).getByRole("button", { name }),
      ).toBeTruthy();
    }

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(panelId!)).toBeNull();
    expect(screen.queryByRole("button", { name: /gauntlet/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Opening Compass" })).toBeNull();
    for (const name of SECONDARY_ROWS) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("keeps More modes reachable behind the Custom setup control", () => {
    render(<LobbyForm onStart={vi.fn()} />);

    const customSetup = screen.getByRole("button", { name: "Custom setup" });
    expect(customSetup.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(customSetup);
    expect(customSetup.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(moreModesTrigger());
    expect(screen.getByRole("button", { name: /gauntlet/i })).toBeTruthy();
  });

  it("collapses again after a vs Friend round trip", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(moreModesTrigger());
    expect(moreModesTrigger().getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    fireEvent.click(screen.getByRole("radio", { name: "vs Computer" }));

    expect(moreModesTrigger().getAttribute("aria-expanded")).toBe("false");
    for (const name of SECONDARY_ROWS) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });
});
