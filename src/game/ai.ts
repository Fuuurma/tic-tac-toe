import {
  AI_Difficulty,
  GameVariants,
  PlayerSymbol,
  WINNING_COMBINATIONS,
  oppositeSymbol,
} from "./constants";
import {
  applyMove,
  checkWinner,
  isGameActive,
  legalMoves,
  legalMovesFor,
  variantOf,
  type GameState,
  type Move,
} from "./logic";
import { isSupportedPosition, lookupEntry } from "./solver";
import { RIVAL_START_LEVEL, rivalMove } from "./rival";

const WIN_SCORE = 100_000;
const SEARCH_ABORTED = Symbol("search-aborted");
let searchTimeBudgetMs = 120;

export const setSearchTimeBudgetMs = (ms: number): void => {
  searchTimeBudgetMs = ms;
};
const MINIMAX_DEPTH_NORMAL = 4;
const MINIMAX_DEPTH_HARD = 8;
const IMMEDIATE_THREAT_SCORE = 400;
const LINE_SCORES = [0, 12, 90] as const;
const POSITION_WEIGHTS = [3, 2, 3, 2, 6, 2, 3, 2, 3] as const;
const EASY_MOVE_WEIGHTS = [3, 2, 3, 2, 5, 2, 3, 2, 3] as const;

interface SearchOptions {
  depth: number;
  randomizeTies: boolean;
}

interface SearchContext {
  player: PlayerSymbol;
  path: Set<string>;
  deadline: number;
  nodes: number;
}

const stateKey = (state: GameState): string =>
  [
    variantOf(state),
    state.currentPlayer,
    state.board.map((cell) => cell ?? "-").join(""),
    state.moves[PlayerSymbol.X].join(""),
    state.moves[PlayerSymbol.O].join(""),
    state.maxMoves,
  ].join("|");

const scoreTerminal = (
  winner: PlayerSymbol,
  player: PlayerSymbol,
  depthRemaining: number,
): number => {
  // More remaining depth means the terminal was reached sooner.
  if (winner === player) return WIN_SCORE + depthRemaining;
  return -WIN_SCORE - depthRemaining;
};

const LINE_PARTNERS = Array.from({ length: 9 }, (_, cell) =>
  WINNING_COMBINATIONS.filter((line) => line.some((index) => index === cell)).map(
    (line) => line.filter((index) => index !== cell),
  ),
);

const wouldWin = (state: GameState, move: Move, symbol: PlayerSymbol): boolean => {
  let vacated = move.from;
  if (vacated === null && variantOf(state) !== GameVariants.MOVE) {
    const playerMoves = state.moves[symbol];
    if (playerMoves.length >= state.maxMoves) vacated = playerMoves[0] ?? null;
  }
  const { board } = state;
  for (const partners of LINE_PARTNERS[move.to]) {
    const a = partners[0];
    const b = partners[1];
    if (board[a] === symbol && board[b] === symbol && a !== vacated && b !== vacated) {
      return true;
    }
  }
  return false;
};

const countImmediateWins = (state: GameState, symbol: PlayerSymbol): number => {
  let wins = 0;
  for (const move of legalMovesFor(state, symbol)) {
    if (wouldWin(state, move, symbol)) wins += 1;
  }
  return wins;
};

const getOldestMove = (
  state: GameState,
  symbol: PlayerSymbol,
): number | null => state.nextToRemove[symbol] ?? null;

const scoreLines = (state: GameState, symbol: PlayerSymbol): number => {
  const opponent = oppositeSymbol(symbol);
  const oldestMove = getOldestMove(state, symbol);
  let score = 0;

  for (const combination of WINNING_COMBINATIONS) {
    let ownPieces = 0;
    let opponentPieces = 0;
    for (let i = 0; i < 3; i += 1) {
      const cell = state.board[combination[i]];
      if (cell === symbol) ownPieces += 1;
      else if (cell === opponent) opponentPieces += 1;
    }
    if (ownPieces === 0 || opponentPieces > 0) continue;

    const baseScore = LINE_SCORES[ownPieces] ?? 0;
    // A line depending on the oldest mark is less durable because that mark
    // disappears on this player's next placement.
    const evictionFactor =
      oldestMove !== null &&
      combination.some((index) => index === oldestMove)
        ? 0.35
        : 1;
    score += baseScore * evictionFactor;
  }

  return score;
};

