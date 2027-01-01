import { describe, it, expect, vi, afterEach } from "vitest";
import {
  GameStatus,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  SymbolShape,
  TURN_DURATION_MS,
} from "@/game/constants";
import { freshGameState } from "@/game/logic";
import type { GameState } from "@/game/logic";
import type { RoomClient } from "@/lib/roomClient";
import { MAX_REPLAY_MOVES } from "@/lib/replayCode";
import { isPeerMessage } from "@/lib/peer.wire";
import type { PeerRoomState } from "./state";
import {
  acceptIncomingRematch,
  applyHostMove,
  handleHostMessage,
  SYNC_REPLY_COOLDOWN_MS,
  type HostProtocolDeps,
} from "./hostProtocol";

// Regression pins for the rematch deadline wiring — every path that
// resolves a pending host rematch request must clear its timeout.

// The throttle tests fake timers; never let the fake clock leak into
// the wall-clock assertions elsewhere in the file.
afterEach(() => {
  vi.useRealTimers();
});

function terminalGame(): GameState {
  return {
    ...freshGameState(),
    gameStatus: GameStatus.COMPLETED,
    winner: PlayerSymbol.X,
  };
}

function makeDeps(game: GameState) {
  let roomState = { gameState: game } as PeerRoomState;
  const deps: HostProtocolDeps = {
    stateRef: { current: game },
    roomRef: { current: { send: vi.fn() } as unknown as RoomClient },
    hostSymbolRef: { current: PlayerSymbol.X },
    rematchPendingRef: { current: true },
    // Fresh once-per-move reconnect-reset budget (relayEvents consumes
    // it; rematch must re-arm it for the new round).
    reconnectResetsRef: { current: { moveCount: -1 } },
    // One full window in the past — the same "disarmed" value
    // disarmSyncReplyThrottle writes, so pulls are answered immediately.
    lastSyncReplyAtRef: { current: -SYNC_REPLY_COOLDOWN_MS },
    // Most tests exercise the post-join surface — the flag flips on join.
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

it("resyncs both players' accepted moves, including a relocation, without rejected intents", () => {
  const { deps } = makeDeps({ ...freshGameState(), gameStatus: GameStatus.ACTIVE, variant: GameVariants.MOVE });
  for (const [host, guest] of [[0, 4], [7, 1], [5, 6]]) {
    applyHostMove(deps, host, PlayerSymbol.X);
    handleHostMessage(deps, { type: "move", index: guest });
  }
  applyHostMove(deps, 8, PlayerSymbol.X, 0);
  const roundMoves = [
    ...[0, 4, 7, 1, 5, 6].map((to) => ({ from: null, to })),
    { from: 0, to: 8 },
  ];
  handleHostMessage(deps, { type: "move", index: 8, from: 4 });
  handleHostMessage(deps, { type: "join", displayName: "Guest", guestId: "id", protocolVersion: 2 });
  handleHostMessage(deps, { type: "sync_request" });
  for (const type of ["gameUpdate", "joined", "state_snapshot"]) {
    expect(deps.roomRef.current?.send).toHaveBeenCalledWith(expect.objectContaining({ type, roundMoves }));
  }
});

it("sends history through the replay limit and omits partial or longer lists", () => {
  for (const [count, length] of [
    [2, 1],
    [MAX_REPLAY_MOVES, MAX_REPLAY_MOVES],
    [MAX_REPLAY_MOVES + 1, MAX_REPLAY_MOVES + 1],
  ]) {
    const { deps } = makeDeps({ ...terminalGame(), moveCount: count });
    deps.stateRef.roundMoves = Array(length).fill({ from: null, to: 0 });
    handleHostMessage(deps, { type: "sync_request" });
    const frame = vi.mocked(deps.roomRef.current!.send).mock.calls[0][0];
    if (count === MAX_REPLAY_MOVES) expect(frame).toHaveProperty("roundMoves", deps.stateRef.roundMoves);
    else expect(frame).not.toHaveProperty("roundMoves");
  }
});

describe("handleHostMessage sync_request (DST-04 reconnect contract)", () => {
  it("replies state_snapshot with the wire state (deadline stripped)", () => {
    const game = {
      ...terminalGame(),
      gameStatus: GameStatus.ACTIVE,
      winner: null,
      turnDeadlineAt: Date.now() + 5_000,
      turnTimeRemaining: 5_000,
    };
    const { deps } = makeDeps(game);

    handleHostMessage(deps, { type: "sync_request" });

    expect(deps.roomRef.current!.send).toHaveBeenCalledTimes(1);
    const frame = (deps.roomRef.current!.send as ReturnType<typeof vi.fn>)
      .mock.calls[0][0] as {
      type: string;
      gameState: GameState;
      symbol?: PlayerSymbol;
    };
    expect(frame.type).toBe("state_snapshot");
    expect(frame.symbol).toBe(PlayerSymbol.O);
    expect(frame.gameState.turnDeadlineAt).toBeUndefined();
    expect(frame.gameState.turnTimeRemaining).toBeGreaterThanOrEqual(0);
    // Read-only contract: host state is untouched by the request.
    expect(deps.stateRef.current).toBe(game);
  });

  it("does not reply while the room is still WAITING (pre-join pull)", () => {
    const game: GameState = {
      ...terminalGame(),
      gameStatus: GameStatus.WAITING,
      winner: null,
    };
    const { deps } = makeDeps(game);
    deps.guestJoinedRef.current = false; // real WAITING rooms are pre-join

    handleHostMessage(deps, { type: "sync_request" });

    expect(deps.roomRef.current!.send).not.toHaveBeenCalled();
  });

  it("refuses a never-joined peer even when the game is ACTIVE or COMPLETED", () => {
    // Status alone is not enough: it would let any peer pull the full GameState
    // (names, colors) with one sync_request.
    for (const gameStatus of [GameStatus.ACTIVE, GameStatus.COMPLETED]) {
      const game: GameState = {
        ...terminalGame(),
        gameStatus,
        winner: gameStatus === GameStatus.COMPLETED ? PlayerSymbol.X : null,
      };
      const { deps } = makeDeps(game);
      deps.guestJoinedRef.current = false;

      handleHostMessage(deps, { type: "sync_request" });

      expect(deps.roomRef.current!.send).not.toHaveBeenCalled();
      expect(deps.lastSyncReplyAtRef.current).toBe(-SYNC_REPLY_COOLDOWN_MS);
    }
  });

  it("a real join unlocks pulls — flag flips on the join path", () => {
    const game: GameState = {
      ...terminalGame(),
      gameStatus: GameStatus.WAITING,
      winner: null,
    };
    const { deps } = makeDeps(game);
    deps.guestJoinedRef.current = false;

    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
    });
    expect(deps.guestJoinedRef.current).toBe(true);

    (deps.roomRef.current!.send as ReturnType<typeof vi.fn>).mockClear();
    handleHostMessage(deps, { type: "sync_request" });

    const frame = (deps.roomRef.current!.send as ReturnType<typeof vi.fn>)
      .mock.calls[0][0] as { type: string };
    expect(frame.type).toBe("state_snapshot");
  });

  it("a mid-game join resync gets one fresh host deadline per move", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      moveCount: 2,
      turnTimeRemaining: 0,
      turnDeadlineAt: Date.now() - 5_000,
    };
    const { deps } = makeDeps(game);
    const before = Date.now();

    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
    });

    const reconciled = deps.stateRef.current;
    expect(reconciled).not.toBe(game);
    expect(reconciled.turnDeadlineAt).toBeGreaterThanOrEqual(
      before + TURN_DURATION_MS,
    );
    expect(reconciled.turnTimeRemaining).toBe(TURN_DURATION_MS);
    expect(deps.reconnectResetsRef.current.moveCount).toBe(2);

    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    const joined = send.mock.calls[0][0] as { type: string; gameState: GameState };
    expect(joined.type).toBe("joined");
    expect(joined.gameState.turnDeadlineAt).toBeUndefined();
    expect(joined.gameState.turnTimeRemaining).toBeGreaterThanOrEqual(
      TURN_DURATION_MS - 100,
    );
    expect(joined.gameState.turnTimeRemaining).toBeLessThanOrEqual(
      TURN_DURATION_MS,
    );

    const firstDeadline = reconciled.turnDeadlineAt;
    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
    });
    expect(deps.stateRef.current.turnDeadlineAt).toBe(firstDeadline);
  });

  it("a paused host join preserves frozen time without consuming the reset", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      moveCount: 2,
      turnTimeRemaining: 4_000,
      turnDeadlineAt: Date.now() - 5_000,
    };
    const { deps } = makeDeps(game);
    deps.pausedRef.current = true;

    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
    });

    expect(deps.stateRef.current).toBe(game);
    expect(deps.reconnectResetsRef.current.moveCount).toBe(-1);
  });

  it("a mid-game join resync resets the clock to the room's chosen duration", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      moveCount: 2,
      turnDurationMs: 20_000,
      turnTimeRemaining: 1_000,
      turnDeadlineAt: Date.now() - 5_000,
    };
    const { deps } = makeDeps(game);
    const before = Date.now();

    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
      protocolVersion: 2,
    });

    const reconciled = deps.stateRef.current;
    expect(reconciled.turnTimeRemaining).toBe(20_000);
    expect(reconciled.turnDeadlineAt).toBeGreaterThanOrEqual(before + 20_000);
    expect(reconciled.turnDeadlineAt).toBeLessThanOrEqual(
      Date.now() + 20_000 + 500,
    );
    expect(deps.reconnectResetsRef.current.moveCount).toBe(2);

    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    const joined = send.mock.calls[0][0] as { type: string; gameState: GameState };
    expect(joined.type).toBe("joined");
    expect(joined.gameState.turnTimeRemaining).toBeGreaterThan(TURN_DURATION_MS);
    expect(joined.gameState.turnTimeRemaining).toBeLessThanOrEqual(20_000);

    const firstDeadline = reconciled.turnDeadlineAt;
    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
      protocolVersion: 2,
    });
    expect(deps.stateRef.current.turnDeadlineAt).toBe(firstDeadline);
  });

  it("a mid-game join resync leaves a clockless room clock-free", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      moveCount: 2,
      turnDurationMs: null,
    };
    const { deps } = makeDeps(game);

    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
      protocolVersion: 2,
    });

    expect(deps.stateRef.current.turnDurationMs).toBeNull();
    expect(deps.stateRef.current.turnTimeRemaining).toBeUndefined();
    expect(deps.stateRef.current.turnDeadlineAt).toBeUndefined();
  });

  it("replies once the game is COMPLETED — the pull is the terminal catch-up", () => {
    // A guest that missed the terminal broadcast (dropped join resync)
    // has no other way to learn the game ended — refusing the pull
    // would leave it on an ACTIVE board forever.
    const { deps } = makeDeps(terminalGame());

    handleHostMessage(deps, { type: "sync_request" });

    expect(deps.roomRef.current!.send).toHaveBeenCalledTimes(1);
    const frame = (deps.roomRef.current!.send as ReturnType<typeof vi.fn>)
      .mock.calls[0][0] as { type: string; gameState: GameState };
    expect(frame.type).toBe("state_snapshot");
    expect(frame.gameState.gameStatus).toBe(GameStatus.COMPLETED);
  });

  it("throttles burst pulls — one snapshot per cooldown window", () => {
    // Fake timers drive the same clock the code reads (performance.now
    // is monotonic and vitest fakes it) — advancing time proves the
    // branch instead of rewinding the ref the code never reads.
    vi.useFakeTimers();
    const game = {
      ...terminalGame(),
      gameStatus: GameStatus.ACTIVE,
      winner: null,
    };
    const { deps } = makeDeps(game);

    handleHostMessage(deps, { type: "sync_request" });
    handleHostMessage(deps, { type: "sync_request" });
    handleHostMessage(deps, { type: "sync_request" });

    expect(deps.roomRef.current!.send).toHaveBeenCalledTimes(1);

    // After the cooldown the next pull is answered again.
    vi.advanceTimersByTime(SYNC_REPLY_COOLDOWN_MS);
    handleHostMessage(deps, { type: "sync_request" });

    expect(deps.roomRef.current!.send).toHaveBeenCalledTimes(2);
  });

  it("refused pulls leave the throttle clock untouched", () => {
    // A pull dropped by the join/status gates must not consume the
    // window — otherwise a refused attempt would delay the peer's next
    // legitimate pull.
    vi.useFakeTimers();
    const game: GameState = {
      ...terminalGame(),
      gameStatus: GameStatus.WAITING,
      winner: null,
    };
    const { deps } = makeDeps(game);
    const before = deps.lastSyncReplyAtRef.current;

    handleHostMessage(deps, { type: "sync_request" });

    expect(deps.roomRef.current!.send).not.toHaveBeenCalled();
    expect(deps.lastSyncReplyAtRef.current).toBe(before);
  });

  it("a processed join disarms the throttle — catch-up pull answered inside the old window", () => {
    // Cross-game starvation pin: a reply
    // sent <1s ago must not starve the reconnecting guest's first pull —
    // the join processing resets the window.
    vi.useFakeTimers();
    const game = {
      ...terminalGame(),
      gameStatus: GameStatus.ACTIVE,
      winner: null,
    };
    const { deps } = makeDeps(game);
    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;

    handleHostMessage(deps, { type: "sync_request" });
    expect(
      send.mock.calls.filter(
        ([f]) => (f as { type: string }).type === "state_snapshot",
      ),
    ).toHaveLength(1);

    // Mid-game join lands as a resync — the same tick, well inside the
    // 1s cooldown that just consumed a reply.
    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
    });
    handleHostMessage(deps, { type: "sync_request" });

    const snapshots = send.mock.calls.filter(
      ([f]) => (f as { type: string }).type === "state_snapshot",
    );
    expect(snapshots).toHaveLength(2);
  });

  it("a rematch reset disarms the throttle — post-rematch pull answered without waiting 1s", () => {
    // The reviewer's scenario: the terminal snapshot reply lands <1s
    // before the guest's catch-up pull on the rematched game. Without a
    // reset on rematchAccept the second pull is silently dropped.
    vi.useFakeTimers();
    const { deps } = makeDeps(terminalGame());
    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;

    handleHostMessage(deps, { type: "sync_request" });
    expect(
      send.mock.calls.filter(
        ([f]) => (f as { type: string }).type === "state_snapshot",
      ),
    ).toHaveLength(1);

    handleHostMessage(deps, { type: "rematchAccept" });
    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);

    // Same tick: the new game starts a fresh cooldown.
    handleHostMessage(deps, { type: "sync_request" });

    const snapshots = send.mock.calls.filter(
      ([f]) => (f as { type: string }).type === "state_snapshot",
    );
    expect(snapshots).toHaveLength(2);
  });
});

