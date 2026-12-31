"@vitest-environment jsdom";

import { useCallback, useRef, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import { freshGameState, type GameState, type Move } from "@/game/logic";
import { loadMatchHistory } from "@/lib/matchHistory";
import type { PeerMessage } from "@/lib/peer.wire";
import { projectReplayStates } from "@/lib/replayLink";
import { handleGuestMessage } from "@/lib/room-protocol/guestProtocol";
import type { PeerRoomState } from "@/lib/room-protocol/state";
import { useRecordOnlineMatchArchive } from "./useRecordOnlineMatchArchive";

const ROOM_ID = "room-reconnect-archive";

const FULL_HISTORY: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
  { from: null, to: 2 },
];

const PRE_RELOAD_HISTORY = FULL_HISTORY.slice(0, 3);
const POST_RECOVERY_ACTIVE_HISTORY = FULL_HISTORY.slice(0, 4);

const replayedOnlineState = (moves: readonly Move[]): GameState => {
  const states = projectReplayStates(GameVariants.VANISH, moves);
  if (states === null) throw new Error("fixture moves must replay cleanly");
  const state = states[states.length - 1]!;
  return {
    ...state,
    gameMode: GameModes.ONLINE,
    turnDurationMs: undefined,
    turnDeadlineAt: undefined,
    turnTimeRemaining: 7_000,
    players: {
      [PlayerSymbol.X]: {
        ...state.players[PlayerSymbol.X],
        username: "Ada",
      },
      [PlayerSymbol.O]: {
        ...state.players[PlayerSymbol.O],
        username: "Bob",
      },
    },
  };
};

const guestRoom = (
  gameState: GameState,
  roundMoves: readonly Move[],
  status: PeerRoomState["status"] = "connected",
): PeerRoomState => ({
  role: "guest",
  status,
  queue: "none",
  roomId: ROOM_ID,
  hostSymbol: PlayerSymbol.X,
  guestSymbol: PlayerSymbol.O,
  message: "",
  messageKey: null,
  pausedStash: null,
  rematchIncoming: false,
  rematchOutgoing: false,
  canRetryReconnect: true,
  leftBySelf: false,
  gameState,
  roundMoves,
});

const freshReloadedRoom = (): PeerRoomState =>
  guestRoom(
    { ...freshGameState(), gameMode: GameModes.ONLINE },
    [],
    "connecting",
  );

function useGuestArchiveHarness(initialRoom: PeerRoomState) {
  const [room, setRoom] = useState(initialRoom);
  const stateRef = useRef(initialRoom.gameState);
  const guestSymbolRef = useRef<PlayerSymbol | null>(initialRoom.guestSymbol);
  const pendingGuestStateRef = useRef<GameState | null>(null);
  const rematchPendingRef = useRef(false);
  const syncPendingRef = useRef(false);

  const armSync = useCallback(() => {
    syncPendingRef.current = true;
  }, []);

  const receive = useCallback((message: PeerMessage) => {
    handleGuestMessage(
      {
        stateRef,
        guestSymbolRef,
        pendingGuestStateRef,
        rematchPendingRef,
        syncPendingRef,
        clearRematchTimeout: () => undefined,
        onHostPause: () => undefined,
        setState: setRoom,
        stopTimer: () => undefined,
      },
      message,
    );
  }, []);

  useRecordOnlineMatchArchive(
    room.gameState,
    room.roundMoves,
    GameModes.ONLINE,
    room.roomId,
  );

  return { armSync, receive, room };
}

const setup = (initialRoom: PeerRoomState) =>
  renderHook((room: PeerRoomState) => useGuestArchiveHarness(room), {
    initialProps: initialRoom,
  });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("useRecordOnlineMatchArchive reconnect recovery", () => {
  it("archives every ply once after a mid-round reload, resync and terminal resync", () => {
    const beforeReload = setup(
      guestRoom(
        replayedOnlineState(PRE_RELOAD_HISTORY),
        PRE_RELOAD_HISTORY,
      ),
    );
    expect(loadMatchHistory()).toEqual([]);
    beforeReload.unmount();

    const reloaded = setup(freshReloadedRoom());
    expect(reloaded.result.current.room.roundMoves).toEqual([]);

    act(() => {
      reloaded.result.current.armSync();
      reloaded.result.current.receive({
        type: "state_snapshot",
        gameState: replayedOnlineState(PRE_RELOAD_HISTORY),
        roundMoves: PRE_RELOAD_HISTORY,
        symbol: PlayerSymbol.O,
      });
    });
    expect(reloaded.result.current.room.roundMoves).toEqual(PRE_RELOAD_HISTORY);
    expect(loadMatchHistory()).toEqual([]);

    act(() => {
      reloaded.result.current.receive({
        type: "gameUpdate",
        gameState: replayedOnlineState(POST_RECOVERY_ACTIVE_HISTORY),
        roundMoves: POST_RECOVERY_ACTIVE_HISTORY,
      });
    });
    expect(reloaded.result.current.room.gameState.gameStatus).toBe(GameStatus.ACTIVE);
    expect(loadMatchHistory()).toEqual([]);

    act(() => {
      reloaded.result.current.receive({
        type: "gameUpdate",
        gameState: replayedOnlineState(FULL_HISTORY),
        roundMoves: FULL_HISTORY,
      });
    });

    const archived = loadMatchHistory();
    expect(archived).toHaveLength(1);
    expect(archived[0]).toMatchObject({
      mode: GameModes.ONLINE,
      players: { [PlayerSymbol.X]: "Ada", [PlayerSymbol.O]: "Bob" },
      winner: PlayerSymbol.X,
    });
    expect(archived[0]!.moves).toEqual(FULL_HISTORY);

    reloaded.unmount();
    const terminalReload = setup(freshReloadedRoom());
    act(() => {
      terminalReload.result.current.armSync();
      terminalReload.result.current.receive({
        type: "state_snapshot",
        gameState: replayedOnlineState(FULL_HISTORY),
        roundMoves: FULL_HISTORY,
        symbol: PlayerSymbol.O,
      });
    });

    expect(loadMatchHistory()).toEqual(archived);
  });

  it("keeps a single archive entry when session storage is lost before the terminal resync", () => {
    const finished = setup(
      guestRoom(replayedOnlineState(FULL_HISTORY), FULL_HISTORY),
    );
    const archived = loadMatchHistory();
    expect(archived).toHaveLength(1);

    window.sessionStorage.clear();
    finished.unmount();

    const resumed = setup(freshReloadedRoom());
    act(() => {
      resumed.result.current.armSync();
      resumed.result.current.receive({
        type: "state_snapshot",
        gameState: replayedOnlineState(FULL_HISTORY),
        roundMoves: FULL_HISTORY,
        symbol: PlayerSymbol.O,
      });
    });

    expect(loadMatchHistory()).toEqual(archived);
  });
});
