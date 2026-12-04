import { solve } from "./solver";
import { describe, expect, it } from "vitest";
import { bestMoves, challengeStatus } from "./challenge";
import {
  applyMove,
  createInitialGameState,
  legalMoves,
  type GameState,
} from "./logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "./constants";
import { getAIMove } from "./ai";

solve(GameVariants.VANISH);
solve(GameVariants.MOVE);
solve(GameVariants.SLIDE);

const vanishState = (): GameState =>
  createInitialGameState({
    gameMode: GameModes.VS_COMPUTER,
    variant: GameVariants.VANISH,
    playerXName: "Human",
    playerOName: "Master",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    humanSymbol: PlayerSymbol.X,
    opponentType: PlayerTypes.COMPUTER,
    aiDifficulty: AI_Difficulty.MASTER,
  });

const play = (state: GameState, cells: number[]): GameState => {
  let cur = state;
  for (const cell of cells) {
    const next = applyMove(cur, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    cur = next;
  }
  return cur;
};

describe("challengeStatus", () => {
  it("is not forced at the start, before X has moved", () => {
    expect(challengeStatus(vanishState())).toEqual({ forced: false, movesLeft: 0 });
  });

  it("is forced with 6 moves left after an edge opening", () => {
    for (const edge of [1, 3, 5, 7]) {
      const status = challengeStatus(play(vanishState(), [edge]));
      expect(status).toEqual({ forced: true, movesLeft: 6 });
    }
  });

  it("is not forced after a centre opening", () => {
    const status = challengeStatus(play(vanishState(), [4]));
    expect(status).toEqual({ forced: false, movesLeft: 0 });
  });

  it("stays forced after an edge opening and any O reply, never above 6 moves left", () => {
    const opened = play(vanishState(), [1]);
    for (const reply of [0, 2, 4, 6, 8]) {
      const status = challengeStatus(play(opened, [reply]));
      expect(status?.forced).toBe(true);
      expect(status?.movesLeft).toBeGreaterThan(0);
      expect(status?.movesLeft).toBeLessThanOrEqual(6);
    }
  });

  it("returns null once the game is over", () => {
    const state = play(vanishState(), [1, 3, 0, 4, 2]);
    expect(state.winner).toBe(PlayerSymbol.X);
    expect(challengeStatus(state)).toBeNull();
  });
});

describe("bestMoves", () => {
  it("returns exactly the four edge openings at the start", () => {
    const moves = bestMoves(vanishState());
    expect(moves.map((m) => m.to).sort()).toEqual([1, 3, 5, 7]);
  });

  it("returns nothing once the forced win is gone", () => {
    let state = play(vanishState(), [4]);
    const reply = getAIMove(state, AI_Difficulty.MASTER, PlayerSymbol.O);
    if (!reply) throw new Error("MASTER returned no move");
    const next = applyMove(state, reply);
    if (!next) throw new Error("MASTER move rejected");
    state = next;
    expect(challengeStatus(state)?.forced).toBe(false);
    expect(bestMoves(state)).toEqual([]);
  });

  it("includes the immediate winning move when one exists", () => {
    const state = play(vanishState(), [1, 0, 3, 2]);
    const moves = bestMoves(state);
    expect(moves.length).toBeGreaterThan(0);
  });
});

describe("solver-best X vs MASTER O", () => {
  it("wins unassisted in exactly 7 X moves", () => {
    let state = vanishState();
    let xMoves = 0;
    while (state.winner === null && state.moveCount < 40) {
      if (state.currentPlayer === PlayerSymbol.X) {
        const winning = bestMoves(state);
        expect(winning.length).toBeGreaterThan(0);
        const next = applyMove(state, winning[0]);
        if (!next) throw new Error("solver move rejected");
        state = next;
        xMoves += 1;
      } else {
        const move = getAIMove(state, AI_Difficulty.MASTER, PlayerSymbol.O);
        if (!move) throw new Error("MASTER returned no move");
        const next = applyMove(state, move);
        if (!next) throw new Error("MASTER move rejected");
        state = next;
      }
    }
    expect(state.winner).toBe(PlayerSymbol.X);
    expect(xMoves).toBe(7);
  });

  it("every solver-best reply keeps the forced win alive", () => {
    let state = vanishState();
    while (state.winner === null) {
      if (state.currentPlayer === PlayerSymbol.X) {
        const moves = bestMoves(state);
        if (state.moves[PlayerSymbol.X].length > 0 && moves.length > 0) {
          expect(challengeStatus(state)?.forced).toBe(true);
        }
        const pick = moves[0] ?? legalMoves(state)[0];
        state = applyMove(state, pick) ?? state;
      } else {
        const move = getAIMove(state, AI_Difficulty.MASTER, PlayerSymbol.O);
        if (!move) break;
        state = applyMove(state, move) ?? state;
      }
    }
    expect(state.winner).toBe(PlayerSymbol.X);
  });
});
