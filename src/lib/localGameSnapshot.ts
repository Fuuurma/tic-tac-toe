import {
  AI_Difficulty,
  Color,
  GAME_RULES,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  TURN_DURATION_MS,
  localIsoDate,
  type GameSetup,
  type GameVariant,
  type PlayerType,
} from "@/game/constants";
import { turnDurationOf, type GameState } from "@/game/logic";
import { isRivalLevel } from "@/game/rival";
import { freezeRemaining, rebuildDeadline } from "@/game/turnClock";
import { subscribeTurnTimeRemainingForDisplay } from "@/hooks/localTurnTimer";
import { getBrowserSessionStorage } from "@/lib/storage";

export interface LocalGameSnapshot {
  version: 1;
  savedAtIso: string;
  setup: GameSetup;
  humanSymbol: PlayerSymbol;
  gameState: GameState;
}

export const LOCAL_GAME_SNAPSHOT_STORAGE_KEY = "tic-tac-toe:local-game-snapshot";
export const LOCAL_GAME_SNAPSHOT_VERSION = 1;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isPositiveNumber = (value: unknown): value is number =>
  isFiniteNumber(value) && value > 0;

const isOneOf = <T extends string>(
  values: Record<string, T>,
  value: unknown,
): value is T =>
  typeof value === "string" &&
  (Object.values(values) as string[]).includes(value);

const isPlayerSymbol = (value: unknown): value is PlayerSymbol =>
  value === PlayerSymbol.X || value === PlayerSymbol.O;

const isBoardCell = (value: unknown): boolean =>
  value === null || isPlayerSymbol(value);

const isColor = (value: unknown): value is Color => isOneOf(Color, value);
const isShape = (value: unknown): value is SymbolShape => isOneOf(SymbolShape, value);
const isVariant = (value: unknown): value is GameVariant => isOneOf(GameVariants, value);
const isDifficulty = (value: unknown): value is AI_Difficulty =>
  isOneOf(AI_Difficulty, value);
const isPlayerType = (value: unknown): value is PlayerType =>
  isOneOf(PlayerTypes, value);

const isTurnAction = (value: unknown): boolean =>
  value === "create" || value === "join" || value === "quick";

const isLocalGameSetup = (value: unknown): value is GameSetup => {
  if (!isRecord(value)) return false;
  if (
    value.gameMode !== GameModes.VS_COMPUTER &&
    value.gameMode !== GameModes.VS_FRIEND
  ) {
    return false;
  }
  if (value.resumeRole !== undefined) return false;
  if (typeof value.displayName !== "string") return false;
  if (typeof value.opponentName !== "string") return false;
  if (!isColor(value.color) || !isColor(value.opponentColor)) return false;
  if (!isShape(value.playerShape) || !isShape(value.opponentShape)) return false;
  if (!isVariant(value.variant)) return false;
  if (!isDifficulty(value.aiDifficulty)) return false;
  if (!isPlayerType(value.opponentType)) return false;
  if (typeof value.onlineRoomId !== "string") return false;
  if (!isTurnAction(value.onlineAction)) return false;
  if (value.challenge !== undefined && typeof value.challenge !== "boolean") {
    return false;
  }
  if (value.dailyPuzzle !== undefined && typeof value.dailyPuzzle !== "boolean") {
    return false;
  }
  if (value.gauntlet !== undefined && typeof value.gauntlet !== "boolean") {
    return false;
  }
  if (
    value.turnDurationMs !== undefined &&
    value.turnDurationMs !== null &&
    !isPositiveNumber(value.turnDurationMs)
  ) {
    return false;
  }
  return true;
};

const isPlayerConfig = (value: unknown, symbol: PlayerSymbol): boolean => {
  if (!isRecord(value)) return false;
  if (value.symbol !== symbol) return false;
  if (typeof value.username !== "string") return false;
  if (!isColor(value.color)) return false;
  if (!isShape(value.shape)) return false;
  if (!isPlayerType(value.type)) return false;
  if (value.lastMoveAt !== undefined && !isFiniteNumber(value.lastMoveAt)) {
    return false;
  }
  return true;
};

const isWinningCombination = (value: unknown): boolean =>
  value === null ||
  (Array.isArray(value) &&
    value.length === 3 &&
    value.every(
      (cell) => Number.isInteger(cell) && cell >= 0 && cell < GAME_RULES.BOARD_SIZE,
    ));

