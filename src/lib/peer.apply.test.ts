import { describe, expect, it } from "vitest";
import { Color, GameModes, GameStatus, PlayerSymbol, SymbolShape } from "@/game/constants";
import { createInitialGameState } from "@/game/logic";
import {
  applyAuthorizedMove,
  applyForfeitIfActive,
  applyHostGuestJoin,
  chooseGuestShape,
  peerLeftUserMessage,
} from "./peer.apply";

// The pure transitions: message in, new state out.

const onlineState = () => {
  const state = createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "Host",
    playerOName: "Guest",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });
  return state;
};

describe("applyAuthorizedMove", () => {
  it("allows the host to play X on the host turn", () => {
    const next = applyAuthorizedMove(onlineState(), 0, PlayerSymbol.X);
    expect(next?.board[0]).toBe(PlayerSymbol.X);
  });

  it("rejects a guest trying to play the host turn", () => {
    expect(applyAuthorizedMove(onlineState(), 0, PlayerSymbol.O)).toBeNull();
  });

  it("rejects malformed move indices", () => {
    expect(applyAuthorizedMove(onlineState(), Number.NaN, PlayerSymbol.X)).toBeNull();
    expect(applyAuthorizedMove(onlineState(), 1.5, PlayerSymbol.X)).toBeNull();
  });
});

describe("applyHostGuestJoin", () => {
  const waitingHostState = () => {
    const state = createInitialGameState({
      gameMode: GameModes.ONLINE,
      playerXName: "Host",
      playerOName: "Waiting for opponent",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
    });
    state.gameStatus = GameStatus.WAITING;
    return state;
  };

  it("starts the match when the host is still waiting", () => {
    const result = applyHostGuestJoin(waitingHostState(), PlayerSymbol.X, {
      displayName: "Guest",
      preferredColor: Color.RED,
    });
    expect(result.kind).toBe("accepted");
    expect(result.gameState.gameStatus).toBe(GameStatus.ACTIVE);
    expect(result.gameState.players[PlayerSymbol.O].username).toBe("Guest");
    expect(result.guestSymbol).toBe(PlayerSymbol.O);
  });

  it("resyncs without resetting an in-progress board", () => {
    const first = applyHostGuestJoin(waitingHostState(), PlayerSymbol.X, {
      displayName: "Guest",
      preferredColor: Color.RED,
    });
    const afterMove = applyAuthorizedMove(first.gameState, 0, PlayerSymbol.X);
    expect(afterMove).not.toBeNull();
    const result = applyHostGuestJoin(afterMove!, PlayerSymbol.X, {
      displayName: "Intruder",
      preferredColor: Color.GREEN,
    });
    expect(result.kind).toBe("resync");
    expect(result.gameState.board[0]).toBe(PlayerSymbol.X);
    expect(result.gameState.players[PlayerSymbol.O].username).toBe("Guest");
  });

  it("resync payload drops the stale deadline and clamps remaining time (ARCHITECTURE.md \"Resync and rollback\")", () => {
    const first = applyHostGuestJoin(waitingHostState(), PlayerSymbol.X, {
      displayName: "Guest",
      preferredColor: Color.RED,
    });
    const afterMove = applyAuthorizedMove(first.gameState, 0, PlayerSymbol.X);
    expect(afterMove).not.toBeNull();
    // turnDeadlineAt far in the past relative to the host `now`.
    const staleState = {
      ...afterMove!,
      turnDeadlineAt: 1_000,
      turnTimeRemaining: undefined,
    };
    const result = applyHostGuestJoin(
      staleState,
      PlayerSymbol.X,
      { displayName: "Returning", preferredColor: Color.RED },
      5_000,
    );
    expect(result.kind).toBe("resync");
    // Host keeps its own live state untouched...
    expect(result.gameState.turnDeadlineAt).toBe(1_000);
    // ...while the wire payload strips the deadline and clamps the
    // remaining time at 0.
    expect(result.wireGameState.turnDeadlineAt).toBeUndefined();
    expect(result.wireGameState.turnTimeRemaining).toBe(0);
  });

  it("resync payload carries live remaining time from the host clock", () => {
    const first = applyHostGuestJoin(waitingHostState(), PlayerSymbol.X, {
      displayName: "Guest",
      preferredColor: Color.RED,
    });
    const afterMove = applyAuthorizedMove(first.gameState, 0, PlayerSymbol.X);
    expect(afterMove).not.toBeNull();
    const liveState = {
      ...afterMove!,
      turnDeadlineAt: 12_000,
    };
    const result = applyHostGuestJoin(
      liveState,
      PlayerSymbol.X,
      { displayName: "Returning", preferredColor: Color.RED },
      5_000,
    );
    expect(result.kind).toBe("resync");
    // Host keeps its own live state untouched...
    expect(result.gameState.turnDeadlineAt).toBe(12_000);
    // ...while the wire payload strips the deadline and preserves the
    // remaining time computed from the host clock.
    expect(result.wireGameState.turnDeadlineAt).toBeUndefined();
    expect(result.wireGameState.turnTimeRemaining).toBe(7_000);
  });
});

