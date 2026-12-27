"@vitest-environment jsdom";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  oppositeSymbol,
} from "@/game/constants";
import {
  applyMove,
  createInitialGameState,
  type GameState,
} from "@/game/logic";
import { decodePuzzle, encodePuzzle } from "@/game/puzzleCode";
import { solve } from "@/game/solver";
import { challengeShareUrl } from "@/lib/challengeLink";
import { setLocale } from "@/i18n/language";
import { DuelResult } from "./duelResult";

const vanishState = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const CODE = encodePuzzle(play(vanishState(), [1, 0, 3, 2]))!;
const SEEDED = decodePuzzle(CODE)!;
const HUMAN = SEEDED.currentPlayer;

const wonAfter = (moves: number): GameState => ({
  ...SEEDED,
  moveCount: SEEDED.moveCount + moves * 2 - 1,
  winner: HUMAN,
  gameStatus: GameStatus.COMPLETED,
});

const lostAfter = (moves: number): GameState => ({
  ...SEEDED,
  moveCount: SEEDED.moveCount + moves * 2,
  winner: oppositeSymbol(HUMAN),
  gameStatus: GameStatus.COMPLETED,
});

const statusText = () =>
  screen
    .getAllByRole("status")
    .map((node) => node.textContent ?? "")
    .join(" ");

const stubClipboard = (writeText: ReturnType<typeof vi.fn>) => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
};

beforeAll(() => {
  solve(GameVariants.VANISH);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (navigator as { clipboard?: unknown }).clipboard;
  setLocale("en");
});

describe("DuelResult", () => {
  it("renders nothing while the seeded game is still active", () => {
    const view = render(
      <DuelResult
        seeded={SEEDED}
        gameState={SEEDED}
        humanSymbol={HUMAN}
        target={4}
      />,
    );
    expect(view.container.innerHTML).toBe("");
  });

  it("shows the move count and a share action on a win with no target", () => {
    render(
      <DuelResult
        seeded={SEEDED}
        gameState={wonAfter(3)}
        humanSymbol={HUMAN}
      />,
    );
    expect(statusText()).toContain("You won in 3 moves.");
    expect(
      screen.getByRole("button", { name: "Challenge a friend" }),
    ).toBeTruthy();
  });

  it("reports a beat when the player used fewer moves than the target", () => {
    render(
      <DuelResult
        seeded={SEEDED}
        gameState={wonAfter(3)}
        humanSymbol={HUMAN}
        target={4}
      />,
    );
    const text = statusText();
    expect(text).toContain("You won in 3 moves");
    expect(text).toContain("beat");
    expect(text).toContain("4");
  });

  it("reports a tie when the move count matches the target", () => {
    render(
      <DuelResult
        seeded={SEEDED}
        gameState={wonAfter(3)}
        humanSymbol={HUMAN}
        target={3}
      />,
    );
    expect(statusText()).toContain("tied");
  });

  it("reports a miss when the player needed more moves than the target", () => {
    render(
      <DuelResult
        seeded={SEEDED}
        gameState={wonAfter(4)}
        humanSymbol={HUMAN}
        target={3}
      />,
    );
    const text = statusText();
    expect(text).toContain("missed");
    expect(text).toContain("4");
  });

  it("says the friend's result stands on a loss with a target and offers no share", () => {
    render(
      <DuelResult
        seeded={SEEDED}
        gameState={lostAfter(3)}
        humanSymbol={HUMAN}
        target={3}
      />,
    );
    expect(statusText()).toContain("Your friend won in 3 moves");
    expect(statusText()).toContain("stands");
    expect(
      screen.queryByRole("button", { name: "Challenge a friend" }),
    ).toBeNull();
  });

  it("shares the original position with the player's move count as the target", async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    render(
      <DuelResult
        seeded={SEEDED}
        gameState={wonAfter(3)}
        humanSymbol={HUMAN}
        target={5}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Challenge a friend" }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(
      challengeShareUrl(CODE, window.location.origin, 3),
    );
  });

  it("clears the verdict on play again and keeps the target for the next finish", () => {
    const view = render(
      <DuelResult
        seeded={SEEDED}
        gameState={wonAfter(3)}
        humanSymbol={HUMAN}
        target={2}
      />,
    );
    expect(statusText()).toContain("missed");

    view.rerender(
      <DuelResult
        seeded={SEEDED}
        gameState={SEEDED}
        humanSymbol={HUMAN}
        target={2}
      />,
    );
    expect(view.container.innerHTML).toBe("");

    view.rerender(
      <DuelResult
        seeded={SEEDED}
        gameState={wonAfter(2)}
        humanSymbol={HUMAN}
        target={2}
      />,
    );
    expect(statusText()).toContain("tied");
  });
});
