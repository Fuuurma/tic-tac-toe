import { describe, it, expect, vi } from "vitest";
import {
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
} from "@/game/constants";
import { createInitialGameState, makeMove } from "@/game/logic";
import type { GameState } from "@/game/logic";
import type { PeerRoomState } from "./state";
import { isPeerMessage } from "@/lib/peer.wire";
import { handleGuestMessage, type GuestProtocolDeps } from "./guestProtocol";

// The state_snapshot branch: deadline resynthesis, rollback-snapshot clear, symbol
// preservation.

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

/** Wire payloads never carry the host's absolute deadline — only the
 *  remaining budget (toWireGameState strips it). */
function wireGame(overrides: Partial<GameState> = {}): GameState {
  return baseGame({
    turnDeadlineAt: undefined,
    turnTimeRemaining: 7_000,
    ...overrides,
  });
}

function makeDeps(game: GameState, roomInit: Partial<PeerRoomState> = {}) {
  let roomState = { gameState: game, status: "connected", message: "", ...roomInit } as PeerRoomState;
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

/** The guest only applies a snapshot it asked for: the sync_request send
 *  site arms this flag before the host's state_snapshot can arrive. */
function armSync(deps: GuestProtocolDeps) {
  deps.syncPendingRef.current = true;
}

it("replaces history on resync, retains it on legacy updates and clears it on a legacy start", () => {
  const { deps, getRoom } = makeDeps(baseGame(), { roundMoves: [{ from: null, to: 2 }] });
  const gameState = makeMove(wireGame(), 4)!;
  const roundMoves = [{ from: null, to: 4 }];
  armSync(deps);
  handleGuestMessage(deps, { type: "state_snapshot", gameState, roundMoves });
  expect(getRoom().roundMoves).toEqual(roundMoves);
  handleGuestMessage(deps, { type: "gameUpdate", gameState });
  expect(getRoom().roundMoves).toEqual(roundMoves);
  handleGuestMessage(deps, {
    type: "gameUpdate",
    gameState: { ...gameState, gameStatus: GameStatus.COMPLETED, winner: PlayerSymbol.X, forfeited: true },
  });
  handleGuestMessage(deps, { type: "gameStart", gameState: wireGame(), symbol: PlayerSymbol.X });
  expect(getRoom().roundMoves).toEqual([]);
});

describe("handleGuestMessage rematchRequested", () => {
  it("ignores a rematch request while the game is active", () => {
    const game = liveGame();
    const { deps, getRoom } = makeDeps(game, { rematchIncoming: false, message: "" });

    handleGuestMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.X,
    });

    expect(deps.stateRef.current).toBe(game);
    expect(getRoom().gameState).toBe(game);
    expect(getRoom().rematchIncoming).toBe(false);
    expect(getRoom().message).toBe("");
  });

  it("names the host derived from the guest's own symbol, not the claimed requesterSymbol", () => {
    const game = baseGame({
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
    });
    const { deps, getRoom } = makeDeps(game);
    deps.guestSymbolRef.current = PlayerSymbol.O;

    handleGuestMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    expect(getRoom().rematchIncoming).toBe(true);
    expect(getRoom().message).toContain("Host");
    expect(getRoom().message).not.toContain("Guest");
  });

  it("falls back to the room's recorded symbol when the ref is unassigned", () => {
    const game = baseGame({
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
    });
    const { deps, getRoom } = makeDeps(game, { guestSymbol: PlayerSymbol.O });
    deps.guestSymbolRef.current = null;

    handleGuestMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.O,
    });

    expect(getRoom().rematchIncoming).toBe(true);
    expect(getRoom().message).toContain("Host");
    expect(getRoom().message).not.toContain("Guest");
  });

  it("ignores a rematch request when no symbol is assigned anywhere", () => {
    const game = baseGame({
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
    });
    const { deps, getRoom } = makeDeps(game, { guestSymbol: null });
    deps.guestSymbolRef.current = null;

    handleGuestMessage(deps, {
      type: "rematchRequested",
      requesterSymbol: PlayerSymbol.X,
    });

    expect(getRoom().rematchIncoming).toBeFalsy();
  });
});