describe("handleHostMessage rematch deadline", () => {
  it("keeps the rematch gameStart valid when the host clears their name", () => {
    const game = terminalGame();
    game.players[PlayerSymbol.X].username = "Alice";
    game.players[PlayerSymbol.O].username = "Bob";
    const { deps } = makeDeps(game);
    deps.hostPendingSettingsRef.current = {
      displayName: "",
      color: game.players[PlayerSymbol.X].color,
      playerShape: game.players[PlayerSymbol.X].shape,
    };

    handleHostMessage(deps, { type: "rematchAccept" });

    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    const frame = send.mock.calls[0][0] as { type: string; gameState: GameState };
    expect(frame).toMatchObject({ type: "gameStart" });
    expect(Object.values(frame.gameState.players).map(({ username }) => username)).toContain("Alice");
    expect(isPeerMessage(frame)).toBe(true);
  });

  it("rematchAccept clears the pending flag, timeout and round history", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.stateRef.roundMoves = [{ from: null, to: 4 }];

    handleHostMessage(deps, { type: "rematchAccept" });

    expect(getRoom().roundMoves).toEqual([]);
    expect(deps.roomRef.current?.send).toHaveBeenCalledWith(expect.objectContaining({ type: "gameStart", roundMoves: [] }));
    expect(deps.rematchPendingRef.current).toBe(false);
    expect(deps.clearRematchTimeout).toHaveBeenCalledOnce();
  });

  it("rematch reset keeps host shape and gives guest a distinct shape when shapes collide", () => {
    const game = terminalGame();
    game.players[PlayerSymbol.X].shape = SymbolShape.X;
    game.players[PlayerSymbol.O].shape = SymbolShape.X;
    const { deps } = makeDeps(game);
    deps.hostPendingSettingsRef.current = {
      displayName: "Host",
      color: game.players[PlayerSymbol.X].color,
      playerShape: SymbolShape.X,
    };
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.9);
    try {
      handleHostMessage(deps, { type: "rematchAccept" });
    } finally {
      randomSpy.mockRestore();
    }

    const reset = deps.stateRef.current;
    const hostSymbol = deps.hostSymbolRef.current!;
    const guestSymbol = hostSymbol === PlayerSymbol.X ? PlayerSymbol.O : PlayerSymbol.X;
    expect(reset.players[hostSymbol].shape).toBe(SymbolShape.X);
    expect(reset.players[guestSymbol].shape).not.toBe(reset.players[hostSymbol].shape);

    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    const frame = send.mock.calls[0][0] as { type: string; gameState: GameState };
    expect(frame.type).toBe("gameStart");
    expect(frame.gameState.players[hostSymbol].shape).toBe(SymbolShape.X);
    expect(frame.gameState.players[guestSymbol].shape).not.toBe(frame.gameState.players[hostSymbol].shape);
  });

  it("rematchAccept re-arms the reconnect-reset budget for the new round", () => {
    // The once-per-move full-deadline reset on reconnect is keyed on
    // moveCount, which restarts at 0 every round. A budget consumed in
    // round one must not survive into round two, or a reconnect at the
    // same moveCount gets no reset and the next tick can force a move.
    const { deps } = makeDeps(terminalGame());
    deps.reconnectResetsRef.current.moveCount = 5; // consumed in round one

    handleHostMessage(deps, { type: "rematchAccept" });

    expect(deps.reconnectResetsRef.current.moveCount).toBe(-1);
  });

  it("rematchDecline clears the pending flag + timeout", () => {
    const { deps } = makeDeps(terminalGame());

    handleHostMessage(deps, { type: "rematchDecline" });

    expect(deps.rematchPendingRef.current).toBe(false);
    expect(deps.clearRematchTimeout).toHaveBeenCalledOnce();
  });

  it("a stray rematchDecline with no pending request writes nothing", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.rematchPendingRef.current = false;
    const before = getRoom().message;

    handleHostMessage(deps, { type: "rematchDecline" });

    expect(getRoom().message).toBe(before);
    expect(deps.clearRematchTimeout).not.toHaveBeenCalled();
  });

  it("leave clears the pending flag + timeout", () => {
    const { deps } = makeDeps(terminalGame());

    handleHostMessage(deps, { type: "leave" });

    expect(deps.rematchPendingRef.current).toBe(false);
    expect(deps.clearRematchTimeout).toHaveBeenCalledOnce();
  });

  it("leave during WAITING does not crown a phantom host win", () => {
    const waiting: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.WAITING,
    };
    const { deps, getRoom } = makeDeps(waiting);

    handleHostMessage(deps, { type: "leave" });

    expect(getRoom().status).toBe("disconnected");
    expect(getRoom().gameState.winner).toBeNull();
    expect(getRoom().gameState.gameStatus).toBe(GameStatus.WAITING);
  });

  it("the guest's leave ends the room — there is no socket left to reconnect", () => {
    const { deps, getRoom } = makeDeps(terminalGame());

    handleHostMessage(deps, { type: "leave" });

    expect(getRoom().status).toBe("disconnected");
    expect(getRoom().canRetryReconnect).toBe(false);
  });
});

