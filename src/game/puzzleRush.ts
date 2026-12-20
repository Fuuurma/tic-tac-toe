import { challengeStatus } from "./challenge";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "./constants";
import { seededPuzzleMoves } from "./dailyPuzzle";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  legalMoves,
  type GameState,
  type Move,
} from "./logic";
import { lookupEntry } from "./solver";

export const RUSH_START_BUDGET = 4;
export const RUSH_MIN_BUDGET = 2;
export const RUSH_SOLVES_PER_STEP = 3;
export const RUSH_START_TIME_MS = 45_000;
export const RUSH_MIN_TIME_MS = 15_000;
export const RUSH_TIME_STEP_MS = 3_000;
const MIN_MOVES_LEFT = 2;
const DEAL_RETRIES = 8;

export type RushEndReason = "slipped" | "timeout" | "exhausted";

export interface RushPosition {
  moves: Move[];
  movesLeft: number;
  budget: number;
}

export interface RushState {
  seed: number;
  streak: number;
  position: RushPosition | null;
  game: GameState | null;
  xMovesUsed: number;
  over: boolean;
  endReason: RushEndReason | null;
}

export const rushBudget = (streak: number): number =>
  Math.max(
    RUSH_MIN_BUDGET,
    RUSH_START_BUDGET - Math.floor(Math.max(0, streak) / RUSH_SOLVES_PER_STEP),
  );

export const rushTimeLimitMs = (streak: number): number =>
  Math.max(RUSH_MIN_TIME_MS, RUSH_START_TIME_MS - Math.max(0, streak) * RUSH_TIME_STEP_MS);

const rushBaseState = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );

export const replayRushPosition = (moves: readonly Move[]): GameState | null => {
  let state = rushBaseState();
  for (const move of moves) {
    const next = applyMove(state, move, 0);
    if (!next) return null;
    state = next;
  }
  return state;
};

const positionSeed = (runSeed: number, streak: number, retry: number): number =>
  (Math.imul(runSeed ^ 0x5bd1e995, 0x01000193) ^
    Math.imul(streak + 1, 0x9e3779b1) ^
    Math.imul(retry + 1, 0x85ebca6b)) >>>
  0;

const sameMoves = (a: readonly Move[], b: readonly Move[]): boolean =>
  a.length === b.length && a.every((move, i) => move.from === b[i].from && move.to === b[i].to);

export const dealRushPosition = (
  runSeed: number,
  streak: number,
  avoid: readonly Move[] | null = null,
): RushPosition | null => {
  const budget = rushBudget(streak);
  for (let retry = 0; retry < DEAL_RETRIES; retry += 1) {
    const moves = seededPuzzleMoves(positionSeed(runSeed, streak, retry), {
      minMovesLeft: MIN_MOVES_LEFT,
      maxMovesLeft: budget,
    });
    if (!moves || (avoid && sameMoves(moves, avoid))) continue;
    const game = replayRushPosition(moves);
    if (!game || game.currentPlayer !== PlayerSymbol.X) continue;
    const status = challengeStatus(game);
    if (!status?.forced || status.movesLeft > budget) continue;
    return { moves, movesLeft: status.movesLeft, budget };
  }
  return null;
};

const dealInto = (seed: number, streak: number, avoid: readonly Move[] | null): RushState => {
  const position = dealRushPosition(seed, streak, avoid);
  const game = position ? replayRushPosition(position.moves) : null;
  if (!position || !game) {
    return {
      seed,
      streak,
      position: null,
      game: null,
      xMovesUsed: 0,
      over: true,
      endReason: "exhausted",
    };
  }
  return { seed, streak, position, game, xMovesUsed: 0, over: false, endReason: null };
};

export const startRush = (seed: number): RushState => dealInto(seed >>> 0, 0, null);

const endRush = (state: RushState, endReason: RushEndReason, game = state.game): RushState => ({
  ...state,
  game,
  over: true,
  endReason,
});

export const defenderMove = (state: GameState): Move | null => {
  if (!isGameActive(state)) return null;
  let best: Move | null = null;
  let bestPlies = -1;
  for (const move of legalMoves(state)) {
    const next = applyMove(state, move, 0);
    if (!next) continue;
    if (next.winner !== null || !isGameActive(next)) return move;
    const entry = lookupEntry(GameVariants.VANISH, next);
    if (!entry || entry.outcome !== "win") return move;
    if (entry.plies > bestPlies) {
      bestPlies = entry.plies;
      best = move;
    }
  }
  return best;
};

export const playRushMove = (state: RushState, move: Move): RushState => {
  if (state.over || !state.game || !state.position) return state;
  if (state.game.currentPlayer !== PlayerSymbol.X) return state;
  const afterX = applyMove(state.game, move, 0);
  if (!afterX) return state;
  const xMovesUsed = state.xMovesUsed + 1;
  const remaining = state.position.budget - xMovesUsed;
  if (afterX.winner === PlayerSymbol.X) {
    return dealInto(state.seed, state.streak + 1, state.position.moves);
  }
  const status = challengeStatus(afterX);
  if (!status?.forced || status.movesLeft > remaining) {
    return { ...endRush(state, "slipped", afterX), xMovesUsed };
  }
  const reply = defenderMove(afterX);
  const afterO = reply ? applyMove(afterX, reply, 0) : null;
  if (!afterO || !isGameActive(afterO)) {
    return { ...endRush(state, "slipped", afterO ?? afterX), xMovesUsed };
  }
  return { ...state, game: afterO, xMovesUsed };
};

export const timeoutRush = (state: RushState): RushState =>
  state.over ? state : endRush(state, "timeout");

export const rushScore = (state: RushState): number => state.streak;

export const rushMovesLeft = (state: RushState): number =>
  state.position ? Math.max(0, state.position.budget - state.xMovesUsed) : 0;