/** A live mid-game board: one move each, turn still open. */
function liveGame(overrides: Partial<GameState> = {}): GameState {
  return baseGame({
    gameStatus: GameStatus.ACTIVE,
    winner: null,
    board: [PlayerSymbol.X, null, null, null, PlayerSymbol.O, null, null, null, null],
    moves: { X: [0], O: [4] },
    moveCount: 2,
    turnDeadlineAt: Date.now() + 8_000,
    ...overrides,
  });
}

describe("handleGuestMessage state_snapshot", () => {
  it("replaces state and resynthesizes turnDeadlineAt from turnTimeRemaining", () => {
    const { deps, getRoom } = makeDeps(baseGame());
    armSync(deps);
    const wire = wireGame({ moveCount: 3 });
    const before = Date.now();

    handleGuestMessage(deps, { type: "state_snapshot", gameState: wire });

    const applied = deps.stateRef.current;
    expect(applied).not.toBe(wire);
    expect(applied.turnTimeRemaining).toBe(7_000);
    expect(applied.turnDeadlineAt).toBeGreaterThanOrEqual(before + 7_000);
    expect(applied.turnDeadlineAt).toBeLessThanOrEqual(
      Date.now() + 7_000 + 500,
    );
    expect(getRoom().gameState).toBe(applied);
    expect(getRoom().status).toBe("connected");
  });

  it("ignores a host-clock deadline that arrives on the wire", () => {
    const { deps } = makeDeps(baseGame());
    armSync(deps);
    // An older/hostile peer may still ship its own absolute deadline —
    // it must not survive the guest-side resynthesis.
    const wire = wireGame({ turnDeadlineAt: Date.now() - 60_000 });
    const before = Date.now();

    handleGuestMessage(deps, { type: "state_snapshot", gameState: wire });

    const applied = deps.stateRef.current;
    expect(applied.turnDeadlineAt).toBeGreaterThanOrEqual(before + 7_000);
    expect(applied.turnDeadlineAt).not.toBe(wire.turnDeadlineAt);
  });

  it("clears the pending optimistic-move rollback snapshot", () => {
    const { deps } = makeDeps(baseGame());
    armSync(deps);
    deps.pendingGuestStateRef.current = baseGame({ moveCount: 0 });

    handleGuestMessage(deps, { type: "state_snapshot", gameState: wireGame() });

    expect(deps.pendingGuestStateRef.current).toBeNull();
  });

  it("preserves the guest symbol for legacy snapshots without one", () => {
    const { deps, getRoom } = makeDeps(baseGame(), {
      guestSymbol: PlayerSymbol.O,
    });
    armSync(deps);
    deps.guestSymbolRef.current = PlayerSymbol.O;

    handleGuestMessage(deps, { type: "state_snapshot", gameState: wireGame() });

    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.O);
    expect(getRoom().guestSymbol).toBe(PlayerSymbol.O);
  });

  it("refreshes the guest symbol when a snapshot carries a rematch assignment", () => {
    const { deps, getRoom } = makeDeps(baseGame(), {
      guestSymbol: PlayerSymbol.O,
    });
    armSync(deps);
    deps.guestSymbolRef.current = PlayerSymbol.O;

    handleGuestMessage(deps, {
      type: "state_snapshot",
      symbol: PlayerSymbol.X,
      gameState: wireGame({ moveCount: 5 }),
    });

    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.X);
    expect(getRoom().guestSymbol).toBe(PlayerSymbol.X);
  });

  it("ignores a mid-round symbol flip while the board still applies", () => {
    const live = liveGame();
    const { deps, getRoom } = makeDeps(live, { guestSymbol: PlayerSymbol.O });
    deps.guestSymbolRef.current = PlayerSymbol.O;
    armSync(deps);
    let snapshot = wireGame();
    for (const index of [0, 4, 1, 5]) {
      const next = makeMove(snapshot, index);
      if (!next) throw new Error("fixture moves must be legal");
      snapshot = next;
    }
    snapshot = { ...snapshot, turnDeadlineAt: undefined, turnTimeRemaining: 7_000 };
    expect(
      isPeerMessage({ type: "state_snapshot", symbol: PlayerSymbol.X, gameState: snapshot }),
    ).toBe(true);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      symbol: PlayerSymbol.X,
      gameState: snapshot,
    });

    expect(deps.stateRef.current.moveCount).toBe(4);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.O);
    expect(getRoom().guestSymbol).toBe(PlayerSymbol.O);
  });

  it("keeps a live rematch prompt on a terminal snapshot", () => {
    const { deps, getRoom } = makeDeps(baseGame(), {
      rematchIncoming: true,
    });
    armSync(deps);
    const wire = wireGame({
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
      winningCombination: [0, 1, 2],
      // The claimed line must actually hold the winner — an empty-board
      // fixture is a payload isPeerMessage would reject, so the test
      // would exercise a path no wire frame can reach.
      board: [
        PlayerSymbol.X,
        PlayerSymbol.X,
        PlayerSymbol.X,
        PlayerSymbol.O,
        PlayerSymbol.O,
        null,
        null,
        null,
        null,
      ],
      moves: { X: [0, 1, 2], O: [3, 4] },
      moveCount: 5,
      lastMoveIndex: 2,
    });
    // Pin the fixture to the wire contract: if validation ever rejects
    // this state the test would silently stop covering a reachable path.
    expect(isPeerMessage({ type: "state_snapshot", gameState: wire })).toBe(true);

    handleGuestMessage(deps, { type: "state_snapshot", gameState: wire });

    // Reconnect-sync is not part of the rematch lifecycle — the prompt
    // must survive an authoritative terminal state.
    expect(getRoom().rematchIncoming).toBe(true);
  });

  it("clears the rematch prompt once a fresh ACTIVE game arrives", () => {
    const { deps, getRoom } = makeDeps(baseGame(), {
      rematchIncoming: true,
    });

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame(),
    });

    expect(getRoom().rematchIncoming).toBe(false);
  });
});

