import { GameVariants, PlayerSymbol, type GameVariant } from "./constants";
import {
  makeMove,
  makeShift,
  variantOf,
  type GameState,
  type Move,
} from "./logic";
import {
  lookup,
  readySolution,
  solve,
  type SolverEntry,
  type SolverOutcome,
} from "./solver";

export type ReviewGrade = "best" | "good" | "mistake" | "blunder" | "unknown";

export interface PlyReview {
  ply: number;
  move: Move;
  mover: PlayerSymbol;
  grade: ReviewGrade;
  outcomeBefore: SolverOutcome | null;
  outcomeAfter: SolverOutcome | null;
  pliesBefore: number | null;
  pliesAfter: number | null;
  swing: number;
}

export interface GameReview {
  supported: boolean;
  variant: GameVariant;
  plies: PlyReview[];
  counts: Record<ReviewGrade, number>;
  biggestSwing: PlyReview | null;
}

const OUTCOME_RANK: Record<SolverOutcome, number> = {
  win: 2,
  undecided: 1,
  loss: 0,
};

const invertOutcome = (outcome: SolverOutcome): SolverOutcome =>
  outcome === "win" ? "loss" : outcome === "loss" ? "win" : "undecided";

const emptyCounts = (): Record<ReviewGrade, number> => ({
  best: 0,
  good: 0,
  mistake: 0,
  blunder: 0,
  unknown: 0,
});

const gradePly = (
  before: SolverEntry | null,
  afterMoverOutcome: SolverOutcome | null,
  isWinningMove: boolean,
): { grade: ReviewGrade; swing: number } => {
  if (isWinningMove) {
    const swing =
      before === null || afterMoverOutcome === null
        ? 0
        : OUTCOME_RANK[before.outcome] - OUTCOME_RANK[afterMoverOutcome];
    return { grade: "best", swing };
  }
  if (before === null || afterMoverOutcome === null) {
    return { grade: "unknown", swing: 0 };
  }
  const swing = OUTCOME_RANK[before.outcome] - OUTCOME_RANK[afterMoverOutcome];
  if (swing >= 2) return { grade: "blunder", swing };
  if (swing === 1) return { grade: "mistake", swing };
  return { grade: "good", swing };
};

export const reviewGame = (
  initial: GameState,
  moves: readonly Move[],
): GameReview => {
  const variant = variantOf(initial);
  const counts = emptyCounts();
  if (variant !== GameVariants.VANISH) {
    return { supported: false, variant, plies: [], counts, biggestSwing: null };
  }
  if (!readySolution(GameVariants.VANISH)) {
    solve(GameVariants.VANISH);
  }
  const plies: PlyReview[] = [];
  let current = initial;
  for (let index = 0; index < moves.length; index += 1) {
    const move = moves[index];
    const mover = current.currentPlayer;
    const before = lookup(current);
    const next =
      move.from === null
        ? makeMove(current, move.to, 0)
        : makeShift(current, move.from, move.to, 0);
    if (!next) break;
    const isWinningMove = next.winner === mover;
    const afterEntry = isWinningMove ? null : lookup(next);
    const outcomeAfter: SolverOutcome | null = isWinningMove
      ? "win"
      : afterEntry === null
        ? null
        : invertOutcome(afterEntry.outcome);
    const { grade, swing } = gradePly(before, outcomeAfter, isWinningMove);
    counts[grade] += 1;
    plies.push({
      ply: index,
      move: { from: move.from, to: move.to },
      mover,
      grade,
      outcomeBefore: before?.outcome ?? null,
      outcomeAfter,
      pliesBefore: before?.plies ?? null,
      pliesAfter: isWinningMove ? 0 : (afterEntry?.plies ?? null),
      swing,
    });
    current = next;
  }
  let biggestSwing: PlyReview | null = null;
  for (const ply of plies) {
    if (ply.swing > 0 && (biggestSwing === null || ply.swing > biggestSwing.swing)) {
      biggestSwing = ply;
    }
  }
  return { supported: true, variant, plies, counts, biggestSwing };
};
