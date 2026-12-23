import { describe, expect, it } from "vitest";
import { Color, GameModes, GameVariants, PlayerSymbol, type GameVariant } from "./constants";
import { createInitialGameState, type GameState, type Move } from "./logic";
import { reviewGame } from "./review";
import { solve } from "./solver";

solve(GameVariants.VANISH);
solve(GameVariants.MOVE);
solve(GameVariants.SLIDE);

const startState = (
  variant: (typeof GameVariants)[keyof typeof GameVariants] = GameVariants.VANISH,
): GameState =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.RED,
    opponentColor: Color.BLUE,
  });

const cells = (list: number[]): Move[] => list.map((to) => ({ from: null, to }));

const expectWinningLine = (variant: GameVariant): void => {
  const review = reviewGame(startState(variant), cells([0, 3, 1, 4, 2]));
  expect(review.supported).toBe(true);
  expect(review.variant).toBe(variant);
  expect(review.plies.map((ply) => ply.grade)).toEqual([
    "good",
    "mistake",
    "good",
    "good",
    "best",
  ]);
  expect(review.plies.map((ply) => ply.mover)).toEqual([
    PlayerSymbol.X,
    PlayerSymbol.O,
    PlayerSymbol.X,
    PlayerSymbol.O,
    PlayerSymbol.X,
  ]);
  expect(review.plies[1]).toMatchObject({
    outcomeBefore: "undecided",
    outcomeAfter: "loss",
    swing: 1,
  });
  expect(review.plies[4]).toMatchObject({
    outcomeBefore: "win",
    outcomeAfter: "win",
    pliesAfter: 0,
    swing: 0,
  });
  expect(review.counts).toEqual({
    best: 1,
    good: 3,
    mistake: 1,
    blunder: 0,
    unknown: 0,
  });
  expect(review.biggestSwing?.ply).toBe(1);
  expect(review.biggestSwing?.grade).toBe("mistake");
};

const shiftPly = (variant: GameVariant, shift: Move) => {
  const review = reviewGame(startState(variant), [...cells([0, 3, 1, 4, 5, 6]), shift]);
  expect(review.supported).toBe(true);
  expect(review.plies).toHaveLength(7);
  expect(review.plies[6]).toMatchObject({
    ply: 6,
    mover: PlayerSymbol.X,
    move: shift,
  });
  return review.plies[6];
};

const expectUnsupportedUnknown = (variant: GameVariant): void => {
  const review = reviewGame({ ...startState(variant), maxMoves: 4 }, cells([1]));
  expect(review.supported).toBe(true);
  expect(review.variant).toBe(variant);
  expect(review.plies).toHaveLength(1);
  expect(review.plies[0]).toMatchObject({
    grade: "unknown",
    outcomeBefore: null,
    outcomeAfter: null,
    swing: 0,
  });
  expect(review.counts.unknown).toBe(1);
  expect(review.biggestSwing).toBeNull();
};

