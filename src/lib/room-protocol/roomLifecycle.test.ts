import { describe, it, expect, vi } from "vitest";
import { RoomClient } from "@/lib/roomClient";
import { Color, GameModes, GameStatus, PlayerSymbol, SymbolShape } from "@/game/constants";
import { createInitialGameState, type GameState } from "@/game/logic";
import { closeRoomForReconnect, leaveRoom, joinAsGuest, startAsHost, buildRoomClient, type RoomLifecycleDeps } from "./roomLifecycle";
import { handleRelayEvent } from "./relayEvents";
import { SYNC_REPLY_COOLDOWN_MS } from "./hostProtocol";
import type { PlayerSettings } from "@/game/constants";

vi.mock("@/lib/errorReporting", () => ({ reportError: vi.fn() }));

// F7 regression pin: every close path must send `{type:"leave"}` BEFORE
// closing the socket. A frame sent after close is silently dropped, so the
// peer/relay never learns the room was left deliberately.

function mockRoom() {
  const calls: string[] = [];
  let sendOk = true;
  const room = {
    send: vi.fn((msg: { type: string }) => {
      calls.push(`send:${msg.type}`);
      return sendOk;
    }),
    close: vi.fn(() => {
      calls.push("close");
    }),
  };
  return { room, calls, failNextSend: () => (sendOk = false) };
}

function refFor(room: unknown) {
  return { current: room as RoomClient | null };
}

function captureStatusHandler(deps: RoomLifecycleDeps) {
  const captured: { status?: (s: string, detail?: string) => void } = {};
  vi.spyOn(RoomClient.prototype, "setStatusHandler").mockImplementation(
    ((h: (s: string, detail?: string) => void) => {
      captured.status = h;
    }) as never,
  );
  vi.spyOn(RoomClient.prototype, "setMessageHandler").mockImplementation(
    (() => undefined) as never,
  );
  buildRoomClient(deps, "ws://relay.test/room", "guest");
  return captured;
}

function captureHandlers(deps: RoomLifecycleDeps) {
  const captured: {
    status?: (s: string, detail?: string) => void;
    message?: (msg: { type: string }) => void;
  } = {};
  vi.spyOn(RoomClient.prototype, "setStatusHandler").mockImplementation(
    ((h: (s: string, detail?: string) => void) => {
      captured.status = h;
    }) as never,
  );
  vi.spyOn(RoomClient.prototype, "setMessageHandler").mockImplementation(
    ((h: (msg: { type: string }) => void) => {
      captured.message = h;
    }) as never,
  );
  buildRoomClient(deps, "ws://relay.test/room", "guest");
  return captured;
}

describe("leaveRoom", () => {
  it("sends leave before close, then nulls the ref", () => {
    const { room, calls } = mockRoom();
    const ref = refFor(room);
    leaveRoom(ref);
    expect(room.send).toHaveBeenCalledTimes(1);
    expect(room.send).toHaveBeenCalledWith({ type: "leave" });
    expect(room.close).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["send:leave", "close"]);
    expect(ref.current).toBeNull();
  });

  it("is a no-op on a null ref", () => {
    const ref = refFor(null);
    expect(() => leaveRoom(ref)).not.toThrow();
    expect(ref.current).toBeNull();
  });

  it("still closes when send reports failure (best-effort leave)", () => {
    const { room, calls, failNextSend } = mockRoom();
    failNextSend();
    const ref = refFor(room);
    leaveRoom(ref);
    expect(calls).toEqual(["send:leave", "close"]);
    expect(ref.current).toBeNull();
  });
});

