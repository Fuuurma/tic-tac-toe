import { useCallback, useEffect, useRef, useState } from "react";
import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  type GameMode,
  type GameVariant,
} from "@/game/constants";
import { getDifficultyLabel, getModeLabel, t } from "@/i18n/language";
import { getOrCreateGuestIdentity } from "@/lib/identity";

/** One win/loss tally for a single mode+difficulty bucket. */
export interface StatsBucket {
  wins: number;
  losses: number;
}

/**
 * Record decomposed by what the player actually chose. The key is
 * `mode` for modes without a difficulty and `mode:difficulty` for
 * vs Computer, so a bucket survives a difficulty label change and stays
 * readable straight out of localStorage.
 */
export type StatsBreakdown = Record<string, StatsBucket>;

/** Which game produced a result. Difficulty only applies to vs Computer. */
interface StatsContext {
  gameMode: GameMode;
  aiDifficulty?: AI_Difficulty;
  challenge?: boolean;
  variant?: GameVariant;
}

export interface GameStats {
  totalGames: number;
  wins: number;
  losses: number;
  currentWinStreak: number;
  bestWinStreak: number;
  breakdown: StatsBreakdown;
  variantBreakdown?: StatsBreakdown;
}

interface PendingOutcome {
  key: string;
  won: boolean;
  variant?: GameVariant;
}

interface StatsRecorder {
  durable: GameStats;
  pending: PendingOutcome[];
}

const DEFAULT_BUCKET: StatsBucket = { wins: 0, losses: 0 };

const DEFAULT_STATS: GameStats = {
  totalGames: 0,
  wins: 0,
  losses: 0,
  currentWinStreak: 0,
  bestWinStreak: 0,
  breakdown: {},
};

const storageKey = (guestId: string) => `tic-tac-toe:stats:${guestId}`;

export const CHALLENGE_BREAKDOWN_KEY = `${GameModes.VS_COMPUTER}:CHALLENGE`;

export const breakdownKey = (
  gameMode: GameMode,
  aiDifficulty?: AI_Difficulty,
  challenge?: boolean,
): string =>
  gameMode === GameModes.VS_COMPUTER && challenge
    ? CHALLENGE_BREAKDOWN_KEY
    : gameMode === GameModes.VS_COMPUTER && aiDifficulty
      ? `${gameMode}:${aiDifficulty}`
      : gameMode;

const isFiniteNonNegative = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * Keeps only well-formed buckets. Anything else is dropped rather than
 * repaired: a bucket with a malformed tally is a corrupted record, and a
 * half-trusted number is worse than a missing one.
 */
const readBreakdown = (raw: unknown): StatsBreakdown => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const breakdown: StatsBreakdown = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null) continue;
    const bucket = value as Partial<StatsBucket>;
    if (!isFiniteNonNegative(bucket.wins) || !isFiniteNonNegative(bucket.losses)) {
      continue;
    }
    breakdown[key] = { wins: bucket.wins, losses: bucket.losses };
  }
  return breakdown;
};

const isGameVariant = (key: string): key is GameVariant =>
  (Object.values(GameVariants) as string[]).includes(key);

const readVariantBreakdown = (raw: unknown): StatsBreakdown | undefined => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const breakdown: StatsBreakdown = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isGameVariant(key)) continue;
    if (typeof value !== "object" || value === null) continue;
    const bucket = value as Partial<StatsBucket>;
    if (!isFiniteNonNegative(bucket.wins) || !isFiniteNonNegative(bucket.losses)) {
      continue;
    }
    breakdown[key] = { wins: bucket.wins, losses: bucket.losses };
  }
  return breakdown;
};

const readStoredStats = (guestId: string): GameStats => {
  const raw = window.localStorage.getItem(storageKey(guestId));
  if (!raw) return DEFAULT_STATS;
  try {
    const parsed = JSON.parse(raw) as Partial<GameStats>;
    const variantBreakdown = readVariantBreakdown(parsed.variantBreakdown);
    return {
      totalGames: isFiniteNonNegative(parsed.totalGames) ? parsed.totalGames : DEFAULT_STATS.totalGames,
      wins: isFiniteNonNegative(parsed.wins) ? parsed.wins : DEFAULT_STATS.wins,
      losses: isFiniteNonNegative(parsed.losses) ? parsed.losses : DEFAULT_STATS.losses,
      currentWinStreak: isFiniteNonNegative(parsed.currentWinStreak) ? parsed.currentWinStreak : DEFAULT_STATS.currentWinStreak,
      bestWinStreak: isFiniteNonNegative(parsed.bestWinStreak) ? parsed.bestWinStreak : DEFAULT_STATS.bestWinStreak,
      // Records written before the breakdown existed have no such field.
      breakdown: readBreakdown(parsed.breakdown),
      ...(variantBreakdown === undefined ? {} : { variantBreakdown }),
    };
  } catch {
    return DEFAULT_STATS;
  }
};