describe("handleHostMessage invalid guest move", () => {
  // The relay RESERVES the `error` frame type for itself and answers a
  // client-sent one back to the sender, so the host can never deliver a
  // rejection to the guest. It resyncs with an authoritative gameUpdate
  // instead; the guest detects a non-landing move by comparing moveCount
  // against its own rollback snapshot. Sending `error` here would look
  // correct in a unit test and diverge both boards in production.
  it("resyncs the guest with the authoritative state so its move is withdrawn", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      currentPlayer: PlayerSymbol.X, // host's turn — a guest move is illegal
    };
    const { deps } = makeDeps(game);

    handleHostMessage(deps, { type: "move", index: 0 });

    expect(deps.stateRef.current).toBe(game);
    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    expect(send).toHaveBeenCalledTimes(1);
    const frame = send.mock.calls[0][0] as { type: string; gameState: GameState };
    expect(frame.type).toBe("gameUpdate");
    expect(frame.gameState.moveCount).toBe(0);
    expect(frame.gameState.board).toEqual(game.board);
  });

  it("does not resync the guest for the host's own rejected move", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      currentPlayer: PlayerSymbol.O, // guest's turn — host move is illegal
    };
    const { deps } = makeDeps(game);

    applyHostMove(deps, 0, PlayerSymbol.X);

    expect(deps.stateRef.current).toBe(game);
    expect(deps.roomRef.current?.send).not.toHaveBeenCalled();
  });
});