const scorePositions = (state: GameState, symbol: PlayerSymbol): number => {
  const oldestMove = getOldestMove(state, symbol);
  let score = 0;
  for (let index = 0; index < state.board.length; index += 1) {
    if (state.board[index] !== symbol) continue;
    const evictionFactor = index === oldestMove ? 0.5 : 1;
    score += POSITION_WEIGHTS[index] * evictionFactor;
  }
  return score;
};

export const evaluateNonTerminal = (state: GameState, player: PlayerSymbol): number => {
  const opponent = oppositeSymbol(player);
  const playerWins = countImmediateWins(state, player);
  const opponentWins = countImmediateWins(state, opponent);

  let score =
    scoreLines(state, player) -
    scoreLines(state, opponent) +
    scorePositions(state, player) -
    scorePositions(state, opponent) +
    (playerWins - opponentWins) * IMMEDIATE_THREAT_SCORE;

  // A threat is more valuable when its owner is actually about to move.
  if (state.currentPlayer === player) {
    score += playerWins * IMMEDIATE_THREAT_SCORE;
  } else {
    score -= opponentWins * IMMEDIATE_THREAT_SCORE;
  }
  return score;
};

const evaluate = (
  state: GameState,
  player: PlayerSymbol,
  depthRemaining: number,
): number => {
  const { winner } = checkWinner(state.board);
  if (winner !== null) return scoreTerminal(winner, player, depthRemaining);
  return evaluateNonTerminal(state, player);
};

const moveOrderKey = (move: Move): number =>
  move.to * (move.from === null ? 1 : 10) + (move.from ?? 0);

const orderedChildren = (
  state: GameState,
  player: PlayerSymbol,
): Array<{ move: Move; state: GameState; score: number }> => {
  const children: Array<{ move: Move; state: GameState; score: number }> = [];
  for (const move of legalMoves(state)) {
    const next = applyMove(state, move);
    if (!next) continue;
    children.push({
      move,
      state: next,
      score: evaluate(next, player, 0),
    });
  }
  const direction = state.currentPlayer === player ? -1 : 1;
  children.sort(
    (left, right) =>
      direction * (left.score - right.score) ||
      moveOrderKey(left.move) - moveOrderKey(right.move),
  );
  return children;
};

const checkDeadline = (context: SearchContext): void => {
  context.nodes += 1;
  if ((context.nodes & 2047) === 0 && performance.now() > context.deadline) {
    throw SEARCH_ABORTED;
  }
};

const searchChild = (
  child: { state: GameState; score: number },
  alpha: number,
  beta: number,
  depth: number,
  context: SearchContext,
): number => {
  if (depth > 0) return minimax(child.state, alpha, beta, depth, context);
  checkDeadline(context);
  return child.score;
};

const minimax = (
  state: GameState,
  alpha: number,
  beta: number,
  depth: number,
  context: SearchContext,
): number => {
  checkDeadline(context);
  const { winner } = checkWinner(state.board);
  if (winner !== null) return scoreTerminal(winner, context.player, depth);
  if (depth === 0) return evaluateNonTerminal(state, context.player);

  const positionKey = stateKey(state);
  if (context.path.has(positionKey)) return 0;
  let a = alpha;
  let b = beta;

  context.path.add(positionKey);
  const isMaximizing = state.currentPlayer === context.player;
  let best = isMaximizing ? -Infinity : Infinity;
  const children = orderedChildren(state, context.player);

  if (isMaximizing) {
    for (const child of children) {
      const value = searchChild(child, a, b, depth - 1, context);
      if (value > best) best = value;
      if (best > a) a = best;
      if (a >= b) break;
    }
  } else {
    for (const child of children) {
      const value = searchChild(child, a, b, depth - 1, context);
      if (value < best) best = value;
      if (best < b) b = best;
      if (a >= b) break;
    }
  }

  context.path.delete(positionKey);
  return best;
};

const pickBestAtDepth = (
  state: GameState,
  player: PlayerSymbol,
  depth: number,
  randomizeTies: boolean,
  deadline: number,
): Move | null => {
  const children = orderedChildren(state, player);
  if (children.length === 0) return null;

  const rootKey = stateKey(state);
  const context: SearchContext = {
    player,
    path: new Set([rootKey]),
    deadline,
    nodes: 0,
  };
  let bestScore = -Infinity;
  let bestMoves: Move[] = [];
  for (const child of children) {
    const score = minimax(
      child.state,
      -Infinity,
      Infinity,
      depth - 1,
      context,
    );
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [child.move];
    } else if (score === bestScore) {
      bestMoves.push(child.move);
    }
  }

  if (!randomizeTies || bestMoves.length === 1) return bestMoves[0];
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
};

