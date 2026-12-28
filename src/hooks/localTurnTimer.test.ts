import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { GameStatus, GameVariants, PlayerSymbol } from "@/game/constants";
import { freshGameState, legalMoves, makeMove } from "@/game/logic";
import type { GameState } from "@/game/logic";
import {
  commitLocalMove,
  getTurnTimeRemainingForDisplay,
  startLocalTurnTimer,
  subscribeTurnTimeRemainingForDisplay,
  type LocalTurnTimerDeps,
} from "./localTurnTimer";

// Regression pins for the local "ran out of time" notice — the local
// turn timer had no message channel, so a deadline-forced move left the
// status line showing only the next player's turn label.

function activeGame(overrides: Partial<GameState> = {}): GameState {
  const base = freshGameState();
  return {
    ...base,
    gameStatus: GameStatus.ACTIVE,
    players: {
      ...base.players,
      [PlayerSymbol.X]: { ...base.players[PlayerSymbol.X], username: "Ada" },
    },
    turnTimeRemaining: 0,
    // Already expired — the first tick forces a random move.
    turnDeadlineAt: Date.now() - 1,
    ...overrides,
  };
}

function makeDeps(game: GameState) {
  const commit = (
    updater: Parameters<LocalTurnTimerDeps["setGameState"]>[0],
  ) => {
    // Committed state lands in the ref — mirrors the hook's
    // post-render effect that syncs gameStateRef.
    deps.stateRef.current =
      typeof updater === "function"
        ? updater(deps.stateRef.current)
        : updater;
  };
  const setGameState = vi.fn(commit);
  const deps: LocalTurnTimerDeps = {
    stateRef: { current: game },
    tickRef: { current: null },
    pausedRef: { current: false },
    setGameState,
  };
  return { deps, setGameState, getGame: () => deps.stateRef.current };
}

beforeEach(() => {
  vi.useFakeTimers();
  // @ts-expect-error — installing a partial window for node test env
  globalThis.window = {
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
  };
  // Math.random() = 0 pins the forced move to the first free cell.
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  // @ts-expect-error — cleaning up
  delete globalThis.window;
});

describe("startLocalTurnTimer forced move", () => {
  it("sets 'ran out of time' on a forced move and the next commit clears it", () => {
    const { deps, getGame } = makeDeps(activeGame());

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(1000);

    expect(getGame().board[0]).toBe(PlayerSymbol.X);
    expect(getGame().currentPlayer).toBe(PlayerSymbol.O);
    expect(getGame().turnNotice).toBe("Ada ran out of time");

    // The next applied move (human click / AI play) clears the notice.
    const prev = deps.stateRef.current;
    const next = makeMove(prev, 5);
    expect(next).not.toBeNull();
    if (!next) return;
    commitLocalMove(deps, prev, next);

    expect(getGame()).toBe(next);
    expect(getGame().turnNotice).toBeUndefined();
  });

  it("falls back to 'Player' when the timed-out side has no name", () => {
    const { deps, getGame } = makeDeps(
      activeGame({ players: freshGameState().players }),
    );

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(1000);

    expect(getGame().turnNotice).toBe("Player ran out of time");
  });

  it("passes the exact forced Slide move through the guarded commit", () => {
    const game = activeGame({
      variant: GameVariants.SLIDE,
      board: [
        PlayerSymbol.X,
        PlayerSymbol.X,
        null,
        PlayerSymbol.O,
        null,
        PlayerSymbol.X,
        PlayerSymbol.O,
        null,
        PlayerSymbol.O,
      ],
      moves: {
        [PlayerSymbol.X]: [0, 1, 5],
        [PlayerSymbol.O]: [3, 6, 8],
      },
      moveCount: 6,
    });
    const legal = legalMoves(game);
    expect(legal[3]).toEqual({ from: 0, to: 4 });
    vi.spyOn(Math, "random").mockReturnValue(3.5 / legal.length);
    const { deps, setGameState, getGame } = makeDeps(game);

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(1000);

    expect(setGameState).toHaveBeenCalledWith(expect.any(Function), {
      from: 0,
      to: 4,
    });
    expect(getGame().board[0]).toBeNull();
    expect(getGame().board[4]).toBe(PlayerSymbol.X);
    expect(getGame().turnNotice).toBe("Ada ran out of time");
  });

  it("a game-ending forced move keeps the notice and the winner", () => {
    const { deps, getGame } = makeDeps(
      activeGame({
        // X at 1+2, O at 3+4; the forced move lands on index 0 (the
        // first free cell) and completes the top row.
        board: [
          null,
          PlayerSymbol.X,
          PlayerSymbol.X,
          PlayerSymbol.O,
          PlayerSymbol.O,
          null,
          null,
          null,
          null,
        ],
        moves: { [PlayerSymbol.X]: [1, 2], [PlayerSymbol.O]: [3, 4] },
        moveCount: 4,
      }),
    );

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(1000);

    expect(getGame().winner).toBe(PlayerSymbol.X);
    expect(getGame().gameStatus).toBe(GameStatus.COMPLETED);
    expect(getGame().turnNotice).toBe("Ada ran out of time");

    // No further move applies, so the notice survives into the end panel.
    vi.advanceTimersByTime(3000);
    expect(getGame().winner).toBe(PlayerSymbol.X);
    expect(getGame().turnNotice).toBe("Ada ran out of time");
  });
});

