import { getOrCreateGuestIdentity } from "./identity";
import { getBrowserStorage } from "./storage";

const keyFor = (guestId: string) => `tic-tac-toe:daily-puzzle:${guestId}`;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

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

export const recordDailySolve = (
  isoDate: string,
  storage: Storage | null = getBrowserStorage(),
): void => {
  if (parseIsoDate(isoDate) === null) return;
  try {
    const dates = readSolvedDates(storage);
    dates.add(isoDate);
    storage?.setItem(
      keyFor(getOrCreateGuestIdentity().guestId),
      JSON.stringify([...dates].sort()),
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
  const yesterday = today - DAY_MS;
  const anchor = dates.has(todayIso) ? today : dates.has(formatIsoDate(yesterday)) ? yesterday : null;
  if (anchor === null) return 0;
  let streak = 0;
  let cursor = anchor;
  while (dates.has(formatIsoDate(cursor))) {
    streak += 1;
    cursor -= DAY_MS;
  }
  return streak;
};
