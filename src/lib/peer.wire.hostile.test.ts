import { describe, expect, it } from "vitest";
import {
  AI_Difficulty,
  AVAILABLE_COLORS,
  Color,
  GAME_RULES,
  GameModes,
  GameStatus,
  PlayerSymbol,
  TURN_DURATION_MS,
  WINNING_COMBINATIONS,
} from "@/game/constants";
import {
  createInitialGameState,
  makeMove,
} from "@/game/logic";
import {
  isPeerMessage,
  PEER_MAX_BOARD_INDEX,
  PEER_MAX_ERROR_LENGTH,
  PEER_MAX_MOVE_COUNT,
  PEER_MAX_NAME_LENGTH,
  PEER_MAX_TURN_DEADLINE,
  PEER_MAX_TURN_MS,
} from "./peer.wire";
import { applyAuthorizedMove, applyForfeitIfActive } from "./peer.apply";

const baselineState = () => {
  const state = createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "Host",
    playerOName: "Guest",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });
  state.turnTimeRemaining = TURN_DURATION_MS;
  return state;
};

const validMessage = () => ({
  type: "gameUpdate",
  gameState: baselineState(),
});

const wonState = () => {
  let state = baselineState();
  for (const index of [0, 3, 1, 4, 2]) {
    const next = makeMove(state, index);
    if (!next) throw new Error("seed moves must be legal");
    state = next;
  }
  return state;
};

describe("applyAuthorizedMove hostile bounds", () => {
  it("rejects negative move indices", () => {
    expect(applyAuthorizedMove(baselineState(), -1, PlayerSymbol.X)).toBeNull();
  });

  it("rejects out-of-range move indices", () => {
    expect(
      applyAuthorizedMove(baselineState(), PEER_MAX_BOARD_INDEX + 1, PlayerSymbol.X),
    ).toBeNull();
    expect(
      applyAuthorizedMove(baselineState(), Number.MAX_SAFE_INTEGER, PlayerSymbol.X),
    ).toBeNull();
    expect(
      applyAuthorizedMove(baselineState(), Number.MIN_SAFE_INTEGER, PlayerSymbol.X),
    ).toBeNull();
  });

  it("accepts the upper boundary index", () => {
    const state = baselineState();
    const next = applyAuthorizedMove(state, PEER_MAX_BOARD_INDEX, PlayerSymbol.X);
    expect(next).not.toBeNull();
    expect(next?.board[PEER_MAX_BOARD_INDEX]).toBe(PlayerSymbol.X);
    expect(next?.moves[PlayerSymbol.X]).toEqual([PEER_MAX_BOARD_INDEX]);
    expect(next?.lastMoveIndex).toBe(PEER_MAX_BOARD_INDEX);
    expect(state.board[PEER_MAX_BOARD_INDEX]).toBeNull();
  });
});

