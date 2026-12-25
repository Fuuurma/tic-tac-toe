import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";
import {
  DAY_MS,
  applyDailySolveFreeze,
  formatIsoDate,
  parseIsoDate,
  parseStreakFreezeState,
  serializeStreakFreezeState,
  type StreakFreezeState,
} from "./dailyStreakFreeze";

const keyFor = (guestId: string) => `tic-tac-toe:daily-puzzle:${guestId}`;
const freezeKeyFor = (guestId: string) =>
  `tic-tac-toe:daily-streak-freeze:${guestId}`;

const readSolvedDates = (storage: Storage | null): Set<string> => {
  const raw = storage?.getItem(keyFor(getOrCreateGuestIdentity().guestId));
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const dates = new Set<string>();
    for (const value of parsed) {
      if (typeof value === "string" && parseIsoDate(value) !== null) {
        dates.add(value);
      }
    }
    return dates;
  } catch {
    return new Set();
  }
};

const readStreakFreezeState = (storage: Storage | null): StreakFreezeState =>
  parseStreakFreezeState(
    storage?.getItem(freezeKeyFor(getOrCreateGuestIdentity().guestId)) ?? null,
  );

export const recordDailySolve = (
  isoDate: string,
  storage: Storage | null = getBrowserStorage(),
): void => {
  if (parseIsoDate(isoDate) === null) return;
  try {
    const dates = readSolvedDates(storage);
    if (dates.has(isoDate)) return;
    const freeze = applyDailySolveFreeze(dates, readStreakFreezeState(storage), isoDate);
    dates.add(isoDate);
    const guestId = getOrCreateGuestIdentity().guestId;
    storage?.setItem(
      keyFor(guestId),
      JSON.stringify([...dates].sort()),
    );
    storage?.setItem(
      freezeKeyFor(guestId),
      serializeStreakFreezeState(freeze.state),
    );
  } catch {
    return;
  }
};

export const hasSolvedDaily = (
  isoDate: string,
  storage: Storage | null = getBrowserStorage(),
): boolean => readSolvedDates(storage).has(isoDate);

export const dailyStreak = (
  todayIso: string,
  storage: Storage | null = getBrowserStorage(),
): number => {
  const today = parseIsoDate(todayIso);
  if (today === null) return 0;
  const dates = readSolvedDates(storage);
  const covered = new Set(readStreakFreezeState(storage).covered);
  const isStreakDay = (ms: number) => {
    const iso = formatIsoDate(ms);
    return dates.has(iso) || covered.has(iso);
  };
  const yesterday = today - DAY_MS;
  const anchor = isStreakDay(today) ? today : isStreakDay(yesterday) ? yesterday : null;
  if (anchor === null) return 0;
  let streak = 0;
  let cursor = anchor;
  while (isStreakDay(cursor)) {
    streak += 1;
    cursor -= DAY_MS;
  }
  return streak;
};

export interface DailyFreezeSummary {
  banked: number;
  keptToday: boolean;
}

export const dailyFreezeSummary = (
  todayIso: string,
  storage: Storage | null = getBrowserStorage(),
): DailyFreezeSummary => {
  const today = parseIsoDate(todayIso);
  if (today === null) return { banked: 0, keptToday: false };
  const freeze = readStreakFreezeState(storage);
  const keptToday =
    readSolvedDates(storage).has(todayIso) &&
    freeze.covered.includes(formatIsoDate(today - DAY_MS));
  return { banked: freeze.banked, keptToday };
};
