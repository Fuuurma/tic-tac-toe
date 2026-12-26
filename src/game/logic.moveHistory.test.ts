import { describe, expect, it } from "vitest";
import {
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import {
  applyMove,
  createInitialGameState,
  freshGameState,
  makeMove,
  makeShift,
  type GameState,
  type Move,
} from "@/game/logic";

const baseInput = {
  gameMode: GameModes.VS_FRIEND,
  playerXName: "Ada",
  playerOName: "Bob",
  playerColor: Color.BLUE,
  opponentColor: Color.RED,
};

const active = (): GameState => createInitialGameState(baseInput);

const moveVariant = (): GameState =>
  createInitialGameState({ ...baseInput, variant: GameVariants.MOVE });

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = makeMove(current, cell);
    if (!next) throw new Error("fixture move rejected");
    current = next;
  }
  return current;
};

const relocatable = (): GameState => {
  let state = moveVariant();
  for (const cell of [4, 2, 8, 3, 1, 5]) {
    const next = makeMove(state, cell);
    if (!next) throw new Error("fixture move rejected");
    state = next;
  }
  return state;
};

describe("moveHistory provenance", () => {
  it("starts complete and empty on a fresh state and a new initial game", () => {
    expect(freshGameState().moveHistory).toEqual([]);
    expect(active().moveHistory).toEqual([]);
  });

  it("appends the exact placement ply without mutating the prior history", () => {
    const state = active();
    const before = state.moveHistory;

    const next = makeMove(state, 4);

    expect(next?.moveHistory).toEqual([{ from: null, to: 4 }]);
    expect(before).toEqual([]);
    expect(next?.moveHistory).not.toBe(before);
    expect(state.moveHistory).toBe(before);
  });

  it("keeps plies in application order across alternating turns", () => {
    const state = play(active(), [0, 4, 8]);

    expect(state.moveHistory).toEqual([
      { from: null, to: 0 },
      { from: null, to: 4 },
      { from: null, to: 8 },
    ]);
  });

  it("records the winning placement as the final ply", () => {
    const state = play(active(), [0, 3, 1, 4, 2]);

    expect(state.gameStatus).toBe(GameStatus.COMPLETED);
    expect(state.winner).toBe(PlayerSymbol.X);
    expect(state.moveHistory).toEqual([
      { from: null, to: 0 },
      { from: null, to: 3 },
      { from: null, to: 1 },
      { from: null, to: 4 },
      { from: null, to: 2 },
    ]);
  });

  it("records the exact origin and destination of a relocation", () => {
    const state = relocatable();

    const next = makeShift(state, 8, 6);

    expect(next?.moveHistory?.at(-1)).toEqual({ from: 8, to: 6 });
    expect(next?.moveHistory).toHaveLength(7);
  });

  it("records applyMove placements and relocations through the same transition path", () => {
    const placed = applyMove(active(), { from: null, to: 0 });
    expect(placed?.moveHistory).toEqual([{ from: null, to: 0 }]);

    const shifted = applyMove(relocatable(), { from: 8, to: 6 });
    expect(shifted?.moveHistory?.at(-1)).toEqual({ from: 8, to: 6 });
  });

  it("represents seeded initial moves in the order they were applied", () => {
    const initialMoves: Move[] = [
      { from: null, to: 0 },
      { from: null, to: 4 },
      { from: null, to: 8 },
    ];

    const state = createInitialGameState({ ...baseInput, initialMoves });

    expect(state.moveHistory).toEqual(initialMoves);
    expect(state.moveCount).toBe(initialMoves.length);
  });

  it("represents seeded relocation origins in application order", () => {
    const initialMoves: Move[] = [
      { from: null, to: 4 },
      { from: null, to: 2 },
      { from: null, to: 8 },
      { from: null, to: 3 },
      { from: null, to: 1 },
      { from: null, to: 5 },
      { from: 8, to: 6 },
    ];

    const state = createInitialGameState({
      ...baseInput,
      variant: GameVariants.MOVE,
      initialMoves,
    });

    expect(state.moveHistory).toEqual(initialMoves);
    expect(state.moveCount).toBe(initialMoves.length);
  });

  it("does not invent a partial history for a legacy mid-game state", () => {
    const legacy = play(active(), [0, 4]);
    delete legacy.moveHistory;

    const next = makeMove(legacy, 8);

    expect(legacy.moveCount).toBe(2);
    expect(next?.moveCount).toBe(3);
    expect(next?.moveHistory).toBeUndefined();
  });

  it("can start a complete history when a legacy empty-board state makes its first move", () => {
    const legacy = active();
    delete legacy.moveHistory;

    const next = makeMove(legacy, 0);

    expect(legacy.moveCount).toBe(0);
    expect(next?.moveHistory).toEqual([{ from: null, to: 0 }]);
  });

  it("keeps the first 200 plies and drops provenance when the 201st would cross capacity", () => {
    const opening = makeMove(active(), 0);
    if (!opening) throw new Error("opening move rejected");
    const completePrefix: Move[] = Array.from({ length: 199 }, () => ({ from: null, to: 0 }));
    const at199: GameState = {
      ...opening,
      moveCount: 199,
      moveHistory: completePrefix,
    };

    const at200 = makeMove(at199, 3);

    expect(at200?.moveHistory).toHaveLength(200);
    expect(at200?.moveHistory?.at(-1)).toEqual({ from: null, to: 3 });
    expect(completePrefix).toHaveLength(199);

    if (!at200) throw new Error("capacity move rejected");
    const crossing = makeMove(at200, 1);

    expect(crossing?.moveCount).toBe(201);
    expect(crossing?.moveHistory).toBeUndefined();

    if (!crossing) throw new Error("capacity crossing rejected");
    const afterCrossing = makeMove(crossing, 2);
    expect(afterCrossing?.moveCount).toBe(202);
    expect(afterCrossing?.moveHistory).toBeUndefined();
  });
});
