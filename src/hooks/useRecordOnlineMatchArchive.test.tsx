"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import { freshGameState, type GameState, type Move } from "@/game/logic";
import { loadMatchHistory, MATCH_HISTORY_STORAGE_KEY } from "@/lib/matchHistory";
import { MAX_REPLAY_MOVES } from "@/lib/replayCode";
import { projectReplayStates } from "@/lib/replayLink";
import { useRecordOnlineMatchArchive } from "./useRecordOnlineMatchArchive";

const VANISH_WIN: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
  { from: null, to: 2 },
];

const VANISH_COLUMN_WIN: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 8 },
  { from: null, to: 3 },
  { from: null, to: 5 },
  { from: null, to: 6 },
];

const replayedState = (moves: readonly Move[]): GameState => {
  const states = projectReplayStates(GameVariants.VANISH, moves);
  if (states === null) throw new Error("fixture moves must replay cleanly");
  return states[states.length - 1]!;
};

const finishedRound = (moves: readonly Move[] = VANISH_WIN): GameState => {
  const state = replayedState(moves);
  state.players[PlayerSymbol.X].username = "Ada";
  state.players[PlayerSymbol.O].username = "Bob";
  state.gameMode = GameModes.ONLINE;
  state.gameStatus = GameStatus.COMPLETED;
  state.winner = PlayerSymbol.X;
  return state;
};

const freshRound = (): GameState => ({
  ...freshGameState(),
  gameMode: GameModes.ONLINE,
  gameStatus: GameStatus.ACTIVE,
  winner: null,
  moveCount: 0,
});

interface HookProps {
  state: GameState;
  moves: readonly Move[] | undefined;
  roomId: string;
}

const setup = (initialProps: HookProps, reactStrictMode = false) =>
  renderHook(
    ({ state, moves, roomId }: HookProps) =>
      useRecordOnlineMatchArchive(state, moves, GameModes.ONLINE, roomId),
    { initialProps, reactStrictMode },
  );

const terminalProps = (
  roomId: string,
  moves: readonly Move[] = VANISH_WIN,
): HookProps => ({
  state: finishedRound(moves),
  moves,
  roomId,
});

