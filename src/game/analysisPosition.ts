import {
  GAME_RULES,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "./constants";
import {
  checkWinner,
  freshGameState,
  variantOf,
  variantRules,
  type Board,
  type GameState,
} from "./logic";
import { isSupportedPosition, lookupEntry, type SolverOutcome } from "./solver";
import { ensureSolution } from "@/lib/solverClient";

export interface AnalysisPositionSetup {
  variant: GameVariant;
  xQueue: readonly number[];
  oQueue: readonly number[];
  sideToMove: PlayerSymbol;
}

export type AnalysisPositionRejection =
  | "bad-variant"
  | "bad-cell"
  | "too-many-marks"
  | "overlapping-cells"
  | "count-parity"
  | "side-to-move"
  | "already-won";

export type AnalysisPositionBuild =
  | { ok: true; state: GameState }
  | { ok: false; reason: AnalysisPositionRejection };

export type AnalysisEvaluation =
  | { kind: "evaluated"; outcome: SolverOutcome; plies: number }
  | { kind: "unsupported" };

const isKnownVariant = (variant: unknown): variant is GameVariant =>
  variant === GameVariants.VANISH ||
  variant === GameVariants.MOVE ||
  variant === GameVariants.SLIDE;

const isCellQueue = (queue: unknown): queue is readonly number[] => {
  if (!Array.isArray(queue)) return false;
  for (const cell of queue) {
    if (
      !Number.isInteger(cell) ||
      cell < 0 ||
      cell >= GAME_RULES.BOARD_SIZE
    ) {
      return false;
    }
  }
  return true;
};

const hasRepeatedCell = (
  xQueue: readonly number[],
  oQueue: readonly number[],
): boolean => {
  const seen = new Set<number>();
  for (const cell of xQueue) {
    if (seen.has(cell)) return true;
    seen.add(cell);
  }
  for (const cell of oQueue) {
    if (seen.has(cell)) return true;
    seen.add(cell);
  }
  return false;
};

const atCap = (queue: readonly number[]): boolean =>
  queue.length === GAME_RULES.MAX_MOVES_PER_PLAYER;

export const buildAnalysisPosition = (
  setup: AnalysisPositionSetup,
): AnalysisPositionBuild => {
  if (!isKnownVariant(setup?.variant)) {
    return { ok: false, reason: "bad-variant" };
  }
  const { variant, xQueue, oQueue, sideToMove } = setup;
  if (sideToMove !== PlayerSymbol.X && sideToMove !== PlayerSymbol.O) {
    return { ok: false, reason: "side-to-move" };
  }
  if (!isCellQueue(xQueue) || !isCellQueue(oQueue)) {
    return { ok: false, reason: "bad-cell" };
  }
  if (
    xQueue.length > GAME_RULES.MAX_MOVES_PER_PLAYER ||
    oQueue.length > GAME_RULES.MAX_MOVES_PER_PLAYER
  ) {
    return { ok: false, reason: "too-many-marks" };
  }
  if (hasRepeatedCell(xQueue, oQueue)) {
    return { ok: false, reason: "overlapping-cells" };
  }
  const xCount = xQueue.length;
  const oCount = oQueue.length;
  if (xCount !== oCount && xCount !== oCount + 1) {
    return { ok: false, reason: "count-parity" };
  }
  const bothAtCap =
    xCount === GAME_RULES.MAX_MOVES_PER_PLAYER &&
    oCount === GAME_RULES.MAX_MOVES_PER_PLAYER;
  if (!bothAtCap) {
    const required = xCount === oCount ? PlayerSymbol.X : PlayerSymbol.O;
    if (sideToMove !== required) {
      return { ok: false, reason: "side-to-move" };
    }
  }
  const board: Board = Array(GAME_RULES.BOARD_SIZE).fill(null);
  for (const cell of xQueue) board[cell] = PlayerSymbol.X;
  for (const cell of oQueue) board[cell] = PlayerSymbol.O;
  if (checkWinner(board).winner !== null) {
    return { ok: false, reason: "already-won" };
  }
  const evictsOldest = variantRules(variant).evictsOldest;
  return {
    ok: true,
    state: {
      ...freshGameState(),
      board,
      currentPlayer: sideToMove,
      variant,
      moves: {
        [PlayerSymbol.X]: [...xQueue],
        [PlayerSymbol.O]: [...oQueue],
      },
      moveCount: xCount + oCount,
      gameStatus: GameStatus.ACTIVE,
      nextToRemove: evictsOldest
        ? {
            [PlayerSymbol.X]: atCap(xQueue) ? xQueue[0] : null,
            [PlayerSymbol.O]: atCap(oQueue) ? oQueue[0] : null,
          }
        : { [PlayerSymbol.X]: null, [PlayerSymbol.O]: null },
    },
  };
};

export const evaluateAnalysisPosition = (
  state: GameState,
): AnalysisEvaluation => {
  try {
    if (!isSupportedPosition(state)) return { kind: "unsupported" };
    const variant = variantOf(state);
    if (!isKnownVariant(variant)) return { kind: "unsupported" };
    if (!ensureSolution(variant)) return { kind: "unsupported" };
    const entry = lookupEntry(variant, state);
    if (entry === null) return { kind: "unsupported" };
    return {
      kind: "evaluated",
      outcome: entry.outcome,
      plies: entry.plies,
    };
  } catch {
    return { kind: "unsupported" };
  }
};
