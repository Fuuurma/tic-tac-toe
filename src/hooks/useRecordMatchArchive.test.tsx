"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type GameMode,
} from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { loadMatchHistory } from "@/lib/matchHistory";
import { projectReplayStates } from "@/lib/replayLink";
import { useRecordMatchArchive } from "./useRecordMatchArchive";

const VANISH_WIN: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
  { from: null, to: 2 },
];

const replayedState = (moves: readonly Move[]): GameState => {
  const states = projectReplayStates(GameVariants.VANISH, moves);
  if (states === null) throw new Error("fixture moves must replay cleanly");
  return states[states.length - 1]!;
};

const finishedRound = (): GameState => {
  const state = replayedState(VANISH_WIN);
  state.players[PlayerSymbol.X].username = "Ada";
  state.players[PlayerSymbol.O].username = "Bob";
  state.gameMode = GameModes.VS_FRIEND;
  state.gameStatus = GameStatus.COMPLETED;
  state.winner = PlayerSymbol.X;
  return state;
};

const setup = (
  state: GameState,
  moves: readonly Move[] = VANISH_WIN,
  gameMode: GameMode = GameModes.VS_FRIEND,
  roundId = 0,
  reactStrictMode = false,
) =>
  renderHook(
    ({ state: s, roundId: r }: { state: GameState; roundId: number }) =>
      useRecordMatchArchive(s, moves, gameMode, r),
    {
      initialProps: { state, roundId },
      reactStrictMode,
    },
  );

beforeEach(() => {
  window.localStorage.clear();
});

describe("useRecordMatchArchive", () => {
  it("archives a finished local round with every stored field", () => {
    setup(finishedRound());
    const history = loadMatchHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      variant: GameVariants.VANISH,
      mode: GameModes.VS_FRIEND,
      players: { X: "Ada", O: "Bob" },
      winner: PlayerSymbol.X,
      moves: VANISH_WIN,
    });
    expect(history[0]!.id.length).toBeGreaterThan(0);
    expect(history[0]!.playedAt.length).toBeGreaterThan(0);
  });

  it("writes at most one entry per round across terminal re-renders and Strict replay", () => {
    const state = finishedRound();
    const view = setup(state, VANISH_WIN, GameModes.VS_FRIEND, 0, true);
    view.rerender({ state: { ...state }, roundId: 0 });
    view.rerender({ state: { ...state, turnTimeRemaining: 4000 }, roundId: 0 });
    expect(loadMatchHistory()).toHaveLength(1);
  });

  it("archives a rematch again once the round id moves on", () => {
    const view = setup(finishedRound());
    view.rerender({ state: finishedRound(), roundId: 1 });
    view.rerender({ state: { ...finishedRound(), turnTimeRemaining: 100 }, roundId: 1 });
    const history = loadMatchHistory();
    expect(history).toHaveLength(2);
    expect(new Set(history.map((match) => match.id)).size).toBe(2);
  });

  it("writes nothing while the round is still active", () => {
    const liveMoves = VANISH_WIN.slice(0, 3);
    setup(replayedState(liveMoves), liveMoves);
    expect(loadMatchHistory()).toEqual([]);
  });

  it("writes nothing for a waiting round", () => {
    const state = { ...finishedRound(), gameStatus: GameStatus.WAITING, winner: null };
    setup(state);
    expect(loadMatchHistory()).toEqual([]);
  });

  it("accepts a complete online history when explicitly supplied", () => {
    setup(finishedRound(), VANISH_WIN, GameModes.ONLINE);
    expect(loadMatchHistory()).toMatchObject([{ mode: GameModes.ONLINE, moves: VANISH_WIN }]);
  });

  it("writes nothing when the move list does not reproduce the board", () => {
    setup(finishedRound(), VANISH_WIN.slice(0, 3));
    setup(finishedRound(), [
      { from: null, to: 8 },
      ...VANISH_WIN.slice(0, 4),
    ]);
    expect(loadMatchHistory()).toEqual([]);
  });
});
