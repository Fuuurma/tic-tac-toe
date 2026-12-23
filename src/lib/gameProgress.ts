import { GameVariants, type GameVariant } from "@/game/constants";
import type { ReviewGrade } from "@/game/review";
import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

export const GAME_PROGRESS_STORAGE_PREFIX = "tic-tac-toe:progress:";
export const MAX_PROGRESS_GAMES = 200;
export const RECENT_GRADED_GAMES = 10;

export type GameResult = "win" | "loss" | "draw";

export type GradeCounts = Record<ReviewGrade, number>;

export interface GameProgressEntry {
  date: string;
  variant: GameVariant;
  result: GameResult;
  grades: GradeCounts;
}

export interface VariantRecord {
  variant: GameVariant;
  games: number;
  wins: number;
  winRate: number;
}

export interface ProgressSummary {
  gamesPlayed: number;
  gradedGames: number;
  mistakeRate: number | null;
  bestVariant: VariantRecord | null;
  currentStreak: number;
}

const GRADES: readonly ReviewGrade[] = [
  "best",
  "good",
  "mistake",
  "blunder",
  "unknown",
];

const VARIANTS: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];

const RESULTS: readonly GameResult[] = ["win", "loss", "draw"];

export const emptyGradeCounts = (): GradeCounts => ({
  best: 0,
  good: 0,
  mistake: 0,
  blunder: 0,
  unknown: 0,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

const isVariant = (value: unknown): value is GameVariant =>
  typeof value === "string" && (VARIANTS as readonly string[]).includes(value);

const isResult = (value: unknown): value is GameResult =>
  typeof value === "string" && (RESULTS as readonly string[]).includes(value);

const isDate = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

const parseGrades = (raw: unknown): GradeCounts | null => {
  if (!isRecord(raw)) return null;
  const grades = emptyGradeCounts();
  for (const grade of GRADES) {
    const value = raw[grade];
    if (!isCount(value)) return null;
    grades[grade] = value;
  }
  return grades;
};

const parseEntry = (raw: unknown): GameProgressEntry | null => {
  if (!isRecord(raw)) return null;
  const { date, variant, result } = raw;
  if (!isDate(date) || !isVariant(variant) || !isResult(result)) return null;
  const grades = parseGrades(raw.grades);
  if (grades === null) return null;
  return { date, variant, result, grades };
};

const storageKey = (storage: Storage | null): string =>
  `${GAME_PROGRESS_STORAGE_PREFIX}${getOrCreateGuestIdentity(storage).guestId}`;

const byDate = (a: GameProgressEntry, b: GameProgressEntry): number =>
  Date.parse(a.date) - Date.parse(b.date);

const parseHistory = (raw: unknown): GameProgressEntry[] => {
  if (!Array.isArray(raw)) return [];
  const entries: GameProgressEntry[] = [];
  for (const value of raw) {
    const entry = parseEntry(value);
    if (entry !== null) entries.push(entry);
  }
  return entries.sort(byDate).slice(-MAX_PROGRESS_GAMES);
};

export const readGameProgress = (
  storage: Storage | null = getBrowserStorage(),
): GameProgressEntry[] => {
  if (storage === null) return [];
  try {
    const raw = storage.getItem(storageKey(storage));
    if (raw === null) return [];
    return parseHistory(JSON.parse(raw));
  } catch {
    return [];
  }
};

export const recordGameProgress = (
  entry: Pick<GameProgressEntry, "variant" | "result" | "grades">,
  storage: Storage | null = getBrowserStorage(),
  now: Date = new Date(),
): GameProgressEntry[] => {
  const history = readGameProgress(storage);
  const date = Number.isNaN(now.getTime())
    ? new Date().toISOString()
    : now.toISOString();
  const parsed = parseEntry({ ...entry, date });
  if (parsed === null) return history;
  const next = [...history, parsed].slice(-MAX_PROGRESS_GAMES);
  if (storage === null) return history;
  try {
    storage.setItem(storageKey(storage), JSON.stringify(next));
  } catch {
    return history;
  }
  return next;
};

const gradedPlies = (grades: GradeCounts): number =>
  grades.best + grades.good + grades.mistake + grades.blunder;

const hasGrades = (entry: GameProgressEntry): boolean =>
  gradedPlies(entry.grades) > 0;

export const summarizeGameProgress = (
  entries: readonly GameProgressEntry[],
): ProgressSummary => {
  const history = [...entries].sort(byDate);
  const graded = history.filter(hasGrades);
  const recent = graded.slice(-RECENT_GRADED_GAMES);
  let mistakes = 0;
  let plies = 0;
  for (const entry of recent) {
    mistakes += entry.grades.mistake + entry.grades.blunder;
    plies += gradedPlies(entry.grades);
  }

  const tallies = new Map<GameVariant, { games: number; wins: number }>();
  for (const entry of history) {
    const tally = tallies.get(entry.variant) ?? { games: 0, wins: 0 };
    tally.games += 1;
    if (entry.result === "win") tally.wins += 1;
    tallies.set(entry.variant, tally);
  }
  let bestVariant: VariantRecord | null = null;
  for (const variant of VARIANTS) {
    const tally = tallies.get(variant);
    if (!tally || tally.games === 0) continue;
    const record: VariantRecord = {
      variant,
      games: tally.games,
      wins: tally.wins,
      winRate: tally.wins / tally.games,
    };
    if (
      bestVariant === null ||
      record.winRate > bestVariant.winRate ||
      (record.winRate === bestVariant.winRate &&
        record.games > bestVariant.games)
    ) {
      bestVariant = record;
    }
  }

  let currentStreak = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].result !== "win") break;
    currentStreak += 1;
  }

  return {
    gamesPlayed: history.length,
    gradedGames: graded.length,
    mistakeRate: plies === 0 ? null : mistakes / plies,
    bestVariant,
    currentStreak,
  };
};
