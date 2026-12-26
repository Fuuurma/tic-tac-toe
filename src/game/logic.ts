import {
  AI_Difficulty,
  Color,
  GAME_RULES,
  GameMode,
  GameModes,
  GameStatus,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerType,
  PlayerTypes,
  SymbolShape,
  TURN_DURATION_MS,
  WINNING_COMBINATIONS,
  oppositeSymbol,
  type GameVariant,
} from "./constants";

type CellValue = PlayerSymbol | null;
export type Board = CellValue[];

export type Move = { from: number | null; to: number };

export const MOVE_HISTORY_CAPACITY = 200;

const isHistoryCellIndex = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value < GAME_RULES.BOARD_SIZE;

const isMoveHistoryEntry = (value: unknown): value is Move => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !("from" in value) || !("to" in value)) return false;
  const move = value as { from: unknown; to: unknown };
  if (!(move.from === null || isHistoryCellIndex(move.from))) return false;
  if (!isHistoryCellIndex(move.to)) return false;
  return move.from !== move.to;
};

export const isMoveHistory = (value: unknown): value is Move[] => {
  if (!Array.isArray(value) || value.length > MOVE_HISTORY_CAPACITY) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!isMoveHistoryEntry(value[index])) return false;
  }
  return true;
};

interface PlayerConfig {
  username: string;
  color: Color;
  symbol: PlayerSymbol;
  shape: SymbolShape;
  type: PlayerType;
  lastMoveAt?: number;
}

export interface GameState {
  board: Board;
  currentPlayer: PlayerSymbol;
  winner: PlayerSymbol | null;
  winningCombination: readonly [number, number, number] | null;
  lastMoveIndex: number | null;
  players: Record<PlayerSymbol, PlayerConfig>;
  moves: Record<PlayerSymbol, number[]>;
  gameMode: GameMode;
  variant?: GameVariant;
  challenge?: boolean;
  turnDurationMs?: number | null;
  nextToRemove: Record<PlayerSymbol, number | null>;
  maxMoves: number;
  moveCount: number;
  moveHistory?: Move[];
  gameStatus: GameStatus;
  aiDifficulty?: AI_Difficulty;
  rivalLevel?: number;
  turnTimeRemaining?: number;
  turnDeadlineAt?: number;
  // Set by the local timeout path when a turn expired and a random move
  // was played for that player; surfaced in the HUD. Cleared by the next
  // successful move (makeMove) and absent on fresh states.
  turnNotice?: string;
  /**
   * Set when the game ended because a peer disconnected, not because a line
   * was completed. This is the ONE legitimate case of `winner !== null` with
   * no `winningCombination` — the wire validator requires this flag before
   * accepting such a state, so a peer claiming a win without a line is still
   * rejected as a phantom win (F404). Absent on every non-forfeit state.
   */
  forfeited?: boolean;
}

export const freshGameState = (): GameState => ({
  board: Array(GAME_RULES.BOARD_SIZE).fill(null),
  currentPlayer: PlayerSymbol.X,
  winner: null,
  winningCombination: null,
  lastMoveIndex: null,
  players: {
    [PlayerSymbol.X]: {
      username: "",
      color: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
      symbol: PlayerSymbol.X,
      shape: PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
      type: PlayerTypes.HUMAN,
    },
    [PlayerSymbol.O]: {
      username: "",
      color: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
      symbol: PlayerSymbol.O,
      shape: PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
      type: PlayerTypes.HUMAN,
    },
  },
  moves: { [PlayerSymbol.X]: [], [PlayerSymbol.O]: [] },
  gameMode: GameModes.VS_COMPUTER,
  nextToRemove: { [PlayerSymbol.X]: null, [PlayerSymbol.O]: null },
  maxMoves: GAME_RULES.MAX_MOVES_PER_PLAYER,
  moveCount: 0,
  moveHistory: [],
  gameStatus: GameStatus.WAITING,
});

export const variantOf = (state: GameState): GameVariant =>
  state.variant ?? GameVariants.VANISH;

export interface VariantRules {
  evictsOldest: boolean;
  placementAtMax: boolean;
  shiftScope: "none" | "anywhere" | "adjacent";
}

