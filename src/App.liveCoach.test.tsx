"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { GameVariants } from "@/game/constants";
import { solve } from "@/game/solver";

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

const { default: App } = await import("./App");

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

const hasStatusMatching = (text: string) =>
  screen
    .queryAllByRole("status")
    .some((element) => element.textContent?.includes(text));

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:returning");
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  setVisibility("visible");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setVisibility("visible");
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

describe("live coach strip in local Vanish games", () => {
  it("appears after starting a default vs Computer game and toggles", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));

    const coach = screen.getByRole("button", { name: "Coach" });
    expect(coach.getAttribute("aria-pressed")).toBe("true");
    expect(hasStatusMatching("Perfect play:")).toBe(true);

    fireEvent.click(coach);
    expect(coach.getAttribute("aria-pressed")).toBe("false");
    expect(hasStatusMatching("Perfect play:")).toBe(false);

    fireEvent.click(coach);
    expect(coach.getAttribute("aria-pressed")).toBe("true");
    expect(hasStatusMatching("Perfect play:")).toBe(true);
  });

  it("keeps the Master Challenge strip without a duplicate Coach strip", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(screen.getByRole("button", { name: "Master Challenge" }));

    expect(screen.getByRole("button", { name: "Hint" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Coach" })).toBeNull();
    expect(hasStatusMatching("Perfect play:")).toBe(false);
  });
});