describe("handleGuestMessage snapshot solicitation", () => {
  it("ignores an unsolicited state_snapshot on a live game", () => {
    const live = liveGame();
    const { deps, getRoom } = makeDeps(live);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: wireGame({ moveCount: 4 }),
    });

    expect(deps.stateRef.current).toBe(live);
    expect(getRoom().gameState).toBe(live);
  });

  it("applies a solicited state_snapshot on a live game and clears the flag", () => {
    const { deps, getRoom } = makeDeps(liveGame());
    armSync(deps);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: wireGame({ moveCount: 4 }),
    });

    expect(deps.stateRef.current.moveCount).toBe(4);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
    expect(deps.syncPendingRef.current).toBe(false);
  });

  it("ignores a second snapshot once the solicited one has landed", () => {
    const { deps } = makeDeps(liveGame());
    armSync(deps);
    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: wireGame({ moveCount: 4 }),
    });
    const applied = deps.stateRef.current;

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: wireGame({ moveCount: 6 }),
    });

    expect(deps.stateRef.current).toBe(applied);
  });

  it("ignores a gameStart that lands on a live mid-game board", () => {
    const live = liveGame();
    const { deps, getRoom } = makeDeps(live, { guestSymbol: PlayerSymbol.O });
    deps.guestSymbolRef.current = PlayerSymbol.O;

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame(),
    });

    expect(deps.stateRef.current).toBe(live);
    expect(getRoom().gameState).toBe(live);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.O);
  });

  it("applies a rematch gameStart after the game has finished", () => {
    const finished = liveGame({
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
    });
    const { deps, getRoom } = makeDeps(finished);
    deps.guestSymbolRef.current = PlayerSymbol.O;

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame(),
    });

    expect(deps.stateRef.current.moveCount).toBe(0);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.X);
  });

  it("applies a gameStart while still waiting for the host", () => {
    const waiting = baseGame({ gameStatus: GameStatus.WAITING });
    const { deps, getRoom } = makeDeps(waiting);

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame(),
    });

    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.X);
  });
});

