import { bestMoves, challengeStatus } from "./challenge";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  type GameVariant,
} from "./constants";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  legalMoves,
  type GameState,
  type Move,
} from "./logic";
import { ensureSolution } from "@/lib/solverClient";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_MOVES_LEFT = 2;
const MAX_MOVES_LEFT = 4;

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const daysInMonth = (year: number, month: number): number => {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
};

const isValidIsoDate = (isoDate: string): boolean => {
  if (typeof isoDate !== "string") return false;
  const match = DATE_PATTERN.exec(isoDate);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
};

export const DAILY_VARIANT_START = "2026-12-22";

const VARIANT_BY_UTC_WEEKDAY_MODULO: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];

export const dailyVariantForDate = (isoDate: string): GameVariant => {
  if (!isValidIsoDate(isoDate) || isoDate < DAILY_VARIANT_START) {
    return GameVariants.VANISH;
  }
  const weekday = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return VARIANT_BY_UTC_WEEKDAY_MODULO[weekday % VARIANT_BY_UTC_WEEKDAY_MODULO.length];
};

const fnv1aHash = (value: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

type Rng = () => number;

const mulberry32 = (seed: number): Rng => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const rngForAttempt = (dateSeed: number, attempt: number): Rng =>
  mulberry32((dateSeed ^ Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);

const freshPuzzleGame = (variant: GameVariant): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant,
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

const copyMoves = (moves: readonly Move[]): Move[] =>
  moves.map((move) => ({ from: move.from, to: move.to }));

export interface PuzzleRange {
  minMovesLeft: number;
  maxMovesLeft: number;
}

const DAILY_RANGE: PuzzleRange = { minMovesLeft: MIN_MOVES_LEFT, maxMovesLeft: MAX_MOVES_LEFT };

const isPuzzlePosition = (
  state: GameState,
  historyLength: number,
  minHistoryLength: number,
  range: PuzzleRange,
): boolean => {
  if (state.currentPlayer !== PlayerSymbol.X) return false;
  if (historyLength < minHistoryLength) return false;
  if (!isGameActive(state)) return false;
  const status = challengeStatus(state);
  return (
    status !== null &&
    status.forced &&
    status.movesLeft >= range.minMovesLeft &&
    status.movesLeft <= range.maxMovesLeft
  );
};

const verifiedPuzzleMoves = (
  variant: GameVariant,
  moves: readonly Move[],
  range: PuzzleRange,
): Move[] | null => {
  if (!ensureSolution(variant)) return null;
  let state = freshPuzzleGame(variant);
  for (const move of moves) {
    const next = applyMove(state, move, 0);
    if (!next) return null;
    state = next;
  }
  return isPuzzlePosition(state, moves.length, 0, range) ? copyMoves(moves) : null;
};

interface PlayoutOptions {
  guided: boolean;
  minHistoryLength: number;
  maxPlies: number;
}

const playoutPuzzle = (
  rng: Rng,
  options: PlayoutOptions,
  range: PuzzleRange,
  variant: GameVariant,
): Move[] | null => {
  let state = freshPuzzleGame(variant);
  const history: Move[] = [];
  const candidates: Move[][] = [];
  for (let ply = 0; ply <= options.maxPlies; ply += 1) {
    if (isPuzzlePosition(state, history.length, options.minHistoryLength, range)) {
      candidates.push(copyMoves(history));
    }
    if (ply === options.maxPlies || !isGameActive(state)) break;
    const legal = legalMoves(state);
    if (legal.length === 0) break;
    let move: Move;
    if (options.guided && state.currentPlayer === PlayerSymbol.X) {
      const winning = bestMoves(state);
      const pool = winning.length > 0 ? winning : legal;
      move = pool[Math.floor(rng() * pool.length)];
    } else {
      move = legal[Math.floor(rng() * legal.length)];
    }
    const next = applyMove(state, move, 0);
    if (!next) break;
    history.push({ from: move.from, to: move.to });
    state = next;
  }
  if (candidates.length === 0) return null;
  return candidates[Math.floor(rng() * candidates.length)];
};

const SEARCH_PHASES: (PlayoutOptions & { attempts: number })[] = [
  { guided: false, minHistoryLength: 4, maxPlies: 24, attempts: 80 },
  { guided: false, minHistoryLength: 2, maxPlies: 24, attempts: 80 },
  { guided: true, minHistoryLength: 4, maxPlies: 16, attempts: 80 },
  { guided: true, minHistoryLength: 2, maxPlies: 16, attempts: 80 },
];

const FALLBACK_MOVES: Move[] = [
  { from: null, to: 1 },
  { from: null, to: 0 },
];

const verifiedFallback = (): Move[] | null =>
  verifiedPuzzleMoves(GameVariants.VANISH, FALLBACK_MOVES, DAILY_RANGE);

const seededPuzzleMovesForVariant = (
  seed: number,
  variant: GameVariant,
  range: PuzzleRange,
): Move[] | null => {
  if (!ensureSolution(variant)) return null;
  let attempt = 0;
  for (const phase of SEARCH_PHASES) {
    for (let i = 0; i < phase.attempts; i += 1) {
      const puzzle = playoutPuzzle(rngForAttempt(seed >>> 0, attempt), phase, range, variant);
      attempt += 1;
      if (puzzle) return copyMoves(puzzle);
    }
  }
  return null;
};

export const seededPuzzleMoves = (
  seed: number,
  range: PuzzleRange = DAILY_RANGE,
): Move[] | null => seededPuzzleMovesForVariant(seed, GameVariants.VANISH, range);

export const dailyPuzzleMoves = (isoDate: string): Move[] | null => {
  if (!isValidIsoDate(isoDate)) return null;
  return seededPuzzleMoves(fnv1aHash(isoDate)) ?? verifiedFallback();
};

export interface DailyPuzzle {
  variant: GameVariant;
  moves: Move[];
}

export type DailyPuzzleSearch = (seed: number, variant: GameVariant) => Move[] | null;

const searchDailyPuzzleMoves: DailyPuzzleSearch = (seed, variant) =>
  seededPuzzleMovesForVariant(seed, variant, DAILY_RANGE);

const rotatingSeed = (isoDate: string, variant: GameVariant): number =>
  fnv1aHash(`${isoDate}:${variant}`);

export const dailyPuzzleForDate = (
  isoDate: string,
  search: DailyPuzzleSearch = searchDailyPuzzleMoves,
): DailyPuzzle | null => {
  if (!isValidIsoDate(isoDate)) return null;
  const variant = dailyVariantForDate(isoDate);
  if (variant === GameVariants.VANISH) {
    const moves = dailyPuzzleMoves(isoDate);
    return moves === null ? null : { variant, moves };
  }
  const found = search(rotatingSeed(isoDate, variant), variant);
  const moves = found === null ? null : verifiedPuzzleMoves(variant, found, DAILY_RANGE);
  if (moves !== null) return { variant, moves };
  const fallback = dailyPuzzleMoves(isoDate);
  return fallback === null ? null : { variant: GameVariants.VANISH, moves: fallback };
};
