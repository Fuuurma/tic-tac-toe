import { describe, it, expect, vi, afterEach } from "vitest";
import {
  GameStatus,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import { createInitialGameState, makeMove } from "@/game/logic";
import type { GameState } from "@/game/logic";
import { GameModes } from "@/game/constants";
import { Color } from "@/game/constants";
import type { RoomClient } from "@/lib/roomClient";
import type { PeerRoomState } from "./state";
import {
  handleHostMessage,
  SYNC_REPLY_COOLDOWN_MS,
  type HostProtocolDeps,
} from "./hostProtocol";

afterEach(() => {
  vi.useRealTimers();
});

const waitingRoom = (variant?: "MOVE", turnDurationMs?: number): GameState => {
  const state = createInitialGameState({
    gameMode: GameModes.ONLINE,
    variant: variant === "MOVE" ? GameVariants.MOVE : GameVariants.VANISH,
    turnDurationMs,
    playerXName: "Host",
    playerOName: "Waiting for opponent",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    humanSymbol: PlayerSymbol.X,
  });
  state.gameStatus = GameStatus.WAITING;
  return state;
};

function makeDeps(game: GameState) {
  let roomState = { gameState: game } as PeerRoomState;
  const deps: HostProtocolDeps = {
    stateRef: { current: game },
    roomRef: { current: { send: vi.fn() } as unknown as RoomClient },
    hostSymbolRef: { current: PlayerSymbol.X },
    rematchPendingRef: { current: false },
    reconnectResetsRef: { current: { moveCount: -1 } },
    lastSyncReplyAtRef: { current: -SYNC_REPLY_COOLDOWN_MS },
    guestJoinedRef: { current: false },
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
  return deps;
}

const join = (protocolVersion?: number) => ({
  type: "join" as const,
  displayName: "guest",
  guestId: "g-1",
  ...(protocolVersion === undefined ? {} : { protocolVersion }),
});

const sentTypes = (deps: HostProtocolDeps): string[] =>
  (deps.roomRef.current!.send as ReturnType<typeof vi.fn>).mock.calls.map(
    (call) => (call[0] as { type: string }).type,
  );

describe("join compatibility gate", () => {
  it("refuses a v1 guest in a MOVE room with joinRefused + leave and never seats it", () => {
    const deps = makeDeps(waitingRoom("MOVE"));

    handleHostMessage(deps, join());

    expect(sentTypes(deps)).toEqual(["joinRefused", "leave"]);
    expect(deps.guestJoinedRef.current).toBe(false);
    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.WAITING);
  });

  it("refuses an explicit protocolVersion 1 the same way", () => {
    const deps = makeDeps(waitingRoom("MOVE"));

    handleHostMessage(deps, join(1));

    expect(sentTypes(deps)).toEqual(["joinRefused", "leave"]);
    expect(deps.guestJoinedRef.current).toBe(false);
  });

  it("seats a v2 guest in a MOVE room", () => {
    const deps = makeDeps(waitingRoom("MOVE"));

    handleHostMessage(deps, join(2));

    const types = sentTypes(deps);
    expect(types).toContain("joined");
    expect(types).toContain("gameStart");
    expect(deps.guestJoinedRef.current).toBe(true);
  });

  it("still seats a v1 guest in a legacy VANISH room", () => {
    const deps = makeDeps(waitingRoom());

    handleHostMessage(deps, join());

    const types = sentTypes(deps);
    expect(types).toContain("joined");
    expect(types).toContain("gameStart");
    expect(deps.guestJoinedRef.current).toBe(true);
  });

  it("a rematch in a MOVE room keeps the MOVE variant", () => {
    let state = createInitialGameState({
      gameMode: GameModes.ONLINE,
      variant: GameVariants.MOVE,
      playerXName: "Host",
      playerOName: "Guest",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
    });
    for (const index of [0, 3, 1, 4, 2]) {
      const next = makeMove(state, index);
      if (!next) throw new Error("seed moves must be legal");
      state = next;
    }
    const deps = makeDeps(state);
    deps.guestJoinedRef.current = true;
    deps.rematchPendingRef.current = true;

    handleHostMessage(deps, { type: "rematchAccept" });

    expect(deps.stateRef.current.variant).toBe(GameVariants.MOVE);
    expect(deps.stateRef.current.moveCount).toBe(0);
  });

  it("refuses a v1 guest in a 5-second room", () => {
    const deps = makeDeps(waitingRoom(undefined, 5_000));

    handleHostMessage(deps, join());

    expect(sentTypes(deps)).toEqual(["joinRefused", "leave"]);
    expect(deps.guestJoinedRef.current).toBe(false);
  });

  it("refuses a v1 guest in a 20-second room", () => {
    const deps = makeDeps(waitingRoom(undefined, 20_000));

    handleHostMessage(deps, join(1));

    expect(sentTypes(deps)).toEqual(["joinRefused", "leave"]);
  });

  it("seats a v2 guest in a 20-second room", () => {
    const deps = makeDeps(waitingRoom(undefined, 20_000));

    handleHostMessage(deps, join(2));

    expect(sentTypes(deps)).toContain("joined");
    expect(deps.guestJoinedRef.current).toBe(true);
    expect(deps.stateRef.current.turnDurationMs).toBe(20_000);
  });

  it("seats a v1 guest in an explicit 10-second room — the legacy default", () => {
    const deps = makeDeps(waitingRoom(undefined, 10_000));

    handleHostMessage(deps, join());

    expect(sentTypes(deps)).toContain("joined");
    expect(deps.guestJoinedRef.current).toBe(true);
  });

  it("a rematch keeps the room's turn budget", () => {
    let state = createInitialGameState({
      gameMode: GameModes.ONLINE,
      variant: GameVariants.VANISH,
      turnDurationMs: 20_000,
      playerXName: "Host",
      playerOName: "Guest",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
    });
    for (const index of [0, 3, 1, 4, 2]) {
      const next = makeMove(state, index);
      if (!next) throw new Error("seed moves must be legal");
      state = next;
    }
    const deps = makeDeps(state);
    deps.guestJoinedRef.current = true;
    deps.rematchPendingRef.current = true;

    handleHostMessage(deps, { type: "rematchAccept" });

    expect(deps.stateRef.current.turnDurationMs).toBe(20_000);
  });
});
