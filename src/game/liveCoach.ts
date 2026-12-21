import { GameVariants, type PlayerSymbol } from "./constants";
import { isGameActive, variantOf, type GameState } from "./logic";
import { lookup } from "./solver";

export interface CoachVerdict {
  supported: boolean;
  outcome: "win" | "loss" | "draw" | null;
  movesLeft: number | null;
  toMove: "human" | "opponent" | null;
}

const unsupported = (): CoachVerdict => ({
  supported: false,
  outcome: null,
  movesLeft: null,
  toMove: null,
});

export const coachVerdict = (
  state: GameState,
  humanSymbol: PlayerSymbol,
): CoachVerdict => {
  if (variantOf(state) !== GameVariants.VANISH) return unsupported();
  if (!isGameActive(state)) return unsupported();
  const entry = lookup(state);
  if (!entry) return unsupported();
  const humanToMove = state.currentPlayer === humanSymbol;
  const outcome: CoachVerdict["outcome"] =
    entry.outcome === "undecided"
      ? "draw"
      : (entry.outcome === "win") === humanToMove
        ? "win"
        : "loss";
  return {
    supported: true,
    outcome,
    movesLeft: outcome === "draw" ? null : Math.ceil(entry.plies / 2),
    toMove: humanToMove ? "human" : "opponent",
  };
};