function lifecycleDeps(
  rematchPendingRef: { current: boolean },
  hostPendingSettingsRef = { current: null as PlayerSettings | null },
) {
  const guestSymbolRef = { current: PlayerSymbol.X as PlayerSymbol | null };
  const deps: RoomLifecycleDeps = {
    roomRef: { current: null },
    stateRef: {
      current: createInitialGameState({
        gameMode: GameModes.ONLINE,
        playerXName: "Host",
        playerOName: "Guest",
        playerColor: Color.BLUE,
        opponentColor: Color.RED,
      }),
    },
    roleRef: { current: null },
    quickMatchHostRef: { current: false },
    hostSymbolRef: { current: null },
    guestSymbolRef,
    hostDisplayName: "Host",
    hostColor: "blue" as never,
    setState: vi.fn(),
    update: vi.fn(),
    handleWsEvent: vi.fn(),
    handleHostData: vi.fn(),
    handleGuestData: vi.fn(),
    stopTimer: vi.fn(),
    rematchPendingRef,
    lastSyncReplyAtRef: { current: 0 },
    guestJoinedRef: { current: false },
    hostPendingSettingsRef,
    reconnectResetsRef: { current: { moveCount: -1 } },
    pendingGuestStateRef: { current: null as GameState | null },
    syncPendingRef: { current: false },
    waitingForHostTimeoutRef: { current: null },
    waitingForHostDeadlineAtRef: { current: null },
  };
  return { deps, guestSymbolRef };
}

