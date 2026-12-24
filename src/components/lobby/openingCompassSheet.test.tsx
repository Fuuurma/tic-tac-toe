"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { GameVariants, type GameVariant } from "@/game/constants";
import { setLocale } from "@/i18n/language";
import {
  loadOpeningMastery,
  OPENING_MASTERY_STORAGE_KEY,
} from "@/lib/openingMastery";
import { OpeningCompassSheet } from "./openingCompassSheet";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

afterEach(() => {
  cleanup();
  setLocale("en");
});

beforeEach(() => {
  window.localStorage.clear();
});

const openSheet = (props: { initialVariant?: GameVariant } = {}) =>
  render(<OpeningCompassSheet open onClose={vi.fn()} {...props} />);

describe("OpeningCompassSheet", () => {
  it("mounts the solver-backed compass with a verdict legend", () => {
    openSheet();
    const dialog = screen.getByRole("dialog", { name: "Opening Compass" });
    expect(
      within(dialog).getAllByTestId(/^opening-cell-\d$/),
    ).toHaveLength(9);
    expect(
      within(dialog).getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(within(dialog).getByText(/forces a win/)).toBeTruthy();
    expect(within(dialog).getByText(/nobody wins/)).toBeTruthy();
    expect(within(dialog).getByText(/loses even with best play/)).toBeTruthy();
    expect(within(dialog).getByText(/Optimal keeps the best result/)).toBeTruthy();
  });

  it("records an explored opening through the mastery API and badges it", () => {
    openSheet();
    fireEvent.click(screen.getByTestId("opening-cell-1"));
    expect(loadOpeningMastery().VANISH[1]).toEqual({
      played: 1,
      wins: 0,
      lastPlayedAt: expect.any(Number),
    });
    const stored = JSON.parse(
      window.localStorage.getItem(OPENING_MASTERY_STORAGE_KEY) ?? "null",
    ) as { VANISH?: Record<string, { played: number; wins: number }> };
    expect(stored.VANISH?.["1"]).toEqual({
      played: 1,
      wins: 0,
      lastPlayedAt: expect.any(Number),
    });
    expect(screen.getByTestId("mastery-badge-1").textContent).toContain("Played 1");
    expect(screen.getByTestId("mastery-summary").textContent).toContain(
      "Explored 1 of 9",
    );
  });

  it("keeps explored openings across a remount", () => {
    const first = openSheet();
    fireEvent.click(screen.getByTestId("opening-cell-4"));
    first.unmount();
    openSheet();
    expect(screen.getByTestId("mastery-badge-4")).toBeTruthy();
    expect(screen.getByTestId("mastery-summary").textContent).toContain(
      "Explored 1 of 9",
    );
  });

  it("honours the lobby's selected ruleset", () => {
    openSheet({ initialVariant: GameVariants.MOVE });
    expect(
      screen.getByRole("radio", { name: "Move" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("closes through the sheet control", () => {
    const onClose = vi.fn();
    render(<OpeningCompassSheet open onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders the compass copy in Spanish", () => {
    setLocale("es");
    openSheet();
    expect(
      screen.getByRole("dialog", { name: "Brújula de aperturas" }),
    ).toBeTruthy();
    expect(screen.getByText("Veredictos de primera jugada")).toBeTruthy();
    expect(
      screen.getByRole("radio", { name: "Mover" }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(
      screen.getByRole("radio", { name: "Desaparecer" }).getAttribute(
        "aria-checked",
      ),
    ).toBe("true");
  });
});
