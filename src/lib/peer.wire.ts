import {
  AVAILABLE_COLORS,
  GAME_RULES,
  GameModes,
  GameVariants,
  GameStatus,
  LEGACY_SHAPES,
  Color,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  TURN_DURATION_OPTIONS,
  WINNING_COMBINATIONS,
  isTurnDurationOption,
  AI_Difficulty,
} from "@/game/constants";
import { turnDurationOf, type GameState, type Move } from "@/game/logic";
import { MAX_REPLAY_MOVES } from "@/lib/replayCode";
import { isReaction, type Reaction } from "@/lib/social";

/**
 * The wire: what a peer may send, what bounds apply, and the validators that
 * decide whether a frame is admitted at all.
 *
 * Split out of `peer.ts`, which held this trust boundary, the state mutations
 * AND user-facing copy in one 623-line module — so the security-critical
 * predicates could only be read next to a ternary that picks Spanish strings.
 * Nothing here mutates game state; see `peer.apply.ts` for that.
 */

export type PeerMessage =
  | { type: "social_reaction"; id: Reaction }
  | { type: "join"; displayName: string; guestId: string; preferredColor?: Color; protocolVersion?: number }
  | { type: "joined"; symbol: PlayerSymbol; color: Color; gameState: GameState; roundMoves?: readonly Move[]; round?: number }
  | { type: "gameStart"; symbol: PlayerSymbol; gameState: GameState; roundMoves?: readonly Move[]; round?: number }
  | { type: "gameUpdate"; gameState: GameState; roundMoves?: readonly Move[]; timeoutName?: string; round?: number }
  | { type: "move"; index: number; from?: number }
  | { type: "rematchRequested"; requesterSymbol: PlayerSymbol }
  | { type: "rematchAccept" }
  | { type: "rematchDecline" }
  | { type: "rematchCancel" }
  | { type: "leave" }
  | { type: "joinRefused" }
  | { type: "sync_request" }
  | { type: "state_snapshot"; gameState: GameState; roundMoves?: readonly Move[]; symbol?: PlayerSymbol; round?: number }
  /**
   * Host → guest: the host froze the clock (Settings/Help/confirm open).
   * Without this the guest's countdown drained to 0 against a clock that had
   * stopped, and any move it sent was refused with no explanation — the
   * optimistic mark just vanished. The guest stops its own clock and says
   * why, so a refusal is legible instead of mysterious.
   */
  | { type: "pause"; paused: boolean };

/** Hard upper bound on inbound wire-message scalar string fields. */
export const PEER_MAX_ID_LENGTH = 64;
/** Display names come from forms/sanitizers but a wire peer can spoof length. */
export const PEER_MAX_NAME_LENGTH = 20;
/** Allowed move indices are 0..BOARD_SIZE-1 — keep a numeric guard rail here too. */
export const PEER_MAX_BOARD_INDEX = GAME_RULES.BOARD_SIZE - 1;
/** Turn timer wire values must stay inside the configured duration window. */
export const PEER_MAX_TURN_MS = Math.max(...TURN_DURATION_OPTIONS);
/** Absolute timer deadlines must remain finite safe integers on the wire. */
export const PEER_MAX_TURN_DEADLINE = Number.MAX_SAFE_INTEGER;
/** Error strings on the wire are UX copy, not an unbounded dump. */
export const PEER_MAX_ERROR_LENGTH = 200;
/**
 * F347: absurdity bound on moveCount — every sibling scalar (maxMoves, the
 * moves arrays, the timer fields) is capped and this one was not. A turn
 * can burn at most TURN_DURATION_MS under the host's timer and the wire
 * deadline window is itself capped at 24h (~8,640 moves at full burn), so
 * five digits is past any game a live room could reach. Selfplay already
 * treats 120 plies as "effectively endless".
 */
export const PEER_MAX_MOVE_COUNT = 10_000;
export const PEER_MAX_ROUND = 1_000_000;

/** Wire payload for any host→guest state send. The absolute
 *  `turnDeadlineAt` is computed on the HOST clock — a guest whose clock
 *  skews would honor it verbatim and corrupt its displayed countdown
 *  (devin 09-01 finding; forfeits stay host-authoritative). Strip it and
 *  send the remaining duration instead: the guest anchors
 *  `now + turnTimeRemaining` on its own clock, trading skew for one-way
 *  latency. */
