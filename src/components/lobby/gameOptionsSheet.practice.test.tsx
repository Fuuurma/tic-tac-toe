"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

const sheet = () => within(screen.getByRole("dialog"));

const cell = (row: number, col: number) =>
  sheet().getByRole("button", { name: new RegExp(`Row ${row} column ${col}`) });

const practiceStatus = () => sheet().getByRole("status");

const openPractice = (variant: "Move" | "Slide") => {
  openOptions();
  fireEvent.click(sheet().getByRole("radio", { name: variant }));
  fireEvent.click(
    sheet().getByRole("button", { name: `Practice ${variant}` }),
  );
};

const pickSlideDiagonal = () => {
  fireEvent.click(cell(1, 1));
  fireEvent.click(cell(2, 2));
};

describe("Game options rule practice", () => {
  it("offers practice for Move and Slide but not Vanish", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openOptions();
    expect(sheet().queryByRole("button", { name: /Practice/ })).toBeNull();
    fireEvent.click(sheet().getByRole("radio", { name: "Move" }));
    expect(
      sheet().getByRole("button", { name: "Practice Move" }),
    ).toBeTruthy();
    fireEvent.click(sheet().getByRole("radio", { name: "Slide" }));
    expect(
      sheet().getByRole("button", { name: "Practice Slide" }),
    ).toBeTruthy();
  });

  it("Move: a picked mark relocates to any open square, even a nonadjacent one", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);
    openPractice("Move");

    expect(cell(1, 1).getAttribute("aria-label")).toContain("pick up");
    expect(practiceStatus().textContent).not.toContain("Done");

    fireEvent.click(cell(1, 1));
    expect(cell(1, 1).getAttribute("aria-label")).toContain("picked up");
    expect(cell(1, 1).getAttribute("aria-pressed")).toBe("true");
    expect(cell(3, 1).getAttribute("aria-label")).toContain("move here");
    fireEvent.click(cell(3, 1));

    expect(practiceStatus().textContent).toContain("Done");
    expect(onStart).not.toHaveBeenCalled();
  });

  it("Slide: a nonadjacent target and an opponent mark cannot complete it, a diagonal slide can", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);
    openPractice("Slide");

    fireEvent.click(cell(1, 1));
    expect(cell(1, 1).getAttribute("aria-label")).toContain("picked up");
    expect(cell(1, 2).getAttribute("aria-label")).toContain("slide here");
    expect(cell(2, 2).getAttribute("aria-label")).toContain("slide here");
    expect(cell(3, 1).getAttribute("aria-label")).not.toContain("slide here");

    fireEvent.click(cell(3, 1));
    expect(practiceStatus().textContent).not.toContain("Done");
    expect(cell(1, 1).getAttribute("aria-label")).toContain("pick up");

    fireEvent.click(cell(1, 1));
    fireEvent.click(cell(1, 3));
    expect(practiceStatus().textContent).not.toContain("Done");
    expect(cell(1, 1).getAttribute("aria-label")).toContain("picked up");

    fireEvent.click(cell(2, 2));
    expect(practiceStatus().textContent).toContain("Done");
    expect(onStart).not.toHaveBeenCalled();
  });

  it("Back mid-exercise returns to the same options and the next try starts fresh", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    openOptions();
    fireEvent.click(sheet().getByRole("radio", { name: "Slide" }));
    fireEvent.click(sheet().getByRole("radio", { name: "20 seconds" }));
    fireEvent.click(sheet().getByRole("button", { name: "Practice Slide" }));
    fireEvent.click(cell(1, 1));
    expect(cell(1, 1).getAttribute("aria-label")).toContain("picked up");

    fireEvent.click(sheet().getByRole("button", { name: "Back to options" }));

    expect(
      sheet().getByRole("radio", { name: "Slide" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      sheet().getByRole("radio", { name: "20 seconds" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(sheet().getByRole("button", { name: "Practice Slide" }));
    expect(cell(1, 1).getAttribute("aria-label")).toContain("pick up");
    expect(cell(1, 1).getAttribute("aria-label")).not.toContain("picked up");
    pickSlideDiagonal();
    expect(practiceStatus().textContent).toContain("Done");
    expect(onStart).not.toHaveBeenCalled();
    submitLobby(container);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: GameVariants.SLIDE,
        turnDurationMs: 20_000,
      }),
    );
  });

  it("Back after completing returns to the same options and leaves onStart untouched", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    openPractice("Move");
    fireEvent.click(cell(1, 1));
    fireEvent.click(cell(3, 1));
    expect(practiceStatus().textContent).toContain("Done");
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(sheet().getByRole("button", { name: "Back to options" }));

    expect(
      sheet().getByRole("radio", { name: "Move" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(onStart).not.toHaveBeenCalled();
    submitLobby(container);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ variant: GameVariants.MOVE }),
    );
  });

  it("moves focus into the exercise and hands it back to the practice action", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openPractice("Move");

    expect(document.activeElement).toBe(
      sheet().getByRole("heading", { name: "Practice Move" }),
    );

    fireEvent.keyDown(cell(1, 1), { key: "1" });
    fireEvent.keyDown(cell(1, 1), { key: "7" });
    expect(practiceStatus().textContent).toContain("Done");

    fireEvent.click(sheet().getByRole("button", { name: "Back to options" }));
    expect(document.activeElement).toBe(
      sheet().getByRole("button", { name: "Practice Move" }),
    );
  });
});
