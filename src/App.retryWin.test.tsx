"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { GameVariants } from "@/game/constants";
import { solve } from "@/game/solver";
import { setLocale } from "@/i18n/language";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";

vi.mock("@/components/backgroundPattern", () => ({ BackgroundPattern: () => null }));
vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({ count: null, refresh: vi.fn(), serverDown: false, online: true }),
}));
vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
}
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const { default: App } = await import("./App");

const THROWN_WIN = [1, 4, 3, 0, 5, 8];

const clickCell = (cell: number) =>
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(`Row ${Math.floor(cell / 3) + 1} column ${(cell % 3) + 1}`),
    }),
  );

const review = (name = "Solver review") => screen.queryByRole("region", { name });

const openReview = (name = "Solver review") => {
  const toggle = within(review(name)!).getByRole("button", { name });
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
  return toggle;
};

const startPassAndPlay = async () => {
  render(<App />);
  fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
  fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  THROWN_WIN.forEach(clickCell);
  await screen.findByRole("region", { name: "Solver review" });
  openReview();
};

const retryButton = () =>
  within(review()!).getByRole("button", { name: /Try that move again/ });

const dialog = () => screen.getByRole("dialog");

const dialogCell = (cell: number) =>
  within(dialog()).getByRole("button", {
    name: new RegExp(`Row ${Math.floor(cell / 3) + 1} column ${(cell % 3) + 1}`),
  });

const storageSnapshot = () => {
  const dump = (storage: Storage) => {
    const entries: Record<string, string | null> = {};
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null) entries[key] = storage.getItem(key);
    }
    return entries;
  };
  return JSON.stringify({
    local: dump(window.localStorage),
    session: dump(window.sessionStorage),
  });
};

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:retry-win-test");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setLocale("en");
});

describe("retrying a missed win from the finished local game", () => {
  it("offers the retry, grades attempts on the identical position and restores the result", async () => {
    await startPassAndPlay();
    expect(review()?.textContent).toMatch(/Decisive move: #3/);
    expect(screen.getByText(/wins!/)).toBeTruthy();
    const recorded = storageSnapshot();

    fireEvent.click(retryButton());
    expect(dialog().textContent).toContain("move 3");
    const occupiedNames = () =>
      within(dialog())
        .getAllByRole("button", { name: /occupied by/ })
        .map((cell) => cell.getAttribute("aria-label"));
    expect(occupiedNames()).toHaveLength(2);
    expect(occupiedNames().join(" ")).toMatch(/Row 1 column 2/);
    expect(occupiedNames().join(" ")).toMatch(/Row 2 column 2/);
    expect(dialogCell(0).getAttribute("aria-label")).toMatch(/empty$/);

    fireEvent.click(dialogCell(3));
    expect(within(dialog()).getByText(/hands your opponent a forced win/)).toBeTruthy();
    expect(occupiedNames()).toHaveLength(2);
    expect(dialogCell(3).getAttribute("aria-label")).toMatch(/empty$/);

    fireEvent.click(within(dialog()).getByRole("button", { name: "Hint" }));
    expect(dialogCell(0).getAttribute("aria-label")).toMatch(/suggested move/);

    dialogCell(0).focus();
    fireEvent.keyDown(document.activeElement!, { key: "1" });
    expect(within(dialog()).getByText(/keeps the forced win|wins the game/)).toBeTruthy();

    fireEvent.click(dialogCell(3));
    expect(within(dialog()).getByText(/keeps the forced win|wins the game/)).toBeTruthy();

    fireEvent.click(within(dialog()).getByRole("button", { name: "Back to result" }));
    expect(document.activeElement).toBe(retryButton());
    expect(storageSnapshot()).toBe(recorded);
    expect(screen.getByText(/wins!/)).toBeTruthy();

    fireEvent.click(retryButton());
    expect(within(dialog()).queryByText(/keeps the forced win|wins the game/)).toBeNull();
    expect(dialogCell(0).getAttribute("aria-label")).toMatch(/empty$/);
    expect(dialogCell(3).getAttribute("aria-label")).toMatch(/empty$/);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.activeElement).toBe(retryButton());
    expect(storageSnapshot()).toBe(recorded);

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(review()).toBeNull();
  });

  it("announces the retry feedback in Spanish", async () => {
    await startPassAndPlay();
    act(() => setLocale("es"));
    const region = screen.getByRole("region", { name: "Análisis de la partida" });
    openReview("Análisis de la partida");
    fireEvent.click(
      within(region).getByRole("button", { name: /Intenta esa jugada otra vez/ }),
    );
    fireEvent.click(
      within(dialog()).getByRole("button", { name: /Fila 2, columna 1/ }),
    );
    expect(within(dialog()).getByText(/victoria forzada a tu rival/)).toBeTruthy();
  });

  it("shows no retry action when every move held the win", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /Friend/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    [1, 3, 0, 4, 2].forEach(clickCell);
    await screen.findByRole("region", { name: "Solver review" });
    openReview();
    expect(review()?.textContent).toMatch(/Every move held the solver line/);
    expect(
      within(review()!).queryByRole("button", { name: /Try that move again/ }),
    ).toBeNull();
  });
});
