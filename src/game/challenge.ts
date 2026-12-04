import { PlayerSymbol } from "./constants";
import {
  applyMove,
  isGameActive,
  legalMoves,
  type GameState,
  type Move,
} from "./logic";
import { isSupportedPosition, lookup, lookupEntry } from "./solver";
import { variantOf } from "./logic";

export interface ChallengeStatus {
  forced: boolean;
  movesLeft: number;
}

const xMoveCount = (plies: number): number => Math.ceil(plies / 2);

export const challengeStatus = (state: GameState): ChallengeStatus | null => {
  if (!isSupportedPosition(state)) return null;
  if (!isGameActive(state)) return null;
  if (state.moves[PlayerSymbol.X].length === 0) return { forced: false, movesLeft: 0 };
  const entry = lookup(state);
  if (!entry) return null;
  const xToMove = state.currentPlayer === PlayerSymbol.X;
  const xWinning = xToMove ? entry.outcome === "win" : entry.outcome === "loss";
  if (!xWinning) return { forced: false, movesLeft: 0 };
  return { forced: true, movesLeft: xMoveCount(entry.plies) };
};

export const bestMoves = (state: GameState): Move[] => {
  if (!isSupportedPosition(state)) return [];
  if (!isGameActive(state)) return [];
  const variant = variantOf(state);
  const entry = lookup(state);
  if (!entry || entry.outcome !== "win") return [];
  const scored: { move: Move; plies: number }[] = [];
  for (const move of legalMoves(state)) {
    const next = applyMove(state, move);
    if (!next) continue;
    if (next.winner !== null) {
      scored.push({ move, plies: 1 });
      continue;
    }
    const child = lookupEntry(variant, next);
    if (!child) return [];
    if (child.outcome === "loss") scored.push({ move, plies: child.plies + 1 });
  }
  if (scored.length === 0) return [];
  const fastest = Math.min(...scored.map((s) => s.plies));
  return scored.filter((s) => s.plies === fastest).map((s) => s.move);
};