describe("handleGuestMessage stale snapshots", () => {
  it("ignores a gameUpdate whose moveCount rewinds the live board", () => {
    const live = liveGame();
    const stalePending = baseGame({ moveCount: 0 });
    const { deps, getRoom } = makeDeps(live, { guestSymbol: PlayerSymbol.O });
    deps.guestSymbolRef.current = PlayerSymbol.O;
    deps.pendingGuestStateRef.current = stalePending;

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: wireGame({
        gameStatus: GameStatus.ACTIVE,
        board: [PlayerSymbol.X, null, null, null, null, null, null, null, null],
        moves: { X: [0], O: [] },
        moveCount: 1,
      }),
    });

    expect(deps.stateRef.current).toBe(live);
    expect(getRoom().gameState).toBe(live);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.O);
    expect(getRoom().guestSymbol).toBe(PlayerSymbol.O);
    expect(deps.pendingGuestStateRef.current).toBe(stalePending);
  });

  it("ignores a joined frame whose moveCount rewinds the live board", () => {
    const live = liveGame();
    const { deps, getRoom } = makeDeps(live);

    handleGuestMessage(deps, {
      type: "joined",
      symbol: PlayerSymbol.X,
      color: Color.BLUE,
      gameState: wireGame({ moveCount: 1 }),
    });

    expect(deps.stateRef.current).toBe(live);
    expect(getRoom().gameState).toBe(live);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.O);
  });

  it("ignores a stale solicited snapshot without consuming the sync request", () => {
    const live = liveGame();
    const { deps, getRoom } = makeDeps(live);
    armSync(deps);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: wireGame({ moveCount: 1 }),
    });

    expect(deps.stateRef.current).toBe(live);
    expect(getRoom().gameState).toBe(live);
    expect(deps.syncPendingRef.current).toBe(true);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: wireGame({
        gameStatus: GameStatus.ACTIVE,
        board: [PlayerSymbol.X, null, null, null, PlayerSymbol.O, null, null, null, null],
        moves: { X: [0], O: [4] },
        moveCount: 3,
      }),
    });

    expect(deps.stateRef.current.moveCount).toBe(3);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
    expect(deps.syncPendingRef.current).toBe(false);
  });

  it("still applies a host rejection of the guest's optimistic move", () => {
    const optimistic = liveGame({
      board: [
        PlayerSymbol.X,
        null,
        PlayerSymbol.X,
        null,
        PlayerSymbol.O,
        null,
        null,
        null,
        null,
      ],
      moves: { X: [0, 2], O: [4] },
      moveCount: 3,
    });
    const pending = liveGame({
      board: [PlayerSymbol.X, null, null, null, PlayerSymbol.O, null, null, null, null],
      moves: { X: [0], O: [4] },
      moveCount: 2,
    });
    const { deps, getRoom } = makeDeps(optimistic);
    deps.pendingGuestStateRef.current = pending;

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: wireGame({
        gameStatus: GameStatus.ACTIVE,
        board: pending.board,
        moves: pending.moves,
        moveCount: 2,
      }),
    });

    expect(deps.stateRef.current.moveCount).toBe(2);
    expect(deps.stateRef.current.board).toEqual(pending.board);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
    expect(getRoom().messageKey).toBe("peer.moveRejected");
    expect(deps.pendingGuestStateRef.current).toBeNull();
  });

  it("applies a rematch reset and a joined gameStart after the game finished", () => {
    const finished = liveGame({
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
      winningCombination: [0, 1, 2],
      board: [
        PlayerSymbol.X,
        PlayerSymbol.X,
        PlayerSymbol.X,
        PlayerSymbol.O,
        PlayerSymbol.O,
        null,
        null,
        null,
        null,
      ],
      moves: { X: [0, 1, 2], O: [3, 4] },
      moveCount: 5,
      lastMoveIndex: 2,
    });
    const { deps, getRoom } = makeDeps(finished);

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame({ moveCount: 0 }),
    });

    expect(deps.stateRef.current.moveCount).toBe(0);
    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
  });

  it("applies a joined frame arriving from a waiting room", () => {
    const waiting = baseGame({ gameStatus: GameStatus.WAITING });
    const { deps, getRoom } = makeDeps(waiting);

    handleGuestMessage(deps, {
      type: "joined",
      symbol: PlayerSymbol.X,
      color: Color.BLUE,
      gameState: wireGame({ moveCount: 0 }),
    });

    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.X);
  });
});

