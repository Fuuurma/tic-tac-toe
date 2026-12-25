"@vitest-environment jsdom";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { AnalysisPositionSetup } from "@/game/analysisPosition";
import {
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "@/game/constants";
import { buildTables, installSolution, solve } from "@/game/solver";
import { installWorkerMessage } from "@/lib/solverClient";
import { AnalysisLabSurface } from "./analysisBoard";

const X = PlayerSymbol.X;
const O = PlayerSymbol.O;

const setup = (
  variant: GameVariant,
  xQueue: readonly number[],
  oQueue: readonly number[],
  sideToMove: PlayerSymbol,
): AnalysisPositionSetup => ({ variant, xQueue, oQueue, sideToMove });

const setupBoard = () =>
  screen.getByRole("group", { name: "Analysis setup board" });

const playBoard = () =>
  screen.getByRole("group", { name: "Tic Tac Toe game board" });

const cellName = (index: number) =>
  new RegExp(`^Row ${Math.floor(index / 3) + 1} column ${(index % 3) + 1},`);

const setupCell = (index: number) =>
  within(setupBoard()).getByRole("button", { name: cellName(index) });

const playCell = (index: number) =>
  within(playBoard()).getByRole("button", { name: cellName(index) });

const clickSetupCells = (...indices: number[]) => {
  for (const index of indices) fireEvent.click(setupCell(index));
};

const occupiedPlayCells = () =>
  within(playBoard())
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label")?.includes("occupied"));

beforeAll(() => {
  solve(GameVariants.VANISH);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (navigator as { clipboard?: unknown }).clipboard;
});

describe("AnalysisLabSurface setup mode", () => {
  it("renders an initial setup oldest-first with queue order and next-to-vanish semantics", () => {
    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.VANISH, [0, 2, 6], [1, 3, 5], X)}
      />,
    );

    expect(setupCell(0).getAttribute("aria-label")).toBe(
      "Row 1 column 1, occupied by X, queue order 1, next to vanish",
    );
    expect(setupCell(2).getAttribute("aria-label")).toBe(
      "Row 1 column 3, occupied by X, queue order 2",
    );
    expect(setupCell(1).getAttribute("aria-label")).toBe(
      "Row 1 column 2, occupied by O, queue order 1, next to vanish",
    );
    expect(within(setupCell(0)).getByText("1")).toBeTruthy();
    expect(within(setupCell(2)).getByText("2")).toBeTruthy();
    expect(screen.getByText(/for X/)).toBeTruthy();
  });

  it("places marks in tap order for the chosen side, removes the newest mark, and clears", () => {
    render(<AnalysisLabSurface />);

    fireEvent.click(screen.getByRole("radio", { name: "Place O" }));
    clickSetupCells(4, 0);
    expect(setupCell(4).getAttribute("aria-label")).toContain(
      "occupied by O, queue order 1",
    );
    expect(setupCell(0).getAttribute("aria-label")).toContain(
      "occupied by O, queue order 2",
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove last" }));
    expect(setupCell(0).getAttribute("aria-label")).toBe("Row 1 column 1, empty");
    expect(setupCell(4).getAttribute("aria-label")).toContain("queue order 1");

    clickSetupCells(0);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(setupCell(4).getAttribute("aria-label")).toBe("Row 2 column 2, empty");
    expect(setupCell(0).getAttribute("aria-label")).toBe("Row 1 column 1, empty");
    expect(screen.getByText("Win for X in 13 plies.")).toBeTruthy();
  });

  it("updates the verdict live as the setup changes", () => {
    render(<AnalysisLabSurface />);
    expect(screen.getByText("Win for X in 13 plies.")).toBeTruthy();

    clickSetupCells(4);
    expect(
      screen.getByText("Undecided for O; no finite distance in plies."),
    ).toBeTruthy();
  });

  it("names validation failures in plain copy instead of breaking the board", () => {
    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.VANISH, [0], [0], X)}
      />,
    );
    expect(screen.getByText(/Overlap:/)).toBeTruthy();
    expect(setupCell(0)).toBeTruthy();
    cleanup();

    render(<AnalysisLabSurface />);
    clickSetupCells(0, 2);
    expect(screen.getByText(/Parity:/)).toBeTruthy();
    cleanup();

    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.VANISH, [], [], O)}
      />,
    );
    expect(screen.getByText(/Side to move:/)).toBeTruthy();
    cleanup();

    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.VANISH, [0, 1, 2], [3, 4], O)}
      />,
    );
    expect(screen.getByText(/Already won:/)).toBeTruthy();
    expect(setupCell(0)).toBeTruthy();
  });

  it("keeps every setup cell a keyboard-reachable native button", () => {
    render(<AnalysisLabSurface />);
    const cells = within(setupBoard()).getAllByRole("button");
    expect(cells).toHaveLength(9);
    for (const button of cells) {
      expect(button.tagName).toBe("BUTTON");
      expect(button.tabIndex).toBe(0);
    }
  });

  it("uses the editor because the shared BoardCell cannot expose queue-order names", () => {
    render(<AnalysisLabSurface initialSetup={setup(GameVariants.VANISH, [0], [], O)} />);
    expect(setupCell(0).getAttribute("aria-label")).toContain("queue order 1");
  });
});

