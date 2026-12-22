"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PreferencesSheet } from "./preferencesSheet";
import { loadPreferences } from "@/lib/preferences";
import { resetInstallPromptForTests } from "@/lib/installPrompt";
import { Color } from "@/game/constants";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const PREFERENCES_KEY = "tic-tac-toe:preferences";

const renderSheet = () =>
  render(<PreferencesSheet isOpen onClose={vi.fn()} onHowToPlay={vi.fn()} />);

const pressed = (name: string) =>
  screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  resetInstallPromptForTests();
});

describe("PreferencesSheet sound row", () => {
  it("offers On and Off with On selected when nothing is stored", () => {
    renderSheet();
    expect(screen.getByRole("group", { name: "Sound" })).toBeTruthy();
    expect(pressed("On")).toBe(true);
    expect(pressed("Off")).toBe(false);
  });

  it("saves the choice immediately and moves the pressed option", () => {
    renderSheet();

    fireEvent.click(screen.getByRole("button", { name: "Off" }));
    expect(loadPreferences().sound).toBe(false);
    expect(pressed("Off")).toBe(true);
    expect(pressed("On")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "On" }));
    expect(loadPreferences().sound).toBe(true);
    expect(pressed("On")).toBe(true);
  });

  it("keeps the other stored preferences when saving the sound choice", () => {
    window.localStorage.setItem(
      PREFERENCES_KEY,
      JSON.stringify({ theme: "dark", color: Color.RED }),
    );
    renderSheet();

    fireEvent.click(screen.getByRole("button", { name: "Off" }));

    expect(loadPreferences()).toEqual({
      theme: "dark",
      color: Color.RED,
      sound: false,
    });
  });

  it("reopens on the stored choice", () => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ sound: false }));
    renderSheet();
    expect(pressed("Off")).toBe(true);
    expect(pressed("On")).toBe(false);
  });

  it("treats a malformed stored value as enabled", () => {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ sound: "loud" }));
    renderSheet();
    expect(pressed("On")).toBe(true);
  });
});