describe("handleGuestMessage reconnect fan-in (double-apply)", () => {
  it("applies snapshot → joined → gameUpdate in wire order and converges", () => {
    // The combined welcome path puts sync_request BEFORE the auto-join on
    // the wire, so the host's replies arrive state_snapshot first, then
    // joined/gameUpdate. Each frame is an authoritative replace — the
    // sequence must converge to the same state, not tear.
    const diverged = baseGame({ moveCount: 2 });
    const { deps, getRoom } = makeDeps(diverged, { guestSymbol: null });
    armSync(deps);
    deps.guestSymbolRef.current = null;
    deps.pendingGuestStateRef.current = baseGame({ moveCount: 1 });
    const authoritative = wireGame({ moveCount: 4 });

    handleGuestMessage(deps, { type: "state_snapshot", gameState: authoritative });
    handleGuestMessage(deps, {
      type: "joined",
      symbol: PlayerSymbol.O,
      color: Color.RED,
      gameState: authoritative,
    });
    handleGuestMessage(deps, { type: "gameUpdate", gameState: authoritative });

    const applied = deps.stateRef.current;
    expect(applied.moveCount).toBe(4);
    expect(applied.board).toEqual(authoritative.board);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.O);
    expect(getRoom().guestSymbol).toBe(PlayerSymbol.O);
    expect(deps.pendingGuestStateRef.current).toBeNull();
    expect(getRoom().gameState).toBe(applied);
  });
});

// The guest must see the host's pause: otherwise its countdown drains against a
// stopped clock and its moves are refused with nothing explaining why.
describe("handleGuestMessage host pause frame", () => {
  const activeGame = () => baseGame({ turnDeadlineAt: Date.now() + 8_000 });

  it("applies the host's pause and freezes the display", () => {
    const { deps, getRoom } = makeDeps(activeGame());

    handleGuestMessage(deps, { type: "pause", paused: true });

    expect(deps.onHostPause).toHaveBeenCalledWith(true);
    expect(getRoom().message).toBe("Your host paused the game");
  });

  it("clears the notice on resume without inventing a new one", () => {
    const { deps, getRoom } = makeDeps(activeGame());
    handleGuestMessage(deps, { type: "pause", paused: true });

    handleGuestMessage(deps, { type: "pause", paused: false });

    expect(deps.onHostPause).toHaveBeenLastCalledWith(false);
    expect(getRoom().message).toBe("");
  });

  it("leaves an unrelated message alone on resume", () => {
    const { deps, getRoom } = makeDeps(activeGame(), { message: "Host left the game" });
    handleGuestMessage(deps, { type: "pause", paused: false });

    expect(getRoom().message).toBe("Host left the game");
  });
});

describe("handleGuestMessage host leave", () => {
  it("ends the room — there is no socket left to reconnect", () => {
    const { deps, getRoom } = makeDeps(liveGame());

    handleGuestMessage(deps, { type: "leave" });

    expect(getRoom().status).toBe("disconnected");
    expect(getRoom().canRetryReconnect).toBe(false);
  });
});

function playedOnlineGame(moves: readonly number[]): GameState {
  let state = wireGame();
  for (const index of moves) {
    const next = makeMove(state, index);
    if (!next) throw new Error("fixture move rejected");
    state = next;
  }
  return { ...state, turnDeadlineAt: undefined };
}