describe("isPeerMessage hostile frames", () => {
  it("accepts a well-formed game-update frame", () => {
    expect(isPeerMessage(validMessage())).toBe(true);
  });

  it("validates an optional state_snapshot symbol while accepting legacy frames", () => {
    const gameState = baselineState();
    expect(isPeerMessage({ type: "state_snapshot", gameState })).toBe(true);
    expect(
      isPeerMessage({ type: "state_snapshot", gameState, symbol: PlayerSymbol.O }),
    ).toBe(true);
    expect(
      isPeerMessage({ type: "state_snapshot", gameState, symbol: "Z" }),
    ).toBe(false);
    expect(
      isPeerMessage({ type: "state_snapshot", gameState, symbol: null }),
    ).toBe(false);
  });

  it("rejects join frames with strings that exceed safe bounds", () => {
    const hugeName = "X".repeat(PEER_MAX_NAME_LENGTH + 1);
    expect(
      isPeerMessage({ type: "join", displayName: hugeName, guestId: "guest:1" }),
    ).toBe(false);

    const hugeGuestId = "g".repeat(65);
    expect(
      isPeerMessage({ type: "join", displayName: "Alice", guestId: hugeGuestId }),
    ).toBe(false);

    expect(
      isPeerMessage({ type: "join", displayName: "", guestId: "guest:1" }),
    ).toBe(false);

    expect(
      isPeerMessage({ type: "join", displayName: "Alice", guestId: "" }),
    ).toBe(false);
  });

  it("accepts join frames with safe string bounds", () => {
    expect(
      isPeerMessage({
        type: "join",
        displayName: "Alice",
        guestId: "guest:1234",
      }),
    ).toBe(true);
  });

  // F469: the producers now truncate at code-point boundaries, but the wire
  // check is the trust boundary — a stale or hostile peer can still send a
  // name ending in a lone surrogate, which renders as U+FFFD.
  it("rejects display names containing lone surrogates (F469)", () => {
    const splitPair = `${"a".repeat(19)}\uD83E`;
    expect(
      isPeerMessage({
        type: "join",
        displayName: splitPair,
        guestId: "guest:1",
      }),
    ).toBe(false);
    expect(
      isPeerMessage({
        type: "join",
        displayName: "ab\uDC00",
        guestId: "guest:1",
      }),
    ).toBe(false);
    // The mirror check: a well-formed pair in the same field must pass.
    expect(
      isPeerMessage({
        type: "join",
        displayName: "Alice\u{1F600}",
        guestId: "guest:1",
      }),
    ).toBe(true);
  });

  it("rejects gameState usernames containing lone surrogates (F469)", () => {
    const frame = validMessage();
    (
      frame.gameState.players[PlayerSymbol.X] as unknown as { username: string }
    ).username = `Host\uD83E`;
    expect(isPeerMessage(frame)).toBe(false);
  });

  // F813: F795's character gate lives in identity.ts on the typed/saved-name
  // path — wire frames never pass through it, so a hostile peer could carry
  // C0/C1 controls into the opponent's UI verbatim. The wire rejects (never
  // sanitizes, per F469) the same blocks: <0x20 and DEL+C1 0x7F–0x9F.
  it("rejects join display names containing C0/C1 control characters (F813)", () => {
    for (const displayName of [
      "Al\u0000ice",
      "Al\u001fice",
      "Al\u007fice",
      "Al\u0085ice",
      "Al\u009fice",
    ]) {
      expect(
        isPeerMessage({ type: "join", displayName, guestId: "guest:1" }),
      ).toBe(false);
    }
    // Sweep both blocks so one missed endpoint cannot reopen the hole.
    for (let cp = 0x00; cp <= 0x1f; cp += 1) {
      expect(
        isPeerMessage({
          type: "join",
          displayName: `A${String.fromCharCode(cp)}lice`,
          guestId: "guest:1",
        }),
      ).toBe(false);
    }
    for (let cp = 0x7f; cp <= 0x9f; cp += 1) {
      expect(
        isPeerMessage({
          type: "join",
          displayName: `A${String.fromCharCode(cp)}lice`,
          guestId: "guest:1",
        }),
      ).toBe(false);
    }
    // Ordinary names — accented, spaced, emoji — still pass.
    for (const displayName of ["Alice", "Zoë Sørën", "Alice\u{1F600}"]) {
      expect(
        isPeerMessage({ type: "join", displayName, guestId: "guest:1" }),
      ).toBe(true);
    }
  });

  it("rejects gameState usernames containing C0/C1 control characters (F813)", () => {
    for (const username of ["Al\u0007ice", "Al\u0085ice", "Al\u009fice"]) {
      const frame = validMessage();
      (
        frame.gameState.players[PlayerSymbol.X] as unknown as {
          username: string;
        }
      ).username = username;
      expect(isPeerMessage(frame)).toBe(false);
    }
  });

  it("rejects join frames that spoof invalid preferred colors", () => {
    expect(
      isPeerMessage({
        type: "join",
        displayName: "Alice",
        guestId: "guest:1",
        preferredColor: "transparent",
      }),
    ).toBe(false);
    expect(
      isPeerMessage({
        type: "join",
        displayName: "Alice",
        guestId: "guest:1",
        preferredColor: null,
      }),
    ).toBe(false);
    expect(
      isPeerMessage({
        type: "join",
        displayName: "Alice",
        guestId: "guest:1",
        preferredColor: 42,
      }),
    ).toBe(false);
  });

  it("accepts join frames that omit preferredColor and any in-enum color", () => {
    expect(
      isPeerMessage({
        type: "join",
        displayName: "Alice",
        guestId: "guest:1",
      }),
    ).toBe(true);
    for (const preferredColor of AVAILABLE_COLORS) {
      expect(
        isPeerMessage({
          type: "join",
          displayName: "Alice",
          guestId: "guest:1",
          preferredColor,
        }),
      ).toBe(true);
    }
  });

  it("rejects move frames that exceed the board range or are non-integers", () => {
    expect(isPeerMessage({ type: "move", index: -1 })).toBe(false);
    expect(
      isPeerMessage({ type: "move", index: PEER_MAX_BOARD_INDEX + 1 }),
    ).toBe(false);
    expect(isPeerMessage({ type: "move", index: 1.5 })).toBe(false);
    expect(isPeerMessage({ type: "move", index: "4" })).toBe(false);
    expect(isPeerMessage({ type: "move", index: Number.NaN })).toBe(false);
    expect(isPeerMessage({ type: "move", index: Number.POSITIVE_INFINITY })).toBe(
      false,
    );
  });

  it("accepts move indices at both ends of the valid range", () => {
    expect(isPeerMessage({ type: "move", index: 0 })).toBe(true);
    expect(isPeerMessage({ type: "move", index: PEER_MAX_BOARD_INDEX })).toBe(true);
  });

  it("rejects rematch requesters that are not in the PlayerSymbol enum", () => {
    expect(isPeerMessage({ type: "rematchRequested", requesterSymbol: "Z" })).toBe(
      false,
    );
    expect(isPeerMessage({ type: "rematchRequested", requesterSymbol: null })).toBe(
      false,
    );
  });

  it("rejects unknown protocol types", () => {
    expect(isPeerMessage({ type: "admin", command: "win" })).toBe(false);
    expect(isPeerMessage({ type: "peer-left", reason: "expired" })).toBe(false);
    expect(isPeerMessage({ type: "welcome", role: "host" })).toBe(false);
  });

  it("rejects payload-less frames that smuggle extra fields (F85)", () => {
    // These frames define no payload: anything but the type is a field the
    // protocol does not have, and a gate that accepts it lets a peer carry
    // state the handlers never read.
    for (const type of [
      "rematchAccept",
      "rematchDecline",
      "rematchCancel",
      "leave",
      "joinRefused",
      "sync_request",
    ] as const) {
      expect(isPeerMessage({ type })).toBe(true);
      expect(isPeerMessage({ type, extra: 1 })).toBe(false);
      expect(isPeerMessage({ type, gameState: baselineState() })).toBe(false);
      expect(isPeerMessage({ type, index: 0 })).toBe(false);
    }
  });

  it("still accepts the `protocol` stamp that earlier builds put on every frame", () => {
    // A peer on an older build stamps it; refusing it dropped rematch answers
    // and leave frames. It is the only tolerated key.
    expect(isPeerMessage({ type: "rematchAccept", protocol: "tictactoe:v1" })).toBe(true);
    expect(isPeerMessage({ type: "rematchAccept", protocol: "x", extra: 1 })).toBe(false);
  });
});

