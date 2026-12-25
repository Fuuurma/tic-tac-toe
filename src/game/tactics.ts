import {
  oppositeSymbol,
  type GameVariant,
  type PlayerSymbol,
} from "./constants";
import {
  applyMove,
  isGameActive,
  legalMovesFor,
  variantOf,
  type GameState,
  type Move,
} from "./logic";

export interface TacticalSummary {
  variant: GameVariant;
  legalMoves: Move[];
  winningMoves: Move[];
  opponentImmediateWins: Move[];
  safeMoves: Move[];
  evictionRisk: { current: number | null; opponent: number | null };
}

const asTurn = (state: GameState, symbol: PlayerSymbol): GameState => ({
  ...state,
  currentPlayer: symbol,
});

export const immediateWins = (state: GameState, symbol: PlayerSymbol): Move[] => {
  if (!isGameActive(state)) return [];
  const turn = asTurn(state, symbol);
  return legalMovesFor(turn, symbol).filter((move) => {
    const next = applyMove(turn, move, 0);
    return next !== null && next.winner === symbol;
  });
};

export const analyzeTactics = (state: GameState): TacticalSummary => {
  const opponent = oppositeSymbol(state.currentPlayer);
  const evictionRisk = {
    current: state.nextToRemove[state.currentPlayer],
    opponent: state.nextToRemove[opponent],
  };
  const variant = variantOf(state);
  if (!isGameActive(state)) {
    return {
      variant,
      legalMoves: [],
      winningMoves: [],
      opponentImmediateWins: [],
      safeMoves: [],
      evictionRisk,
    };
  }
  const legalMoves = legalMovesFor(state, state.currentPlayer);
  const winningMoves = immediateWins(state, state.currentPlayer);
  const opponentImmediateWins = immediateWins(state, opponent);
  const safeMoves = legalMoves.filter((move) => {
    const next = applyMove(state, move, 0);
    return next !== null && immediateWins(next, opponent).length === 0;
  });
  return {
    variant,
    legalMoves,
    winningMoves,
    opponentImmediateWins,
    safeMoves,
    evictionRisk,
  };
};
