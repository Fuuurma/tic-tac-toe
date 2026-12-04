import { isAdjacent, isGameActive, variantOf, variantRules, type GameState } from "@/game/logic";

export const selectionKey = (state: GameState, paused: boolean): string =>
  `${state.moveCount}:${state.currentPlayer}:${paused}`;

export type SelectionClick =
  | { kind: "pick"; from: number | null }
  | { kind: "commit"; from: number; to: number }
  | { kind: "place"; to: number }
  | { kind: "ignore" };

export const selectionInteraction = (state: GameState): boolean => {
  if (!isGameActive(state)) return false;
  if (variantRules(variantOf(state)).shiftScope === "none") return false;
  return state.moves[state.currentPlayer].length >= state.maxMoves;
};

export const shiftTargets = (state: GameState, from: number): number[] => {
  const scope = variantRules(variantOf(state)).shiftScope;
  if (scope === "none") return [];
  const targets: number[] = [];
  for (let cell = 0; cell < state.board.length; cell += 1) {
    if (state.board[cell] !== null) continue;
    if (scope === "adjacent" && !isAdjacent(from, cell)) continue;
    targets.push(cell);
  }
  return targets;
};

export const selectionClick = (
  state: GameState,
  index: number,
  selectedFrom: number | null,
): SelectionClick => {
  const symbol = state.currentPlayer;
  const placesAtMax = variantRules(variantOf(state)).placementAtMax;
  if (state.board[index] === symbol) {
    return { kind: "pick", from: selectedFrom === index ? null : index };
  }
  if (state.board[index] !== null) return { kind: "ignore" };
  if (selectedFrom !== null) {
    if (shiftTargets(state, selectedFrom).includes(index)) {
      return { kind: "commit", from: selectedFrom, to: index };
    }
    if (placesAtMax) return { kind: "pick", from: null };
    return { kind: "ignore" };
  }
  if (placesAtMax) return { kind: "place", to: index };
  return { kind: "ignore" };
};
