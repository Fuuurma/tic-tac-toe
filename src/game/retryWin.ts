import { GameVariants, PlayerSymbol } from "./constants";
import { applyMove, isGameActive, variantOf, type GameState } from "./logic";
import type { GameReview } from "./review";
import { isSupportedPosition, lookup, readySolution, solve } from "./solver";

export interface MissedWin {
  ply: number;
  position: GameState;
  state: GameState;
}

const isMissedWinPly = (
  ply: GameReview["plies"][number],
  humanSymbol: PlayerSymbol | null,
): boolean =>
  ply.outcomeBefore === "win" &&
  (ply.outcomeAfter === "loss" || ply.outcomeAfter === "undecided") &&
  ply.swing > 0 &&
  (humanSymbol === null || ply.mover === humanSymbol);

export const missedWin = (
  initial: GameState,
  review: GameReview,
  humanSymbol: PlayerSymbol | null,
): MissedWin | null => {
  if (!review.supported || review.variant !== GameVariants.VANISH) return null;
  if (variantOf(initial) !== GameVariants.VANISH) return null;
  if (!isSupportedPosition(initial)) return null;
  if (!readySolution(GameVariants.VANISH)) solve(GameVariants.VANISH);

  let candidate: GameReview["plies"][number] | null = null;
  for (const ply of review.plies) {
    if (!isMissedWinPly(ply, humanSymbol)) continue;
    if (candidate === null || ply.swing > candidate.swing) candidate = ply;
  }
  if (candidate === null) return null;

  for (let index = 0; index < review.plies.length; index += 1) {
    if (review.plies[index]?.ply !== index) return null;
  }
  if (review.plies[candidate.ply] !== candidate) return null;

  let current = initial;
  for (let index = 0; index < candidate.ply; index += 1) {
    const prefixPly = review.plies[index];
    if (current.currentPlayer !== prefixPly.mover) return null;
    const next = applyMove(current, prefixPly.move, 0);
    if (next === null || next.winner !== null) return null;
    current = next;
  }
  if (!isGameActive(current)) return null;
  if (current.currentPlayer !== candidate.mover) return null;
  const entry = lookup(current);
  if (entry === null || entry.outcome !== candidate.outcomeBefore) return null;
  return { ply: candidate.ply, position: current, state: current };
};
