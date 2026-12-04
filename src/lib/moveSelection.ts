import { isAdjacent, mustRelocate, isGameActive, variantOf, type GameState } from "@/game/logic";
import { GameVariants } from "@/game/constants";

export type RelocateClick =
  | { kind: "pick"; from: number | null }
  | { kind: "commit"; from: number; to: number }
  | { kind: "ignore" };

export const relocateRequired = (state: GameState): boolean =>
  isGameActive(state) && mustRelocate(state);

export const relocateClick = (
  state: GameState,
  index: number,
  selectedFrom: number | null,
): RelocateClick => {
  const symbol = state.currentPlayer;
  if (state.board[index] === symbol) {
    return { kind: "pick", from: selectedFrom === index ? null : index };
  }
  if (state.board[index] !== null) return { kind: "ignore" };
  if (selectedFrom === null) return { kind: "ignore" };
  return { kind: "commit", from: selectedFrom, to: index };
};

export const selectionKey = (state: GameState, paused: boolean): string =>
  `${state.moveCount}:${state.currentPlayer}:${paused}`;

export type SelectionClick =
  | { kind: "pick"; from: number | null }
  | { kind: "commit"; from: number; to: number }
  | { kind: "place"; to: number }
  | { kind: "ignore" };

export const selectionInteraction = (state: GameState): boolean => {
  if (!isGameActive(state)) return false;
  const variant = variantOf(state);
  if (variant === GameVariants.VANISH) return false;
  return state.moves[state.currentPlayer].length >= state.maxMoves;
};

export const shiftTargets = (state: GameState, from: number): number[] => {
  const anywhere = variantOf(state) === GameVariants.MOVE;
  const targets: number[] = [];
  for (let cell = 0; cell < state.board.length; cell += 1) {
    if (state.board[cell] !== null) continue;
    if (!anywhere && !isAdjacent(from, cell)) continue;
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
  if (state.board[index] === symbol) {
    return { kind: "pick", from: selectedFrom === index ? null : index };
  }
  if (state.board[index] !== null) return { kind: "ignore" };
  if (selectedFrom !== null) {
    if (shiftTargets(state, selectedFrom).includes(index)) {
      return { kind: "commit", from: selectedFrom, to: index };
    }
    if (variantOf(state) === GameVariants.SLIDE) return { kind: "pick", from: null };
    return { kind: "ignore" };
  }
  if (variantOf(state) === GameVariants.SLIDE) return { kind: "place", to: index };
  return { kind: "ignore" };
};