describe("isPeerMessage hostile game-state frames", () => {
  it("rejects gameState with an oversized board", () => {
    const frame = validMessage();
    frame.gameState.board = new Array(20).fill(null);
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with non-cell entries", () => {
    const frame = validMessage();
    (frame.gameState as unknown as { board: unknown[] }).board = Array(9).fill("Z");
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState that declares an unknown game mode", () => {
    const frame = validMessage();
    (frame.gameState as unknown as { gameMode: unknown }).gameMode = "REALTIME_PvP";
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState that uses an unknown AI difficulty", () => {
    for (const aiDifficulty of ["INSANE", "GIGA", null, 42]) {
      const frame = validMessage();
      (frame.gameState as unknown as { aiDifficulty: unknown }).aiDifficulty =
        aiDifficulty;
      expect(isPeerMessage(frame)).toBe(false);
    }
  });

  it("rejects gameState that uses an unknown PlayerType", () => {
    const frame = validMessage();
    (
      frame.gameState.players[PlayerSymbol.X] as unknown as { type: unknown }
    ).type = "BOT";
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState that uses an unknown color", () => {
    const frame = validMessage();
    (
      frame.gameState.players[PlayerSymbol.X] as unknown as { color: unknown }
    ).color = "rainbow";
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with a synthetic winningCombination", () => {
    const gameState = wonState();
    (
      gameState as unknown as { winningCombination: unknown }
    ).winningCombination = "0,1,2";
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
  });

  it("rejects gameState with a winningCombination that is not in the canonical set", () => {
    const frame = validMessage();
    // A permutation not matching any winning row (use indices {0,1,4})
    frame.gameState.winningCombination = [0, 1, 4] as never;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects a won gameState whose winningCombination carries an extra cell", () => {
    const gameState = wonState();
    gameState.winningCombination = [
      ...WINNING_COMBINATIONS[0],
      0,
    ] as never;
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
  });

  it("accepts a winningCombination that matches one of the canonical rows", () => {
    const state = wonState();
    expect(state.winningCombination).toEqual([...WINNING_COMBINATIONS[0]]);
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(true);
  });

  it("rejects a winner + winningCombination the board does not contain (F192)", () => {
    const frame = validMessage();
    // All-O board but a claimed X win — individually valid fields,
    // collectively impossible.
    frame.gameState.board = Array(9).fill(PlayerSymbol.O) as never;
    frame.gameState.winner = PlayerSymbol.X;
    frame.gameState.winningCombination = [...WINNING_COMBINATIONS[0]] as never;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects a winner with a null winningCombination on every state frame (F404)", () => {
    // The F192 cross-check used to fire only when BOTH fields were set, so
    // winner:X + winningCombination:null minted a phantom win — reachable
    // through the state_snapshot branch added for reconnect sync.
    const state = {
      ...baselineState(),
      gameStatus: GameStatus.COMPLETED,
      winner: PlayerSymbol.X,
      winningCombination: null,
    };
    expect(isPeerMessage({ type: "state_snapshot", gameState: state })).toBe(
      false,
    );
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(false);
    expect(
      isPeerMessage({
        type: "joined",
        symbol: PlayerSymbol.O,
        color: Color.RED,
        gameState: state,
      }),
    ).toBe(false);
    expect(
      isPeerMessage({
        type: "gameStart",
        symbol: PlayerSymbol.O,
        gameState: state,
      }),
    ).toBe(false);
  });

  it("rejects a winningCombination with a null winner — the mirror F404 case", () => {
    const state = {
      ...baselineState(),
      winner: null,
      winningCombination: [...WINNING_COMBINATIONS[0]],
    };
    expect(isPeerMessage({ type: "state_snapshot", gameState: state })).toBe(
      false,
    );
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(false);
  });

  it("rejects gameState with lastMoveIndex out of range", () => {
    const frame = validMessage();
    (frame.gameState as unknown as { lastMoveIndex: unknown }).lastMoveIndex = 99;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with lastMoveIndex that is not an integer", () => {
    const frame = validMessage();
    (frame.gameState as unknown as { lastMoveIndex: unknown }).lastMoveIndex = 0.5;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with a turnTimeRemaining value that exceeds the budget", () => {
    const frame = validMessage();
    frame.gameState.turnTimeRemaining = PEER_MAX_TURN_MS + 1000;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with a negative turnTimeRemaining", () => {
    const frame = validMessage();
    frame.gameState.turnTimeRemaining = -1;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with a non-numeric turnTimeRemaining", () => {
    const frame = validMessage();
    (frame.gameState as unknown as { turnTimeRemaining: unknown }).turnTimeRemaining =
      "1000";
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("accepts a safe integer turn deadline", () => {
    const frame = validMessage();
    frame.gameState.turnDeadlineAt = Date.now() + TURN_DURATION_MS;
    expect(isPeerMessage(frame)).toBe(true);
  });

  it("rejects malformed turn deadlines", () => {
    const overMax = validMessage();
    overMax.gameState.turnDeadlineAt = PEER_MAX_TURN_DEADLINE + 1;
    expect(isPeerMessage(overMax)).toBe(false);

    const fractional = validMessage();
    fractional.gameState.turnDeadlineAt = Date.now() + 0.5;
    expect(isPeerMessage(fractional)).toBe(false);
  });

  it("rejects gameState with a maxMoves outside the configured rule range", () => {
    const frame = validMessage();
    frame.gameState.maxMoves = GAME_RULES.MAX_MOVES_PER_PLAYER + 1;
    expect(isPeerMessage(frame)).toBe(false);
    frame.gameState.maxMoves = 0;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with a negative moveCount", () => {
    const frame = validMessage();
    frame.gameState.moveCount = -1;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState with non-integer moveCount", () => {
    const frame = validMessage();
    frame.gameState.moveCount = 1.5;
    expect(isPeerMessage(frame)).toBe(false);
  });

  // F347: moveCount was the only wire scalar with no upper bound — every
  // sibling (maxMoves, moves arrays, timer fields) is capped. The ceiling
  // is an absurdity bound, far past any game a live room could reach.
  it("rejects gameState with moveCount above the wire ceiling (F347)", () => {
    const frame = validMessage();
    frame.gameState.moveCount = PEER_MAX_MOVE_COUNT + 1;
    expect(isPeerMessage(frame)).toBe(false);

    const survivor = {
      ...baselineState(),
      board: [
        PlayerSymbol.X, PlayerSymbol.X, null, PlayerSymbol.X, null,
        PlayerSymbol.O, null, PlayerSymbol.O, PlayerSymbol.O,
      ],
      moves: {
        [PlayerSymbol.X]: [0, 1, 3],
        [PlayerSymbol.O]: [5, 7, 8],
      },
      nextToRemove: {
        [PlayerSymbol.X]: 0,
        [PlayerSymbol.O]: 5,
      },
      moveCount: PEER_MAX_MOVE_COUNT,
      lastMoveIndex: 8,
      currentPlayer: PlayerSymbol.X,
    };
    expect(isPeerMessage({ type: "gameUpdate", gameState: survivor })).toBe(true);
  });

  // F347: turnNotice is the one wire-reachable GameState string field that
  // had no bound at all — a hostile gameUpdate could store an arbitrarily
  // long string into guest state on every frame. It is UX copy like the
  // error-message field, so it shares that bound.
  it("rejects gameState with an oversized or malformed turnNotice (F347)", () => {
    const frame = validMessage();
    (
      frame.gameState as unknown as { turnNotice: unknown }
    ).turnNotice = "x".repeat(PEER_MAX_ERROR_LENGTH + 1);
    expect(isPeerMessage(frame)).toBe(false);

    (frame.gameState as unknown as { turnNotice: unknown }).turnNotice = 42;
    expect(isPeerMessage(frame)).toBe(false);

    // A lone surrogate passes the length bound but renders as U+FFFD.
    (frame.gameState as unknown as { turnNotice: unknown }).turnNotice =
      "Ada ran out of time\uD83E";
    expect(isPeerMessage(frame)).toBe(false);

    // The real producer's payload and the cleared (absent) form both pass.
    (frame.gameState as unknown as { turnNotice: unknown }).turnNotice =
      "Ada ran out of time";
    expect(isPeerMessage(frame)).toBe(true);
    delete (frame.gameState as unknown as { turnNotice?: unknown }).turnNotice;
    expect(isPeerMessage(frame)).toBe(true);
  });

  // F471: isPlayerConfig validated that p.symbol was a PlayerSymbol but not
  // that it matched the map key, so players.X.symbol === "O" passed — a
  // state the engine cannot produce (freshGameState always writes the key
  // into symbol). Same impossible-state family as F192/F404.
  it("rejects gameState whose player symbol disagrees with its map key (F471)", () => {
    const frame = validMessage();
    // Swap the two player configs: every field stays individually valid,
    // only the key↔symbol pairing becomes impossible.
    const players = frame.gameState.players;
    [players[PlayerSymbol.X], players[PlayerSymbol.O]] = [
      players[PlayerSymbol.O],
      players[PlayerSymbol.X],
    ];
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState where moves.X contains out-of-range indices", () => {
    const frame = validMessage();
    frame.gameState.moves[PlayerSymbol.X] = [0, 99, 2] as never;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState where moves.X exceeds the maxMoves cap", () => {
    const frame = validMessage();
    frame.gameState.moves[PlayerSymbol.X] = [0, 1, 2, 3] as never;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects gameState where nextToRemove points off the board", () => {
    const frame = validMessage();
    frame.gameState.nextToRemove[PlayerSymbol.X] = -2;
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("accepts a fully well-formed state built from the freshGameState + legal move", () => {
    const state = makeMove(baselineState(), 0);
    if (!state) throw new Error("seed move must be legal");
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(true);
  });

  it("rejects a totally hostile game-state envelope", () => {
    const frame = {
      type: "gameUpdate",
      gameState: {
        board: [],
        currentPlayer: 1,
        winner: "Z",
        winningCombination: [99, 99, 99],
        lastMoveIndex: -5,
        players: { X: {}, O: {} },
        moves: { X: [], O: [] },
        nextToRemove: { X: "nope", O: 5 },
        maxMoves: 999,
        moveCount: -3,
        gameStatus: "WRONG",
        gameMode: "BEZERK",
        aiDifficulty: "INSANE",
        turnTimeRemaining: Number.POSITIVE_INFINITY,
      },
    };
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("rejects a joined frame with a non-enum color or symbol", () => {
    const frame = {
      type: "joined",
      symbol: "Z",
      color: "rainbow",
      gameState: baselineState(),
    };
    expect(isPeerMessage(frame)).toBe(false);
  });

  it("accepts a joined frame with a canonical PlayerSymbol and Color", () => {
    expect(
      isPeerMessage({
        type: "joined",
        symbol: PlayerSymbol.X,
        color: Color.BLUE,
        gameState: baselineState(),
      }),
    ).toBe(true);
  });

  it("rejects an oversized moves.X entry that claims more than maxMoves", () => {
    const state = baselineState();
    state.moves[PlayerSymbol.X] = Array(GAME_RULES.MAX_MOVES_PER_PLAYER + 1).fill(
      0,
    ) as never;
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(false);
  });

  it("rejects winner values outside the PlayerSymbol enum", () => {
    const state = baselineState();
    state.winner = "Z" as never;
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(false);
  });

  it("uses the canonical colors set when validating wire colors", () => {
    for (const color of AVAILABLE_COLORS) {
      const gameState = baselineState();
      gameState.players[PlayerSymbol.X].color = color;
      expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(true);
      expect(
        isPeerMessage({
          type: "join",
          displayName: "Alice",
          guestId: "guest:1",
          preferredColor: color,
        }),
      ).toBe(true);
    }
    const spoofed = baselineState();
    (
      spoofed.players[PlayerSymbol.X] as unknown as { color: unknown }
    ).color = "rainbow";
    expect(isPeerMessage({ type: "gameUpdate", gameState: spoofed })).toBe(false);
    expect(
      isPeerMessage({
        type: "join",
        displayName: "Alice",
        guestId: "guest:1",
        preferredColor: "rainbow",
      }),
    ).toBe(false);
  });

  it("rejects canonical AI difficulty values on every online state frame", () => {
    for (const aiDifficulty of Object.values(AI_Difficulty)) {
      const gameState = { ...baselineState(), aiDifficulty };
      expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
      expect(isPeerMessage({ type: "state_snapshot", gameState })).toBe(false);
      expect(
        isPeerMessage({
          type: "joined",
          symbol: PlayerSymbol.X,
          color: gameState.players[PlayerSymbol.X].color,
          gameState,
        }),
      ).toBe(false);
    }
  });
});

describe("isPeerMessage joined payload", () => {
  it("rejects joined when the nested gameState is malformed", () => {
    expect(
      isPeerMessage({
        type: "joined",
        symbol: PlayerSymbol.O,
        color: Color.RED,
        gameState: { ...baselineState(), board: Array(5).fill(null) },
      }),
    ).toBe(false);
  });
});

// A forfeit ends a game without a completed line, so `winner` is set while
// `winningCombination` stays null. That is precisely the shape F404 rejects
// as a phantom win — so `applyForfeitIfActive` used to mint a state that the
// receiving peer's own validator dropped. The flag is what separates the
// legitimate forfeit from a peer claiming a win it never made; without it,
// every resync of a finished game (a rejoining peer's `joined`, a sync
// snapshot, a rejected move's correction) was silently discarded and the
// joiner waited forever on a frame that could never validate.
describe("forfeit state survives the wire validator", () => {
  const forfeited = () =>
    applyForfeitIfActive(baselineState(), PlayerSymbol.X);

  it("marks the forfeit and leaves the line empty", () => {
    const state = forfeited();
    expect(state.winner).toBe(PlayerSymbol.X);
    expect(state.gameStatus).toBe(GameStatus.COMPLETED);
    expect(state.winningCombination).toBeNull();
    expect(state.forfeited).toBe(true);
  });

  it("validates on every frame type that can carry it", () => {
    const gameState = forfeited();
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(true);
    expect(isPeerMessage({ type: "state_snapshot", gameState })).toBe(true);
    expect(
      isPeerMessage({
        type: "joined",
        symbol: PlayerSymbol.O,
        color: Color.RED,
        gameState,
      }),
    ).toBe(true);
  });

  it("still rejects an UNFLAGGED winner with no line — the F404 guard is intact", () => {
    const { forfeited: _dropped, ...unflagged } = forfeited();
    expect(
      isPeerMessage({ type: "gameUpdate", gameState: unflagged }),
    ).toBe(false);
  });

  // F787: the forfeit flag used to skip the winner/board consistency check
  // for EVERY line, so a flagged state could highlight a winning line whose
  // cells do not hold the winner. The flag only excuses a missing line.
  describe("F787: the forfeit flag does not excuse a winning line", () => {
    const line = [...WINNING_COMBINATIONS[0]] as never;
    const frame = (gameState: unknown) =>
      [
        { type: "gameUpdate", gameState },
        { type: "state_snapshot", gameState },
      ] as const;

    it("rejects a flagged forfeit whose line the board does not contain", () => {
      // Empty board, winner X, forfeited:true, canonical line: individually
      // valid fields, collectively impossible.
      const contradictory = { ...forfeited(), winningCombination: line };
      for (const message of frame(contradictory)) {
        expect(isPeerMessage(message)).toBe(false);
      }
    });

    it("rejects a flagged forfeit that carries any line, even a consistent one", () => {
      // A forfeit ends the game without a completed line; no producer writes
      // both, so a flagged state with a line is not a shape to accept.
      const board = baselineState().board.slice();
      for (const i of WINNING_COMBINATIONS[0]) board[i] = PlayerSymbol.X;
      const flaggedWin = { ...forfeited(), board, winningCombination: line };
      for (const message of frame(flaggedWin)) {
        expect(isPeerMessage(message)).toBe(false);
      }
    });

    it("controls: a genuine win and a genuine forfeit still validate", () => {
      for (const message of frame(wonState())) {
        expect(isPeerMessage(message)).toBe(true);
      }
      for (const message of frame(forfeited())) expect(isPeerMessage(message)).toBe(true);
    });
  });

  it("rejects a stray forfeit flag that no state this code produces can carry", () => {
    // A flag on a live game, or on a game with no winner, is not a shape any
    // caller can build — reject rather than let it ride through to the UI.
    expect(
      isPeerMessage({
        type: "gameUpdate",
        gameState: { ...baselineState(), forfeited: true },
      }),
    ).toBe(false);
    expect(
      isPeerMessage({
        type: "gameUpdate",
        gameState: {
          ...forfeited(),
          winner: null,
        },
      }),
    ).toBe(false);
  });
});

// `pause` is a host→guest session signal: the host froze its clock. It must
// not carry game state (the host still broadcasts that separately) and must
// not be craftable into anything else.
describe("isPeerMessage pause frame", () => {
  it("accepts a well-formed pause signal both ways", () => {
    expect(isPeerMessage({ type: "pause", paused: true })).toBe(true);
    expect(isPeerMessage({ type: "pause", paused: false })).toBe(true);
  });

  it("rejects a non-boolean pause flag", () => {
    expect(isPeerMessage({ type: "pause", paused: "yes" })).toBe(false);
    expect(isPeerMessage({ type: "pause", paused: 1 })).toBe(false);
    expect(isPeerMessage({ type: "pause" })).toBe(false);
  });

  it("ignores an extra gameState rather than trusting it", () => {
    // A guest must not be able to assert authority over the game through the
    // session channel. The validator is a tolerant reader — it checks the
    // fields it knows and ignores the rest — so a smuggled gameState is
    // simply not read by the pause branch. State only ever takes effect on
    // the state-bearing frames, which validate `winner` against the board.
    expect(
      isPeerMessage({
        type: "pause",
        paused: true,
        gameState: { ...baselineState(), winner: PlayerSymbol.X },
      }),
    ).toBe(true);

    // The state-bearing frames still refuse that same payload.
    const smuggled = { ...baselineState(), winner: PlayerSymbol.X };
    expect(isPeerMessage({ type: "gameUpdate", gameState: smuggled })).toBe(false);
  });
});

describe("variant field on the wire", () => {
  it("accepts a state with no variant field (older clients)", () => {
    const state = { ...baselineState() } as Record<string, unknown>;
    delete state.variant;
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(true);
  });

  it("accepts an explicit VANISH variant", () => {
    const gameState = { ...baselineState(), variant: "VANISH" };
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(true);
  });

  it("accepts a MOVE-variant state on every frame type", () => {
    const gameState = { ...baselineState(), variant: "MOVE" };
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(true);
    expect(isPeerMessage({ type: "state_snapshot", gameState })).toBe(true);
    expect(
      isPeerMessage({ type: "gameStart", gameState, symbol: PlayerSymbol.X }),
    ).toBe(true);
    expect(
      isPeerMessage({
        type: "joined",
        symbol: PlayerSymbol.O,
        color: Color.RED,
        gameState,
      }),
    ).toBe(true);
  });

  it("rejects unknown variant strings", () => {
    const gameState = { ...baselineState(), variant: "SPEED" };
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
  });
});

describe("MOVE-variant wire contract", () => {
  const moveState = () => {
    const state = baselineState();
    state.variant = "MOVE" as never;
    state.nextToRemove = { [PlayerSymbol.X]: null, [PlayerSymbol.O]: null };
    return state;
  };

  const relocateState = () => {
    let state = moveState();
    for (const index of [0, 3, 1, 4, 8, 7]) {
      const next = makeMove(state, index);
      if (!next) throw new Error("seed placements must be legal");
      state = next;
    }
    return state;
  };

  it("accepts a MOVE-variant state whose nextToRemove is null for both", () => {
    expect(isPeerMessage({ type: "gameUpdate", gameState: relocateState() })).toBe(true);
  });

  it("rejects a MOVE state carrying a non-null nextToRemove", () => {
    const state = relocateState();
    state.nextToRemove = { ...state.nextToRemove, [PlayerSymbol.X]: 0 };
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(false);
  });

  it("accepts a move frame with a bounded from index", () => {
    expect(isPeerMessage({ type: "move", index: 2, from: 8 })).toBe(true);
    expect(isPeerMessage({ type: "move", index: 2 })).toBe(true);
  });

  it("rejects a move frame with a hostile from index", () => {
    expect(isPeerMessage({ type: "move", index: 2, from: -1 })).toBe(false);
    expect(isPeerMessage({ type: "move", index: 2, from: 9 })).toBe(false);
    expect(isPeerMessage({ type: "move", index: 2, from: 1.5 })).toBe(false);
    expect(isPeerMessage({ type: "move", index: 2, from: Number.MAX_SAFE_INTEGER })).toBe(false);
  });

  it("host rejects a relocation from an opponent's mark", () => {
    const state = relocateState();
    expect(applyAuthorizedMove(state, 2, PlayerSymbol.X, 3)).toBeNull();
  });

  it("host rejects a relocation from an empty cell", () => {
    const state = relocateState();
    expect(applyAuthorizedMove(state, 2, PlayerSymbol.X, 5)).toBeNull();
  });

  it("host rejects a relocation in a VANISH room", () => {
    let state = baselineState();
    for (const index of [0, 3, 1, 4, 8, 7]) {
      const next = makeMove(state, index);
      if (!next) throw new Error("seed placements must be legal");
      state = next;
    }
    expect(applyAuthorizedMove(state, 2, PlayerSymbol.X, 8)).toBeNull();
  });

  it("host rejects a placement in MOVE when the mover already has three marks", () => {
    const state = relocateState();
    expect(applyAuthorizedMove(state, 2, PlayerSymbol.X)).toBeNull();
  });

  it("host accepts a legal relocation in MOVE", () => {
    const state = relocateState();
    const next = applyAuthorizedMove(state, 2, PlayerSymbol.X, 8);
    expect(next).not.toBeNull();
    expect(next?.board[8]).toBeNull();
    expect(next?.board[2]).toBe(PlayerSymbol.X);
  });

  const slideRelocateState = () => {
    let state = baselineState();
    state.variant = "SLIDE" as never;
    for (const index of [0, 3, 1, 4, 8, 7]) {
      const next = makeMove(state, index);
      if (!next) throw new Error("seed placements must be legal");
      state = next;
    }
    return state;
  };

  it("accepts a SLIDE-variant state whose nextToRemove follows the ledger", () => {
    const state = slideRelocateState();
    expect(state.nextToRemove[PlayerSymbol.X]).toBe(0);
    expect(isPeerMessage({ type: "gameUpdate", gameState: state })).toBe(true);
  });

  it("host accepts an adjacent slide in SLIDE", () => {
    const state = slideRelocateState();
    const next = applyAuthorizedMove(state, 2, PlayerSymbol.X, 1);
    expect(next).not.toBeNull();
    expect(next?.board[1]).toBeNull();
    expect(next?.board[2]).toBe(PlayerSymbol.X);
    expect(next?.moves[PlayerSymbol.X]).toEqual([0, 8, 2]);
  });

  it("host rejects a non-adjacent slide in SLIDE", () => {
    const state = slideRelocateState();
    expect(applyAuthorizedMove(state, 2, PlayerSymbol.X, 8)).toBeNull();
    expect(applyAuthorizedMove(state, 6, PlayerSymbol.X, 1)).toBeNull();
  });

  it("host still accepts a placement at three marks in SLIDE", () => {
    const state = slideRelocateState();
    const next = applyAuthorizedMove(state, 2, PlayerSymbol.X);
    expect(next).not.toBeNull();
    expect(next?.board[0]).toBeNull();
    expect(next?.board[2]).toBe(PlayerSymbol.X);
  });
});

describe("turnDurationMs on the wire", () => {
  it("accepts the selectable budgets and an absent field", () => {
    for (const turnDurationMs of [undefined, 5_000, 10_000, 20_000]) {
      const gameState = {
        ...baselineState(),
        turnDurationMs,
        turnTimeRemaining: turnDurationMs ?? TURN_DURATION_MS,
      };
      if (turnDurationMs === undefined) delete gameState.turnDurationMs;
      expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(true);
    }
  });

  it("rejects null — a clockless game never goes online", () => {
    const gameState = { ...baselineState(), turnDurationMs: null };
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
  });

  it("rejects non-selectable budgets", () => {
    for (const turnDurationMs of [0, 1, 7_000, 15_000, -5_000, 5_000.5, "5000"]) {
      const gameState = { ...baselineState(), turnDurationMs };
      expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
    }
  });

  it("accepts a remaining budget up to the state's own duration", () => {
    const gameState = {
      ...baselineState(),
      turnDurationMs: 20_000,
      turnTimeRemaining: 20_000,
    };
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(true);
  });

  it("rejects a remaining budget past the state's own duration", () => {
    const gameState = {
      ...baselineState(),
      turnDurationMs: 5_000,
      turnTimeRemaining: 5_001,
    };
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
  });

  it("caps a legacy (absent-duration) state at the 10s budget", () => {
    const gameState = { ...baselineState(), turnTimeRemaining: 10_001 };
    delete (gameState as Record<string, unknown>).turnDurationMs;
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(false);
  });

  it("accepts a 20s remaining that the old 10s ceiling would have dropped", () => {
    const gameState = {
      ...baselineState(),
      turnDurationMs: 20_000,
      turnTimeRemaining: 15_000,
    };
    expect(isPeerMessage({ type: "gameUpdate", gameState })).toBe(true);
  });
});