// Pausing stops the interval in the hook, but React only runs the passive
// effect that clears it on the NEXT commit. A tick landing in that window
// read the still-expired deadline and played a forced random move for the
// player who had just paused — their clock froze, the board took a move,
// and the turn flipped with nothing on screen explaining why.
describe("startLocalTurnTimer pause gate", () => {
  it("never forces a move while paused, even against an expired deadline", () => {
    const { deps, getGame } = makeDeps(activeGame());
    deps.pausedRef.current = true;

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(10_000);

    // Board untouched, no forced move, no notice, turn not flipped.
    expect(getGame().board[0]).toBeNull();
    expect(getGame().currentPlayer).toBe(PlayerSymbol.X);
    expect(getGame().turnNotice).toBeUndefined();
    expect(getGame().moveCount).toBe(0);
  });

  it("still freezes the displayed countdown rather than draining it", () => {
    const { deps, getGame } = makeDeps(
      activeGame({
        turnTimeRemaining: 4_000,
        turnDeadlineAt: Date.now() + 4_000,
      }),
    );
    deps.pausedRef.current = true;

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(10_000);

    expect(getGame().turnTimeRemaining).toBe(4_000);
  });

  it("resumes normally once the pause is lifted", () => {
    const { deps, getGame } = makeDeps(activeGame());

    startLocalTurnTimer(deps);
    deps.pausedRef.current = true;
    vi.advanceTimersByTime(3_000);
    expect(getGame().board[0]).toBeNull();

    deps.pausedRef.current = false;
    vi.advanceTimersByTime(1_000);

    expect(getGame().board[0]).toBe(PlayerSymbol.X);
    expect(getGame().turnNotice).toBe("Ada ran out of time");
  });
});

describe("clockless games (turnDurationMs null)", () => {
  it("never forces a move and never mints a deadline", () => {
    const game = activeGame({
      turnDurationMs: null,
      turnTimeRemaining: undefined,
      turnDeadlineAt: undefined,
    });
    const { deps, getGame } = makeDeps(game);
    startLocalTurnTimer(deps);

    vi.advanceTimersByTime(5_000);

    expect(getGame().board.every((cell) => cell === null)).toBe(true);
    expect(getGame().turnDeadlineAt).toBeUndefined();
    expect(getGame().turnTimeRemaining).toBeUndefined();
  });

  it("a clockless game's pause/resume leaves no clock fields behind", () => {
    const game = activeGame({
      turnDurationMs: null,
      turnTimeRemaining: undefined,
      turnDeadlineAt: undefined,
    });
    const { deps, getGame } = makeDeps(game);
    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(3_000);
    expect(getGame().turnTimeRemaining).toBeUndefined();
  });
});

describe("startLocalTurnTimer display ticks", () => {
  it("keeps the committed state identity stable without committing on live ticks", () => {
    const start = activeGame({
      turnTimeRemaining: 5_000,
      turnDeadlineAt: Date.now() + 5_000,
    });
    const { deps, setGameState, getGame } = makeDeps(start);

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(1_000);
    expect(getGame()).toBe(start);
    expect(setGameState).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1_000);
    expect(getGame()).toBe(start);
    expect(setGameState).not.toHaveBeenCalled();
  });

  it("publishes every second of remaining time to display subscribers", () => {
    const start = activeGame({
      turnTimeRemaining: 5_000,
      turnDeadlineAt: Date.now() + 5_000,
    });
    const { deps, getGame } = makeDeps(start);
    const seen: Array<number | undefined> = [];
    const unsubscribe = subscribeTurnTimeRemainingForDisplay(() => {
      seen.push(getTurnTimeRemainingForDisplay(getGame()));
    });

    try {
      startLocalTurnTimer(deps);
      vi.advanceTimersByTime(1_000);
      expect(getTurnTimeRemainingForDisplay(start)).toBe(4_000);
      vi.advanceTimersByTime(1_000);
      expect(getTurnTimeRemainingForDisplay(start)).toBe(3_000);
    } finally {
      unsubscribe();
    }

    expect(seen).toEqual([4_000, 3_000]);
    expect(getGame()).toBe(start);
  });

  it("rebuilds a missing absolute deadline and still expires on it", () => {
    const start = activeGame({
      turnTimeRemaining: 3_000,
      turnDeadlineAt: undefined,
    });
    const { deps, setGameState, getGame } = makeDeps(start);

    startLocalTurnTimer(deps);
    vi.advanceTimersByTime(2_000);
    expect(getGame()).toBe(start);
    expect(getGame().moveCount).toBe(0);
    expect(setGameState).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2_000);
    expect(getGame().moveCount).toBe(1);
    expect(getGame().turnNotice).toBe("Ada ran out of time");
  });
});
