import { mustRelocate, isGameActive, type GameState } from "@/game/logic";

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
