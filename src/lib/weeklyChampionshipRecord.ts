import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

export interface WeeklyChampionshipRecord {
  best: number;
  solved: [boolean, boolean, boolean];
}

export const EMPTY_WEEKLY_CHAMPIONSHIP_RECORD: WeeklyChampionshipRecord = {
  best: 0,
  solved: [false, false, false],
};

export const weeklyChampionshipKeyFor = (guestId: string): string =>
  `tic-tac-toe:weekly-championship:${guestId}`;

const WEEK_KEY = /^\d{4}-W\d{2}$/;
const POSITION_COUNT = 3;

const emptyRecord = (): WeeklyChampionshipRecord => ({
  best: 0,
  solved: [false, false, false],
});

const isWeekKey = (value: unknown): value is string =>
  typeof value === "string" && WEEK_KEY.test(value);

const isScore = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

const parseSolved = (value: unknown): [boolean, boolean, boolean] | null => {
  if (!Array.isArray(value) || value.length !== POSITION_COUNT) return null;
  if (!value.every((flag) => typeof flag === "boolean")) return null;
  return [value[0] === true, value[1] === true, value[2] === true];
};

const parseRecord = (raw: unknown): WeeklyChampionshipRecord | null => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const stored = raw as Record<string, unknown>;
  if (!isScore(stored.best)) return null;
  const solved = parseSolved(stored.solved);
  if (!solved) return null;
  return { best: stored.best, solved };
};

const parseWeeks = (raw: unknown): Record<string, WeeklyChampionshipRecord> => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const weeks: Record<string, WeeklyChampionshipRecord> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isWeekKey(key)) continue;
    const record = parseRecord(value);
    if (record) weeks[key] = record;
  }
  return weeks;
};

const storageKey = (storage: Storage): string =>
  weeklyChampionshipKeyFor(getOrCreateGuestIdentity(storage).guestId);

const readWeeks = (
  storage: Storage | null,
): Record<string, WeeklyChampionshipRecord> => {
  if (!storage) return {};
  try {
    const raw = storage.getItem(storageKey(storage));
    if (!raw) return {};
    return parseWeeks(JSON.parse(raw));
  } catch {
    return {};
  }
};

const saveRecord = (
  weekKey: string,
  record: WeeklyChampionshipRecord,
  storage: Storage | null,
): void => {
  if (!storage) return;
  try {
    const weeks = readWeeks(storage);
    weeks[weekKey] = {
      best: record.best,
      solved: [record.solved[0], record.solved[1], record.solved[2]],
    };
    storage.setItem(storageKey(storage), JSON.stringify(weeks));
  } catch {
    return;
  }
};

export const readWeeklyChampionshipRecord = (
  weekKey: string,
  storage: Storage | null = getBrowserStorage(),
): WeeklyChampionshipRecord => {
  if (!isWeekKey(weekKey)) return emptyRecord();
  const stored = readWeeks(storage)[weekKey];
  if (!stored) return emptyRecord();
  return {
    best: stored.best,
    solved: [stored.solved[0], stored.solved[1], stored.solved[2]],
  };
};

export const recordWeeklyPositionSolved = (
  weekKey: string,
  positionIndex: number,
  storage: Storage | null = getBrowserStorage(),
): WeeklyChampionshipRecord => {
  const current = readWeeklyChampionshipRecord(weekKey, storage);
  if (!isWeekKey(weekKey)) return current;
  if (
    !Number.isInteger(positionIndex) ||
    positionIndex < 0 ||
    positionIndex >= POSITION_COUNT
  ) {
    return current;
  }
  const solved: [boolean, boolean, boolean] = [
    current.solved[0],
    current.solved[1],
    current.solved[2],
  ];
  solved[positionIndex] = true;
  const next: WeeklyChampionshipRecord = { best: current.best, solved };
  saveRecord(weekKey, next, storage);
  return next;
};

export const recordWeeklySetScore = (
  weekKey: string,
  score: number,
  storage: Storage | null = getBrowserStorage(),
): WeeklyChampionshipRecord => {
  const current = readWeeklyChampionshipRecord(weekKey, storage);
  if (!isWeekKey(weekKey) || !isScore(score)) return current;
  const next: WeeklyChampionshipRecord = {
    best: Math.max(current.best, score),
    solved: [current.solved[0], current.solved[1], current.solved[2]],
  };
  saveRecord(weekKey, next, storage);
  return next;
};
