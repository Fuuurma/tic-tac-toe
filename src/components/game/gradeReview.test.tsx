"@vitest-environment jsdom";

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toBeNull();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.queryByText(/Decisive move/)).toBeNull();
    expect(screen.queryByText("Best")).toBeNull();
  });

  it("reveals every ply, grade count and decisive detail on activation", () => {
    render(<GradeReview review={review()} />);

    const toggle = openLedger();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(
      document.getElementById(toggle.getAttribute("aria-controls")!),
    ).not.toBeNull();
    expect(rowCells()).toEqual([
      ["#1", "X", "Best"],
      ["#2", "O", "Good"],
      ["#3", "X", "Blunder"],
      ["#4", "O", "Ungraded"],
    ]);
    expect(screen.getByText("Decisive move: #3 by X (Blunder)")).toBeTruthy();
    expect(screen.getAllByRole("definition").map((count) => count.textContent)).toEqual([
      "1",
      "1",
      "1",
      "1",
      "0",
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

  it("renders the counts the review carries instead of recounting the plies", () => {
    render(<GradeReview review={review()} />);
    openLedger();

    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual([
      "Best",
      "Good",
      "Mistake",
      "Blunder",
      "Ungraded",
    ]);
    expect(screen.getAllByRole("definition").map((count) => count.textContent)).toEqual([
      "1",
      "1",
      "1",
      "1",
      "0",
    ]);
  });

  it("calls out the biggest swing by ply", () => {
    render(<GradeReview review={review()} />);
    openLedger();

    expect(screen.getByText("Decisive move: #3 by X (Blunder)")).toBeTruthy();
  });

  it("has no swing callout when nothing swung", () => {
    render(<GradeReview review={review({ biggestSwing: null })} />);
    openLedger();

    expect(screen.queryByText(/Decisive move/)).toBeNull();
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

    expect(screen.getByText("Jugada decisiva: n.º 3 de X (Error grave)")).toBeTruthy();
    expect(rowCells()[0]).toEqual(["#1", "X", "Óptima"]);
  });
});