export const readStats = (guestId: string): GameStats => {
  if (typeof window === "undefined") return DEFAULT_STATS;
  try {
    return readStoredStats(guestId);
  } catch {
    return DEFAULT_STATS;
  }
};

const writeStats = (guestId: string, stats: GameStats): boolean => {
  if (typeof window === "undefined") return true;
  try {
    window.localStorage.setItem(storageKey(guestId), JSON.stringify(stats));
    return true;
  } catch {
    return false;
  }
};

const isEmptyStats = (stats: GameStats): boolean =>
  stats.totalGames === 0 &&
  stats.wins === 0 &&
  stats.losses === 0 &&
  stats.currentWinStreak === 0 &&
  stats.bestWinStreak === 0 &&
  Object.keys(stats.breakdown).length === 0 &&
  Object.keys(stats.variantBreakdown ?? {}).length === 0;

export const resetStats = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    const guestId = getOrCreateGuestIdentity().guestId;
    if (!writeStats(guestId, DEFAULT_STATS)) return false;
    window.dispatchEvent(
      new StorageEvent("storage", { key: storageKey(guestId) }),
    );
    return true;
  } catch {
    return false;
  }
};

/**
 * One recorded game applied to a stats snapshot — pure, so the merge
 * semantics (tallies, streaks) live in one testable place.
 */
export const applyGame = (
  stats: GameStats,
  key: string,
  won: boolean,
  variant?: GameVariant,
): GameStats => {
  const bucket = stats.breakdown[key] ?? DEFAULT_BUCKET;
  const tally = (current: StatsBucket): StatsBucket => ({
    wins: current.wins + (won ? 1 : 0),
    losses: current.losses + (won ? 0 : 1),
  });
  const breakdown = {
    ...stats.breakdown,
    [key]: tally(bucket),
  };
  const variantBreakdown = variant
    ? {
        ...stats.variantBreakdown,
        [variant]: tally(stats.variantBreakdown?.[variant] ?? DEFAULT_BUCKET),
      }
    : stats.variantBreakdown;
  const next: GameStats = {
    ...stats,
    breakdown,
    ...(variantBreakdown === undefined ? {} : { variantBreakdown }),
    totalGames: stats.totalGames + 1,
  };
  if (won) {
    return {
      ...next,
      wins: stats.wins + 1,
      currentWinStreak: stats.currentWinStreak + 1,
      bestWinStreak: Math.max(stats.bestWinStreak, stats.currentWinStreak + 1),
    };
  }
  return {
    ...next,
    losses: stats.losses + 1,
    currentWinStreak: 0,
  };
};

const applyPending = (
  durable: GameStats,
  pending: PendingOutcome[],
): GameStats =>
  pending.reduce(
    (stats, outcome) => applyGame(stats, outcome.key, outcome.won, outcome.variant),
    durable,
  );

export function useGameStats() {
  const [guestId] = useState<string>(() => getOrCreateGuestIdentity().guestId);
  const [initialStats] = useState<GameStats>(() => readStats(guestId));
  const recorderRef = useRef<StatsRecorder>({
    durable: initialStats,
    pending: [],
  });
  const [stats, setStats] = useState<GameStats>(initialStats);

  const record = useCallback(
    (context: StatsContext, won: boolean) => {
      // Only vs Computer splits by difficulty; a friend or online result
      // has no difficulty to attribute it to.
      const key = breakdownKey(context.gameMode, context.aiDifficulty, context.challenge);
      // F791: merge into the FRESH stored snapshot, not React state —
      // another tab shares this guest identity (it lives in localStorage)
      // and may have recorded games since this hook last rendered. The
      // read-merge-write is synchronous against the shared store, so each
      // game adds exactly one tally to whatever is newest. Residual: two
      // tabs recording in the exact same instant still race (localStorage
      // has no compare-and-swap) — the window is microseconds, and the
      // storage-event resync below keeps both views honest afterwards.
      const recorder = recorderRef.current;
      let base: GameStats;
      try {
        base = readStoredStats(guestId);
      } catch {
        recorder.pending.push({ key, won, variant: context.variant });
        setStats(applyPending(recorder.durable, recorder.pending));
        return;
      }
      recorder.durable = base;
      recorder.pending.push({ key, won, variant: context.variant });
      const merged = applyPending(base, recorder.pending);
      if (writeStats(guestId, merged)) {
        recorder.durable = merged;
        recorder.pending = [];
      }
      setStats(applyPending(recorder.durable, recorder.pending));
    },
    [guestId],
  );

  const recordWin = useCallback(
    (context: StatsContext) => record(context, true),
    [record],
  );

  const recordLoss = useCallback(
    (context: StatsContext) => record(context, false),
    [record],
  );

  // F791: adopt a newer snapshot another tab wrote. Adoption happens
  // only on genuine difference — same-value storage events fire in some
  // browsers, and re-adopting identical stats would be a no-op anyway;
  // persistence is NOT on this path (record writes), so there is no
  // write/event loop.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey(guestId)) return;
      const recorder = recorderRef.current;
      try {
        recorder.durable = readStoredStats(guestId);
      } catch {
        return;
      }
      if (isEmptyStats(recorder.durable)) recorder.pending = [];
      const view = applyPending(recorder.durable, recorder.pending);
      setStats((prev) =>
        JSON.stringify(view) === JSON.stringify(prev) ? prev : view,
      );
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [guestId]);

  return { stats, recordWin, recordLoss };
}

