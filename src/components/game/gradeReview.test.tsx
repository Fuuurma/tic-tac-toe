"@vitest-environment jsdom";

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { GameVariants, PlayerSymbol } from "@/game/constants";
import type { GameReview, PlyReview, ReviewGrade } from "@/game/review";
import { setLocale } from "@/i18n/language";
import { GradeReview } from "./gradeReview";

const makePly = (
  ply: number,
  mover: PlyReview["mover"],
  grade: ReviewGrade,
  swing = 0,
): PlyReview => ({
  ply,
  move: { from: null, to: ply },
  mover,
  grade,
  outcomeBefore: "undecided",
  outcomeAfter: "undecided",
  pliesBefore: null,
  pliesAfter: null,
  swing,
});

const PLIES: PlyReview[] = [
  makePly(0, PlayerSymbol.X, "best"),
  makePly(1, PlayerSymbol.O, "good"),
  makePly(2, PlayerSymbol.X, "blunder", 2),
  makePly(3, PlayerSymbol.O, "unknown"),
];

const review = (overrides: Partial<GameReview> = {}): GameReview => ({
  supported: true,
  variant: GameVariants.VANISH,
  plies: PLIES,
  counts: { best: 1, good: 1, mistake: 1, blunder: 1, unknown: 0 },
  biggestSwing: PLIES[2],
  ...overrides,
});

const ledgerToggle = (name = "Solver review") =>
  screen.getByRole("button", { name });

const openLedger = (name = "Solver review") => {
  const toggle = ledgerToggle(name);
  fireEvent.click(toggle);
  return toggle;
};

const ledgerPanel = (name = "Solver review") => {
  const id = ledgerToggle(name).getAttribute("aria-controls");
  return id === null ? null : document.getElementById(id);
};

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe("GradeReview", () => {
  const rowCells = () =>
    screen
      .getAllByRole("listitem")
      .map((row) => Array.from(row.children).map((cell) => cell.textContent));

  it("keeps the move-by-move ledger closed until the disclosure opens", () => {
    render(<GradeReview review={review()} />);

    const toggle = ledgerToggle();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(ledgerPanel()).toBeNull();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("reveals every ply on activation and hides them again", () => {
    render(<GradeReview review={review()} />);

    const toggle = openLedger();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(ledgerPanel()).not.toBeNull();
    expect(rowCells()).toEqual([
      ["#1", "X", "Best"],
      ["#2", "O", "Good"],
      ["#3", "X", "Blunder"],
      ["#4", "O", "Ungraded"],
    ]);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("lists every ply with its number, mover and grade", () => {
    render(<GradeReview review={review()} />);
    openLedger();

    expect(rowCells()).toEqual([
      ["#1", "X", "Best"],
      ["#2", "O", "Good"],
      ["#3", "X", "Blunder"],
      ["#4", "O", "Ungraded"],
    ]);
  });

  it("renders caller content inside the panel only while open", () => {
    render(
      <GradeReview review={review()}>
        <p>Verdict summary</p>
        <button type="button">Retry the missed win</button>
      </GradeReview>,
    );

    expect(screen.queryByText("Verdict summary")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Retry the missed win" }),
    ).toBeNull();

    openLedger();
    const panel = ledgerPanel();
    expect(panel).not.toBeNull();
    expect(
      within(panel!).getByText("Verdict summary"),
    ).toBeTruthy();
    expect(
      within(panel!).getByRole("button", { name: "Retry the missed win" }),
    ).toBeTruthy();
  });

  it("closes on Escape and returns focus to the toggle", () => {
    render(
      <GradeReview review={review()}>
        <button type="button">Inside the panel</button>
      </GradeReview>,
    );
    const toggle = openLedger();
    const inside = screen.getByRole("button", { name: "Inside the panel" });
    inside.focus();

    fireEvent.keyDown(inside, { key: "Escape" });

    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(ledgerPanel()).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("leaves Escape inside a dialog to the dialog", () => {
    render(
      <GradeReview review={review()}>
        <dialog open>
          <button type="button">Sheet action</button>
        </dialog>
      </GradeReview>,
    );
    const toggle = openLedger();
    const sheetAction = screen.getByRole("button", { name: "Sheet action" });
    sheetAction.focus();

    fireEvent.keyDown(sheetAction, { key: "Escape" });

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(ledgerPanel()).not.toBeNull();
  });

  it("shows a notice instead of rows for a variant the solver cannot grade", () => {
    render(
      <GradeReview
        review={review({
          supported: false,
          variant: GameVariants.MOVE,
          plies: [],
          counts: { best: 0, good: 0, mistake: 0, blunder: 0, unknown: 0 },
          biggestSwing: null,
        })}
      />,
    );

    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getByText("Some moves could not be graded")).toBeTruthy();
  });

  it("reads in Spanish", () => {
    setLocale("es");
    render(<GradeReview review={review()} />);
    openLedger("Análisis de la partida");

    expect(rowCells()[0]).toEqual(["#1", "X", "Óptima"]);
    expect(rowCells()[2]).toEqual(["#3", "X", "Error grave"]);
  });
});