const isActiveLocalGameState = (value: unknown): value is GameState => {
  if (!isRecord(value)) return false;
  if (
    value.gameMode !== GameModes.VS_COMPUTER &&
    value.gameMode !== GameModes.VS_FRIEND
  ) {
    return false;
  }
  if (value.gameStatus !== GameStatus.ACTIVE) return false;
  if (value.winner !== null) return false;
  if (!isPlayerSymbol(value.currentPlayer)) return false;
  if (
    !Array.isArray(value.board) ||
    value.board.length !== GAME_RULES.BOARD_SIZE ||
    !value.board.every(isBoardCell)
  ) {
    return false;
  }
  if (
    !isRecord(value.players) ||
    !isPlayerConfig(value.players[PlayerSymbol.X], PlayerSymbol.X) ||
    !isPlayerConfig(value.players[PlayerSymbol.O], PlayerSymbol.O)
  ) {
    return false;
  }
  if (
    !isRecord(value.moves) ||
    !Array.isArray(value.moves[PlayerSymbol.X]) ||
    !Array.isArray(value.moves[PlayerSymbol.O])
  ) {
    return false;
  }
  if (!isRecord(value.nextToRemove)) return false;
  for (const symbol of [PlayerSymbol.X, PlayerSymbol.O]) {
    const next = value.nextToRemove[symbol];
    if (
      next !== null &&
      !(Number.isInteger(next) && (next as number) >= 0 && (next as number) < GAME_RULES.BOARD_SIZE)
    ) {
      return false;
    }
  }
  if (
    typeof value.maxMoves !== "number" ||
    !Number.isInteger(value.maxMoves) ||
    value.maxMoves < 1 ||
    value.maxMoves > GAME_RULES.MAX_MOVES_PER_PLAYER
  ) {
    return false;
  }
  if (
    typeof value.moveCount !== "number" ||
    !Number.isInteger(value.moveCount) ||
    value.moveCount < 1
  ) {
    return false;
  }
  if (!isWinningCombination(value.winningCombination)) return false;
  if (
    value.lastMoveIndex !== null &&
    !(
      Number.isInteger(value.lastMoveIndex) &&
      (value.lastMoveIndex as number) >= 0 &&
      (value.lastMoveIndex as number) < GAME_RULES.BOARD_SIZE
    )
  ) {
    return false;
  }
  if (value.variant !== undefined && !isVariant(value.variant)) return false;
  if (value.challenge !== undefined && typeof value.challenge !== "boolean") {
    return false;
  }
  if (
    value.turnDurationMs !== undefined &&
    value.turnDurationMs !== null &&
    !isPositiveNumber(value.turnDurationMs)
  ) {
    return false;
  }
  if (
    value.turnTimeRemaining !== undefined &&
    (!isFiniteNumber(value.turnTimeRemaining) || value.turnTimeRemaining < 0)
  ) {
    return false;
  }
  if (
    value.turnDurationMs !== null &&
    value.turnTimeRemaining === undefined
  ) {
    return false;
  }
  if (value.turnNotice !== undefined && typeof value.turnNotice !== "string") {
    return false;
  }
  if (value.aiDifficulty !== undefined && !isDifficulty(value.aiDifficulty)) {
    return false;
  }
  if (value.rivalLevel !== undefined && !isRivalLevel(value.rivalLevel)) {
    return false;
  }
  if (value.forfeited !== undefined && typeof value.forfeited !== "boolean") {
    return false;
  }
  const movesX = (value.moves as Record<PlayerSymbol, number[]>)[
    PlayerSymbol.X
  ];
  const movesO = (value.moves as Record<PlayerSymbol, number[]>)[
    PlayerSymbol.O
  ];
  const board = value.board as Array<PlayerSymbol | null>;
  const maxMoves = value.maxMoves as number;
  const moveCount = value.moveCount as number;
  const isLedger = (ledger: number[]): boolean =>
    ledger.length <= maxMoves &&
    ledger.every(
      (index) =>
        Number.isInteger(index) &&
        index >= 0 &&
        index < GAME_RULES.BOARD_SIZE,
    ) &&
    new Set(ledger).size === ledger.length;
  if (!isLedger(movesX) || !isLedger(movesO)) return false;
  if (!movesX.every((index) => board[index] === PlayerSymbol.X)) return false;
  if (!movesO.every((index) => board[index] === PlayerSymbol.O)) return false;
  for (let index = 0; index < board.length; index += 1) {
    const cell = board[index];
    if (cell === PlayerSymbol.X && !movesX.includes(index)) return false;
    if (cell === PlayerSymbol.O && !movesO.includes(index)) return false;
  }
  if (
    movesX.length !== movesO.length &&
    movesX.length !== movesO.length + 1
  ) {
    return false;
  }
  if (moveCount < movesX.length + movesO.length) return false;
  if (
    value.currentPlayer !==
    (moveCount % 2 === 0 ? PlayerSymbol.X : PlayerSymbol.O)
  ) {
    return false;
  }
  const lastLedger = moveCount % 2 === 1 ? movesX : movesO;
  if (
    lastLedger.length === 0 ||
    value.lastMoveIndex !== lastLedger[lastLedger.length - 1]
  ) {
    return false;
  }
  const isMoveVariant = value.variant === GameVariants.MOVE;
  const nextToRemove = value.nextToRemove as Record<
    PlayerSymbol,
    number | null
  >;
  for (const symbol of [PlayerSymbol.X, PlayerSymbol.O] as const) {
    const ledger = symbol === PlayerSymbol.X ? movesX : movesO;
    const expected =
      !isMoveVariant && ledger.length === maxMoves ? ledger[0] : null;
    if (nextToRemove[symbol] !== expected) return false;
  }
  return true;
};