const pickBest = (
  state: GameState,
  player: PlayerSymbol,
  options: SearchOptions,
): Move | null => {
  const deadline = performance.now() + searchTimeBudgetMs;
  if (!Number.isFinite(deadline)) {
    return pickBestAtDepth(state, player, options.depth, options.randomizeTies, deadline);
  }
  let result: Move | null = null;
  for (let depth = 1; depth <= options.depth; depth += 1) {
    let completed: Move | null;
    try {
      completed = pickBestAtDepth(
        state,
        player,
        depth,
        options.randomizeTies,
        deadline,
      );
    } catch (error) {
      if (error !== SEARCH_ABORTED) throw error;
      break;
    }
    if (completed === null) return result;
    result = completed;
    if (performance.now() > deadline) break;
  }
  return result;
};

const easyMove = (state: GameState): Move | null => {
  const moves = legalMoves(state);
  if (moves.length === 0) return null;
  const totalWeight = moves.reduce(
    (total, move) => total + EASY_MOVE_WEIGHTS[move.to],
    0,
  );
  let selection = Math.random() * totalWeight;
  for (const move of moves) {
    selection -= EASY_MOVE_WEIGHTS[move.to];
    if (selection < 0) return move;
  }
  return moves[moves.length - 1];
};

interface ScoredChild {
  move: Move;
  state: GameState;
  outcome: "win" | "loss" | "undecided";
  plies: number;
}

const randomOf = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

const masterMove = (state: GameState): Move | null => {
  if (!isSupportedPosition(state)) return null;
  const variant = variantOf(state);
  const children: ScoredChild[] = [];
  for (const move of legalMoves(state)) {
    const next = applyMove(state, move);
    if (!next) continue;
    const entry = lookupEntry(variant, next);
    if (!entry) return null;
    children.push({ move, state: next, outcome: entry.outcome, plies: entry.plies });
  }
  if (children.length === 0) return null;

  const winning = children.filter((child) => child.outcome === "loss");
  if (winning.length > 0) {
    const fastest = Math.min(...winning.map((child) => child.plies));
    return randomOf(winning.filter((child) => child.plies === fastest)).move;
  }

  const undecided = children.filter((child) => child.outcome === "undecided");
  if (undecided.length > 0) {
    const scored = undecided.map((child) => {
      let traps = 0;
      for (const reply of legalMoves(child.state)) {
        const replied = applyMove(child.state, reply);
        if (!replied) continue;
        if (lookupEntry(variant, replied)?.outcome === "win") traps += 1;
      }
      return { move: child.move, traps };
    });
    const most = Math.max(...scored.map((entry) => entry.traps));
    return randomOf(scored.filter((entry) => entry.traps === most)).move;
  }

  const slowest = Math.max(...children.map((child) => child.plies));
  return randomOf(children.filter((child) => child.plies === slowest)).move;
};

export const getAIMove = (
  state: GameState,
  difficulty: AI_Difficulty,
  aiSymbol: PlayerSymbol,
): Move | null => {
  // Hard guard: only run the AI on its own turn, and only while a game
  // is still in progress. Without this, the dispatcher happily returns
  // a legal move for the wrong player or while the board is full, which
  // a caller can mistake for an authoritative turn.
  if (
    !isGameActive(state) ||
    state.currentPlayer !== aiSymbol
  ) {
    return null;
  }
  switch (difficulty) {
    case AI_Difficulty.EASY:
      return easyMove(state);
    case AI_Difficulty.NORMAL:
      return pickBest(state, aiSymbol, {
        depth: MINIMAX_DEPTH_NORMAL,
        randomizeTies: true,
      });
    case AI_Difficulty.HARD:
      return pickBest(state, aiSymbol, {
        depth: MINIMAX_DEPTH_HARD,
        randomizeTies: false,
      });
    case AI_Difficulty.MASTER:
      return (
        masterMove(state) ??
        pickBest(state, aiSymbol, {
          depth: MINIMAX_DEPTH_HARD,
          randomizeTies: false,
        })
      );
    case AI_Difficulty.ADAPTIVE: {
      const level = state.rivalLevel ?? RIVAL_START_LEVEL;
      const move = rivalMove(state, level);
      if (move !== null) return move;
      return level < 5
        ? easyMove(state)
        : pickBest(state, aiSymbol, {
            depth: MINIMAX_DEPTH_NORMAL,
            randomizeTies: true,
          });
    }
    default:
      return easyMove(state);
  }
};