export const toWireGameState = (
  state: GameState,
  now: number = Date.now(),
): GameState => ({
  ...state,
  turnDeadlineAt: undefined,
  turnTimeRemaining:
    state.turnDeadlineAt !== undefined
      ? Math.max(0, state.turnDeadlineAt - now)
      : state.turnTimeRemaining,
});

const isPlayerSymbol = (value: unknown): value is PlayerSymbol =>
  value === PlayerSymbol.X || value === PlayerSymbol.O;

const oneOf = <T extends string>(allowed: readonly T[]) => {
  const set: ReadonlySet<string> = new Set(allowed);
  return (value: unknown): value is T =>
    typeof value === "string" && set.has(value);
};

const isColor = oneOf(AVAILABLE_COLORS);
const isSymbolShape = oneOf(Object.values(SymbolShape));

/**
 * An older cached client still names the hexagon the crescent replaced. Its
 * frames would fail validation and drop the whole game, so map the id in place
 * before they are checked. Frames without a game state, and shapes already
 * current, are left untouched.
 */
export const migrateLegacyShapes = (message: unknown): void => {
  if (typeof message !== "object" || message === null) return;
  const players = (message as { gameState?: { players?: unknown } }).gameState?.players;
  if (typeof players !== "object" || players === null) return;
  for (const player of Object.values(players)) {
    if (typeof player !== "object" || player === null) continue;
    const record = player as { shape?: unknown };
    if (typeof record.shape === "string" && record.shape in LEGACY_SHAPES) {
      record.shape = LEGACY_SHAPES[record.shape];
    }
  }
};

const isGameStatus = oneOf([
  GameStatus.WAITING,
  GameStatus.ACTIVE,
  GameStatus.COMPLETED,
]);
const isGameMode = oneOf([
  GameModes.VS_COMPUTER,
  GameModes.VS_FRIEND,
  GameModes.ONLINE,
]);
const isAiDifficulty = oneOf([
  AI_Difficulty.EASY,
  AI_Difficulty.NORMAL,
  AI_Difficulty.HARD,
]);
const isPlayerType = oneOf([
  PlayerTypes.HUMAN,
  PlayerTypes.COMPUTER,
]);
const isGameVariant = oneOf([
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
]);

const isIntegerInRange = (
  value: unknown,
  min: number,
  max: number,
): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;

const isBoundedCellIndex = (value: unknown): value is number =>
  isIntegerInRange(value, 0, PEER_MAX_BOARD_INDEX);

export const isPeerRound = (value: unknown): value is number =>
  isIntegerInRange(value, 1, PEER_MAX_ROUND);

function completeHistory(length: number, moveCount: unknown) {
  return length === moveCount && length <= MAX_REPLAY_MOVES;
}

export function validRoundMoves(
  value: unknown,
  moveCount: unknown,
): value is readonly Move[] | undefined {
  if (value === undefined) return true;
  if (!Array.isArray(value) || !completeHistory(value.length, moveCount)) return false;
  for (const move of value) {
    if (
      !move ||
      typeof move !== "object" ||
      !(move.from === null || isBoundedCellIndex(move.from)) ||
      !isBoundedCellIndex(move.to) ||
      move.from === move.to
    ) return false;
  }
  return true;
}

export function roundMovesForState(game: GameState, roundMoves: readonly Move[] | undefined) {
  return roundMoves && completeHistory(roundMoves.length, game.moveCount)
    ? { roundMoves }
    : {};
}

export function roundFrameFields(round: number | undefined): { round?: number } {
  return round === undefined ? {} : { round };
}

const isBoundedIndexArray = (
  value: unknown,
  maxLength: number,
): value is number[] =>
  Array.isArray(value) &&
  value.length <= maxLength &&
  value.every(isBoundedCellIndex);

/** A winning combination must be one of the known WINNING_COMBINATIONS rows. */
const isWinningCombination = (
  value: unknown,
): value is readonly [number, number, number] => {
  if (!Array.isArray(value) || value.length !== 3) return false;
  if (!value.every(isBoundedCellIndex)) return false;
  const sorted = [...(value as number[])].sort((a, b) => a - b);
  return WINNING_COMBINATIONS.some((combo) => {
    const cs = [...combo].sort((a, b) => a - b);
    return cs[0] === sorted[0] && cs[1] === sorted[1] && cs[2] === sorted[2];
  });
};

