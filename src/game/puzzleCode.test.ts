import { describe, expect, it } from "vitest";
import { decodePuzzle, encodePuzzle } from "./puzzleCode";
import { challengeStatus } from "./challenge";
import { lookup, solve } from "./solver";
import {
  applyMove,
  createInitialGameState,
  freshGameState,
  isGameActive,
  legalMoves,
  type Board,
  type GameState,
} from "./logic";
import {
  AI_Difficulty,
  Color,
  GAME_RULES,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "./constants";

solve(GameVariants.VANISH);

const vanishState = (challenge?: boolean): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      challenge,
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

const boardFor = (
  xLedger: readonly number[],
  oLedger: readonly number[],
): Board => {
  const board: Board = Array(GAME_RULES.BOARD_SIZE).fill(null);
  for (const cell of xLedger) board[cell] = PlayerSymbol.X;
  for (const cell of oLedger) board[cell] = PlayerSymbol.O;
  return board;
};

const X_TO_MOVE_WIN = [1, 0, 3, 2];
const O_TO_MOVE_WIN = [1, 0, 3];

describe("encodePuzzle", () => {
  it("emits a short URL-safe code for a forced-win position", () => {
    const state = play(vanishState(), X_TO_MOVE_WIN);
    expect(lookup(state)?.outcome).toBe("win");
    const code = encodePuzzle(state);
    expect(code).not.toBeNull();
    expect(code!).toMatch(/^[A-Za-z0-9_-]{8}$/);
    expect(code!.startsWith("v")).toBe(true);
    expect(encodePuzzle(state)).toBe(code);
  });

  it("gives different positions different codes", () => {
    const states = [
      play(vanishState(), X_TO_MOVE_WIN),
      play(vanishState(), O_TO_MOVE_WIN),
      play(vanishState(), [4, 1]),
      play(vanishState(), [1, 0, 5, 4]),
      vanishState(),
    ];
    const codes = states.map((state) => encodePuzzle(state));
    expect(codes.every((code) => code !== null)).toBe(true);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("returns null when the side to move is not winning", () => {
    const states = [
      play(vanishState(), [1]),
      play(vanishState(), [1, 0, 3, 4]),
      play(vanishState(), [4]),
      play(vanishState(), [4, 0]),
      play(vanishState(), [4, 0, 1]),
      play(vanishState(), [1, 3, 0, 4, 2]),
    ];
    for (const state of states) {
      expect(encodePuzzle(state), JSON.stringify(state.moves)).toBeNull();
    }
  });

  it("returns null for non-Vanish variants", () => {
    const state = play(vanishState(), X_TO_MOVE_WIN);
    for (const variant of [GameVariants.MOVE, GameVariants.SLIDE]) {
      expect(encodePuzzle({ ...state, variant })).toBeNull();
    }
  });

  it("returns null for unsupported or inactive states", () => {
    const state = play(vanishState(), X_TO_MOVE_WIN);
    expect(
      encodePuzzle({
        ...state,
        maxMoves: GAME_RULES.MAX_MOVES_PER_PLAYER + 1,
      }),
    ).toBeNull();
    expect(
      encodePuzzle({ ...state, board: [...state.board, null] }),
    ).toBeNull();
    expect(encodePuzzle(freshGameState())).toBeNull();
  });

  it("returns null when the board disagrees with the ledgers", () => {
    const state = play(vanishState(), X_TO_MOVE_WIN);
    const marked = state.board.slice();
    marked[GAME_RULES.BOARD_SIZE - 1] = PlayerSymbol.O;
    expect(encodePuzzle({ ...state, board: marked })).toBeNull();
    const crowded = {
      ...state,
      moves: {
        ...state.moves,
        [PlayerSymbol.X]: [1, 3, 5, 7],
      },
    };
    expect(encodePuzzle(crowded)).toBeNull();
  });
});

describe("decodePuzzle", () => {
  it("round-trips a forced-win position", () => {
    const state = play(vanishState(), X_TO_MOVE_WIN);
    const code = encodePuzzle(state);
    expect(code).not.toBeNull();
    const decoded = decodePuzzle(code!);
    expect(decoded).not.toBeNull();
    const d = decoded!;
    expect(d.moves[PlayerSymbol.X]).toEqual(state.moves[PlayerSymbol.X]);
    expect(d.moves[PlayerSymbol.O]).toEqual(state.moves[PlayerSymbol.O]);
    expect(d.currentPlayer).toBe(state.currentPlayer);
    expect(d.variant).toBe(GameVariants.VANISH);
    expect(d.challenge).toBeUndefined();
    expect(d.board).toEqual(
      boardFor(state.moves[PlayerSymbol.X], state.moves[PlayerSymbol.O]),
    );
    expect(d.board).toEqual(state.board);
    expect(isGameActive(d)).toBe(true);
    expect(d.gameStatus).toBe(GameStatus.ACTIVE);
    expect(lookup(d)).toEqual(lookup(state));
    expect(decodePuzzle(code!)).toEqual(d);
    expect(encodePuzzle(d)).toBe(code);
  });

  it("round-trips an O-to-move position", () => {
    const state = play(vanishState(), O_TO_MOVE_WIN);
    expect(state.currentPlayer).toBe(PlayerSymbol.O);
    const decoded = decodePuzzle(encodePuzzle(state)!)!;
    expect(decoded.currentPlayer).toBe(PlayerSymbol.O);
    expect(decoded.moves[PlayerSymbol.X]).toEqual(state.moves[PlayerSymbol.X]);
    expect(decoded.moves[PlayerSymbol.O]).toEqual(state.moves[PlayerSymbol.O]);
    expect(decoded.players[PlayerSymbol.O].type).toBe(PlayerTypes.HUMAN);
    expect(decoded.players[PlayerSymbol.X].type).toBe(PlayerTypes.COMPUTER);
    expect(decoded.players[PlayerSymbol.O].username).toBe("You");
    expect(lookup(decoded)?.outcome).toBe("win");
  });

  it("carries the challenge flag", () => {
    const flagged = play(vanishState(true), X_TO_MOVE_WIN);
    const decoded = decodePuzzle(encodePuzzle(flagged)!)!;
    expect(decoded.challenge).toBe(true);
    const plain = play(vanishState(), X_TO_MOVE_WIN);
    expect(encodePuzzle(flagged)).not.toBe(encodePuzzle(plain));
  });

  it("produces a playable position the solver still scores as won", () => {
    const decoded = decodePuzzle(
      encodePuzzle(play(vanishState(), X_TO_MOVE_WIN))!,
    )!;
    expect(challengeStatus(decoded)?.forced).toBe(true);
    const moves = legalMoves(decoded);
    expect(moves.length).toBeGreaterThan(0);
    for (const move of moves.slice(0, 3)) {
      expect(applyMove(decoded, move)).not.toBeNull();
    }
  });

  it("round-trips the opening position", () => {
    const code = encodePuzzle(vanishState());
    expect(code).not.toBeNull();
    const decoded = decodePuzzle(code!)!;
    expect(decoded.moves[PlayerSymbol.X]).toEqual([]);
    expect(decoded.moves[PlayerSymbol.O]).toEqual([]);
    expect(decoded.currentPlayer).toBe(PlayerSymbol.X);
    expect(decoded.moveCount).toBe(0);
    expect(decoded.lastMoveIndex).toBeNull();
    expect(decoded.board.every((cell) => cell === null)).toBe(true);
    expect(lookup(decoded)?.outcome).toBe("win");
  });
});
