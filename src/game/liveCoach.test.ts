import { beforeAll, describe, expect, it } from "vitest";
import { coachVerdict } from "./liveCoach";
import { lookup, solve } from "./solver";
import {
  applyMove,
  createInitialGameState,
  type GameState,
} from "./logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  type GameVariant,
} from "./constants";

beforeAll(() => {
  solve(GameVariants.VANISH);
  solve(GameVariants.MOVE);
  solve(GameVariants.SLIDE);
});

const vanishState = (humanSymbol: PlayerSymbol = PlayerSymbol.X): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );

const variantState = (
  variant: GameVariant,
  humanSymbol: PlayerSymbol = PlayerSymbol.X,
): GameState => ({ ...vanishState(humanSymbol), variant });

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const expectFreshDraw = (variant: GameVariant): void => {
  expect(coachVerdict(variantState(variant), PlayerSymbol.X)).toEqual({
    supported: true,
    outcome: "draw",
    movesLeft: null,
    toMove: "human",
  });
};

const expectForcedWin = (variant: GameVariant): void => {
  const state = play(variantState(variant), [0, 3, 1, 4]);
  expect(coachVerdict(state, PlayerSymbol.X)).toEqual({
    supported: true,
    outcome: "win",
    movesLeft: 1,
    toMove: "human",
  });
  expect(coachVerdict(state, PlayerSymbol.O)).toEqual({
    supported: true,
    outcome: "loss",
    movesLeft: 1,
    toMove: "opponent",
  });
};

const expectUnkeyable = (variant: GameVariant): void => {
  expect(coachVerdict({ ...variantState(variant), maxMoves: 4 }, PlayerSymbol.X)).toEqual({
    supported: false,
    outcome: null,
    movesLeft: null,
    toMove: null,
  });
};

describe("coachVerdict", () => {
  it("scores a fresh Vanish position for human X as a forced win", () => {
    const verdict = coachVerdict(vanishState(PlayerSymbol.X), PlayerSymbol.X);
    expect(verdict.supported).toBe(true);
    expect(verdict.outcome).toBe("win");
    expect(verdict.movesLeft).toBeGreaterThan(0);
    expect(verdict.toMove).toBe("human");
  });

  it("scores a fresh Vanish position for human O as a forced loss", () => {
    const verdict = coachVerdict(vanishState(PlayerSymbol.O), PlayerSymbol.O);
    expect(verdict.supported).toBe(true);
    expect(verdict.outcome).toBe("loss");
    expect(verdict.movesLeft).toBeGreaterThan(0);
    expect(verdict.toMove).toBe("opponent");
  });

  it("scores a fresh MOVE position for human X as a draw", () => {
    expectFreshDraw(GameVariants.MOVE);
  });

  it("scores a fresh SLIDE position for human X as a draw", () => {
    expectFreshDraw(GameVariants.SLIDE);
  });

  it("scores a forced win in MOVE from both perspectives", () => {
    expectForcedWin(GameVariants.MOVE);
  });

  it("scores a forced win in SLIDE from both perspectives", () => {
    expectForcedWin(GameVariants.SLIDE);
  });

  it("returns unsupported for an unkeyable VANISH position", () => {
    expectUnkeyable(GameVariants.VANISH);
  });

  it("returns unsupported for an unkeyable MOVE position", () => {
    expectUnkeyable(GameVariants.MOVE);
  });

  it("returns unsupported for an unkeyable SLIDE position", () => {
    expectUnkeyable(GameVariants.SLIDE);
  });

  it("returns unsupported for a completed state", () => {
    const finished = play(vanishState(), [0, 3, 1, 4, 2]);
    expect(finished.winner).toBe(PlayerSymbol.X);
    expect(coachVerdict(finished, PlayerSymbol.X)).toEqual({
      supported: false,
      outcome: null,
      movesLeft: null,
      toMove: null,
    });
  });

  it("agrees with lookup for a known position from both perspectives", () => {
    const state = play(vanishState(), [1, 0, 3, 2]);
    const entry = lookup(state);
    expect(entry).not.toBeNull();
    const movesLeft = Math.ceil(entry!.plies / 2);

    const sideToMove = coachVerdict(state, state.currentPlayer);
    expect(sideToMove).toEqual({
      supported: true,
      outcome: entry!.outcome === "win" ? "win" : "loss",
      movesLeft,
      toMove: "human",
    });

    const other = coachVerdict(state, state.currentPlayer === PlayerSymbol.X ? PlayerSymbol.O : PlayerSymbol.X);
    expect(other).toEqual({
      supported: true,
      outcome: entry!.outcome === "win" ? "loss" : "win",
      movesLeft,
      toMove: "opponent",
    });
  });
});