/**
 * F469: a lone surrogate passes a `.length` bound but encodes no character —
 * the DOM renders it as U+FFFD. The producers truncate at code-point
 * boundaries, so a lone surrogate here means a stale or hostile peer, and
 * the frame is rejected rather than sanitized on the way in.
 */
const isWellFormedUtf16 = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
};

/**
 * F813: the F795 character gate lives in identity.ts on the typed/saved-name
 * path — wire frames never pass through it, so a hostile peer could carry
 * C0/C1 controls into the opponent's UI verbatim. Reject (never sanitize,
 * per F469) the same blocks that gate owns: <0x20 and DEL+C1 0x7F–0x9F.
 * `<`/`>` stay legal here: HTML-injection filtering belongs to the input
 * gate, not the wire. Control characters are all BMP, so charCodeAt sees
 * every one; surrogate pairs read >0x9F and pass to isWellFormedUtf16.
 */
const hasNoControlCharacters = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  }
  return true;
};

const isBoundedWellFormedString = (
  value: unknown,
  maxLength: number,
): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maxLength &&
  isWellFormedUtf16(value);

export const isBoundedDisplayName = (value: unknown): value is string =>
  isBoundedWellFormedString(value, PEER_MAX_NAME_LENGTH) &&
  hasNoControlCharacters(value);

// Identifiers travel to the relay and into logs the same way display names
// do, so they get the same lone-surrogate check. Without it a crafted id
// splits a code point across the JSON boundary and corrupts whatever
// renders or logs it downstream.
export const isBoundedIdentifier = (value: unknown): value is string =>
  isBoundedWellFormedString(value, PEER_MAX_ID_LENGTH) &&
  hasNoControlCharacters(value);

const isOptional = <T>(
  value: unknown,
  guard: (candidate: unknown) => candidate is T,
): value is T | undefined => value === undefined || guard(value);

const isBoardCell = (value: unknown): boolean =>
  value === null || isPlayerSymbol(value);

export const isPlayerConfig = (value: unknown, symbol: PlayerSymbol): boolean => {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  if (!isBoundedDisplayName(p.username)) return false;
  if (!isColor(p.color)) return false;
  // F471: the engine always writes symbol identical to the map key
  // (freshGameState/createInitialGameState), so a players.X entry carrying
  // symbol "O" is a state no producer can make — individually valid fields,
  // impossible pair. Same cross-check family as F192/F404.
  if (p.symbol !== symbol) return false;
  if (!isSymbolShape(p.shape)) return false;
  if (!isPlayerType(p.type)) return false;
  if (
    p.lastMoveAt !== undefined &&
    p.lastMoveAt !== null &&
    !(typeof p.lastMoveAt === "number" && Number.isFinite(p.lastMoveAt))
  ) {
    return false;
  }
  return true;
};