/** Bucket key + display label for a mode/difficulty pair. */
interface BreakdownRow {
  key: string;
  label: string;
  bucket: StatsBucket;
}

const MODE_LABELS = (gameMode: GameMode): string => {
  if (gameMode === GameModes.VS_COMPUTER) return getModeLabel(GameModes.VS_COMPUTER);
  if (gameMode === GameModes.VS_FRIEND) return getModeLabel(GameModes.VS_FRIEND);
  return getModeLabel(GameModes.ONLINE);
};

/**
 * Rows for the breakdown panel: the mode being played right now first
 * (so its buckets are always visible, including untouched ones), then any
 * other mode that has a record. Modes with nothing recorded stay hidden
 * instead of padding the panel with rows of zeros.
 */
export const breakdownRows = (
  stats: GameStats,
  currentMode: GameMode | undefined,
): BreakdownRow[] => {
  const { breakdown } = stats;
  const rows: BreakdownRow[] = [];
  let bucketWins = 0;
  let bucketLosses = 0;
  for (const bucket of Object.values(breakdown)) {
    bucketWins += bucket.wins;
    bucketLosses += bucket.losses;
  }
  const earlierWins = Math.max(0, stats.wins - bucketWins);
  const earlierLosses = Math.max(0, stats.losses - bucketLosses);
  if (earlierWins > 0 || earlierLosses > 0) {
    rows.push({
      key: "earlier",
      label: t("game.earlierGames"),
      bucket: { wins: earlierWins, losses: earlierLosses },
    });
  }
  const push = (gameMode: GameMode, difficulty?: AI_Difficulty, challenge?: boolean) => {
    const key = breakdownKey(gameMode, difficulty, challenge);
    rows.push({
      key,
      label: challenge
        ? t("challenge.title")
        : gameMode === GameModes.VS_COMPUTER && difficulty
          ? getDifficultyLabel(difficulty)
          : MODE_LABELS(gameMode),
      bucket: breakdown[key] ?? DEFAULT_BUCKET,
    });
  };

  const pushComputerRows = () => {
    for (const difficulty of Object.values(AI_Difficulty)) {
      if (
        difficulty === AI_Difficulty.ADAPTIVE &&
        isEmpty(breakdownKey(GameModes.VS_COMPUTER, difficulty))
      ) {
        continue;
      }
      push(GameModes.VS_COMPUTER, difficulty);
    }
    if (!isEmpty(CHALLENGE_BREAKDOWN_KEY)) push(GameModes.VS_COMPUTER, undefined, true);
  };

  const isEmpty = (key: string) => {
    const bucket = breakdown[key];
    return !bucket || (bucket.wins === 0 && bucket.losses === 0);
  };

  if (currentMode === GameModes.VS_COMPUTER) {
    pushComputerRows();
  } else if (currentMode) {
    push(currentMode);
  }

  for (const gameMode of [
    GameModes.VS_COMPUTER,
    GameModes.VS_FRIEND,
    GameModes.ONLINE,
  ] as const) {
    if (gameMode === currentMode) continue;
    const keys =
      gameMode === GameModes.VS_COMPUTER
        ? [...Object.values(AI_Difficulty).map((d) => breakdownKey(gameMode, d)), CHALLENGE_BREAKDOWN_KEY]
        : [breakdownKey(gameMode)];
    if (!keys.some((key) => !isEmpty(key))) continue;
    if (gameMode === GameModes.VS_COMPUTER) {
      pushComputerRows();
    } else {
      push(gameMode);
    }
  }

  return rows;
};