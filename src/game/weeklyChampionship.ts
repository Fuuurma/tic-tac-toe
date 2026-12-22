import { challengeStatus } from "./challenge";
import { seededPuzzleMoves } from "./dailyPuzzle";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "./constants";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  type GameState,
  type Move,
} from "./logic";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;
const SLOT_RETRIES = 8;
const MIN_MOVES_LEFT = 2;
const MAX_MOVES_LEFT = 4;

export const WEEKLY_POSITION_BASE_POINTS = 100;
export const WEEKLY_PER_MOVE_PENALTY = 10;
export const WEEKLY_POSITION_FLOOR_POINTS = 50;

export interface WeeklyPosition {
  moves: Move[];
  movesLeft: number;
}

export type WeeklySet = [WeeklyPosition, WeeklyPosition, WeeklyPosition];

export interface WeeklyChampionship {
  weekKey: string;
  positions: WeeklySet;
}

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

const utcTime = (year: number, month: number, day: number): number => {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
};

const mondayOfDate = (isoDate: string): number | null => {
  if (!isValidIsoDate(isoDate)) return null;
  const match = DATE_PATTERN.exec(isoDate);
  if (!match) return null;
  const time = utcTime(Number(match[1]), Number(match[2]), Number(match[3]));
  const weekday = (new Date(time).getUTCDay() + 6) % 7;
  return time - weekday * DAY_MS;
};

const weekKeyOfMonday = (monday: number): string => {
  const thursday = new Date(monday + 3 * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - utcTime(year, 1, 1)) / (7 * DAY_MS)) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
};

export const isoWeekKeyOf = (isoDate: string): string | null => {
  const monday = mondayOfDate(isoDate);
  return monday === null ? null : weekKeyOfMonday(monday);
};

const slotSeed = (weekIndex: number, slot: number, attempt: number): number =>
  (Math.imul(weekIndex ^ 0x5bd1e995, 0x01000193) ^
    Math.imul(slot + 1, 0x9e3779b1) ^
    Math.imul(attempt + 1, 0x85ebca6b)) >>>
  0;

const freshVanishGame = (): GameState =>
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

export const replayWeeklyPosition = (moves: readonly Move[]): GameState | null => {
  let state = freshVanishGame();
  for (const move of moves) {
    const next = applyMove(state, move, 0);
    if (!next) return null;
    state = next;
  }
  return state;
};

const verifiedMovesLeft = (moves: readonly Move[]): number | null => {
  const state = replayWeeklyPosition(moves);
  if (!state || state.currentPlayer !== PlayerSymbol.X || !isGameActive(state)) return null;
  const status = challengeStatus(state);
  if (!status?.forced) return null;
  if (status.movesLeft < MIN_MOVES_LEFT || status.movesLeft > MAX_MOVES_LEFT) return null;
  return status.movesLeft;
};

const sameMoves = (a: readonly Move[], b: readonly Move[]): boolean =>
  a.length === b.length &&
  a.every((move, i) => move.from === b[i].from && move.to === b[i].to);

const dealPosition = (
  weekIndex: number,
  slot: number,
  avoid: readonly Move[][],
): WeeklyPosition | null => {
  for (let attempt = 0; attempt < SLOT_RETRIES; attempt += 1) {
    const moves = seededPuzzleMoves(slotSeed(weekIndex, slot, attempt));
    if (!moves) continue;
    if (avoid.some((previous) => sameMoves(previous, moves))) continue;
    const movesLeft = verifiedMovesLeft(moves);
    if (movesLeft === null) continue;
    return { moves, movesLeft };
  }
  return null;
};

export const weeklyChampionship = (isoDate: string): WeeklyChampionship | null => {
  const monday = mondayOfDate(isoDate);
  if (monday === null) return null;
  const weekIndex = Math.floor(monday / (DAY_MS * 7));
  const first = dealPosition(weekIndex, 0, []);
  if (!first) return null;
  const second = dealPosition(weekIndex, 1, [first.moves]);
  if (!second) return null;
  const third = dealPosition(weekIndex, 2, [first.moves, second.moves]);
  if (!third) return null;
  return { weekKey: weekKeyOfMonday(monday), positions: [first, second, third] };
};

export const weeklyPositionScore = (movesUsed: number): number =>
  Math.max(
    WEEKLY_POSITION_FLOOR_POINTS,
    WEEKLY_POSITION_BASE_POINTS - Math.max(0, Math.floor(movesUsed)) * WEEKLY_PER_MOVE_PENALTY,
  );

export const weeklySetScore = (movesUsed: readonly number[]): number =>
  movesUsed.reduce((total, moves) => total + weeklyPositionScore(moves), 0);