const gameStateInvariantsHold = (state: GameState): boolean => {
  const { board, currentPlayer, gameStatus, winner } = state;
  const movesX = state.moves[PlayerSymbol.X];
  const movesO = state.moves[PlayerSymbol.O];

  if (state.gameMode !== GameModes.ONLINE) return false;
  if (
    state.players[PlayerSymbol.X].type !== PlayerTypes.HUMAN ||
    state.players[PlayerSymbol.O].type !== PlayerTypes.HUMAN
  ) {
    return false;
  }
  if (state.aiDifficulty !== undefined) return false;

  const completed = gameStatus === GameStatus.COMPLETED;
  if ((winner !== null) !== completed) return false;

  const completeLines = WINNING_COMBINATIONS.filter((combo) => {
    const cell = board[combo[0]];
    return cell !== null && cell === board[combo[1]] && cell === board[combo[2]];
  });

  if (winner === null || state.forfeited === true) {
    if (completeLines.length > 0) return false;
  } else {
    const winnerLines = completeLines.filter((combo) => board[combo[0]] === winner);
    if (winnerLines.length !== completeLines.length || winnerLines.length === 0) {
      return false;
    }
    const first = winnerLines[0];
    const claimed = state.winningCombination;
    if (
      claimed === null ||
      claimed[0] !== first[0] ||
      claimed[1] !== first[1] ||
      claimed[2] !== first[2]
    ) {
      return false;
    }
  }

  const unique = (list: number[]) => new Set(list).size === list.length;
  if (!unique(movesX) || !unique(movesO)) return false;
  if (movesX.length > state.maxMoves || movesO.length > state.maxMoves) return false;
  if (!movesX.every((index) => board[index] === PlayerSymbol.X)) return false;
  if (!movesO.every((index) => board[index] === PlayerSymbol.O)) return false;
  for (let index = 0; index < board.length; index += 1) {
    const cell = board[index];
    if (cell === PlayerSymbol.X && !movesX.includes(index)) return false;
    if (cell === PlayerSymbol.O && !movesO.includes(index)) return false;
  }
  if (movesX.length !== movesO.length && movesX.length !== movesO.length + 1) {
    return false;
  }

  const lastMover = state.moveCount % 2 === 1 ? PlayerSymbol.X : PlayerSymbol.O;
  const nextPlayer = lastMover === PlayerSymbol.X ? PlayerSymbol.O : PlayerSymbol.X;
  if (state.moveCount === 0) {
    if (board.some((cell) => cell !== null)) return false;
    if (movesX.length !== 0 || movesO.length !== 0) return false;
    if (state.lastMoveIndex !== null) return false;
  } else {
    const ledger = lastMover === PlayerSymbol.X ? movesX : movesO;
    if (ledger.length === 0) return false;
    if (state.lastMoveIndex !== ledger[ledger.length - 1]) return false;
    if (state.moveCount < movesX.length + movesO.length) return false;
  }
  if (completed && winner !== null && state.forfeited !== true) {
    if (currentPlayer !== lastMover || winner !== lastMover) return false;
  } else if (currentPlayer !== nextPlayer) {
    return false;
  }

  const isMoveVariant = state.variant === GameVariants.MOVE;
  for (const symbol of [PlayerSymbol.X, PlayerSymbol.O] as const) {
    const ledger = symbol === PlayerSymbol.X ? movesX : movesO;
    const winnerPointer = winner === symbol && completed && state.forfeited !== true;
    const expected = isMoveVariant
      ? null
      : ledger.length < state.maxMoves || winnerPointer
        ? null
        : ledger[0];
    if (state.nextToRemove[symbol] !== expected) return false;
  }

  return true;
};

const isFreshGameStart = (state: GameState): boolean =>
  state.gameStatus === GameStatus.ACTIVE &&
  state.board.every((cell) => cell === null) &&
  state.moves[PlayerSymbol.X].length === 0 &&
  state.moves[PlayerSymbol.O].length === 0 &&
  state.moveCount === 0 &&
  state.lastMoveIndex === null &&
  state.winner === null &&
  state.winningCombination === null &&
  state.forfeited !== true &&
  state.nextToRemove[PlayerSymbol.X] === null &&
  state.nextToRemove[PlayerSymbol.O] === null &&
  state.currentPlayer === PlayerSymbol.X;