describe("AnalysisLabSurface solver verdict", () => {
  it("shows solver loading without blocking render, then evaluates when the install seam publishes tables", async () => {
    render(<AnalysisLabSurface />);
    fireEvent.click(screen.getByRole("radio", { name: "Move" }));

    expect(setupCell(0)).toBeTruthy();
    expect(screen.getByText(/Solver tables are loading/)).toBeTruthy();

    const tables = buildTables(GameVariants.MOVE).tables;
    act(() => {
      installWorkerMessage(GameVariants.MOVE, tables);
    });

    expect(await screen.findByText(/for X/)).toBeTruthy();
    expect(screen.queryByText(/Solver tables are loading/)).toBeNull();
  });

  it("says honestly when a valid position is not in the solver tables", () => {
    installSolution(GameVariants.SLIDE, {
      keys: new Int32Array(),
      outcome: new Uint8Array(),
      plies: new Int32Array(),
    });
    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.SLIDE, [], [], X)}
      />,
    );

    expect(
      screen.getByText("This position is not in the solver tables."),
    ).toBeTruthy();
  });
});

describe("AnalysisLabSurface play mode", () => {
  it("plays a human move, answers with Master, and states lab no-clock rules", () => {
    render(<AnalysisLabSurface />);
    fireEvent.click(screen.getByRole("button", { name: "Play from here" }));

    expect(screen.getByText(/No turn clock/)).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Move" })).toBeNull();
    expect(document.activeElement).toBe(playCell(0));
    fireEvent.click(playCell(4));

    expect(occupiedPlayCells()).toHaveLength(2);
    expect(
      within(playBoard())
        .getAllByRole("button")
        .some((button) => button.getAttribute("aria-label")?.includes("occupied by O")),
    ).toBe(true);
    expect(screen.getByText(/Your move as X/)).toBeTruthy();
  });

  it("supports selecting and relocating a mark in a capped Move position", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    installSolution(GameVariants.MOVE, buildTables(GameVariants.MOVE).tables);
    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.MOVE, [0, 1, 3], [2, 4, 7], X)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play from here" }));

    fireEvent.click(playCell(0));
    expect(playCell(0).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(playCell(6));

    expect(occupiedPlayCells().length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText(/Your move as X/)).toBeTruthy();
    expect(playCell(0).getAttribute("aria-label")).toContain("occupied by O");
  });

  it("shows the terminal result and resets to the locked setup", () => {
    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.VANISH, [0, 1], [3, 4], X)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play from here" }));
    fireEvent.click(playCell(2));

    expect(screen.getByText("You win.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset to setup" }));

    expect(screen.queryByText("You win.")).toBeNull();
    expect(playCell(0).getAttribute("aria-label")).toContain("occupied by X");
    expect(playCell(2).getAttribute("aria-label")).toContain("empty");
    expect(screen.getByText(/Your move as X/)).toBeTruthy();
  });

  it("can return to setup editing after locking a position", () => {
    render(<AnalysisLabSurface />);
    fireEvent.click(screen.getByRole("button", { name: "Play from here" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit setup" }));

    expect(setupBoard()).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Vanish" })).toBeTruthy();
  });
});

describe("AnalysisLabSurface copy link", () => {
  it("copies a ?position= URL for the current valid setup", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.VANISH, [0], [1], X)}
        shareOrigin="https://lab.example"
        sharePathname="/analysis"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy position link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(
      "https://lab.example/analysis?position=v1.V.0.1.X",
    );
    expect(await screen.findByText("Position link copied.")).toBeTruthy();
  });

  it("exposes the link when the clipboard is unavailable or refuses", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(
      <AnalysisLabSurface
        initialSetup={setup(GameVariants.VANISH, [0], [1], X)}
        shareOrigin="https://lab.example"
        sharePathname="/analysis"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy position link" }));
    const field = await screen.findByLabelText("Position link");
    expect((field as HTMLInputElement).value).toBe(
      "https://lab.example/analysis?position=v1.V.0.1.X",
    );
    expect(screen.getByText(/Couldn't copy the link/)).toBeTruthy();
  });
});