export const variantRules = (variant: GameVariant): VariantRules => {
  if (variant === GameVariants.MOVE) {
    return { evictsOldest: false, placementAtMax: false, shiftScope: "anywhere" };
  }
  if (variant === GameVariants.SLIDE) {
    return { evictsOldest: true, placementAtMax: true, shiftScope: "adjacent" };
  }
  return { evictsOldest: true, placementAtMax: true, shiftScope: "none" };
};

export const isAdjacent = (a: number, b: number): boolean => {
  if (a === b) return false;
  const rowA = Math.floor(a / 3);
  const colA = a % 3;
  const rowB = Math.floor(b / 3);
  const colB = b % 3;
  return Math.abs(rowA - rowB) <= 1 && Math.abs(colA - colB) <= 1;
};

export const turnDurationOf = (state: GameState): number | null =>
  state.turnDurationMs === undefined ? TURN_DURATION_MS : state.turnDurationMs;

interface InitialGameStateInput {
  gameMode: GameMode;
  variant?: GameVariant;
  challenge?: boolean;
  turnDurationMs?: number | null;
  playerXName: string;
  playerOName: string;
  playerColor: Color;
  opponentColor: Color;
  playerShape?: SymbolShape;
  opponentShape?: SymbolShape;
  aiDifficulty?: AI_Difficulty;
  rivalLevel?: number;
  humanSymbol?: PlayerSymbol;
  opponentType?: PlayerType;
  initialMoves?: Move[];
}

export const createInitialGameState = (
  input: InitialGameStateInput,
  now: number = Date.now(),
): GameState => {
  const state = freshGameState();
  const humanSymbol = input.humanSymbol ?? PlayerSymbol.X;
  const opponentSymbol = oppositeSymbol(humanSymbol);
  const humanName = humanSymbol === PlayerSymbol.X ? input.playerXName : input.playerOName;
  const opponentName = humanSymbol === PlayerSymbol.X ? input.playerOName : input.playerXName;
  const opponentType = input.opponentType ?? (input.gameMode === GameModes.VS_COMPUTER ? PlayerTypes.COMPUTER : PlayerTypes.HUMAN);
  const opponentIsX = opponentSymbol === PlayerSymbol.X;
  const humanShape = input.playerShape ?? PLAYER_CONFIG[humanSymbol].defaultShape;
  const opponentShape = input.opponentShape ?? PLAYER_CONFIG[opponentSymbol].defaultShape;
  const base: GameState = {
    ...state,
    gameStatus: GameStatus.ACTIVE,
    gameMode: input.gameMode,
    variant: input.variant ?? GameVariants.VANISH,
    challenge: input.challenge,
    turnDurationMs: input.turnDurationMs,
    aiDifficulty: input.aiDifficulty,
    rivalLevel: input.rivalLevel,
    turnTimeRemaining:
      input.turnDurationMs === null ? undefined : (input.turnDurationMs ?? TURN_DURATION_MS),
    // `now` is injectable so unit tests + replay can pin the deadline;
    // production callers omit it and the engine reads the wall clock.
    turnDeadlineAt:
      input.turnDurationMs === null ? undefined : now + (input.turnDurationMs ?? TURN_DURATION_MS),
    players: {
      [PlayerSymbol.X]: {
        ...state.players[PlayerSymbol.X],
        username: humanSymbol === PlayerSymbol.X ? humanName : opponentName,
        color: humanSymbol === PlayerSymbol.X ? input.playerColor : input.opponentColor,
        symbol: PlayerSymbol.X,
        shape: humanSymbol === PlayerSymbol.X ? humanShape : opponentShape,
        type: opponentIsX ? opponentType : PlayerTypes.HUMAN,
      },
      [PlayerSymbol.O]: {
        ...state.players[PlayerSymbol.O],
        username: humanSymbol === PlayerSymbol.O ? humanName : opponentName,
        color: humanSymbol === PlayerSymbol.O ? input.playerColor : input.opponentColor,
        symbol: PlayerSymbol.O,
        shape: humanSymbol === PlayerSymbol.O ? humanShape : opponentShape,
        type: !opponentIsX ? opponentType : PlayerTypes.HUMAN,
      },
    },
  };
  if (!input.initialMoves || input.initialMoves.length === 0) return base;
  let seeded = base;
  for (const move of input.initialMoves) {
    if (!isGameActive(seeded)) return base;
    const next = applyMove(seeded, move, now);
    if (!next) return base;
    seeded = next;
  }
  if (!isGameActive(seeded)) return base;
  return {
    ...seeded,
    turnTimeRemaining: base.turnTimeRemaining,
    turnDeadlineAt: base.turnDeadlineAt,
  };
};