describe("handleHostMessage pre-join move gate", () => {
  it("drops a move frame from a peer that never joined", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      currentPlayer: PlayerSymbol.O,
    };
    const { deps } = makeDeps(game);
    deps.guestJoinedRef.current = false;

    handleHostMessage(deps, { type: "move", index: 0 });

    expect(deps.stateRef.current).toBe(game);
    expect(deps.roomRef.current?.send).not.toHaveBeenCalled();
  });

  it("drops the frame silently instead of resyncing an unjoined peer", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      currentPlayer: PlayerSymbol.X,
    };
    const { deps } = makeDeps(game);
    deps.guestJoinedRef.current = false;

    handleHostMessage(deps, { type: "move", index: 0 });

    expect(deps.stateRef.current).toBe(game);
    expect(deps.roomRef.current?.send).not.toHaveBeenCalled();
  });

  it("applies a joined guest's move once the join has landed", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.WAITING,
    };
    const { deps } = makeDeps(game);
    deps.guestJoinedRef.current = false;

    handleHostMessage(deps, { type: "join", displayName: "guest", guestId: "g-1" });
    applyHostMove(deps, 0, PlayerSymbol.X);
    handleHostMessage(deps, { type: "move", index: 4 });

    expect(deps.stateRef.current.board[4]).toBe(PlayerSymbol.O);
  });
});

