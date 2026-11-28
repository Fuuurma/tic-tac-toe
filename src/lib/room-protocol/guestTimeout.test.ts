import { describe, expect, it, vi } from "vitest";
import {
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
} from "@/game/constants";
import { createInitialGameState } from "@/game/logic";
import type { GameState } from "@/game/logic";
import type { PeerRoomState } from "./state";
import { handleGuestMessage, type GuestProtocolDeps } from "./guestProtocol";

function baseGame(overrides: Partial<GameState> = {}): GameState {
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

function wireGame(overrides: Partial<GameState> = {}): GameState {
  return baseGame({
    turnDeadlineAt: undefined,
    turnTimeRemaining: 7_000,
    ...overrides,
  });
}

function liveGame(overrides: Partial<GameState> = {}): GameState {
  return baseGame({
    gameStatus: GameStatus.ACTIVE,
    winner: null,
    board: [
      PlayerSymbol.X,
      null,
      null,
      null,
      PlayerSymbol.O,
      null,
      null,
      null,
      null,
    ],
    moves: { X: [0], O: [4] },
    moveCount: 2,
    lastMoveIndex: 4,
    currentPlayer: PlayerSymbol.X,
    ...overrides,
  });
}

function makeDeps(game: GameState, roomInit: Partial<PeerRoomState> = {}) {
  let roomState = {
    gameState: game,
    status: "connected",
    message: "",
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

describe("handleGuestMessage gameUpdate timeoutName", () => {
  it("sets the peer.timeout notice naming the timed-out player", () => {
    const { deps, getRoom } = makeDeps(liveGame());

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: wireGame({ moveCount: 3 }),
      timeoutName: "Ada",
    });

    expect(getRoom().messageKey).toBe("peer.timeout");
    expect(getRoom().messageVars).toEqual({ name: "Ada" });
    expect(getRoom().message).toBe("Ada ran out of time");
    expect(getRoom().gameState.moveCount).toBe(3);
    expect(deps.pendingGuestStateRef.current).toBeNull();
  });

  it("keeps the cleared-message behaviour when timeoutName is absent", () => {
    const { deps, getRoom } = makeDeps(liveGame(), {
      message: "previous notice",
    });

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: wireGame({ moveCount: 3 }),
    });

    expect(getRoom().messageKey).toBeNull();
    expect(getRoom().message).toBe("");
    expect(getRoom().gameState.moveCount).toBe(3);
  });

  it("still reports a rejected optimistic move when no timeout fired", () => {
    const { deps, getRoom } = makeDeps(liveGame());
    deps.pendingGuestStateRef.current = baseGame({ moveCount: 2 });

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: wireGame({ moveCount: 2 }),
    });

    expect(getRoom().messageKey).toBe("peer.moveRejected");
  });
});
