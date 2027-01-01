import { describe, it, expect, vi } from "vitest";
import {
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
} from "@/game/constants";
import { createInitialGameState, freshGameState } from "@/game/logic";
import type { GameState } from "@/game/logic";
import type { RoomClient } from "@/lib/roomClient";
import type { PeerRoomState } from "./state";
import { EMPTY_SERIES, recordSeriesRound } from "./series";
import { handleGuestMessage, type GuestProtocolDeps } from "./guestProtocol";
import {
  acceptIncomingRematch,
  handleHostMessage,
  SYNC_REPLY_COOLDOWN_MS,
  type HostProtocolDeps,
} from "./hostProtocol";
import { leavePeerRoom } from "./peerRoomHelpers";

describe("recordSeriesRound", () => {
  it("increments only hostWins for a host win", () => {
    expect(
      recordSeriesRound(
        { hostWins: 2, guestWins: 1 },
        { hostSymbol: PlayerSymbol.X, guestSymbol: PlayerSymbol.O, winner: PlayerSymbol.X },
      ),
    ).toEqual({ hostWins: 3, guestWins: 1 });
  });

  it("increments only guestWins for a guest win", () => {
    expect(
      recordSeriesRound(
        { hostWins: 2, guestWins: 1 },
        { hostSymbol: PlayerSymbol.X, guestSymbol: PlayerSymbol.O, winner: PlayerSymbol.O },
      ),
    ).toEqual({ hostWins: 2, guestWins: 2 });
  });

  it("starts from EMPTY_SERIES when tally is undefined", () => {
    expect(
      recordSeriesRound(undefined, {
        hostSymbol: PlayerSymbol.O,
        guestSymbol: PlayerSymbol.X,
        winner: PlayerSymbol.X,
      }),
    ).toEqual({ hostWins: 0, guestWins: 1 });
  });

  it("returns the tally unchanged for a draw", () => {
    expect(
      recordSeriesRound(
        { hostWins: 1, guestWins: 1 },
        { hostSymbol: PlayerSymbol.X, guestSymbol: PlayerSymbol.O, winner: null },
      ),
    ).toEqual({ hostWins: 1, guestWins: 1 });
  });

  it("returns the tally unchanged for null or unmatched symbols", () => {
    const tally = { hostWins: 1, guestWins: 0 };
    expect(
      recordSeriesRound(tally, {
        hostSymbol: null,
        guestSymbol: PlayerSymbol.O,
        winner: PlayerSymbol.O,
      }),
    ).toEqual(tally);
    expect(
      recordSeriesRound(tally, {
        hostSymbol: PlayerSymbol.X,
        guestSymbol: null,
        winner: PlayerSymbol.X,
      }),
    ).toEqual(tally);
    expect(
      recordSeriesRound(tally, {
        hostSymbol: PlayerSymbol.X,
        guestSymbol: PlayerSymbol.O,
        winner: null,
      }),
    ).toEqual(tally);
  });

  it("does not mutate the input tally", () => {
    const tally = { hostWins: 0, guestWins: 0 };
    const next = recordSeriesRound(tally, {
      hostSymbol: PlayerSymbol.X,
      guestSymbol: PlayerSymbol.O,
      winner: PlayerSymbol.X,
    });
    expect(tally).toEqual({ hostWins: 0, guestWins: 0 });
    expect(next).not.toBe(tally);
    expect(EMPTY_SERIES).toEqual({ hostWins: 0, guestWins: 0 });
  });
});

function completedGuestGame(overrides: Partial<GameState> = {}): GameState {
  return {
    ...createInitialGameState({
      gameMode: GameModes.ONLINE,
      playerXName: "Host",
      playerOName: "Guest",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.O,
    }),
    gameStatus: GameStatus.COMPLETED,
    winner: PlayerSymbol.X,
    moveCount: 5,
    ...overrides,
  };
}

function activeGame(): GameState {
  return createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "Host",
    playerOName: "Guest",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    humanSymbol: PlayerSymbol.X,
  });
}