describe("handleGuestMessage round-tagged state frames", () => {
  it("ignores a same-round gameUpdate or joined rewind after the board completed", () => {
    for (const type of ["gameUpdate", "joined"] as const) {
      const completed = playedOnlineGame([0, 3, 1, 4, 2]);
      const roundMoves = [{ from: null, to: 0 }];
      const series = { hostWins: 1, guestWins: 0 };
      const { deps, getRoom } = makeDeps(completed, {
        guestSymbol: PlayerSymbol.O,
        roundMoves,
        series,
        message: "Keep this notice",
      });
      deps.stateRef.round = 1;
      deps.guestSymbolRef.current = PlayerSymbol.O;
      deps.pendingGuestStateRef.current = liveGame();
      deps.syncPendingRef.current = true;
      const roomBefore = getRoom();
      const stale = playedOnlineGame([0]);

      if (type === "joined") {
        handleGuestMessage(deps, {
          type,
          symbol: PlayerSymbol.X,
          color: Color.BLUE,
          gameState: stale,
          round: 1,
        });
      } else {
        handleGuestMessage(deps, { type, gameState: stale, round: 1 });
      }

      expect(deps.stateRef.current).toBe(completed);
      expect(getRoom()).toBe(roomBefore);
      expect(deps.stateRef.round).toBe(1);
      expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.O);
      expect(deps.pendingGuestStateRef.current).not.toBeNull();
      expect(deps.syncPendingRef.current).toBe(true);
    }
  });

  it("ignores a lower-round frame even when its moveCount is ahead of the live board", () => {
    const live = playedOnlineGame([0, 3]);
    const series = { hostWins: 2, guestWins: 1 };
    const { deps, getRoom } = makeDeps(live, {
      guestSymbol: PlayerSymbol.O,
      series,
      message: "Keep this notice",
    });
    deps.stateRef.round = 2;
    deps.pendingGuestStateRef.current = baseGame({ moveCount: 0 });
    deps.syncPendingRef.current = true;
    const roomBefore = getRoom();

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: playedOnlineGame([0, 3, 1, 4, 2]),
      round: 1,
    });

    expect(deps.stateRef.current).toBe(live);
    expect(getRoom()).toBe(roomBefore);
    expect(deps.stateRef.round).toBe(2);
    expect(deps.pendingGuestStateRef.current).not.toBeNull();
    expect(deps.syncPendingRef.current).toBe(true);
  });

  it("drops a same-round frame that contradicts a completed board at the same moveCount", () => {
    const completed = playedOnlineGame([0, 3, 1, 4, 2]);
    const contradictory = playedOnlineGame([0, 1, 3, 4, 6]);
    const { deps, getRoom } = makeDeps(completed, { guestSymbol: PlayerSymbol.O });
    deps.stateRef.round = 1;
    const roomBefore = getRoom();

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: contradictory,
      round: 1,
    });

    expect(contradictory.moveCount).toBe(completed.moveCount);
    expect(deps.stateRef.current).toBe(completed);
    expect(getRoom()).toBe(roomBefore);
  });

  it("accepts an identical same-round duplicate of a completed board", () => {
    const completed = playedOnlineGame([0, 3, 1, 4, 2]);
    const { deps } = makeDeps(completed);
    deps.stateRef.round = 1;
    armSync(deps);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: completed,
      round: 1,
    });

    expect(deps.stateRef.current).toBe(completed);
    expect(deps.syncPendingRef.current).toBe(false);
    expect(deps.stateRef.round).toBe(1);
  });

  it("accepts a newer-round catch-up whose moveCount is below the completed board", () => {
    const completed = playedOnlineGame([0, 3, 1, 4, 2]);
    const nextRound = wireGame({ moveCount: 0 });
    const { deps, getRoom } = makeDeps(completed, { guestSymbol: PlayerSymbol.O });
    deps.stateRef.round = 1;
    armSync(deps);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: nextRound,
      symbol: PlayerSymbol.X,
      round: 2,
    });

    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);
    expect(deps.stateRef.current.moveCount).toBe(0);
    expect(deps.stateRef.round).toBe(2);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.X);
    expect(deps.syncPendingRef.current).toBe(false);
    expect(getRoom().gameState).toBe(deps.stateRef.current);
  });

  it("accepts a newer-round joined or gameUpdate catch-up after a missed rematch", () => {
    const completed = playedOnlineGame([0, 3, 1, 4, 2]);
    const nextRound = wireGame({ moveCount: 0 });
    const { deps } = makeDeps(completed, { guestSymbol: PlayerSymbol.O });
    deps.stateRef.round = 1;

    handleGuestMessage(deps, {
      type: "joined",
      symbol: PlayerSymbol.X,
      color: Color.BLUE,
      gameState: nextRound,
      round: 2,
    });
    handleGuestMessage(deps, { type: "gameUpdate", gameState: nextRound, round: 2 });

    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);
    expect(deps.stateRef.round).toBe(2);
    expect(deps.guestSymbolRef.current).toBe(PlayerSymbol.X);
  });

  it("does not mistake a newer-round frame at the pending moveCount for a move rejection", () => {
    for (const trackedRound of [1, undefined]) {
      const completed = playedOnlineGame([0, 3, 1, 4, 2]);
      const nextRound = playedOnlineGame([0, 3, 1, 4]);
      const { deps, getRoom } = makeDeps(completed, { guestSymbol: PlayerSymbol.O });
      deps.stateRef.round = trackedRound;
      deps.pendingGuestStateRef.current = playedOnlineGame([0, 3, 1, 4]);
      armSync(deps);

      handleGuestMessage(deps, {
        type: "state_snapshot",
        gameState: nextRound,
        symbol: PlayerSymbol.X,
        round: 2,
      });

      expect(deps.stateRef.current.moveCount).toBe(4);
      expect(deps.stateRef.round).toBe(2);
      expect(getRoom().series).toEqual({ hostWins: 1, guestWins: 0 });
      expect(getRoom().messageKey).toBeNull();
    }
  });

  it("keeps same-round active rollback and lower-moveCount drops intact", () => {
    const pending = playedOnlineGame([0, 3]);
    const optimistic = playedOnlineGame([0, 3, 1]);
    const { deps, getRoom } = makeDeps(optimistic);
    deps.stateRef.round = 1;
    deps.pendingGuestStateRef.current = pending;

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: pending,
      round: 1,
    });

    expect(deps.stateRef.current.moveCount).toBe(2);
    expect(getRoom().messageKey).toBe("peer.moveRejected");
    expect(deps.pendingGuestStateRef.current).toBeNull();

    const live = deps.stateRef.current;
    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: playedOnlineGame([0]),
      round: 1,
    });

    expect(deps.stateRef.current).toBe(live);
  });

  it("drops a same-round active rewind without consuming a solicited sync", () => {
    const live = playedOnlineGame([0, 3, 1]);
    const { deps } = makeDeps(live);
    deps.stateRef.round = 1;
    armSync(deps);

    handleGuestMessage(deps, {
      type: "state_snapshot",
      gameState: playedOnlineGame([0]),
      round: 1,
    });

    expect(deps.stateRef.current).toBe(live);
    expect(deps.syncPendingRef.current).toBe(true);
  });

  it("untagged frames clear the tracked round while keeping legacy completed catch-up", () => {
    const completed = playedOnlineGame([0, 3, 1, 4, 2]);
    const { deps } = makeDeps(completed);
    deps.stateRef.round = 1;

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame({ moveCount: 0 }),
    });

    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);
    expect(deps.stateRef.round).toBeUndefined();
  });

  it("an untagged active rewind is still dropped and clears round tracking", () => {
    const live = playedOnlineGame([0, 3, 1]);
    const { deps } = makeDeps(live);
    deps.stateRef.round = 1;

    handleGuestMessage(deps, {
      type: "gameUpdate",
      gameState: playedOnlineGame([0]),
    });

    expect(deps.stateRef.current).toBe(live);
    expect(deps.stateRef.round).toBeUndefined();
  });
});

