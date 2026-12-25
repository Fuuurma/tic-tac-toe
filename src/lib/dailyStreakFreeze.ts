export const DAY_MS = 86_400_000;
export const STREAK_FREEZE_EVERY_DAYS = 7;
export const STREAK_FREEZE_BANK_CAP = 2;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const parseIsoDate = (isoDate: string): number | null => {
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

export const formatIsoDate = (ms: number): string => {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export interface StreakFreezeState {
  banked: number;
  covered: string[];
}

export const EMPTY_STREAK_FREEZE_STATE: StreakFreezeState = {
  banked: 0,
  covered: [],
};

export interface StreakFreezeUpdate {
  state: StreakFreezeState;
  spentFreeze: boolean;
  earnedFreeze: boolean;
}

export const parseStreakFreezeState = (
  raw: string | null,
): StreakFreezeState => {
  if (!raw) return EMPTY_STREAK_FREEZE_STATE;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return EMPTY_STREAK_FREEZE_STATE;
    }
    const { banked, covered } = parsed as Record<string, unknown>;
    const safeBanked =
      typeof banked === "number" && Number.isInteger(banked)
        ? Math.min(STREAK_FREEZE_BANK_CAP, Math.max(0, banked))
        : 0;
    const days = new Set<string>();
    if (Array.isArray(covered)) {
      for (const value of covered) {
        if (typeof value === "string" && parseIsoDate(value) !== null) {
          days.add(value);
        }
      }
    }
    return { banked: safeBanked, covered: [...days].sort() };
  } catch {
    return EMPTY_STREAK_FREEZE_STATE;
  }
};

export const serializeStreakFreezeState = (
  state: StreakFreezeState,
): string =>
  JSON.stringify({ banked: state.banked, covered: [...state.covered].sort() });

export const applyDailySolveFreeze = (
  solvedDates: ReadonlySet<string>,
  state: StreakFreezeState,
  isoDate: string,
): StreakFreezeUpdate => {
  const ms = parseIsoDate(isoDate);
  if (ms === null || solvedDates.has(isoDate)) {
    return { state, spentFreeze: false, earnedFreeze: false };
  }
  const covered = new Set(state.covered);
  const isStreakDay = (iso: string) => solvedDates.has(iso) || covered.has(iso);
  const yesterday = formatIsoDate(ms - DAY_MS);
  const dayBefore = formatIsoDate(ms - DAY_MS * 2);
  let banked = state.banked;
  let spentFreeze = false;
  if (!isStreakDay(yesterday) && isStreakDay(dayBefore) && banked > 0) {
    covered.add(yesterday);
    banked -= 1;
    spentFreeze = true;
  }
  const effective = new Set(solvedDates);
  effective.add(isoDate);
  for (const day of covered) effective.add(day);
  let streak = 0;
  let cursor = ms;
  while (effective.has(formatIsoDate(cursor))) {
    streak += 1;
    cursor -= DAY_MS;
  }
  const earnedFreeze = streak % STREAK_FREEZE_EVERY_DAYS === 0;
  if (earnedFreeze) banked = Math.min(STREAK_FREEZE_BANK_CAP, banked + 1);
  return {
    state: { banked, covered: [...covered].sort() },
    spentFreeze,
    earnedFreeze,
  };
};