// A paused host froze its clock on purpose; accepting a move while frozen
// would restart the turn at a full TURN_DURATION_MS and hand the guest free
// time. sendMove gates the host's own clicks on pausedRef; this is the same
// gate for moves arriving over the wire.
describe("applyHostMove pause gate (F225 host half)", () => {
  it("ignores an inbound guest move while a mid-game overlay has frozen the clock", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      currentPlayer: PlayerSymbol.O,
    };
    const { deps } = makeDeps(game);
    deps.pausedRef.current = true;

    handleHostMessage(deps, { type: "move", index: 0 });

    expect(deps.stateRef.current).toBe(game);
    expect(deps.roomRef.current?.send).not.toHaveBeenCalled();
  });

  it("still applies the guest's move once the overlay closes", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      currentPlayer: PlayerSymbol.O,
    };
    const { deps } = makeDeps(game);
    deps.pausedRef.current = false;

    handleHostMessage(deps, { type: "move", index: 0 });

    expect(deps.stateRef.current.board[0]).toBe(PlayerSymbol.O);
    expect(deps.stateRef.current.turnDeadlineAt).toBeDefined();
  });
});

describe("handleHostMessage unassigned host symbol", () => {
  it("resyncs a guest move instead of dropping it silently", () => {
    const game: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      currentPlayer: PlayerSymbol.O,
    };
    const { deps } = makeDeps(game);
    deps.hostSymbolRef.current = null;

    handleHostMessage(deps, { type: "move", index: 0 });

    expect(deps.stateRef.current).toBe(game);
    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0][0] as { type: string }).type).toBe("gameUpdate");
  });

  it("resyncs a guest join instead of leaving it waiting on `joined` forever", () => {
    const { deps } = makeDeps(freshGameState());
    deps.hostSymbolRef.current = null;

    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
    });

    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    expect(send).toHaveBeenCalledTimes(1);
    expect((send.mock.calls[0][0] as { type: string }).type).toBe("gameUpdate");
  });
});