describe("peerLeftUserMessage", () => {
  it("keeps reconnect copy for a transient disconnect", () => {
    expect(peerLeftUserMessage("host", "disconnect")).toBe(
      "Opponent disconnected. Reconnecting…",
    );
    expect(peerLeftUserMessage("guest", "disconnect")).toBe(
      "Host disconnected. Reconnecting…",
    );
  });

  it("distinguishes a voluntary close from a reconnect timeout", () => {
    expect(peerLeftUserMessage("host", "closed")).toBe("Opponent left the room");
    expect(peerLeftUserMessage("host", "expired")).toBe(
      "Opponent did not reconnect in time",
    );
    expect(peerLeftUserMessage("guest", "closed")).toBe("Host left the room");
    expect(peerLeftUserMessage("guest", "expired")).toBe("Host did not reconnect in time");
  });
});

describe("applyForfeitIfActive", () => {
  it("crowns the survivor only while the match is ACTIVE", () => {
    const ended = applyForfeitIfActive(onlineState(), PlayerSymbol.O);
    expect(ended.winner).toBe(PlayerSymbol.O);
    expect(ended.gameStatus).toBe(GameStatus.COMPLETED);
  });

  it("does not mint a winner while the room is still WAITING (F146)", () => {
    const waiting = { ...onlineState(), gameStatus: GameStatus.WAITING };
    const ended = applyForfeitIfActive(waiting, PlayerSymbol.X);
    expect(ended).toBe(waiting);
    expect(ended.winner).toBeNull();
  });

  it("keeps an already-recorded winner", () => {
    const finished = {
      ...onlineState(),
      winner: PlayerSymbol.O,
      gameStatus: GameStatus.COMPLETED,
    };
    expect(applyForfeitIfActive(finished, PlayerSymbol.X)).toBe(finished);
  });

  it("crowns nobody when the survivor symbol is unknown", () => {
    const active = onlineState();
    expect(applyForfeitIfActive(active, null)).toBe(active);
  });
});

describe("chooseGuestShape", () => {
  it("host=O + shape X -> guest (X) shape O", () => {
    expect(chooseGuestShape(SymbolShape.X, PlayerSymbol.O)).toBe(SymbolShape.O);
  });

  it("host=X + shape X -> guest (O) shape O unchanged", () => {
    expect(chooseGuestShape(SymbolShape.X, PlayerSymbol.X)).toBe(SymbolShape.O);
  });

  it("host=X + shape O -> guest (O) shape X", () => {
    expect(chooseGuestShape(SymbolShape.O, PlayerSymbol.X)).toBe(SymbolShape.X);
  });

  it("host=O + shape O -> guest (X) shape X unchanged", () => {
    expect(chooseGuestShape(SymbolShape.O, PlayerSymbol.O)).toBe(SymbolShape.X);
  });

  it("host X with custom shape keeps guest symbol-default shape", () => {
    expect(chooseGuestShape(SymbolShape.STAR, PlayerSymbol.X)).toBe(SymbolShape.O);
  });

  it("host O with custom shape keeps guest symbol-default shape", () => {
    expect(chooseGuestShape(SymbolShape.STAR, PlayerSymbol.O)).toBe(SymbolShape.X);
  });

  it("preferred guest shape equal to hostShape falls back to a distinct shape", () => {
    expect(chooseGuestShape(SymbolShape.X, PlayerSymbol.X, SymbolShape.X)).toBe(SymbolShape.O);
  });

  it("preferred guest shape different from hostShape is preserved", () => {
    expect(chooseGuestShape(SymbolShape.X, PlayerSymbol.O, SymbolShape.STAR)).toBe(SymbolShape.STAR);
  });
});
