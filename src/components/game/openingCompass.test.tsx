"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { OpeningCompass } from "./openingCompass";
import { GameVariants } from "@/game/constants";
import { evaluateReplies } from "@/game/openings";
import type { OpeningMasteryStore } from "@/lib/openingMastery";

afterEach(() => {
  cleanup();
});

const grid = () => within(screen.getByTestId("opening-grid"));

const outcomeCounts = () => {
  const cells = grid().getAllByRole("button");
  return {
    win: cells.filter((cell) => cell.getAttribute("data-outcome") === "win")
      .length,
    draw: cells.filter((cell) => cell.getAttribute("data-outcome") === "draw")
      .length,
    loss: cells.filter((cell) => cell.getAttribute("data-outcome") === "loss")
      .length,
  };
};

describe("OpeningCompass variant atlas", () => {
  it("renders Vanish with four winning edges and five drawing squares", () => {
    render(<OpeningCompass />);
    expect(grid().getAllByRole("button")).toHaveLength(9);
    expect(outcomeCounts()).toEqual({ win: 4, draw: 5, loss: 0 });
    expect(grid().getAllByText("Win")).toHaveLength(4);
    expect(grid().getAllByText("Draw")).toHaveLength(5);
    for (const cell of [1, 3, 5, 7]) {
      const button = screen.getByTestId(`opening-cell-${cell}`);
      expect(button.getAttribute("data-outcome")).toBe("win");
      expect(button.textContent).toContain("13 plies");
    }
    for (const cell of [0, 2, 4, 6, 8]) {
      const button = screen.getByTestId(`opening-cell-${cell}`);
      expect(button.getAttribute("data-outcome")).toBe("draw");
      expect(button.textContent).not.toContain("plies");
    }
    const vanish = screen.getByRole("radio", { name: "Vanish" });
    expect(vanish.getAttribute("aria-checked")).toBe("true");
  });

  it("switches to Move and Slide, where every opening draws", () => {
    render(<OpeningCompass />);
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    expect(
      screen.getByRole("radio", { name: "Move" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(outcomeCounts()).toEqual({ win: 0, draw: 9, loss: 0 });
    fireEvent.click(screen.getByRole("radio", { name: "Slide" }));
    expect(
      screen.getByRole("radio", { name: "Slide" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(outcomeCounts()).toEqual({ win: 0, draw: 9, loss: 0 });
  });

  it("moves variant selection with arrow keys", () => {
    render(<OpeningCompass />);
    const vanish = screen.getByRole("radio", { name: "Vanish" });
    vanish.focus();
    fireEvent.keyDown(vanish, { key: "ArrowRight" });
    expect(
      screen.getByRole("radio", { name: "Move" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(outcomeCounts()).toEqual({ win: 0, draw: 9, loss: 0 });
    fireEvent.keyDown(screen.getByRole("radio", { name: "Move" }), {
      key: "ArrowLeft",
    });
    expect(
      screen.getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(outcomeCounts().win).toBe(4);
  });

  it("honours the initial variant", () => {
    render(<OpeningCompass initialVariant={GameVariants.MOVE} />);
    expect(
      screen.getByRole("radio", { name: "Move" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(outcomeCounts()).toEqual({ win: 0, draw: 9, loss: 0 });
  });
});

describe("OpeningCompass reply drill-down", () => {
  it("reveals the eight replies with optimal replies marked", () => {
    render(<OpeningCompass />);
    expect(screen.queryByTestId("reply-panel")).toBeNull();
    fireEvent.click(screen.getByTestId("opening-cell-4"));
    const panel = screen.getByTestId("reply-panel");
    const rows = within(panel).getAllByTestId(/^reply-\d+$/);
    expect(rows).toHaveLength(8);
    const expected = evaluateReplies(GameVariants.VANISH, 4);
    for (const reply of expected) {
      const row = screen.getByTestId(`reply-${reply.cell}`);
      expect(row.getAttribute("data-optimal")).toBe(String(reply.isOptimal));
      expect(row.getAttribute("data-outcome")).toBe(reply.outcome);
    }
    const optimalRows = rows.filter(
      (row) => row.getAttribute("data-optimal") === "true",
    );
    expect(optimalRows.length).toBeGreaterThan(0);
    for (const row of optimalRows) {
      expect(row.textContent).toContain("Optimal");
      expect(row.getAttribute("data-outcome")).toBe("draw");
    }
    const trapRows = rows.filter(
      (row) => row.getAttribute("data-trap") === "true",
    );
    expect(trapRows.length).toBeGreaterThan(0);
    for (const row of trapRows) {
      expect(row.textContent).toContain("Trap");
      expect(row.getAttribute("data-outcome")).toBe("loss");
    }
    expect(screen.getByRole("status").textContent).toContain("Draw");
  });

  it("marks only the slowest loss optimal after a winning Vanish edge", () => {
    render(<OpeningCompass />);
    fireEvent.click(screen.getByTestId("opening-cell-1"));
    const panel = screen.getByTestId("reply-panel");
    const rows = within(panel).getAllByTestId(/^reply-\d+$/);
    expect(rows).toHaveLength(8);
    expect(rows.every((row) => row.getAttribute("data-outcome") === "loss")).toBe(
      true,
    );
    const optimal = rows.filter(
      (row) => row.getAttribute("data-optimal") === "true",
    );
    const slowest = Math.max(
      ...evaluateReplies(GameVariants.VANISH, 1).map((reply) => reply.plies ?? 0),
    );
    expect(optimal.length).toBeGreaterThan(0);
    for (const row of optimal) {
      expect(row.textContent).toContain(`${slowest} plies`);
    }
    expect(screen.getByRole("status").textContent).toContain("Win");
    expect(screen.getByRole("status").textContent).toContain("13 plies");
  });

  it("clears the drill-down when the variant changes", () => {
    render(<OpeningCompass />);
    fireEvent.click(screen.getByTestId("opening-cell-4"));
    expect(screen.getByTestId("reply-panel")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    expect(screen.queryByTestId("reply-panel")).toBeNull();
  });

  it("uses localized symmetry labels in reply row accessible names", () => {
    render(
      <OpeningCompass
        labels={{ edge: "Flank", corner: "Vertex", center: "Middle" }}
      />,
    );
    fireEvent.click(screen.getByTestId("opening-cell-0"));
    const panel = screen.getByTestId("reply-panel");
    expect(
      within(panel).getByTestId("reply-1").getAttribute("aria-label"),
    ).toContain("Flank");
    expect(
      within(panel).getByTestId("reply-2").getAttribute("aria-label"),
    ).toContain("Vertex");
    expect(
      within(panel).getByTestId("reply-4").getAttribute("aria-label"),
    ).toContain("Middle");
  });
});

describe("OpeningCompass mastery and selection callbacks", () => {
  it("shows mastery badges and a summary from the provided store", () => {
    const mastery: OpeningMasteryStore = {
      VANISH: {
        1: { played: 2, wins: 1, lastPlayedAt: 100 },
        4: { played: 3, wins: 0, lastPlayedAt: 200 },
      },
      MOVE: { 0: { played: 1, wins: 1, lastPlayedAt: 300 } },
      SLIDE: {},
    };
    render(<OpeningCompass mastery={mastery} />);
    expect(screen.getByTestId("mastery-badge-1").textContent).toContain(
      "Played 2",
    );
    expect(screen.getByTestId("mastery-badge-1").textContent).toContain("Won 1");
    expect(screen.getByTestId("mastery-badge-4").textContent).toContain(
      "Played 3",
    );
    expect(screen.queryByTestId("mastery-badge-0")).toBeNull();
    expect(screen.queryByTestId("mastery-badge-2")).toBeNull();
    expect(screen.getByTestId("mastery-summary").textContent).toContain(
      "Explored 2 of 9",
    );
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    expect(screen.getByTestId("mastery-badge-0").textContent).toContain(
      "Played 1",
    );
    expect(screen.queryByTestId("mastery-badge-1")).toBeNull();
  });

  it("shows no mastery chrome without a store", () => {
    render(<OpeningCompass />);
    expect(screen.queryByTestId("mastery-summary")).toBeNull();
    expect(screen.queryByTestId("mastery-badge-1")).toBeNull();
  });

  it("fires onSelectOpening with the variant and cell", () => {
    const onSelectOpening = vi.fn();
    render(<OpeningCompass onSelectOpening={onSelectOpening} />);
    fireEvent.click(screen.getByTestId("opening-cell-1"));
    expect(onSelectOpening).toHaveBeenCalledTimes(1);
    expect(onSelectOpening).toHaveBeenCalledWith(GameVariants.VANISH, 1);
    fireEvent.click(screen.getByRole("radio", { name: "Slide" }));
    fireEvent.click(screen.getByTestId("opening-cell-8"));
    expect(onSelectOpening).toHaveBeenCalledWith(GameVariants.SLIDE, 8);
    expect(
      screen.getByTestId("opening-cell-8").getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("renders custom labels", () => {
    render(
      <OpeningCompass
        labels={{ win: "Victory", title: "First moves", optimal: "Best" }}
      />,
    );
    expect(screen.getByText("First moves")).toBeTruthy();
    expect(grid().getAllByText("Victory")).toHaveLength(4);
    fireEvent.click(screen.getByTestId("opening-cell-4"));
    expect(screen.getAllByText("Best").length).toBeGreaterThan(0);
  });
});