export const isGameState = (value: unknown): value is GameState => {
  if (!value || typeof value !== "object") return false;
  const state = value as Record<string, unknown>;

  if (
    !Array.isArray(state.board) ||
    state.board.length !== GAME_RULES.BOARD_SIZE ||
    !state.board.every(isBoardCell)
  ) {
    return false;
  }
  if (!isPlayerSymbol(state.currentPlayer)) return false;
  if (state.winner !== null && !isPlayerSymbol(state.winner)) return false;
  // winningCombination must be either null or a real winning line.
  if (state.winningCombination !== null && !isWinningCombination(state.winningCombination)) {
    return false;
  }
  // F192: a claimed win must actually exist on the board — cross-check
  // that every cell of the winning line holds the winner's symbol, not
  // just that the two fields are individually well-formed. F404: the
  // check must also fire when the combination is missing — a frame
  // carrying `winner` with a null combination minted a phantom win
  // through state_snapshot/gameUpdate. makeMove always sets both
  // fields together, so the only legitimate winner-without-a-line is a
  // forfeit (opponent disconnected), which must set `forfeited` or this
  // validator drops every resync of a finished game (F146 follow-up).
  // F787: the flag excuses only a MISSING line. A forfeit never completes
  // one, so a flagged state that carries a line is rejected outright.
  if (state.winner !== null) {
    const line = state.winningCombination;
    const valid =
      state.forfeited === true
        ? line === null
        : line !== null && line.every((i) => (state.board as unknown[])[i] === state.winner);
    if (!valid) return false;
  }
  // Mirror of the F404 check (review 2026-10-03 repair P2): makeMove
  // always writes winner + winningCombination together, so a claimed
  // line with NO winner is as impossible as a winner with no line.
  if (state.winner === null && state.winningCombination !== null) {
    return false;
  }
  // The forfeit marker is only meaningful on a completed game that names a
  // winner. A stray flag on a live or winnerless state is not a shape this
  // code produces — reject rather than let it ride to the UI.
  if (state.forfeited !== undefined && typeof state.forfeited !== "boolean") {
    return false;
  }
  if (
    state.forfeited === true &&
    (state.winner === null || state.gameStatus !== GameStatus.COMPLETED)
  ) {
    return false;
  }
  if (state.lastMoveIndex !== null && !isBoundedCellIndex(state.lastMoveIndex)) {
    return false;
  }

  const players = state.players as Record<string, unknown> | undefined;
  if (
    !players ||
    !isPlayerConfig(players.X, PlayerSymbol.X) ||
    !isPlayerConfig(players.O, PlayerSymbol.O)
  ) {
    return false;
  }

  const moves = state.moves as Record<string, unknown> | undefined;
  if (!moves) return false;
  if (
    !isBoundedIndexArray(moves.X, GAME_RULES.MAX_MOVES_PER_PLAYER) ||
    !isBoundedIndexArray(moves.O, GAME_RULES.MAX_MOVES_PER_PLAYER)
  ) {
    return false;
  }

  const nextToRemove = state.nextToRemove as Record<string, unknown> | undefined;
  if (!nextToRemove) return false;
  if (
    !(nextToRemove.X === null || isBoundedCellIndex(nextToRemove.X)) ||
    !(nextToRemove.O === null || isBoundedCellIndex(nextToRemove.O))
  ) {
    return false;
  }

  if (!isIntegerInRange(state.maxMoves, 1, GAME_RULES.MAX_MOVES_PER_PLAYER)) {
    return false;
  }

  if (!isIntegerInRange(state.moveCount, 0, PEER_MAX_MOVE_COUNT)) {
    return false;
  }

  if (!isGameStatus(state.gameStatus)) return false;

  if (!isGameMode(state.gameMode)) return false;

  if (state.variant !== undefined && !isGameVariant(state.variant)) {
    return false;
  }

  if (
    state.turnDurationMs !== undefined &&
    !isTurnDurationOption(state.turnDurationMs)
  ) {
    return false;
  }

  if (state.aiDifficulty !== undefined && !isAiDifficulty(state.aiDifficulty)) {
    return false;
  }

  // Timer wire values must be inside the configured window. A peer could
  // otherwise spoof a near-zero value to force a randomized fallback move
  // or a value past the duration to deny the timer entirely.
  if (
    state.turnTimeRemaining !== undefined &&
    state.turnTimeRemaining !== null &&
    !(typeof state.turnTimeRemaining === "number" &&
      Number.isFinite(state.turnTimeRemaining) &&
      state.turnTimeRemaining >= 0 &&
      state.turnTimeRemaining <= PEER_MAX_TURN_MS &&
      state.turnTimeRemaining <= turnDurationOf(state as unknown as GameState)!)
  ) {
    return false;
  }

  if (
    state.turnDeadlineAt !== undefined &&
    state.turnDeadlineAt !== null &&
    !(typeof state.turnDeadlineAt === "number" &&
      Number.isSafeInteger(state.turnDeadlineAt) &&
      state.turnDeadlineAt >= 0 &&
      // Upper bound: deadline must be within a reasonable window (24h
      // from now, plus a clock-skew tolerance). The raw `Date.now()`
      // bound dropped legitimate updates whenever the two devices'
      // clocks differed by more than the remaining turn time (devin
      // 09-07 20:05 finding 4) — the sender's clock may simply be
      // behind ours. The absolute ceiling still blocks the
      // years-ahead garbage the P15 fix targeted.
      state.turnDeadlineAt <=
        Math.min(
          PEER_MAX_TURN_DEADLINE,
          Date.now() + PEER_CLOCK_SKEW_TOLERANCE_MS + 24 * 60 * 60 * 1000,
        ))
  ) {
    return false;
  }

  // F347: turnNotice was the one wire-reachable GameState string field with
  // no bound — a hostile gameUpdate could store an arbitrarily long string
  // into guest state on every frame. It is UX copy like the error-message
  // field, so it shares that bound and the same well-formedness rule as
  // display names (F469): a lone surrogate renders as U+FFFD.
  if (
    state.turnNotice !== undefined &&
    (!isBoundedWellFormedString(state.turnNotice, PEER_MAX_ERROR_LENGTH) ||
      !hasNoControlCharacters(state.turnNotice))
  ) {
    return false;
  }

  return gameStateInvariantsHold(state as unknown as GameState);
};