describe("joinAsGuest rematch-flag reset", () => {
  // needs-work 2026-09-10 P2: rematchPendingRef was never reset by the
  // room-entry paths — a stray rematchAccept landing just after a room swap
  // would be honored against a game that never asked for one.

  it("F241: clears stale pending identity settings on room entry", () => {
    const rematchPendingRef = { current: false };
    const hostPendingSettingsRef = {
      current: { displayName: "OldHost" } as PlayerSettings,
    };
    joinAsGuest(
      lifecycleDeps(rematchPendingRef, hostPendingSettingsRef).deps,
      "ROOM42",
      "ws://127.0.0.1:1",
    );
    expect(hostPendingSettingsRef.current).toBeNull();
  });

  it("F252: guest resends join when the host reconnects and the game is still WAITING", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured: { handler?: (msg: { type: string }) => void } = {};
    vi.spyOn(RoomClient.prototype, "setMessageHandler").mockImplementation(
      (h) => {
        captured.handler = h;
      },
    );
    const send = vi
      .spyOn(RoomClient.prototype, "send")
      .mockReturnValue(true);
    buildRoomClient(deps, "ws://relay.test/room", "guest");
    // The F252 window: guest joined while the host was down — join fanned
    // out to zero peers, so the game never left WAITING.
    deps.stateRef.current = {
      ...deps.stateRef.current,
      gameStatus: GameStatus.WAITING,
    };
    send.mockClear();

    captured.handler?.({ type: "peer-reconnected" });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "join" }),
    );
  });

  it("guest resends join when the host seats for the first time and the game is still WAITING", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured: { handler?: (msg: { type: string }) => void } = {};
    vi.spyOn(RoomClient.prototype, "setMessageHandler").mockImplementation(
      (h) => {
        captured.handler = h;
      },
    );
    const send = vi
      .spyOn(RoomClient.prototype, "send")
      .mockReturnValue(true);
    buildRoomClient(deps, "ws://relay.test/room", "guest");
    // Same lost-join window as F252, first-seat shape: the matchmaking
    // allocation can leave the waiting host with no seat while the guest's
    // one-shot join fanned out to zero sockets. When the host then seats,
    // peer-joined is the signal the handshake can finally run.
    deps.stateRef.current = {
      ...deps.stateRef.current,
      gameStatus: GameStatus.WAITING,
    };
    send.mockClear();

    captured.handler?.({ type: "peer-joined" });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "join" }),
    );
  });

  it("an ACTIVE game does not resend join on peer-joined", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured: { handler?: (msg: { type: string }) => void } = {};
    vi.spyOn(RoomClient.prototype, "setMessageHandler").mockImplementation(
      (h) => {
        captured.handler = h;
      },
    );
    const send = vi
      .spyOn(RoomClient.prototype, "send")
      .mockReturnValue(true);
    buildRoomClient(deps, "ws://relay.test/room", "guest");
    send.mockClear();

    captured.handler?.({ type: "peer-joined" });
    expect(send).not.toHaveBeenCalled();
  });

  it("F252: an ACTIVE game does not resend join on peer-reconnected", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured: { handler?: (msg: { type: string }) => void } = {};
    vi.spyOn(RoomClient.prototype, "setMessageHandler").mockImplementation(
      (h) => {
        captured.handler = h;
      },
    );
    const send = vi
      .spyOn(RoomClient.prototype, "send")
      .mockReturnValue(true);
    buildRoomClient(deps, "ws://relay.test/room", "guest");
    send.mockClear();

    captured.handler?.({ type: "peer-reconnected" });
    expect(send).not.toHaveBeenCalled();
  });

  it("guest welcome mid-game wires sync_request BEFORE the auto join resend (combined reconnect path)", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured: {
      handler?: (msg: { type: string; [k: string]: unknown }) => void;
    } = {};
    vi.spyOn(RoomClient.prototype, "setMessageHandler").mockImplementation(
      (h) => {
        captured.handler = h;
      },
    );
    const send = vi
      .spyOn(RoomClient.prototype, "send")
      .mockReturnValue(true);
    // Wire the real relay-event path the composition root uses:
    // welcome → handleRelayEvent → requestSync → roomRef.send. The
    // message handler runs handleWsEvent BEFORE the auto-join send, so
    // the pull lands on the wire first — pin that order (review
    // 2026-10-03 P2).
    deps.handleWsEvent = (event) =>
      handleRelayEvent(
        {
          roomRef: deps.roomRef,
          stateRef: deps.stateRef,
          roleRef: deps.roleRef,
          quickMatchHostRef: deps.quickMatchHostRef,
          hostSymbolRef: deps.hostSymbolRef,
          guestSymbolRef: deps.guestSymbolRef,
          rematchPendingRef: deps.rematchPendingRef,
          reconnectResetsRef: { current: { moveCount: -1 } },
          pausedRef: { current: false },
          setState: deps.setState,
          commitHostState: vi.fn(),
          broadcastGameState: vi.fn(),
          requestSync: () =>
            deps.roomRef.current?.send({ type: "sync_request" }) ?? false,
          startTimer: vi.fn(),
          stopTimer: vi.fn(),
          clearRematchTimeout: vi.fn(),
          waitingForHostTimeoutRef: { current: null },
          waitingForHostDeadlineAtRef: { current: null },
        },
        event,
      );
    buildRoomClient(deps, "ws://relay.test/room", "guest");
    // Mid-game guest state — this welcome is a REconnect, not a join.
    deps.stateRef.current = {
      ...deps.stateRef.current,
      gameStatus: GameStatus.ACTIVE,
    };
    send.mockClear();

    captured.handler?.({ type: "welcome", role: "guest", opponent: { guestId: "h", displayName: "Host" } });

    const types = send.mock.calls.map(
      ([m]) => (m as { type: string }).type,
    );
    expect(types).toEqual(["sync_request", "join"]);
  });

  it("clears the sync-pull gate + throttle on room entry (review 2026-10-03 repair P2)", () => {
    // A new room must not inherit the previous room's joined flag (a
    // never-joined peer would be served snapshots) or its reply
    // cooldown (the first legitimate pull would be dropped).
    const { deps } = lifecycleDeps({ current: false });
    deps.guestJoinedRef.current = true;
    deps.lastSyncReplyAtRef.current = performance.now();

    joinAsGuest(deps, "ROOM42", "ws://127.0.0.1:1");

    expect(deps.guestJoinedRef.current).toBe(false);
    expect(performance.now() - deps.lastSyncReplyAtRef.current).toBeGreaterThanOrEqual(
      SYNC_REPLY_COOLDOWN_MS,
    );
  });

  it("startAsHost clears the sync-pull gate + throttle for the new room", () => {
    const { deps } = lifecycleDeps({ current: false });
    deps.guestJoinedRef.current = true;
    deps.lastSyncReplyAtRef.current = performance.now();

    startAsHost(deps, "ROOM42", "ws://127.0.0.1:1");

    expect(deps.guestJoinedRef.current).toBe(false);
    expect(performance.now() - deps.lastSyncReplyAtRef.current).toBeGreaterThanOrEqual(
      SYNC_REPLY_COOLDOWN_MS,
    );
  });

  it("startAsHost keeps host shape and assigns a distinct guest shape for both symbols", () => {
    const connectSpy = vi.spyOn(RoomClient.prototype, "connect").mockResolvedValue(undefined as never);
    try {
      for (const [randomValue, hostSymbol] of [
        [0.9, PlayerSymbol.O],
        [0.1, PlayerSymbol.X],
      ] as const) {
        const { deps } = lifecycleDeps({ current: false });
        deps.hostShape = SymbolShape.X;
        const randomSpy = vi.spyOn(Math, "random").mockReturnValue(randomValue);
        startAsHost(deps, "ROOM42", "ws://127.0.0.1:1");
        randomSpy.mockRestore();
        const state = deps.stateRef.current;
        const guestSymbol = hostSymbol === PlayerSymbol.X ? PlayerSymbol.O : PlayerSymbol.X;
        expect(state.players[hostSymbol].shape).toBe(SymbolShape.X);
        expect(state.players[guestSymbol].shape).not.toBe(state.players[hostSymbol].shape);
      }
    } finally {
      connectSpy.mockRestore();
    }
  });

  it("bounds absent guests only for quick-match hosts", () => {
    const { deps } = lifecycleDeps({ current: false });

    startAsHost(deps, "CREATE42", "ws://127.0.0.1:1");
    expect(deps.quickMatchHostRef.current).toBe(false);

    startAsHost(deps, "MATCH42", "ws://127.0.0.1:1", "slot-token");
    expect(deps.quickMatchHostRef.current).toBe(true);

    joinAsGuest(deps, "JOIN42", "ws://127.0.0.1:1");
    expect(deps.quickMatchHostRef.current).toBe(false);
  });

  it("F362: room entry re-arms the reconnect-reset budget alongside the other room-scoped refs", () => {
    // Same leak class as guestJoinedRef/lastSyncReplyAtRef: the budget is
    // keyed on moveCount which restarts each game — a budget consumed in
    // the old room's last round must not carry into the new room.
    const { deps } = lifecycleDeps({ current: false });
    deps.reconnectResetsRef.current.moveCount = 5;

    startAsHost(deps, "ROOM42", "ws://127.0.0.1:1");
    expect(deps.reconnectResetsRef.current.moveCount).toBe(-1);

    deps.reconnectResetsRef.current.moveCount = 7;
    joinAsGuest(deps, "ROOM43", "ws://127.0.0.1:1");
    expect(deps.reconnectResetsRef.current.moveCount).toBe(-1);
  });

  it("rejects an out-of-pattern roomId without constructing a RoomClient", () => {
    const { deps } = lifecycleDeps({ current: false });
    const connect = vi
      .spyOn(RoomClient.prototype, "connect")
      .mockResolvedValue(undefined as never);
    for (const roomId of ["ab", "has space", "a/b/cd", "room!", "x".repeat(65)]) {
      joinAsGuest(deps, roomId, "ws://127.0.0.1:1", "slot-token");
      expect(deps.roomRef.current).toBeNull();
      expect(deps.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "error",
          messageKey: "mm.enterRoom",
          canRetryReconnect: false,
        }),
      );
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it("clears a stale pending-rematch flag on room entry", () => {
    const rematchPendingRef = { current: true };
    joinAsGuest(lifecycleDeps(rematchPendingRef).deps, "ROOM42", "ws://127.0.0.1:1");
    expect(rematchPendingRef.current).toBe(false);
  });

  it("clears a stale guest symbol on room entry so a pre-join leave crowns nobody", () => {
    const { deps, guestSymbolRef } = lifecycleDeps({ current: false });
    joinAsGuest(deps, "ROOM42", "ws://127.0.0.1:1");
    expect(guestSymbolRef.current).toBeNull();
  });

  it("F275: resets the carried-over game state on room entry so a dead room's status cannot gate the new room", () => {
    const { deps } = lifecycleDeps({ current: false });
    deps.stateRef.roundMoves = [{ from: null, to: 0 }];
    deps.stateRef.current = {
      ...deps.stateRef.current,
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
    };

    joinAsGuest(deps, "ROOM42", "ws://127.0.0.1:1");

    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.WAITING);
    expect(deps.stateRef.current.winner).toBeNull();
    expect(deps.update).toHaveBeenCalledWith(
      expect.objectContaining({ gameState: deps.stateRef.current, roundMoves: [] }),
    );
  });

  it("F275: drops the carried-over optimistic snapshot on room entry — it could resurrect the same stale state via a stray Invalid move", () => {
    const { deps } = lifecycleDeps({ current: false });
    deps.pendingGuestStateRef.current = {
      ...deps.stateRef.current,
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
    };

    joinAsGuest(deps, "ROOM42", "ws://127.0.0.1:1");

    expect(deps.pendingGuestStateRef.current).toBeNull();
  });

  it("F618: an unanswered sync_request from the last room does not arm the next room's snapshot gate", () => {
    const { deps } = lifecycleDeps({ current: false });
    deps.syncPendingRef.current = true;

    joinAsGuest(deps, "ROOM42", "ws://127.0.0.1:1");

    expect(deps.syncPendingRef.current).toBe(false);
  });

  describe("disconnect message precedence (B2)", () => {
    // The guard had to tell "we disconnected because we left" apart from "the
    // relay told us why". It compared `message` to the English literal
    // "You left" — display copy, and translated — so in any other locale the
    // comparison never matched and the transport's generic message overwrote
    // the relay's specific peer-left reason.

    it("shows the localized generic line when the transport disconnects after our own leave, in Spanish", async () => {
      const { setLocale, t } = await import("@/i18n/language");
      setLocale("es");
      try {
        const { deps } = lifecycleDeps({ current: false });
        const captured = captureStatusHandler(deps);
        const afterLeave = {
          status: "disconnected",
          message: t("peer.youLeft"),
          leftBySelf: true,
        } as never;

        captured.status?.("disconnected", "La sala se cerró");

        const updater = (deps.setState as unknown as { mock: { calls: unknown[][] } })
          .mock.calls[0]?.[0] as (prev: never) => { message: string };
        const next = updater(afterLeave);
        expect(next.message).toBe(t("mm.disconnected"));
        expect(next.message).not.toContain("La sala");
      } finally {
        setLocale("en");
      }
    });

    it("does not let a generic disconnect overwrite a reason the relay already gave", () => {
      const { deps } = lifecycleDeps({ current: false });
      const captured = captureStatusHandler(deps);
      const relaySaid = {
        status: "disconnected",
        message: "El anfitrión cerró la sala",
        leftBySelf: false,
      } as never;

      captured.status?.("disconnected");

      const updater = (deps.setState as unknown as { mock: { calls: unknown[][] } })
        .mock.calls[0]?.[0] as (prev: never) => { message: string };
      expect(updater(relaySaid).message).toBe("El anfitrión cerró la sala");
    });
  });

  describe("disconnect retry affordance", () => {
    it("keeps the retry affordance when the transport gives up after reconnecting", () => {
      const { deps } = lifecycleDeps({ current: false });
      const captured = captureStatusHandler(deps);

      captured.status?.("reconnecting");
      captured.status?.("disconnected");

      const calls = (deps.setState as unknown as { mock: { calls: unknown[][] } })
        .mock.calls;
      const reconnecting = calls[0]?.[0] as (prev: never) => { status: string };
      const disconnected = calls[1]?.[0] as (
        prev: never,
      ) => { status: string; canRetryReconnect: boolean };

      const afterReconnect = reconnecting({
        status: "connected",
        message: "",
      } as never);
      expect(afterReconnect.status).toBe("reconnecting");

      const next = disconnected(afterReconnect as never);
      expect(next.status).toBe("disconnected");
      expect(next.canRetryReconnect).toBe(true);
    });

    it("does not offer a retry over a terminal reason the relay already gave", () => {
      const { deps } = lifecycleDeps({ current: false });
      const captured = captureStatusHandler(deps);
      const relaySaid = {
        status: "disconnected",
        message: "El anfitrión cerró la sala",
        leftBySelf: false,
        canRetryReconnect: false,
      } as never;

      captured.status?.("disconnected");

      const updater = (deps.setState as unknown as { mock: { calls: unknown[][] } })
        .mock.calls[0]?.[0] as (
        prev: never,
      ) => { message: string; canRetryReconnect: boolean };
      expect(updater(relaySaid).canRetryReconnect).toBe(false);
    });
  });
});

