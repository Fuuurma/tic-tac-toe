import { describe, expect, it } from "vitest";
import {
  Color,
  GameModes,
  GameVariants,
  type GameVariant,
} from "@/game/constants";
import {
  createInitialGameState,
  makeMove,
  makeShift,
  type GameState,
  type Move,
} from "@/game/logic";
import { isPeerMessage, toWireGameState } from "./peer.wire";

const onlineState = (variant?: GameVariant): GameState =>
  createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "Host",
    playerOName: "Guest",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    variant,
  });

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = makeMove(current, cell);
    if (!next) throw new Error("fixture move rejected");
    current = next;
  }
  return current;
};

const update = (gameState: GameState) => ({ type: "gameUpdate", gameState }) as const;

const withHistory = (state: GameState, moveHistory: unknown): GameState =>
  ({ ...state, moveHistory }) as GameState;

const relocationState = (): GameState => {
  let state = play(onlineState(GameVariants.MOVE), [4, 2, 8, 3, 1, 5]);
  const next = makeShift(state, 8, 6);
  if (!next) throw new Error("fixture relocation rejected");
  state = next;
  return state;
};

describe("moveHistory on the wire", () => {
  it("accepts a producer-generated ordered history including a relocation", () => {
    const state = relocationState();

    expect(state.moveHistory).toEqual([
      { from: null, to: 4 },
      { from: null, to: 2 },
      { from: null, to: 8 },
      { from: null, to: 3 },
      { from: null, to: 1 },
      { from: null, to: 5 },
      { from: 8, to: 6 },
    ]);
    expect(isPeerMessage(update(state))).toBe(true);
    expect(isPeerMessage({ type: "state_snapshot", gameState: state })).toBe(true);
  });

  it("preserves the ordered history in a host-authoritative wire state", () => {
    const state = relocationState();

    const wire = toWireGameState(state, state.turnDeadlineAt);

    expect(wire.turnDeadlineAt).toBeUndefined();
    expect(wire.moveHistory).toEqual(state.moveHistory);
    expect(isPeerMessage(update(wire))).toBe(true);
  });

  it("accepts a legacy state whose history is absent", () => {
    const state = play(onlineState(), [0, 4]);
    delete state.moveHistory;

    expect(state.moveCount).toBe(2);
    expect(isPeerMessage(update(state))).toBe(true);
  });

  it("rejects a history that is not an array", () => {
    const state = play(onlineState(), [0]);

    for (const moveHistory of [null, {}, "0", 1, true]) {
      expect(isPeerMessage(update(withHistory(state, moveHistory)))).toBe(false);
    }
  });

  it("rejects malformed entries", () => {
    const state = play(onlineState(), [0]);
    const entries: unknown[] = [
      null,
      "0",
      [],
      {},
      { to: 0 },
      { from: null },
      { from: undefined, to: 0 },
      { from: "0", to: 0 },
      { from: null, to: "0" },
      { from: null, to: 0, extra: true },
      { from: 0, to: 0 },
    ];

    for (const entry of entries) {
      expect(isPeerMessage(update(withHistory(state, [entry])))).toBe(false);
    }
  });

  it("rejects a sparse history", () => {
    const state = play(onlineState(), [0]);

    expect(isPeerMessage(update(withHistory(state, new Array(1))))).toBe(false);
  });

  it("rejects out-of-range and non-integer cells", () => {
    const state = play(onlineState(), [0]);
    const entries: unknown[] = [
      { from: null, to: -1 },
      { from: null, to: 9 },
      { from: null, to: 0.5 },
      { from: null, to: Number.NaN },
      { from: -1, to: 0 },
      { from: 9, to: 0 },
      { from: 0.5, to: 0 },
      { from: Number.NaN, to: 0 },
    ];

    for (const entry of entries) {
      expect(isPeerMessage(update(withHistory(state, [entry])))).toBe(false);
    }
  });

  it("rejects a history longer than the bounded capacity", () => {
    const base = play(onlineState(), [0]);
    const state: GameState = { ...base, moveCount: 201 };
    const moveHistory = Array.from({ length: 201 }, (): Move => ({ from: null, to: 0 }));

    expect(isPeerMessage(update(withHistory(state, moveHistory)))).toBe(false);
  });

  it("rejects a present non-empty history when moveCount exceeds capacity", () => {
    const base = play(onlineState(), [0]);

    for (const moveCount of [201, 1000]) {
      const state: GameState = { ...base, moveCount };
      expect(
        isPeerMessage(update(withHistory(state, [{ from: null, to: 0 }]))),
      ).toBe(false);
    }
  });

  it("accepts a bounded 200-ply history when it matches moveCount", () => {
    const base = play(onlineState(), [0, 4]);
    const state: GameState = { ...base, moveCount: 200 };
    const moveHistory = Array.from({ length: 200 }, (): Move => ({ from: null, to: 0 }));

    expect(isPeerMessage(update(withHistory(state, moveHistory)))).toBe(true);
  });

  it("rejects a present history whose length disagrees with moveCount", () => {
    const state = play(onlineState(), [0, 4]);

    for (const moveHistory of [
      [],
      [{ from: null, to: 0 }],
      [
        { from: null, to: 0 },
        { from: null, to: 4 },
        { from: null, to: 8 },
      ],
    ]) {
      expect(isPeerMessage(update(withHistory(state, moveHistory)))).toBe(false);
    }
  });
});