/**
 * Clock-skew tolerance for wall-clock fields in peer payloads (devin
 * 09-07 20:05 finding 4): two devices' clocks can legitimately differ
 * by minutes; validation must not reject a frame whose deadline was
 * computed against the sender's clock. Five minutes is far beyond any
 * plausible NTP-disciplined skew and far below anything that would
 * break the timer display.
 */
const PEER_CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * True when the frame carries nothing but its type.
 *
 * The payload-less frames (rematchAccept, rematchDecline, rematchCancel,
 * leave, sync_request) have no defined fields, so a frame that carries more
 * than `type` is not a frame this protocol defines. Accepting it would let
 * a peer smuggle fields into the inbound gate that the handlers never read
 * but a later version might (F85).
 *
 * `protocol` is the one tolerated key: builds before this change stamped it
 * on every outbound frame, and a peer still on one would otherwise have its
 * rematch answers and leave frames refused. Nothing reads it.
 */
const hasOnlyType = (message: Record<string, unknown>): boolean => {
  for (const key of Object.keys(message)) {
    if (key !== "type" && key !== "protocol") return false;
  }
  return true;
};

export const isPeerMessage = (value: unknown): value is PeerMessage => {
  if (!value || typeof value !== "object" || !("type" in value)) return false;
  const message = value as Record<string, unknown>;
  switch (message.type) {
    case "social_reaction":
      return isReaction(message.id);
    case "join":
      return (
        isBoundedDisplayName(message.displayName) &&
        isBoundedIdentifier(message.guestId) &&
        isOptional(message.preferredColor, isColor) &&
        (message.protocolVersion === undefined ||
          isIntegerInRange(message.protocolVersion, 1, 999))
      );
    case "joined":
      return (
        isPlayerSymbol(message.symbol) &&
        isColor(message.color) &&
        isGameState(message.gameState) &&
        validRoundMoves(message.roundMoves, message.gameState.moveCount) &&
        isOptional(message.round, isPeerRound) &&
        message.color === message.gameState.players[message.symbol].color
      );
    case "gameStart":
      return (
        isGameState(message.gameState) &&
        validRoundMoves(message.roundMoves, message.gameState.moveCount) &&
        isOptional(message.round, isPeerRound) &&
        isPlayerSymbol(message.symbol) &&
        isFreshGameStart(message.gameState)
      );
    case "gameUpdate":
      return (
        isGameState(message.gameState) &&
        validRoundMoves(message.roundMoves, message.gameState.moveCount) &&
        isOptional(message.round, isPeerRound) &&
        isOptional(message.timeoutName, isBoundedDisplayName)
      );
    case "move":
      return (
        isBoundedCellIndex(message.index) &&
        isOptional(message.from, isBoundedCellIndex)
      );
    case "rematchRequested":
      return isPlayerSymbol(message.requesterSymbol);
    case "rematchAccept":
    case "rematchDecline":
    case "rematchCancel":
    case "leave":
    case "joinRefused":
    case "sync_request":
      // These frames carry no payload: the protocol defines nothing but
      // their type. A frame that smuggles extra fields is not a frame this
      // protocol has, and letting it through widens the inbound gate for
      // every field a future version might add (F85).
      return hasOnlyType(message);
    case "state_snapshot":
      return (
        isGameState(message.gameState) &&
        validRoundMoves(message.roundMoves, message.gameState.moveCount) &&
        isOptional(message.round, isPeerRound) &&
        isOptional(message.symbol, isPlayerSymbol)
      );
    case "pause":
      // Host→guest session signal, not game state. A guest cannot rewrite
      // the host's clock by sending this — the host only ever acts on its own
      // local pause — so accepting the frame on the guest side is safe, and
      // the strict boolean keeps a malformed value off the wire.
      return typeof message.paused === "boolean";
    default:
      return false;
  }
};