export const getValidMoves = (board: Board): number[] => {
  const moves: number[] = [];
  for (let i = 0; i < board.length; i += 1) {
    if (board[i] === null) moves.push(i);
  }
  return moves;
};

export const isValidMove = (state: GameState, index: number, symbol: PlayerSymbol): boolean => {
  if (state.gameStatus !== GameStatus.ACTIVE || state.winner !== null) return false;
  if (state.currentPlayer !== symbol) return false;
  // F218: reject non-integer indices — board[1.5] reads undefined, so a
  // float passed the range and occupancy guards and madeMove wrote an
  // out-of-band property invisible to checkWinner. Same guard as
  // applyAuthorizedMove (peer.apply.ts).
  if (!Number.isInteger(index)) return false;
  if (index < 0 || index >= GAME_RULES.BOARD_SIZE) return false;
  if (state.board[index] !== null) return false;
  if (
    !variantRules(variantOf(state)).placementAtMax &&
    state.moves[symbol].length >= state.maxMoves
  ) {
    return false;
  }
  return true;
};

export const isValidShift = (
  state: GameState,
  from: number,
  to: number,
  symbol: PlayerSymbol,
): boolean => {
  const rules = variantRules(variantOf(state));
  if (rules.shiftScope === "none") return false;
  if (state.gameStatus !== GameStatus.ACTIVE || state.winner !== null) return false;
  if (state.currentPlayer !== symbol) return false;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return false;
  if (from < 0 || from >= GAME_RULES.BOARD_SIZE) return false;
  if (to < 0 || to >= GAME_RULES.BOARD_SIZE) return false;
  if (state.moves[symbol].length !== state.maxMoves) return false;
  if (state.board[from] !== symbol) return false;
  if (state.board[to] !== null) return false;
  if (rules.shiftScope === "adjacent" && !isAdjacent(from, to)) return false;
  return true;
};



export const getNextPlayerSymbol = (current: PlayerSymbol): PlayerSymbol =>
  oppositeSymbol(current);

export const isGameActive = (state: GameState): boolean =>
  state.gameStatus === GameStatus.ACTIVE && state.winner === null;

export const checkWinner = (board: Board): {
  winner: PlayerSymbol | null;
  combination: readonly [number, number, number] | null;
} => {
  for (const combo of WINNING_COMBINATIONS) {
    const cell = board[combo[0]];
    if (cell && cell === board[combo[1]] && cell === board[combo[2]]) {
      return { winner: cell, combination: combo };
    }
  }
  return { winner: null, combination: null };
};

export const makeMove = (
  state: GameState,
  index: number,
  now: number = Date.now(),
): GameState | null => {
  if (!isValidMove(state, index, state.currentPlayer)) return null;
  const board = state.board.slice();
  const symbol = state.currentPlayer;
  const playerMoves = state.moves[symbol].slice();

  if (playerMoves.length >= state.maxMoves) {
    const oldestMove = playerMoves.shift();
    if (oldestMove !== undefined) board[oldestMove] = null;
  }

  board[index] = symbol;
  playerMoves.push(index);
  const moves = {
    ...state.moves,
    [symbol]: playerMoves,
  };
  return finishTurn(state, board, moves, index, { from: null, to: index }, now);
};