describe("closeRoomForReconnect", () => {
  function mockReconnectRoom() {
    const calls: string[] = [];
    const room = {
      send: vi.fn(() => {
        calls.push("send");
        return true;
      }),
      close: vi.fn(() => {
        calls.push("close");
      }),
      closeForReconnect: vi.fn(() => {
        calls.push("closeForReconnect");
      }),
      setMessageHandler: vi.fn(() => {
        calls.push("setMessageHandler");
      }),
      setStatusHandler: vi.fn(() => {
        calls.push("setStatusHandler");
      }),
    };
    return { room, calls };
  }

  it("nulls the ref, swaps both handlers for no-ops, then recycles — never send/close", () => {
    const { room, calls } = mockReconnectRoom();
    const ref = refFor(room);

    closeRoomForReconnect(ref);

    expect(calls).toEqual([
      "setMessageHandler",
      "setStatusHandler",
      "closeForReconnect",
    ]);
    expect(room.closeForReconnect).toHaveBeenCalledTimes(1);
    expect(ref.current).toBeNull();
  });

  it("nulls the ref before the synchronous close can emit a status", () => {
    const { room } = mockReconnectRoom();
    const ref = refFor(room);
    let refDuringClose: unknown = "unset";
    room.closeForReconnect.mockImplementation(() => {
      refDuringClose = ref.current;
    });

    closeRoomForReconnect(ref);

    expect(refDuringClose).toBeNull();
  });

  it("is a no-op on a null ref", () => {
    const ref = refFor(null);
    expect(() => closeRoomForReconnect(ref)).not.toThrow();
    expect(ref.current).toBeNull();
  });

  it("is not optional-chained: a client without closeForReconnect throws", () => {
    const room = {
      send: vi.fn(),
      close: vi.fn(),
      setMessageHandler: vi.fn(),
      setStatusHandler: vi.fn(),
    };
    const ref = refFor(room);

    expect(() => closeRoomForReconnect(ref)).toThrow();
    expect(ref.current).toBeNull();
  });
});

describe("a detached room client", () => {
  it("ignores a status event from a detached client", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured = captureHandlers(deps);

    deps.roomRef.current = null;
    captured.status?.("disconnected", "Reconnecting");

    expect(deps.setState).not.toHaveBeenCalled();
    expect(deps.handleWsEvent).not.toHaveBeenCalled();
  });

  it("ignores a message event from a detached client", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured = captureHandlers(deps);

    deps.roomRef.current = null;
    captured.message?.({ type: "peer-left" });

    expect(deps.handleWsEvent).not.toHaveBeenCalled();
    expect(deps.handleGuestData).not.toHaveBeenCalled();
  });

  it("still updates the state for the current client", () => {
    const { deps } = lifecycleDeps({ current: false });
    const captured = captureHandlers(deps);

    captured.status?.("disconnected");

    expect(deps.setState).toHaveBeenCalled();
  });
});