// Either side asks, the other is prompted, and the host still owns the reset.
describe("handleHostMessage guest-initiated rematch", () => {
  it("prompts the host when the guest asks for a rematch", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.rematchPendingRef.current = false;

    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    expect(getRoom().rematchIncoming).toBe(true);
    expect(getRoom().message).toContain("wants a rematch");
    // The host is the one who resets, so it does not accept on the wire yet.
    expect(deps.roomRef.current?.send).not.toHaveBeenCalled();
  });

  it("names the role-derived sender instead of the claimed requesterSymbol", () => {
    const game = terminalGame();
    game.players[PlayerSymbol.X].username = "Host";
    game.players[PlayerSymbol.O].username = "Guest";
    const { deps, getRoom } = makeDeps(game);
    deps.rematchPendingRef.current = false;

    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.X,
    });

    expect(getRoom().rematchIncoming).toBe(true);
    expect(getRoom().message).toContain("Guest");
    expect(getRoom().message).not.toContain("Host");
  });

  it("ignores a rematch request while the host symbol is unassigned", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.rematchPendingRef.current = false;
    deps.hostSymbolRef.current = null;

    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    expect(getRoom().rematchIncoming).toBeFalsy();
  });

  it("ignores a guest request while the game is still running", () => {
    const { deps, getRoom } = makeDeps({
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      winner: null,
    });
    deps.rematchPendingRef.current = false;

    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    expect(getRoom().rematchIncoming).toBeFalsy();
    // No prompt text was written either.
    expect(getRoom().message).toBeUndefined();
  });

  it("ignores a rematch request from a peer that never joined", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.rematchPendingRef.current = false;
    deps.guestJoinedRef.current = false;

    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    expect(getRoom().rematchIncoming).toBeFalsy();
  });

  it("does not overwrite a prompt the host is already showing", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.rematchPendingRef.current = false;

    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });
    const first = getRoom().message;
    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    expect(getRoom().message).toBe(first);
    expect(getRoom().rematchIncoming).toBe(true);
  });

  it("clears the prompt when the guest withdraws the request", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.rematchPendingRef.current = false;
    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });
    expect(getRoom().rematchIncoming).toBe(true);

    handleHostMessage(deps, { type: "rematchCancel" });

    expect(getRoom().rematchIncoming).toBe(false);
    expect(getRoom().message).toContain("withdrawn");
  });

  it("resets the game and announces it when the host accepts", () => {
    const { deps, getRoom } = makeDeps(terminalGame());
    deps.rematchPendingRef.current = false;
    handleHostMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    acceptIncomingRematch(deps);

    expect(deps.stateRef.current.winner).toBeNull();
    expect(deps.stateRef.current.gameStatus).not.toBe(GameStatus.COMPLETED);
    expect(getRoom().rematchIncoming).toBe(false);
    expect(deps.roomRef.current?.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "gameStart" }),
    );
  });

  it("refuses to accept while the game is still in progress", () => {
    const { deps } = makeDeps({
      ...freshGameState(),
      gameStatus: GameStatus.ACTIVE,
      winner: null,
    });

    acceptIncomingRematch(deps);

    expect(deps.stateRef.current.winner).toBeNull();
    expect(deps.roomRef.current?.send).not.toHaveBeenCalled();
  });
});

