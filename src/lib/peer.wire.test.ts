import { describe, expect, it } from "vitest";
import { Color, GameModes, PlayerSymbol } from "@/game/constants";
import { MAX_REPLAY_MOVES } from "./replayCode";
import { createInitialGameState, makeMove } from "@/game/logic";
import { isPeerMessage, migrateLegacyShapes } from "./peer.wire";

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

// The trust boundary: what a peer may send, and what is refused.

describe("isPeerMessage", () => {
  it("checks history on every authoritative frame while allowing legacy peers", () => {
    const gameState = onlineState();
    for (const type of ["joined", "gameStart", "gameUpdate", "state_snapshot"]) {
      const frame = { type, gameState, symbol: PlayerSymbol.O, color: gameState.players.O.color };
      expect(isPeerMessage(frame)).toBe(true);
      expect(isPeerMessage({ ...frame, roundMoves: [] })).toBe(true);
      expect(isPeerMessage({ ...frame, roundMoves: [{ from: null, to: 0 }] })).toBe(false);
    }
  });

  it("bounds and validates each move including relocation sources", () => {
    const gameState = makeMove(onlineState(), 0)!;
    const frame = { type: "gameUpdate", gameState };
    for (const move of [
      null,
      { to: 0 },
      { from: -1, to: 0 },
      { from: 0, to: 0 },
      { from: null, to: 9 },
      { from: 1.5, to: 0 },
    ]) {
      expect(isPeerMessage({ ...frame, roundMoves: [move] })).toBe(false);
    }
    const move = { from: null, to: 0 };
    expect(isPeerMessage({ ...frame, roundMoves: [move] })).toBe(true);
    const long = { ...frame, gameState: { ...gameState, moveCount: MAX_REPLAY_MOVES + 1 } };
    expect(isPeerMessage(long)).toBe(true);
    expect(isPeerMessage({ ...long, roundMoves: Array(MAX_REPLAY_MOVES + 1).fill(move) })).toBe(false);
  });

  it("accepts supported protocol messages", () => {
    expect(isPeerMessage({ type: "move", index: 4 })).toBe(true);
    expect(isPeerMessage({ type: "leave" })).toBe(true);
    expect(isPeerMessage({ type: "rematchCancel" })).toBe(true);
  });

  it("rejects a null protocol envelope", () => {
    expect(isPeerMessage(null)).toBe(false);
  });

  it("rejects join frames whose guestId carries C0/C1 control characters", () => {
    for (const guestId of [
      "guest\u0000:1",
      "guest\u001f:1",
      "guest\u007f:1",
      "guest\u0085:1",
      "guest\u009f:1",
    ]) {
      expect(
        isPeerMessage({ type: "join", displayName: "Alice", guestId }),
      ).toBe(false);
    }
    expect(
      isPeerMessage({ type: "join", displayName: "Alice", guestId: "guest:1" }),
    ).toBe(true);
    expect(
      isPeerMessage({ type: "join", displayName: "Alice", guestId: "guest:<1>" }),
    ).toBe(true);
  });

  it("rejects gameUpdate frames whose turnNotice carries C0/C1 control characters", () => {
    for (const turnNotice of [
      "Ada\u0000 ran out",
      "Ada\u001f ran out",
      "Ada\u007f ran out",
      "Ada\u0085 ran out",
      "Ada\u009f ran out",
    ]) {
      expect(
        isPeerMessage({
          type: "gameUpdate",
          gameState: { ...onlineState(), turnNotice },
        }),
      ).toBe(false);
    }
    expect(
      isPeerMessage({
        type: "gameUpdate",
        gameState: { ...onlineState(), turnNotice: "Ada <ran out> of time" },
      }),
    ).toBe(true);
  });

  it("accepts rematchRequested with either PlayerSymbol as the requester", () => {
    expect(
      isPeerMessage({ type: "rematchRequested", requesterSymbol: PlayerSymbol.X }),
    ).toBe(true);
    expect(
      isPeerMessage({ type: "rematchRequested", requesterSymbol: PlayerSymbol.O }),
    ).toBe(true);
  });

  it("rejects an `error` frame: the relay reserves that type, so no peer can send one", () => {
    expect(isPeerMessage({ type: "error", message: "Invalid move" })).toBe(false);
    expect(isPeerMessage({ type: "error", code: "invalid", message: "x" })).toBe(false);
  });

  it("round-trips the sync_request/state_snapshot reconnect contract (DST-04)", () => {
    expect(isPeerMessage({ type: "sync_request" })).toBe(true);
    expect(
      isPeerMessage({ type: "state_snapshot", gameState: onlineState() }),
    ).toBe(true);
    // A snapshot is only as good as its payload — malformed states drop.
    expect(isPeerMessage({ type: "state_snapshot" })).toBe(false);
    expect(
      isPeerMessage({ type: "state_snapshot", gameState: { board: [] } }),
    ).toBe(false);
  });
});

describe("migrateLegacyShapes", () => {
  // An older cached client still sends the hexagon the crescent replaced.
  const snapshotWithHexagon = () => {
    const state = onlineState();
    return {
      type: "state_snapshot",
      gameState: {
        ...state,
        players: {
          ...state.players,
          X: { ...state.players.X, shape: "hexagon" },
        },
      },
    };
  };

  it("lets a legacy hexagon through as the crescent instead of dropping the game", () => {
    const msg = snapshotWithHexagon();
    expect(isPeerMessage(msg)).toBe(false);

    migrateLegacyShapes(msg);

    expect(msg.gameState.players.X.shape).toBe("crescent");
    expect(isPeerMessage(msg)).toBe(true);
  });

  it("leaves current shapes, non-game frames and junk alone", () => {
    const msg = { type: "state_snapshot", gameState: onlineState() };
    const before = JSON.stringify(msg);
    migrateLegacyShapes(msg);
    migrateLegacyShapes({ type: "move", index: 4 });
    migrateLegacyShapes(null);
    migrateLegacyShapes("hexagon");
    expect(JSON.stringify(msg)).toBe(before);
  });
});

describe("isPeerMessage round tags", () => {
  const stateFrames = (round: unknown) => {
    const gameState = onlineState();
    return [
      {
        type: "joined",
        symbol: PlayerSymbol.O,
        color: gameState.players.O.color,
        gameState,
        round,
      },
      { type: "gameStart", symbol: PlayerSymbol.O, gameState, round },
      { type: "gameUpdate", gameState, round },
      { type: "state_snapshot", gameState, round },
    ];
  };

  it("accepts integer round tags inside the wire bound on every host state frame", () => {
    for (const round of [1, 2, 1_000_000]) {
      for (const frame of stateFrames(round)) {
        expect(isPeerMessage(frame)).toBe(true);
      }
    }
    for (const frame of stateFrames(undefined)) {
      expect(isPeerMessage(frame)).toBe(true);
    }
  });

  it("rejects zero, negative, fractional, non-number and over-bound round tags", () => {
    for (const round of [0, -1, 1.5, "2", null, Number.NaN, Number.POSITIVE_INFINITY, 1_000_001]) {
      for (const frame of stateFrames(round)) {
        expect(isPeerMessage(frame)).toBe(false);
      }
    }
  });
});