function makeGuestDeps(game: GameState, roomInit: Partial<PeerRoomState> = {}) {
  let roomState = {
    gameState: game,
    status: "connected",
    guestSymbol: PlayerSymbol.O,
    ...roomInit,
  } as PeerRoomState;
  const deps: GuestProtocolDeps = {
    stateRef: { current: game },
    guestSymbolRef: { current: PlayerSymbol.O },
    pendingGuestStateRef: { current: null },
    rematchPendingRef: { current: false },
    syncPendingRef: { current: false },
    setState: (updater) => {
      roomState = typeof updater === "function" ? updater(roomState) : updater;
    },
    stopTimer: vi.fn(),
    clearRematchTimeout: vi.fn(),
    onHostPause: vi.fn(),
  };
  return { deps, getRoom: () => roomState };
}

describe("handleGuestMessage series tally", () => {
  it("records a host win when a rematch gameStart follows a completed game", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
  });

  it("records a guest win when the previous guest symbol won", () => {
    const { deps, getRoom } = makeGuestDeps(
      completedGuestGame({ winner: PlayerSymbol.O }),
    );

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 0, guestWins: 1 });
  });

  it("leaves the series empty on a first gameStart from WAITING", () => {
    const waiting: GameState = {
      ...freshGameState(),
      gameMode: GameModes.ONLINE,
      gameStatus: GameStatus.WAITING,
      winner: null,
    };
    const { deps, getRoom } = makeGuestDeps(waiting, { guestSymbol: null });
    deps.guestSymbolRef.current = null;

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.O,
      gameState: activeGame(),
    });

    expect(getRoom().series ?? EMPTY_SERIES).toEqual(EMPTY_SERIES);
    expect(getRoom().series).toBeUndefined();
  });

  it("increments once more on a second rematch", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });
    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });

    deps.stateRef.current = completedGuestGame({ winner: PlayerSymbol.X });
    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.O,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 1 });
  });

  it("records the finished round from a snapshot after a missed gameStart", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());
    deps.syncPendingRef.current = true;

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: activeGame(),
      symbol: PlayerSymbol.X,
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
  });

  it("records the finished round from a gameUpdate after a missed gameStart", () => {
    const { deps, getRoom } = makeGuestDeps(
      completedGuestGame({ winner: PlayerSymbol.O }),
    );

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 0, guestWins: 1 });
  });

  it("records the finished round from a joined frame after a missed gameStart", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());

    handleGuestMessage(deps, {
      type: "joined",
      symbol: PlayerSymbol.X,
      color: Color.BLUE,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
  });

  it("counts a repeated frame for the same new game only once", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });
    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: activeGame(),
    });
    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
  });

  it("does not record a round whose optimistic winning move the host rejected", () => {
    const { deps, getRoom } = makeGuestDeps(
      completedGuestGame({ winner: PlayerSymbol.O }),
    );
    deps.pendingGuestStateRef.current = activeGame();

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: activeGame(),
    });

    expect(getRoom().series).toBeUndefined();
    expect(getRoom().messageKey).toBe("peer.moveRejected");
  });
});

function makeHostDeps(game: GameState) {
  let roomState = { gameState: game } as PeerRoomState;
  const deps: HostProtocolDeps = {
    stateRef: { current: game },
    roomRef: { current: { send: vi.fn() } as unknown as RoomClient },
    hostSymbolRef: { current: PlayerSymbol.X },
    rematchPendingRef: { current: true },
    reconnectResetsRef: { current: { moveCount: -1 } },
    lastSyncReplyAtRef: { current: -SYNC_REPLY_COOLDOWN_MS },
    guestJoinedRef: { current: true },
    hostPendingSettingsRef: { current: null },
    pausedRef: { current: false },
    setState: (updater) => {
      roomState = typeof updater === "function" ? updater(roomState) : updater;
    },
    commitHostState: (g) => {
      deps.stateRef.current = g;
      roomState = { ...roomState, gameState: g };
    },
    broadcastGameState: vi.fn(),
    stopTimer: vi.fn(),
    clearRematchTimeout: vi.fn(),
  };
  return { deps, getRoom: () => roomState };
}

function completedHostGame(winner: PlayerSymbol): GameState {
  return {
    ...freshGameState(),
    gameStatus: GameStatus.COMPLETED,
    winner,
  };
}

