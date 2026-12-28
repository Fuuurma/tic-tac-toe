// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PreferencesSheet } from "./preferencesSheet";
import { resetInstallPromptForTests } from "@/lib/installPrompt";
import {
  USAGE_QUEUE_STORAGE_KEY,
  isUsageOptedIn,
  resetUsageCounterForTests,
} from "@/lib/usageCounter";

// jsdom does not implement the native <dialog> modal methods that Sheet calls.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

// The app preferences are their own surface, separate from the You/Opponent
// form. These cases pin that separation and the three groups it owns.
describe("PreferencesSheet", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    resetInstallPromptForTests();
    resetUsageCounterForTests();
  });

  const renderSheet = (inMatch = false) =>
    render(<PreferencesSheet isOpen inMatch={inMatch} onClose={vi.fn()} onHowToPlay={vi.fn()} />);

  const openData = () =>
    fireEvent.click(screen.getByRole("button", { name: "Data and privacy" }));

  it("is the dialog named Settings", () => {
    renderSheet();
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  });

  it("owns Appearance, Language and Learn", () => {
    renderSheet();
    expect(screen.getByRole("group", { name: "Appearance" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Language" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "How to play" })).toBeTruthy();
  });

  it("carries no player identity controls", () => {
    renderSheet();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: "Your name" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "AI" })).toBeNull();
  });

  it("keeps destructive and transfer actions one level deeper", () => {
    renderSheet();
    expect(screen.queryByRole("button", { name: "Reset record" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Transfer progress" })).toBeNull();
    openData();
    expect(screen.getByRole("button", { name: "Transfer progress" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset record" })).toBeTruthy();
  });

  it("keeps privacy accessible without restore or reset during a game", () => {
    renderSheet(true);
    openData();
    expect(screen.getByRole("link", { name: "Privacy" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Transfer progress" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset record" })).toBeNull();
  });

  it("shows the install row only while the browser offers a prompt", async () => {
    renderSheet();
    expect(screen.queryByRole("button", { name: "Install app" })).toBeNull();

    const offer = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(offer, {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    await act(async () => {
      window.dispatchEvent(offer);
    });

    expect(screen.getByRole("button", { name: "Install app" })).toBeTruthy();
  });

  it("hands the deferred prompt to the browser on tap", async () => {
    const offer = new Event("beforeinstallprompt", { cancelable: true });
    const prompt = vi.fn().mockResolvedValue(undefined);
    Object.assign(offer, { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) });
    await act(async () => {
      window.dispatchEvent(offer);
    });

    renderSheet();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Install app" }));
    });

    expect(prompt).toHaveBeenCalledTimes(1);
    // The offer is consumed: the row goes away rather than dead-ending.
    expect(screen.queryByRole("button", { name: "Install app" })).toBeNull();
  });

  it("links Privacy to the privacy policy in a new tab", () => {
    renderSheet();
    openData();
    const link = screen.getByRole("link", { name: "Privacy" });
    expect(link.getAttribute("href")).toBe("/privacy/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noreferrer");
    link.focus();
    expect(document.activeElement).toBe(link);
  });

  it("offers an off-by-default anonymous usage counts switch", () => {
    renderSheet();
    openData();
    const toggle = screen.getByRole("switch", { name: "Anonymous usage counts" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(
      screen.getByText(
        /Only anonymous counts of how the game is used are kept on this device and sent as totals/,
      ),
    ).toBeTruthy();
  });

  it("records opt-in and opt-out from the usage switch", () => {
    renderSheet();
    openData();
    const toggle = screen.getByRole("switch", { name: "Anonymous usage counts" });

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(isUsageOptedIn()).toBe(true);
    expect(
      JSON.parse(window.localStorage.getItem(USAGE_QUEUE_STORAGE_KEY) ?? "[]"),
    ).toEqual(["usage_opted_in"]);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(isUsageOptedIn()).toBe(false);
    expect(
      JSON.parse(window.localStorage.getItem(USAGE_QUEUE_STORAGE_KEY) ?? "[]"),
    ).toEqual(["usage_opted_in", "usage_opted_out"]);
  });

  it("collapses privacy controls with their disclosure", () => {
    renderSheet();
    openData();
    const link = screen.getByRole("link", { name: "Privacy" });
    expect(link.isConnected).toBe(true);
    openData();
    expect(screen.queryByRole("link", { name: "Privacy" })).toBeNull();
  });
});