const parseSnapshot = (
  value: unknown,
  todayIso: string,
): LocalGameSnapshot | null => {
  if (!isRecord(value)) return null;
  if (value.version !== LOCAL_GAME_SNAPSHOT_VERSION) return null;
  if (typeof value.savedAtIso !== "string" || !ISO_DATE.test(value.savedAtIso)) {
    return null;
  }
  if (!isLocalGameSetup(value.setup)) return null;
  if (!isPlayerSymbol(value.humanSymbol)) return null;
  if (!isActiveLocalGameState(value.gameState)) return null;
  if (value.setup.dailyPuzzle === true && value.savedAtIso !== todayIso) {
    return null;
  }
  return {
    version: LOCAL_GAME_SNAPSHOT_VERSION,
    savedAtIso: value.savedAtIso,
    setup: value.setup,
    humanSymbol: value.humanSymbol,
    gameState: {
      ...value.gameState,
      turnDeadlineAt: undefined,
      ...(value.gameState.turnDurationMs === null
        ? { turnTimeRemaining: undefined }
        : {}),
    },
  };
};

const frozenClock = (state: GameState, now: number): GameState => {
  if (state.turnDurationMs === null) {
    return {
      ...state,
      turnDeadlineAt: undefined,
      turnTimeRemaining: undefined,
    };
  }
  return {
    ...state,
    turnDeadlineAt: undefined,
    turnTimeRemaining: freezeRemaining(
      state.turnDeadlineAt,
      now,
      turnDurationOf(state) ?? TURN_DURATION_MS,
    ),
  };
};

export function restoreLocalGameClock(
  state: GameState,
  now: number = Date.now(),
): GameState {
  if (state.turnDurationMs === null) {
    return { ...state, turnDeadlineAt: undefined };
  }
  return {
    ...state,
    turnDeadlineAt: rebuildDeadline(
      state.turnTimeRemaining,
      now,
      turnDurationOf(state) ?? TURN_DURATION_MS,
    ),
  };
}

export function saveLocalGameSnapshot(
  snapshot: LocalGameSnapshot,
  storage: Storage | null = getBrowserSessionStorage(),
  now: number = Date.now(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      LOCAL_GAME_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ ...snapshot, gameState: frozenClock(snapshot.gameState, now) }),
    );
  } catch {
    return;
  }
}

export function saveLocalGameSnapshotOnDisplayTicks(
  getSnapshot: (state: GameState) => LocalGameSnapshot | null,
  storage: Storage | null = getBrowserSessionStorage(),
): () => void {
  return subscribeTurnTimeRemainingForDisplay((state) => {
    const snapshot = getSnapshot(state);
    if (snapshot !== null) {
      saveLocalGameSnapshot(snapshot, storage);
    }
  });
}

export function loadLocalGameSnapshot(
  todayIso: string = localIsoDate(),
  storage: Storage | null = getBrowserSessionStorage(),
): LocalGameSnapshot | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearLocalGameSnapshot(storage);
    return null;
  }
  const snapshot = parseSnapshot(parsed, todayIso);
  if (snapshot === null) {
    clearLocalGameSnapshot(storage);
    return null;
  }
  return snapshot;
}

export function clearLocalGameSnapshot(
  storage: Storage | null = getBrowserSessionStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY);
  } catch {
    return;
  }
}