describe("handleGuestMessage newer-round ordering", () => {
  it("accepts a newer-round gameStart as catch-up even over a live mid-round board", () => {
    const live = playedOnlineGame([0, 3, 1]);
    const { deps } = makeDeps(live);
    deps.stateRef.round = 1;

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame({ moveCount: 0 }),
      round: 2,
    });

    expect(deps.stateRef.current.gameStatus).toBe(GameStatus.ACTIVE);
    expect(deps.stateRef.current.moveCount).toBe(0);
    expect(deps.stateRef.round).toBe(2);
  });

  it("still drops a same-round gameStart over a live mid-round board", () => {
    const live = playedOnlineGame([0, 3, 1]);
    const { deps } = makeDeps(live);
    deps.stateRef.round = 1;

    handleGuestMessage(deps, {
      type: "gameStart",
      symbol: PlayerSymbol.X,
      gameState: wireGame({ moveCount: 0 }),
      round: 1,
    });

    expect(deps.stateRef.current).toBe(live);
    expect(deps.stateRef.round).toBe(1);
  });
});

describe("handleGuestMessage same-round duplicate active frames", () => {
  it("applies duplicates idempotently without repeating history or series", () => {
    const live = playedOnlineGame([0, 3]);
    const roundMoves = [{ from: null, to: 0 }, { from: null, to: 3 }];
    const { deps, getRoom } = makeDeps(live, { roundMoves });
    deps.stateRef.round = 1;

    for (let index = 0; index < 2; index += 1) {
      handleGuestMessage(deps, {
        type: "gameUpdate",
        gameState: live,
        roundMoves,
        round: 1,
      });
    }

    expect(getRoom().roundMoves).toEqual(roundMoves);
    expect(getRoom().roundMoves).toHaveLength(2);
    expect(getRoom().series).toBeUndefined();
    expect(deps.stateRef.round).toBe(1);
  });
});