describe("the rematch host name is sanitized before it reaches the next match", () => {
  const namedGame = (): GameState => {
    const game = freshGameState();
    game.players[PlayerSymbol.X] = { ...game.players[PlayerSymbol.X], username: "Host" };
    game.players[PlayerSymbol.O] = { ...game.players[PlayerSymbol.O], username: "Guest" };
    return { ...game, gameStatus: GameStatus.COMPLETED, winner: PlayerSymbol.X };
  };
  const pendingFor = (displayName: string) => ({
    displayName,
    color: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
    playerShape: PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
  });

  it("a cleared pending name falls back to the current username, not the empty string", () => {
    const { deps } = makeDeps(namedGame());
    deps.hostPendingSettingsRef.current = pendingFor("");

    handleHostMessage(deps, { type: "rematchAccept" });

    const names = [
      deps.stateRef.current.players[PlayerSymbol.X].username,
      deps.stateRef.current.players[PlayerSymbol.O].username,
    ];
    expect(names).toContain("Host");
    expect(names).toContain("Guest");
  });

  it("invisible padding and whitespace runs are normalized into the next match (join-path parity)", () => {
    const { deps } = makeDeps(namedGame());
    deps.hostPendingSettingsRef.current = pendingFor("  Zoe\u200B\t B ");

    handleHostMessage(deps, { type: "rematchAccept" });

    const names = [
      deps.stateRef.current.players[PlayerSymbol.X].username,
      deps.stateRef.current.players[PlayerSymbol.O].username,
    ];
    expect(names).toContain("Zoe B");
  });
});

