import { describe, expect, it, vi } from "vitest";
import {
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
} from "@/game/constants";
import { createInitialGameState, freshGameState } from "@/game/logic";
import type { GameState } from "@/game/logic";
import type { PeerMessage } from "@/lib/peer.wire";
import type { RoomClient } from "@/lib/roomClient";
import type { PeerRoomState } from "./state";
import { EMPTY_SERIES, recordSeriesRound } from "./series";
import {
  acceptIncomingRematch,
  handleHostMessage,
  SYNC_REPLY_COOLDOWN_MS,
  type HostProtocolDeps,
} from "./hostProtocol";
import { handleGuestMessage, type GuestProtocolDeps } from "./guestProtocol";

function activeGame(overrides: Partial<GameState> = {}): GameState {
  return {
    ...createInitialGameState({
      gameMode: GameModes.ONLINE,
      playerXName: "Host",
      playerOName: "Guest",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
    }),
    ...overrides,
  };
}

function completedGame(winner: PlayerSymbol): GameState {
  return activeGame({
    gameStatus: GameStatus.COMPLETED,
    winner,
    winningCombination: [0, 1, 2],
    moveCount: 5,
  });
}

function makeGuestDeps(
  game: GameState,
  guestSymbol: PlayerSymbol | null,
  roomInit: Partial<PeerRoomState> = {},
) {
  let roomState = {
    gameState: game,
    status: "connected",
    series: EMPTY_SERIES,
    ...roomInit,
  } as PeerRoomState;
  const deps: GuestProtocolDeps = {
    stateRef: { current: game },
    guestSymbolRef: { current: guestSymbol },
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

function makeHostDeps(
  game: GameState,
  hostSymbol: PlayerSymbol | null = PlayerSymbol.X,
  roomInit: Partial<PeerRoomState> = {},
) {
  let roomState = { gameState: game, series: EMPTY_SERIES, ...roomInit } as PeerRoomState;
  const deps: HostProtocolDeps = {
    stateRef: { current: game },
    roomRef: { current: { send: vi.fn() } as unknown as RoomClient },
    hostSymbolRef: { current: hostSymbol },
    rematchPendingRef: { current: true },
    reconnectResetsRef: { current: { moveCount: -1 } },
    lastSyncReplyAtRef: { current: -SYNC_REPLY_COOLDOWN_MS },
    guestJoinedRef: { current: true },
    hostPendingSettingsRef: { current: null },
    pausedRef: { current: false },
    setState: (updater) => {
      roomState = typeof updater === "function" ? updater(roomState) : updater;
    },
    commitHostState: vi.fn(),
    broadcastGameState: vi.fn(),
    stopTimer: vi.fn(),
    clearRematchTimeout: vi.fn(),
  };
  return { deps, getRoom: () => roomState };
}

describe("recordSeriesRound", () => {
  it("starts from an empty tally when none exists yet", () => {
    expect(
      recordSeriesRound(undefined, {
        hostSymbol: PlayerSymbol.X,
        guestSymbol: PlayerSymbol.O,
        winner: PlayerSymbol.X,
      }),
    ).toEqual({ hostWins: 1, guestWins: 0 });
    expect(EMPTY_SERIES).toEqual({ hostWins: 0, guestWins: 0 });
  });

  it("counts a host win only for the host side", () => {
    expect(
      recordSeriesRound(
        { hostWins: 2, guestWins: 1 },
        { hostSymbol: PlayerSymbol.O, guestSymbol: PlayerSymbol.X, winner: PlayerSymbol.O },
      ),
    ).toEqual({ hostWins: 3, guestWins: 1 });
  });

  it("counts a guest win only for the guest side", () => {
    expect(
      recordSeriesRound(
        { hostWins: 2, guestWins: 1 },
        { hostSymbol: PlayerSymbol.X, guestSymbol: PlayerSymbol.O, winner: PlayerSymbol.O },
      ),
    ).toEqual({ hostWins: 2, guestWins: 2 });
  });

  it("leaves the tally unchanged for a draw or unknown symbols", () => {
    const tally = { hostWins: 2, guestWins: 1 };
    expect(
      recordSeriesRound(tally, {
        hostSymbol: PlayerSymbol.X,
        guestSymbol: PlayerSymbol.O,
        winner: null,
      }),
    ).toBe(tally);
    expect(
      recordSeriesRound(tally, {
        hostSymbol: null,
        guestSymbol: PlayerSymbol.O,
        winner: PlayerSymbol.O,
      }),
    ).toBe(tally);
    expect(
      recordSeriesRound(tally, {
        hostSymbol: PlayerSymbol.X,
        guestSymbol: null,
        winner: PlayerSymbol.X,
      }),
    ).toBe(tally);
    expect(
      recordSeriesRound(tally, {
        hostSymbol: PlayerSymbol.X,
        guestSymbol: PlayerSymbol.X,
        winner: PlayerSymbol.O,
      }),
    ).toBe(tally);
  });

  it("never mutates the tally it was given", () => {
    const tally = { hostWins: 2, guestWins: 1 };
    const next = recordSeriesRound(tally, {
      hostSymbol: PlayerSymbol.X,
      guestSymbol: PlayerSymbol.O,
      winner: PlayerSymbol.X,
    });
    expect(tally).toEqual({ hostWins: 2, guestWins: 1 });
    expect(next).not.toBe(tally);
  });
});

describe("handleGuestMessage series", () => {
  it("counts a completed round for the host when the rematch starts", () => {
    const { deps, getRoom } = makeGuestDeps(completedGame(PlayerSymbol.X), PlayerSymbol.O);

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.X);
  });

  it("does not count the first gameStart of a room", () => {
    const waiting = { ...freshGameState(), gameMode: GameModes.ONLINE };
    const { deps, getRoom } = makeGuestDeps(waiting, null);

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.O,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual(EMPTY_SERIES);
  });

  it("counts each further rematch once", () => {
    const { deps, getRoom } = makeGuestDeps(completedGame(PlayerSymbol.X), PlayerSymbol.O);

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: activeGame(),
    });
    deps.stateRef.current = completedGame(PlayerSymbol.X);
    deps.guestSymbolRef.current = PlayerSymbol.X;
    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.O,
      gameState: activeGame(),
    });

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 1 });
  });

  it("counts nothing for gameUpdate, joined or snapshot resyncs of a finished game", () => {
    const frames: PeerMessage[] = [
      { type: "gameUpdate", gameState: activeGame() },
      { type: "joined", symbol: PlayerSymbol.X, color: Color.BLUE, gameState: activeGame() },
      { type: "state_snapshot", symbol: PlayerSymbol.X, gameState: activeGame() },
    ];
    for (const frame of frames) {
      const { deps, getRoom } = makeGuestDeps(completedGame(PlayerSymbol.X), PlayerSymbol.O);
      deps.syncPendingRef.current = true;

      handleGuestMessage(deps, frame);

      expect(getRoom().series).toEqual(EMPTY_SERIES);
    }
  });
});

describe("host rematch series", () => {
  it("counts a host win when the host accepts the guest's rematch", () => {
    const { deps, getRoom } = makeHostDeps(completedGame(PlayerSymbol.X));
    deps.rematchPendingRef.current = false;

    acceptIncomingRematch(deps);

    expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
  });

  it("counts a guest win when the host accepts its own pending request", () => {
    const { deps, getRoom } = makeHostDeps(completedGame(PlayerSymbol.O));

    handleHostMessage(deps, { type: "rematchAccept" });

    expect(getRoom().series).toEqual({ hostWins: 0, guestWins: 1 });
  });

  it("counts nothing when the room was never initialized", () => {
    const { deps, getRoom } = makeHostDeps(completedGame(PlayerSymbol.X), null);

    acceptIncomingRematch(deps);

    expect(getRoom().series).toEqual(EMPTY_SERIES);
  });

  it("counts nothing while the game is still running", () => {
    const { deps, getRoom } = makeHostDeps(activeGame());

    acceptIncomingRematch(deps);

    expect(getRoom().series).toEqual(EMPTY_SERIES);
  });
});
