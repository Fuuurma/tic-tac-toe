import { describe, expect, it } from "vitest";
import {
  applyMove,
  createInitialGameState,
  makeMove,
  turnDurationOf,
  type GameState,
} from "./logic";
import { Color, GameModes, GameStatus } from "./constants";

const baseInput = {
  gameMode: GameModes.VS_FRIEND,
  playerXName: "Ana",
  playerOName: "Ben",
  playerColor: Color.BLUE,
  opponentColor: Color.RED,
};

const activeState = (overrides: Partial<GameState> = {}): GameState => ({
  ...createInitialGameState(baseInput, 1000),
  ...overrides,
});

describe("turnDurationOf", () => {
  it("reads an absent turnDurationMs as the legacy 10s budget", () => {
    const state = activeState();
    delete state.turnDurationMs;
    expect(turnDurationOf(state)).toBe(10_000);
  });

  it("reads null as no clock", () => {
    expect(turnDurationOf(activeState({ turnDurationMs: null }))).toBeNull();
  });

  it("reads a configured budget verbatim", () => {
    expect(turnDurationOf(activeState({ turnDurationMs: 5000 }))).toBe(5000);
  });
});

describe("createInitialGameState turnDurationMs", () => {
  it("defaults to the legacy 10s clock", () => {
    const state = createInitialGameState(baseInput, 1000);
    expect(state.turnDurationMs).toBeUndefined();
    expect(state.turnTimeRemaining).toBe(10_000);
    expect(state.turnDeadlineAt).toBe(11_000);
  });

  it("arms the configured budget", () => {
    const state = createInitialGameState({ ...baseInput, turnDurationMs: 5000 }, 1000);
    expect(state.turnDurationMs).toBe(5000);
    expect(state.turnTimeRemaining).toBe(5000);
    expect(state.turnDeadlineAt).toBe(6000);
  });

  it("sets no deadline at all when the clock is off", () => {
    const state = createInitialGameState({ ...baseInput, turnDurationMs: null }, 1000);
    expect(state.turnDurationMs).toBeNull();
    expect(state.turnTimeRemaining).toBeUndefined();
    expect(state.turnDeadlineAt).toBeUndefined();
  });
});

describe("turn budget across moves", () => {
  it("re-arms the configured budget after a move", () => {
    const state = createInitialGameState({ ...baseInput, turnDurationMs: 20_000 }, 1000);
    const next = makeMove(state, 4, 2000);
    expect(next).not.toBeNull();
    expect(next!.turnTimeRemaining).toBe(20_000);
    expect(next!.turnDeadlineAt).toBe(22_000);
  });

  it("never mints a deadline in a clockless game (F135 trap)", () => {
    const state = createInitialGameState({ ...baseInput, turnDurationMs: null }, 1000);
    const next = makeMove(state, 4, 2000);
    expect(next).not.toBeNull();
    expect(next!.turnTimeRemaining).toBeUndefined();
    expect(next!.turnDeadlineAt).toBeUndefined();
  });

  it("keeps the clock off across a relocation too", () => {
    let state = createInitialGameState(
      { ...baseInput, turnDurationMs: null, variant: "MOVE" },
      1000,
    );
    for (const [idx, at] of [
      [0, 1000], [1, 1100], [2, 1200], [3, 1300], [4, 1400], [5, 1500],
    ] as const) {
      const next = makeMove(state, idx, at);
      expect(next).not.toBeNull();
      state = next!;
    }
    const shifted = applyMove(state, { from: 0, to: 8 }, 2000);
    expect(shifted).not.toBeNull();
    expect(shifted!.turnTimeRemaining).toBeUndefined();
    expect(shifted!.turnDeadlineAt).toBeUndefined();
  });

  it("a finished game still carries no clock, in either mode", () => {
    const state = createInitialGameState({ ...baseInput, turnDurationMs: null }, 1000);
    let cur = state;
    const line = [0, 3, 1, 4, 2];
    for (const idx of line) {
      const next = makeMove(cur, idx, 2000);
      expect(next).not.toBeNull();
      cur = next!;
    }
    expect(cur.gameStatus).toBe(GameStatus.COMPLETED);
    expect(cur.turnTimeRemaining).toBe(0);
    expect(cur.turnDeadlineAt).toBeUndefined();
  });
});
