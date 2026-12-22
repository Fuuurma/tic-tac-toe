import { describe, expect, it } from "vitest";
import { bestMoves } from "./challenge";
import { Color, GameModes, GameVariants, PlayerSymbol } from "./constants";
import { createInitialGameState, makeMove, type GameState, type Move } from "./logic";
import { missedWin } from "./retryWin";
import { reviewGame, type GameReview } from "./review";
import { solve } from "./solver";

solve(GameVariants.VANISH);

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

const play = (list: number[]): GameState =>
  list.reduce<GameState>((state, cell) => {
    const next = makeMove(state, cell, 0);
    if (!next) throw new Error(`illegal fixture move ${cell}`);
    return next;
  }, startState());

const THROWN_WIN = [1, 4, 3, 0, 5, 8];
const TIE_GAME = [4, 1, 0, 3, 5, 8, 7, 6, 2, 0, 1, 5];

describe("missedWin", () => {
  it("returns the pre-move position of the thrown win in pass-and-play", () => {
    const review = reviewGame(startState(), cells(THROWN_WIN));
    const retry = missedWin(startState(), review, null);
    expect(retry).not.toBeNull();
    expect(retry!.ply).toBe(2);
    expect(retry!.position.currentPlayer).toBe(PlayerSymbol.X);
    expect(retry!.position.board.filter((cell) => cell !== null)).toHaveLength(2);
    expect(retry!.position.board[1]).toBe(PlayerSymbol.X);
    expect(retry!.position.board[4]).toBe(PlayerSymbol.O);
    expect(retry!.position.moves).toEqual({ X: [1], O: [4] });
    expect(retry!.position.moveCount).toBe(2);
    expect(retry!.state).toBe(retry!.position);
  });

  it("considers only the human side against the computer", () => {
    const review = reviewGame(startState(), cells(THROWN_WIN));
    expect(missedWin(startState(), review, PlayerSymbol.O)?.ply).toBeUndefined();
    expect(missedWin(startState(), review, PlayerSymbol.O)).toBeNull();
    expect(missedWin(startState(), review, PlayerSymbol.X)?.ply).toBe(2);
  });

  it("picks the largest swing against the computer, ignoring computer throws", () => {
    const review = reviewGame(startState(), cells(TIE_GAME));
    expect(review.plies).toHaveLength(12);
    expect(missedWin(startState(), review, PlayerSymbol.X)?.ply).toBe(4);
    expect(missedWin(startState(), review, PlayerSymbol.O)?.ply).toBe(7);
  });

  it("breaks swing ties by the earliest ply in pass-and-play", () => {
    const review = reviewGame(startState(), cells(TIE_GAME));
    const retry = missedWin(startState(), review, null);
    expect(retry?.ply).toBe(4);
    expect(retry!.position.moves).toEqual({ X: [4, 0], O: [1, 3] });
    expect(retry!.position.currentPlayer).toBe(PlayerSymbol.X);
  });

  it("keeps the original eviction order after six plies", () => {
    const review = reviewGame(startState(), cells(TIE_GAME));
    const retry = missedWin(startState(), review, PlayerSymbol.O);
    expect(retry?.ply).toBe(7);
    expect(retry!.position.moves).toEqual({ X: [0, 5, 7], O: [1, 3, 8] });
    expect(retry!.position.board.join(",")).toBe(
      [PlayerSymbol.X, PlayerSymbol.O, null, PlayerSymbol.O, null, PlayerSymbol.X, null, PlayerSymbol.X, PlayerSymbol.O].join(","),
    );
    expect(retry!.position.nextToRemove).toEqual({ X: 0, O: 1 });
    expect(retry!.position.currentPlayer).toBe(PlayerSymbol.O);
  });

  it("leaves a slower winning alternative successful from the retry position", () => {
    const review = reviewGame(startState(), cells([4, 1, 7, 0]));
    const retry = missedWin(startState(), review, null);
    expect(retry?.ply).toBe(2);
    const position = retry!.position;
    expect(bestMoves(position).map((move) => move.to)).toEqual([3, 5]);
    const slower = reviewGame(position, [{ from: null, to: 0 }]);
    expect(slower.plies[0]).toMatchObject({
      grade: "good",
      outcomeBefore: "win",
      outcomeAfter: "win",
      pliesBefore: 7,
      pliesAfter: 8,
    });
    const fastest = reviewGame(position, [{ from: null, to: 3 }]);
    expect(fastest.plies[0]?.pliesAfter).toBe(6);
  });

  it("returns null when no eligible miss exists", () => {
    const clean = reviewGame(startState(), cells([1, 3, 0, 4, 2]));
    expect(missedWin(startState(), clean, null)).toBeNull();
    expect(missedWin(startState(), clean, PlayerSymbol.X)).toBeNull();
    const empty = reviewGame(startState(), []);
    expect(missedWin(startState(), empty, null)).toBeNull();
  });

  it("returns null for unsupported variants and unavailable evaluations", () => {
    const moveReview = reviewGame(startState(GameVariants.MOVE), cells([1, 4, 3]));
    expect(moveReview.supported).toBe(false);
    expect(missedWin(startState(GameVariants.MOVE), moveReview, null)).toBeNull();
    const ungraded = { ...startState(), maxMoves: 4 };
    const unknownReview = reviewGame(ungraded, cells([1, 4, 3]));
    expect(unknownReview.plies[0]?.grade).toBe("unknown");
    expect(missedWin(ungraded, unknownReview, null)).toBeNull();
  });

  it("rejects a malformed prefix that cannot replay", () => {
    const review = reviewGame(startState(), cells(THROWN_WIN));
    const malformed: GameReview = {
      ...review,
      plies: review.plies.map((ply) =>
        ply.ply === 1 ? { ...ply, move: { from: null, to: 1 } } : ply,
      ),
    };
    expect(missedWin(startState(), malformed, null)).toBeNull();
  });

  it("rejects a terminal prefix", () => {
    const won = reviewGame(startState(), cells([1, 3, 0, 4, 2]));
    const terminal: GameReview = {
      ...won,
      plies: [
        ...won.plies,
        {
          ply: 5,
          move: { from: null, to: 6 },
          mover: PlayerSymbol.O,
          grade: "blunder",
          outcomeBefore: "win",
          outcomeAfter: "loss",
          pliesBefore: 1,
          pliesAfter: 0,
          swing: 2,
        },
      ],
    };
    expect(missedWin(startState(), terminal, null)).toBeNull();
  });

  it("does not mutate the initial state or the review", () => {
    const initial = startState();
    const review = reviewGame(initial, cells(THROWN_WIN));
    const initialSnapshot = JSON.parse(JSON.stringify(initial)) as GameState;
    const reviewSnapshot = JSON.parse(JSON.stringify(review)) as GameReview;
    missedWin(initial, review, null);
    expect(initial).toEqual(initialSnapshot);
    expect(review).toEqual(reviewSnapshot);
    expect(play(THROWN_WIN).winner).toBe(PlayerSymbol.O);
  });
});