describe("host round-tagged state frames", () => {
  it("tags the first join reply and subsequent host state frames with round 1", () => {
    const waiting: GameState = {
      ...freshGameState(),
      gameStatus: GameStatus.WAITING,
      winner: null,
    };
    const { deps, getRoom } = makeDeps(waiting);
    deps.guestJoinedRef.current = false;

    handleHostMessage(deps, {
      type: "join",
      displayName: "guest",
      guestId: "g-1",
      protocolVersion: 2,
    });

    expect(deps.stateRef.round).toBe(1);
    expect(getRoom().round).toBe(1);
    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    const joined = send.mock.calls.map(([frame]) => frame as { type: string; round?: number });
    expect(joined.find((frame) => frame.type === "joined")?.round).toBe(1);
    expect(joined.find((frame) => frame.type === "gameStart")?.round).toBe(1);

    handleHostMessage(deps, { type: "sync_request" });
    handleHostMessage(deps, { type: "move", index: 0 });

    const frames = send.mock.calls.map(([frame]) => frame as { type: string; round?: number });
    expect(frames.find((frame) => frame.type === "state_snapshot")?.round).toBe(1);
    expect(frames.find((frame) => frame.type === "gameUpdate")?.round).toBe(1);
  });

  it("increments the round on the rematch gameStart, including after an untagged legacy round", () => {
    for (const [initialRound, expectedRound] of [[1, 2], [undefined, 2], [4, 5]] as const) {
      const { deps, getRoom } = makeDeps(terminalGame());
      deps.stateRef.round = initialRound;

      handleHostMessage(deps, { type: "rematchAccept" });

      expect(deps.stateRef.round).toBe(expectedRound);
      expect(getRoom().round).toBe(expectedRound);
      const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
      const frame = send.mock.calls[0][0] as { type: string; round?: number };
      expect(frame).toMatchObject({ type: "gameStart", round: expectedRound });
    }
  });

  it("keeps a resumed round on host state frames", () => {
    const { deps } = makeDeps(terminalGame());
    deps.stateRef.round = 4;

    handleHostMessage(deps, { type: "sync_request" });

    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    expect((send.mock.calls[0][0] as { round?: number }).round).toBe(4);
  });
});

describe("host untagged legacy round", () => {
  it("omits the round field while the host round is undefined", () => {
    const { deps } = makeDeps(terminalGame());

    handleHostMessage(deps, { type: "sync_request" });

    const send = deps.roomRef.current!.send as ReturnType<typeof vi.fn>;
    expect(send.mock.calls[0][0]).not.toHaveProperty("round");
  });
});