function rejectWrites(storage: Storage, targetKey?: string) {
  const write = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (this === storage && (targetKey === undefined || key === targetKey)) {
      throw new DOMException("quota", "QuotaExceededError");
    }
    write.call(this, key, value);
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("useRecordOnlineMatchArchive", () => {
  it("archives a finished online round with mode, names, appearance and winner", () => {
    const state = finishedRound();
    state.players[PlayerSymbol.X].color = Color.PURPLE;
    state.players[PlayerSymbol.X].shape = SymbolShape.STAR;
    state.players[PlayerSymbol.O].color = Color.GRAY;
    state.players[PlayerSymbol.O].shape = SymbolShape.HEART;
    setup({ state, moves: VANISH_WIN, roomId: "room-fields" });
    const history = loadMatchHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      variant: GameVariants.VANISH,
      mode: GameModes.ONLINE,
      players: { X: "Ada", O: "Bob" },
      appearance: {
        [PlayerSymbol.X]: { color: Color.PURPLE, shape: SymbolShape.STAR },
        [PlayerSymbol.O]: { color: Color.GRAY, shape: SymbolShape.HEART },
      },
      winner: PlayerSymbol.X,
      moves: VANISH_WIN,
    });
    expect(history[0]!.id.length).toBeGreaterThan(0);
    expect(history[0]!.playedAt.length).toBeGreaterThan(0);
  });

  it("keeps the forfeited marker on the archived entry", () => {
    const forfeitMoves = VANISH_WIN.slice(0, 4);
    const state = finishedRound(forfeitMoves);
    state.forfeited = true;
    setup({ state, moves: forfeitMoves, roomId: "room-forfeit" });
    expect(loadMatchHistory()).toMatchObject([
      { mode: GameModes.ONLINE, winner: PlayerSymbol.X, forfeited: true, moves: forfeitMoves },
    ]);
  });

  it("writes at most one entry across StrictMode replay and terminal re-renders", () => {
    const view = setup(terminalProps("room-once"), true);
    view.rerender({ ...terminalProps("room-once"), state: { ...finishedRound() } });
    view.rerender({
      ...terminalProps("room-once"),
      state: { ...finishedRound(), turnTimeRemaining: 4000 },
    });
    expect(loadMatchHistory()).toHaveLength(1);
  });

  it("retries a rejected archive write on resync and records the round only once", () => {
    setup(terminalProps("earlier-room"));
    const earlier = loadMatchHistory();
    const spy = rejectWrites(window.localStorage, MATCH_HISTORY_STORAGE_KEY);
    const view = setup(terminalProps("retry-room"));
    spy.mockRestore();
    expect(loadMatchHistory()).toEqual(earlier);

    view.rerender(terminalProps("retry-room"));
    const recovered = loadMatchHistory();
    expect(recovered).toHaveLength(2);
    expect(recovered[1]).toEqual(earlier[0]);
    expect(recovered[0]!.id).not.toBe(earlier[0]!.id);
    view.rerender(terminalProps("retry-room"));
    expect(loadMatchHistory()).toEqual(recovered);
  });

  it("ignores an active frame even if it carries a winning board", () => {
    const props = terminalProps("active-win");
    props.state.gameStatus = GameStatus.ACTIVE;
    setup(props);
    expect(loadMatchHistory()).toEqual([]);
  });

  it("does not duplicate after a reload resumes the same terminal room", () => {
    const first = setup(terminalProps("room-reload"));
    expect(loadMatchHistory()).toHaveLength(1);
    first.unmount();
    const resumed = setup(terminalProps("room-reload"));
    resumed.rerender(terminalProps("room-reload"));
    expect(loadMatchHistory()).toHaveLength(1);
  });

  it("keeps the recorded round when session storage becomes unavailable", () => {
    const view = setup(terminalProps("session-lost"));
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    view.rerender(terminalProps("session-lost"));
    expect(loadMatchHistory()).toHaveLength(1);
  });

  it("does not duplicate when session storage is unavailable", () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    const first = setup(terminalProps("room-no-storage"), true);
    first.rerender(terminalProps("room-no-storage"));
    first.unmount();
    setup(terminalProps("room-no-storage"));
    expect(loadMatchHistory()).toHaveLength(1);
  });

  it("remembers a round when readable session storage rejects writes", () => {
    rejectWrites(window.sessionStorage);
    const view = setup(terminalProps("room-quota"), true);
    view.rerender(terminalProps("room-quota"));
    expect(loadMatchHistory()).toHaveLength(1);
    view.rerender({ state: freshRound(), moves: [], roomId: "room-quota" });
    view.rerender(terminalProps("room-quota", VANISH_COLUMN_WIN));
    expect(loadMatchHistory()).toHaveLength(2);
  });

  it("archives a rematch as a second entry once a fresh round is visible", () => {
    const view = setup(terminalProps("room-rematch"));
    expect(loadMatchHistory()).toHaveLength(1);
    view.rerender({ state: freshRound(), moves: [], roomId: "room-rematch" });
    expect(loadMatchHistory()).toHaveLength(1);
    view.rerender(terminalProps("room-rematch", VANISH_COLUMN_WIN));
    view.rerender(terminalProps("room-rematch", VANISH_COLUMN_WIN));
    const history = loadMatchHistory();
    expect(history).toHaveLength(2);
    expect(new Set(history.map((match) => match.id)).size).toBe(2);
    expect(history.every((match) => match.mode === GameModes.ONLINE)).toBe(true);
  });

  it("does not re-arm for a waiting round or one already underway", () => {
    const view = setup(terminalProps("room-rearm-gate"));
    expect(loadMatchHistory()).toHaveLength(1);

    view.rerender({
      state: { ...freshRound(), gameStatus: GameStatus.WAITING },
      moves: [],
      roomId: "room-rearm-gate",
    });
    view.rerender(terminalProps("room-rearm-gate"));
    expect(loadMatchHistory()).toHaveLength(1);

    const underway = replayedState(VANISH_WIN.slice(0, 3));
    underway.gameMode = GameModes.ONLINE;
    underway.gameStatus = GameStatus.ACTIVE;
    underway.winner = null;
    view.rerender({
      state: underway,
      moves: VANISH_WIN.slice(0, 3),
      roomId: "room-rearm-gate",
    });
    view.rerender(terminalProps("room-rearm-gate"));
    expect(loadMatchHistory()).toHaveLength(1);
  });

  it("waits for the active room id instead of keying an entry to nobody", () => {
    const view = setup({ ...terminalProps(""), roomId: "" });
    expect(loadMatchHistory()).toEqual([]);

    view.rerender(terminalProps("room-known"));
    expect(loadMatchHistory()).toHaveLength(1);
  });

  it("writes nothing while the online round is active or waiting", () => {
    const liveMoves = VANISH_WIN.slice(0, 3);
    const live = replayedState(liveMoves);
    live.gameMode = GameModes.ONLINE;
    live.gameStatus = GameStatus.ACTIVE;
    live.winner = null;
    const active = setup({ state: live, moves: liveMoves, roomId: "room-live" });
    active.rerender({
      state: { ...finishedRound(), gameStatus: GameStatus.WAITING, winner: null },
      moves: VANISH_WIN,
      roomId: "room-live",
    });
    expect(loadMatchHistory()).toEqual([]);
  });

  it("writes nothing when the ordered history is absent, mismatched or tampered", () => {
    const absent = setup({ state: finishedRound(), moves: undefined, roomId: "room-absent" });
    absent.rerender({ state: finishedRound(), moves: VANISH_WIN.slice(0, 3), roomId: "room-absent" });
    const tampered = finishedRound();
    tampered.board[8] = PlayerSymbol.O;
    setup({ state: tampered, moves: VANISH_WIN, roomId: "room-tampered" });
    setup({
      state: finishedRound(),
      moves: [VANISH_WIN[0]!, VANISH_WIN[0]!, ...VANISH_WIN.slice(2)],
      roomId: "room-illegal",
    });
    expect(loadMatchHistory()).toEqual([]);
  });

  it("writes nothing for a history over the replay limit", () => {
    const moves: Move[] = Array.from({ length: MAX_REPLAY_MOVES + 1 }, (_, i) => ({
      from: null,
      to: i % 9,
    }));
    const state = { ...finishedRound(), moveCount: moves.length };
    setup({ state, moves, roomId: "room-over-limit" });
    expect(loadMatchHistory()).toEqual([]);
  });
});