export const makeShift = (
  state: GameState,
  from: number,
  to: number,
  now: number = Date.now(),
): GameState | null => {
  if (!isValidShift(state, from, to, state.currentPlayer)) return null;
  const board = state.board.slice();
  const symbol = state.currentPlayer;
  board[from] = null;
  board[to] = symbol;
  const playerMoves = state.moves[symbol].filter((index) => index !== from);
  playerMoves.push(to);
  const moves = {
    ...state.moves,
    [symbol]: playerMoves,
  };
  return finishTurn(state, board, moves, to, { from, to }, now);
};

const nextMoveHistory = (state: GameState, ply: Move): Move[] | undefined => {
  if (state.moveHistory !== undefined) {
    if (
      state.moveHistory.length !== state.moveCount ||
      state.moveHistory.length >= MOVE_HISTORY_CAPACITY
    ) {
      return undefined;
    }
    return [...state.moveHistory, ply];
  }
  return state.moveCount === 0 ? [ply] : undefined;
};

const finishTurn = (
  state: GameState,
  board: Board,
  moves: Record<PlayerSymbol, number[]>,
  lastMoveIndex: number,
  ply: Move,
  now: number,
): GameState => {
  const symbol = state.currentPlayer;
  const playerMoves = moves[symbol];
  const budget = turnDurationOf(state);
  const { winner, combination } = checkWinner(board);
  const updatedPlayers = {
    ...state.players,
    [symbol]: {
      ...state.players[symbol],
      // `now` is injectable so unit tests + replay can pin
      // lastMoveAt; production callers omit it and the engine
      // reads the wall clock.
      lastMoveAt: now,
    },
  };
  return {
    ...state,
    board,
    moves,
    nextToRemove:
      variantRules(variantOf(state)).evictsOldest
        ? {
            ...state.nextToRemove,
            [symbol]: winner === null && playerMoves.length === state.maxMoves
              ? playerMoves[0]
              : null,
          }
        : { [PlayerSymbol.X]: null, [PlayerSymbol.O]: null },
    players: updatedPlayers,
    winner,
    winningCombination: combination,
    currentPlayer: winner ? state.currentPlayer : getNextPlayerSymbol(symbol),
    lastMoveIndex,
    moveCount: state.moveCount + 1,
    moveHistory: nextMoveHistory(state, ply),
    gameStatus: winner ? GameStatus.COMPLETED : GameStatus.ACTIVE,
    // F135: a finished game has no turn clock. The dead state is spelled
    // out rather than omitted — an absent turnTimeRemaining reads as the
    // full budget to rebuildDeadline, minting a fresh deadline on game-over.
    turnTimeRemaining: winner ? 0 : (budget ?? undefined),
    turnDeadlineAt: winner || budget === null ? undefined : now + budget,
    turnNotice: undefined,
  };
};

export const legalMovesFor = (state: GameState, symbol: PlayerSymbol): Move[] => {
  const empty = getValidMoves(state.board);
  const rules = variantRules(variantOf(state));
  const ledger = state.moves[symbol];
  const moves: Move[] = [];
  if (rules.placementAtMax || ledger.length < state.maxMoves) {
    for (const to of empty) moves.push({ from: null, to });
  }
  if (rules.shiftScope !== "none" && ledger.length >= state.maxMoves) {
    for (const from of ledger) {
      for (const to of empty) {
        if (rules.shiftScope === "adjacent" && !isAdjacent(from, to)) continue;
        moves.push({ from, to });
      }
    }
  }
  return moves;
};

export const mustRelocate = (state: GameState): boolean =>
  !variantRules(variantOf(state)).placementAtMax &&
  state.moves[state.currentPlayer].length >= state.maxMoves;

export const legalMoves = (state: GameState): Move[] => {
  if (!isGameActive(state)) return [];
  return legalMovesFor(state, state.currentPlayer);
};

export const applyMove = (
  state: GameState,
  move: Move,
  now: number = Date.now(),
): GameState | null =>
  move.from === null
    ? makeMove(state, move.to, now)
    : makeShift(state, move.from, move.to, now);

export const randomLegalMove = (state: GameState): Move | null => {
  const moves = legalMoves(state);
  if (moves.length === 0) return null;
  return moves[Math.floor(Math.random() * moves.length)];
};

