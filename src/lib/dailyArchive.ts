import { AI_Difficulty, PlayerSymbol } from "@/game/constants";
import { dailyPuzzleMoves } from "@/game/dailyPuzzle";
import { getAIMove } from "@/game/ai";
import {
  applyMove,
  isGameActive,
  legalMoves,
  type GameState,
  type Move,
} from "@/game/logic";
import { dailyPuzzlePosition } from "./dailyPuzzleLink";

export const DAILY_ARCHIVE_DAYS = 28;

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface DailyArchiveDay {
  isoDate: string;
  solved: boolean;
  isToday: boolean;
  weekday: number;
}

export type ArchiveAiMove = (state: GameState) => Move | null;

const parseIsoDate = (isoDate: string): number | null => {
  const match = ISO_DATE.exec(isoDate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
};

const formatIsoDate = (ms: number): string => {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const dailyArchiveDates = (
  todayIso: string,
  windowDays: number = DAILY_ARCHIVE_DAYS,
): string[] => {
  const today = parseIsoDate(todayIso);
  if (today === null || !Number.isInteger(windowDays) || windowDays <= 0) return [];
  return Array.from({ length: windowDays }, (_, index) =>
    formatIsoDate(today - (windowDays - 1 - index) * DAY_MS),
  );
};

export const dailyArchiveDays = (
  todayIso: string,
  solved: ReadonlySet<string>,
  windowDays: number = DAILY_ARCHIVE_DAYS,
): DailyArchiveDay[] =>
  dailyArchiveDates(todayIso, windowDays).map((isoDate) => ({
    isoDate,
    solved: solved.has(isoDate),
    isToday: isoDate === todayIso,
    weekday: new Date(`${isoDate}T00:00:00Z`).getUTCDay(),
  }));

export const archivePuzzleMoves = (isoDate: string): Move[] | null =>
  dailyPuzzleMoves(isoDate);

export const archivePuzzlePosition = (isoDate: string): GameState | null =>
  dailyPuzzlePosition(isoDate);

const masterReply: ArchiveAiMove = (state) =>
  getAIMove(state, AI_Difficulty.MASTER, PlayerSymbol.O);

export const archivePracticeMove = (
  state: GameState,
  cell: number,
  aiMove: ArchiveAiMove = masterReply,
): GameState => {
  if (!isGameActive(state)) return state;
  const move = legalMoves(state).find((candidate) => candidate.to === cell);
  if (!move) return state;
  let next = applyMove(state, move, 0);
  if (!next) return state;
  if (isGameActive(next) && next.currentPlayer === PlayerSymbol.O) {
    const reply = aiMove(next);
    const replied = reply ? applyMove(next, reply, 0) : null;
    if (replied) next = replied;
  }
  return next;
};