describe("reviewGame", () => {
  it("grades a forced-win line all-good with the terminal winning ply best", () => {
    const review = reviewGame(startState(), cells([1, 3, 0, 4, 2]));
    expect(review.supported).toBe(true);
    expect(review.variant).toBe(GameVariants.VANISH);
    expect(review.plies.map((ply) => ply.grade)).toEqual([
      "good",
      "good",
      "good",
      "good",
      "best",
    ]);
    expect(review.plies.map((ply) => ply.mover)).toEqual([
      PlayerSymbol.X,
      PlayerSymbol.O,
      PlayerSymbol.X,
      PlayerSymbol.O,
      PlayerSymbol.X,
    ]);
    expect(review.plies[0]).toMatchObject({
      ply: 0,
      move: { from: null, to: 1 },
      outcomeBefore: "win",
      outcomeAfter: "win",
      pliesBefore: 13,
      pliesAfter: 12,
      swing: 0,
    });
    expect(review.plies[4]).toMatchObject({
      ply: 4,
      move: { from: null, to: 2 },
      outcomeBefore: "win",
      outcomeAfter: "win",
      pliesBefore: 1,
      pliesAfter: 0,
      swing: 0,
    });
    expect(review.counts).toEqual({
      best: 1,
      good: 4,
      mistake: 0,
      blunder: 0,
      unknown: 0,
    });
    expect(review.biggestSwing).toBeNull();
  });

  it("grades a thrown win as a mistake and names the throwing ply the biggest swing", () => {
    const review = reviewGame(startState(), cells([1, 4, 8]));
    expect(review.plies.map((ply) => ply.grade)).toEqual(["good", "good", "mistake"]);
    expect(review.plies[2]).toMatchObject({
      ply: 2,
      mover: PlayerSymbol.X,
      move: { from: null, to: 8 },
      outcomeBefore: "win",
      outcomeAfter: "undecided",
      swing: 1,
    });
    expect(review.counts).toEqual({
      best: 0,
      good: 2,
      mistake: 1,
      blunder: 0,
      unknown: 0,
    });
    expect(review.biggestSwing).toEqual(review.plies[2]);
    expect(review.biggestSwing?.ply).toBe(2);
  });

  it("grades a win thrown to a loss as a blunder", () => {
    const review = reviewGame(startState(), cells([1, 4, 3]));
    expect(review.plies.map((ply) => ply.grade)).toEqual(["good", "good", "blunder"]);
    expect(review.plies[2]).toMatchObject({
      outcomeBefore: "win",
      outcomeAfter: "loss",
      swing: 2,
    });
    expect(review.biggestSwing?.grade).toBe("blunder");
    expect(review.counts.blunder).toBe(1);
    expect(review.counts.mistake).toBe(0);
  });

  it("grades an undecided to undecided ply good because the outcome is preserved", () => {
    const review = reviewGame(startState(), cells([4, 0]));
    expect(review.plies.map((ply) => ply.grade)).toEqual(["mistake", "good"]);
    expect(review.plies[1]).toMatchObject({
      outcomeBefore: "undecided",
      outcomeAfter: "undecided",
      swing: 0,
    });
  });

  it("grades positions with no solver entry unknown instead of guessing", () => {
    const initial = { ...startState(), maxMoves: 4 };
    const review = reviewGame(initial, cells([1]));
    expect(review.supported).toBe(true);
    expect(review.plies).toHaveLength(1);
    expect(review.plies[0]).toMatchObject({
      grade: "unknown",
      outcomeBefore: null,
      outcomeAfter: null,
      swing: 0,
    });
    expect(review.counts.unknown).toBe(1);
    expect(review.biggestSwing).toBeNull();
  });

  it("grades a MOVE line through to the terminal winning ply", () => {
    expectWinningLine(GameVariants.MOVE);
  });

  it("grades a SLIDE line through to the terminal winning ply", () => {
    expectWinningLine(GameVariants.SLIDE);
  });

  it("reviews a MOVE shift ply once both ledgers are full", () => {
    expect(shiftPly(GameVariants.MOVE, { from: 0, to: 2 })).toMatchObject({
      grade: "blunder",
      outcomeAfter: "loss",
      swing: 2,
    });
  });

  it("reviews a SLIDE shift ply once both ledgers are full", () => {
    expect(shiftPly(GameVariants.SLIDE, { from: 5, to: 2 })).toMatchObject({
      grade: "best",
      outcomeAfter: "win",
      swing: 0,
    });
  });

  it("reviews a SLIDE placement that evicts the oldest mark at the cap", () => {
    const review = reviewGame(startState(GameVariants.SLIDE), cells([0, 3, 1, 4, 5, 6, 7]));
    expect(review.supported).toBe(true);
    expect(review.plies).toHaveLength(7);
    expect(review.plies[6]).toMatchObject({
      ply: 6,
      mover: PlayerSymbol.X,
      move: { from: null, to: 7 },
      grade: "blunder",
      outcomeBefore: "win",
      outcomeAfter: "loss",
      swing: 2,
    });
  });

  it("grades an unsupported MOVE position unknown instead of hiding the review", () => {
    expectUnsupportedUnknown(GameVariants.MOVE);
  });

  it("grades an unsupported SLIDE position unknown instead of hiding the review", () => {
    expectUnsupportedUnknown(GameVariants.SLIDE);
  });

  it("does not mutate the caller state or moves", () => {
    const initial = startState();
    const moves = cells([1, 3, 0, 4, 2]);
    const stateSnapshot = JSON.parse(JSON.stringify(initial)) as GameState;
    const movesSnapshot = JSON.parse(JSON.stringify(moves)) as Move[];
    reviewGame(initial, moves);
    expect(initial).toEqual(stateSnapshot);
    expect(moves).toEqual(movesSnapshot);
  });

  it("stops at the first illegal move and ignores moves after a win", () => {
    const occupied = reviewGame(startState(), cells([1, 1, 3]));
    expect(occupied.plies.map((ply) => ply.move.to)).toEqual([1]);
    const afterWin = reviewGame(startState(), cells([1, 3, 0, 4, 2, 6]));
    expect(afterWin.plies).toHaveLength(5);
    expect(afterWin.plies[4].grade).toBe("best");
  });

  it("rejects shift moves in Vanish because makeShift has no legal shift there", () => {
    const review = reviewGame(startState(), [{ from: 0, to: 1 }]);
    expect(review.supported).toBe(true);
    expect(review.plies).toEqual([]);
    expect(review.biggestSwing).toBeNull();
  });

  it("returns an empty supported review for no moves", () => {
    const review = reviewGame(startState(), []);
    expect(review.supported).toBe(true);
    expect(review.plies).toEqual([]);
    expect(review.counts).toEqual({
      best: 0,
      good: 0,
      mistake: 0,
      blunder: 0,
      unknown: 0,
    });
    expect(review.biggestSwing).toBeNull();
  });
});