describe("host rematch series tally", () => {
  it("records a host win on rematchAccept after a completed game", () => {
    const { deps, getRoom } = makeHostDeps(completedHostGame(PlayerSymbol.X));

    handleHostMessage(deps, { type: "rematchAccept" });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
  });

  it("records a guest win when the host accepts an incoming rematch", () => {
    const { deps, getRoom } = makeHostDeps(completedHostGame(PlayerSymbol.O));
    deps.rematchPendingRef.current = true;

    acceptIncomingRematch(deps);

    expect(getRoom().series).toEqual({ hostWins: 0, guestWins: 1 });
  });

  it("does not increment on the null hostSymbol resync path", () => {
    const { deps, getRoom } = makeHostDeps(completedHostGame(PlayerSymbol.X));
    deps.hostSymbolRef.current = null;

    handleHostMessage(deps, { type: "rematchAccept" });

    expect(getRoom().series).toBeUndefined();
  });
});

describe("host and guest series tallies", () => {
  it("agree after two rounds with swapped symbols", () => {
    const guest = makeGuestDeps(completedGuestGame({ winner: PlayerSymbol.X }));
    const host = makeHostDeps(completedHostGame(PlayerSymbol.X));

    handleGuestMessage(guest.deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });
    handleHostMessage(host.deps, { type: "rematchAccept" });

    expect(guest.getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
    expect(host.getRoom().series).toEqual(guest.getRoom().series);

    guest.deps.stateRef.current = completedGuestGame({ winner: PlayerSymbol.X });
    handleGuestMessage(guest.deps, {
      type: "gameStart",
      symbol: PlayerSymbol.O,
      gameState: activeGame(),
    });

    host.deps.stateRef.current = completedHostGame(PlayerSymbol.X);
    host.deps.hostSymbolRef.current = PlayerSymbol.O;
    host.deps.rematchPendingRef.current = true;
    handleHostMessage(host.deps, { type: "rematchAccept" });

    expect(guest.getRoom().series).toEqual({ hostWins: 1, guestWins: 1 });
    expect(host.getRoom().series).toEqual(guest.getRoom().series);
  });

  it("resets when the local player leaves the room", () => {
    let roomState = {
      series: { hostWins: 2, guestWins: 1 },
    } as PeerRoomState;

    leavePeerRoom({
      setReaction: vi.fn(),
      teardown: vi.fn(),
      pausedRef: { current: true },
      setPausedState: vi.fn(),
      hostPausedRef: { current: true },
      setHostPausedState: vi.fn(),
      resetRoomScopedRefs: vi.fn(),
      setState: (updater) => {
        roomState =
          typeof updater === "function" ? updater(roomState) : updater;
      },
    });

    expect(roomState.series).toEqual(EMPTY_SERIES);
  });
});

describe("round-tagged guest series transitions", () => {
  it("records the finished round exactly once across a newer-round catch-up fan-in", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());
    deps.stateRef.round = 1;
    deps.syncPendingRef.current = true;

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: activeGame(),
      symbol: PlayerSymbol.X,
      round: 2,
    });
    handleGuestMessage(deps, {
      type: "joined",
      symbol: PlayerSymbol.X,
      color: Color.BLUE,
      gameState: activeGame(),
      round: 2,
    });
    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: activeGame(),
      round: 2,
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
  });

  it("does not record a finished round for a same-round frame after completion", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());
    deps.stateRef.round = 1;

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: activeGame(),
      round: 1,
    });

    expect(getRoom().series).toBeUndefined();
  });
});

describe("round-tagged terminal catch-up series transitions", () => {
  it("records the local finished round when the first newer-round frame is already terminal", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());
    deps.stateRef.round = 1;

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: completedGuestGame({ winner: PlayerSymbol.O }),
      round: 2,
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
    expect(deps.stateRef.round).toBe(2);
  });

  it("records the finished round once when tagging resumes after untagged frames", () => {
    const { deps, getRoom } = makeGuestDeps(completedGuestGame());
    deps.stateRef.round = undefined;

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
      round: 2,
    });
    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: activeGame(),
      round: 2,
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
    expect(deps.stateRef.round).toBe(2);
  });
});
