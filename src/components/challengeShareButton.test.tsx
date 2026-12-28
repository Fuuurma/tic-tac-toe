"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Color, GameModes, GameVariants } from "@/game/constants";
import { createInitialGameState, makeMove, type GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { solve } from "@/game/solver";
import { setLocale } from "@/i18n/language";
import { ChallengeShareButton } from "./challengeShareButton";
import { SolverReviewStrip } from "./solverReview";

const newGame = (): GameState => ({
  ...createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant: GameVariants.VANISH,
    playerXName: "Ada",
    playerOName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  }),
  gameMode: GameModes.VS_FRIEND,
});

const play = (state: GameState, cells: readonly number[]): GameState =>
  cells.reduce<GameState>((current, cell) => {
    const next = makeMove(current, cell);
    if (!next) throw new Error(`illegal fixture move ${cell}`);
    return next;
  }, state);

const WINNING = [1, 0, 3, 2];
const winningState = () => play(newGame(), WINNING);
const expectedLink = (state: GameState) =>
  `${window.location.origin}?puzzle=${encodePuzzle(state)}`;

const stubClipboard = (writeText: ReturnType<typeof vi.fn>) => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
};

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (navigator as { clipboard?: unknown }).clipboard;
  setLocale("en");
});

describe("ChallengeShareButton", () => {
  it("renders nothing without a state or for a non-forced-win position", () => {
    const view = render(<ChallengeShareButton state={null} />);
    expect(view.container.childElementCount).toBe(0);
    view.rerender(<ChallengeShareButton state={play(newGame(), [1])} />);
    expect(view.container.childElementCount).toBe(0);
    view.rerender(<ChallengeShareButton gameState={winningState()} />);
    expect(
      screen.getByRole("button", { name: "Share this puzzle" }),
    ).toBeTruthy();
  });

  it("copies the full challenge URL from the current origin", async () => {
    const state = winningState();
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    render(<ChallengeShareButton state={state} />);
    fireEvent.click(screen.getByRole("button", { name: "Share this puzzle" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(expectedLink(state));
    expect(await screen.findByText("Challenge link copied.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "Challenge link copied.",
    );
  });

  it("falls back to a textarea copy when the clipboard API refuses", async () => {
    const state = winningState();
    stubClipboard(vi.fn(async () => { throw new Error("denied"); }));
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });
    render(<ChallengeShareButton state={state} />);
    fireEvent.click(screen.getByRole("button", { name: "Share this puzzle" }));
    expect(await screen.findByText("Challenge link copied.")).toBeTruthy();
    expect(execCommand).toHaveBeenCalledWith("copy");
    delete (document as { execCommand?: unknown }).execCommand;
  });

  it("does not throw when clipboard is undefined and execCommand copies", async () => {
    const state = winningState();
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true,
    });
    render(<ChallengeShareButton state={state} />);
    fireEvent.click(screen.getByRole("button", { name: "Share this puzzle" }));
    expect(await screen.findByText("Challenge link copied.")).toBeTruthy();
    delete (document as { execCommand?: unknown }).execCommand;
  });

  it("shows the link in a selectable read-only field when every copy path fails", async () => {
    const state = winningState();
    Object.defineProperty(document, "execCommand", {
      value: vi.fn(() => false),
      configurable: true,
    });
    render(<ChallengeShareButton state={state} />);
    fireEvent.click(screen.getByRole("button", { name: "Share this puzzle" }));
    expect(
      await screen.findByText("Couldn't copy the link. Select it below."),
    ).toBeTruthy();
    const field = screen.getByLabelText("Challenge link") as HTMLInputElement;
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe(expectedLink(state));
    delete (document as { execCommand?: unknown }).execCommand;
  });

  it("ignores rapid double-clicks while a copy is in flight", async () => {
    const state = winningState();
    let release: (() => void) | undefined;
    const writeText = vi.fn(
      () => new Promise<void>((resolve) => { release = resolve; }),
    );
    stubClipboard(writeText);
    render(<ChallengeShareButton state={state} />);
    const button = screen.getByRole("button", { name: "Share this puzzle" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(writeText).toHaveBeenCalledTimes(1);
    await act(async () => { release?.(); });
    expect(await screen.findByText("Challenge link copied.")).toBeTruthy();
    expect(screen.getAllByText("Challenge link copied.")).toHaveLength(1);
    act(() => { fireEvent.click(button); });
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
  });

  it("appends the beat target and uses the provided label", async () => {
    const state = winningState();
    const code = encodePuzzle(state)!;
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    render(
      <ChallengeShareButton
        state={state}
        beat={4}
        label="Challenge a friend"
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Challenge a friend" }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}?puzzle=${code}&beat=4`,
    );
  });

  it("localizes the action and feedback in Spanish", async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    setLocale("es");
    render(<ChallengeShareButton state={winningState()} />);
    fireEvent.click(screen.getByRole("button", { name: "Comparte este puzle" }));
    expect(await screen.findByText("Enlace del puzle copiado.")).toBeTruthy();
  });
});

describe("SolverReviewStrip share surface", () => {
  const renderStrip = (cells: number[]) => {
    const view = render(<SolverReviewStrip gameState={newGame()} />);
    let state = newGame();
    for (const cell of cells) {
      state = play(state, [cell]);
      view.rerender(<SolverReviewStrip gameState={state} />);
    }
    return view;
  };

  const openReview = () => {
    const region = screen.getByRole("region", { name: "Solver review" });
    const toggle = within(region).getByRole("button", { name: "Solver review" });
    if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
    return toggle;
  };

  it("offers the share action at the decisive turning point", () => {
    renderStrip([1, 4, 3, 2, 0, 6]);
    expect(
      screen.queryByRole("button", { name: "Share this puzzle" }),
    ).toBeNull();
    openReview();
    expect(
      screen.getByRole("button", { name: "Share this puzzle" }),
    ).toBeTruthy();
  });

  it("offers no share action when the game held the solver line", () => {
    const view = renderStrip([1, 3, 0, 4, 2]);
    openReview();
    expect(
      screen.queryByRole("button", { name: "Share this puzzle" }),
    ).toBeNull();
    expect(view.container.textContent).toContain("Every move held the solver line");
  });
});
