"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { GameVariants, type GameVariant } from "@/game/constants";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import {
  GAME_PROGRESS_STORAGE_PREFIX,
  MAX_PROGRESS_GAMES,
  emptyGradeCounts,
  readGameProgress,
  recordGameProgress,
  summarizeGameProgress,
  type GameProgressEntry,
  type GameResult,
  type GradeCounts,
} from "./gameProgress";

const memoryStorage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
};

const throwingStorage = (): Storage => ({
  ...memoryStorage(),
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("quota");
  },
});

const GUEST = "guest:progress-test";
const KEY = `${GAME_PROGRESS_STORAGE_PREFIX}${GUEST}`;
const BASE = Date.UTC(2026, 11, 1, 12);

const grades = (partial: Partial<GradeCounts> = {}): GradeCounts => ({
  ...emptyGradeCounts(),
  ...partial,
});

const entry = (overrides: Partial<GameProgressEntry> = {}): GameProgressEntry => ({
  date: new Date(BASE).toISOString(),
  variant: GameVariants.VANISH,
  result: "win",
  grades: grades({ best: 2, mistake: 1 }),
  ...overrides,
});

const record = (
  storage: Storage,
  overrides: Partial<GameProgressEntry> = {},
  index = 0,
): GameProgressEntry[] =>
  recordGameProgress(
    entry(overrides),
    storage,
    new Date(BASE + index * 1000),
  );

const played = (
  variant: GameVariant,
  result: GameResult,
  at: number,
): GameProgressEntry => ({
  date: new Date(BASE + at * 1000).toISOString(),
  variant,
  result,
  grades: grades({ best: 1 }),
});

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

describe("gameProgress storage", () => {
  it("round-trips an appended record", () => {
    const storage = memoryStorage();
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);

    record(storage, {
      variant: GameVariants.SLIDE,
      result: "loss",
      grades: grades({ good: 3, blunder: 2, unknown: 1 }),
    });

    expect(readGameProgress(storage)).toEqual([
      {
        date: new Date(BASE).toISOString(),
        variant: GameVariants.SLIDE,
        result: "loss",
        grades: grades({ good: 3, blunder: 2, unknown: 1 }),
      },
    ]);
  });

  it(`keeps only the most recent ${MAX_PROGRESS_GAMES} games`, () => {
    const storage = memoryStorage();
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
    for (let index = 0; index < MAX_PROGRESS_GAMES + 5; index += 1) {
      record(storage, {}, index);
    }

    const history = readGameProgress(storage);
    expect(history).toHaveLength(MAX_PROGRESS_GAMES);
    expect(history[0].date).toBe(new Date(BASE + 5 * 1000).toISOString());
    expect(history.at(-1)?.date).toBe(
      new Date(BASE + (MAX_PROGRESS_GAMES + 4) * 1000).toISOString(),
    );
  });

  it("reads corrupt payloads as empty", () => {
    const storage = memoryStorage();
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);

    storage.setItem(KEY, "not json");
    expect(readGameProgress(storage)).toEqual([]);

    storage.setItem(KEY, JSON.stringify({ entries: [entry()] }));
    expect(readGameProgress(storage)).toEqual([]);

    storage.setItem(KEY, JSON.stringify([42, null, "nope", entry()]));
    expect(readGameProgress(storage)).toHaveLength(1);
  });

  it("drops legacy entries without grade counts", () => {
    const storage = memoryStorage();
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
    const legacy = { date: new Date(BASE).toISOString(), variant: GameVariants.VANISH, result: "win" };
    storage.setItem(KEY, JSON.stringify([legacy, { ...legacy, grades: { best: 1 } }]));
    expect(readGameProgress(storage)).toEqual([]);
  });

  it("scopes history per guest", () => {
    const storage = memoryStorage();
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:one");
    record(storage);
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:two");
    expect(readGameProgress(storage)).toEqual([]);
  });

  it("does not throw when storage rejects reads or writes", () => {
    const storage = throwingStorage();
    expect(readGameProgress(storage)).toEqual([]);
    expect(() => record(storage)).not.toThrow();
    expect(record(storage)).toEqual([]);
  });

  it("works without storage", () => {
    expect(readGameProgress(null)).toEqual([]);
    expect(() => recordGameProgress(entry(), null)).not.toThrow();
    expect(recordGameProgress(entry(), null)).toEqual([]);
  });
});

describe("summarizeGameProgress", () => {
  it("reports nothing for an empty history", () => {
    expect(summarizeGameProgress([])).toEqual({
      gamesPlayed: 0,
      gradedGames: 0,
      mistakeRate: null,
      bestVariant: null,
      currentStreak: 0,
    });
  });

  it("computes the mistake rate over the last 10 graded games only", () => {
    const early = Array.from({ length: 2 }, (_, index) =>
      entry({
        date: new Date(BASE + index * 1000).toISOString(),
        grades: grades({ mistake: 5 }),
      }),
    );
    const recent = Array.from({ length: 10 }, (_, index) =>
      entry({
        date: new Date(BASE + (index + 2) * 1000).toISOString(),
        grades: grades({ best: 1, mistake: 1 }),
      }),
    );

    const summary = summarizeGameProgress([...early, ...recent]);
    expect(summary.gradedGames).toBe(12);
    expect(summary.mistakeRate).toBe(0.5);
  });

  it("ignores games with no graded plies", () => {
    const summary = summarizeGameProgress([
      entry({ grades: emptyGradeCounts() }),
      entry({ grades: grades({ unknown: 4 }) }),
      entry({ grades: grades({ good: 1, blunder: 1 }) }),
    ]);
    expect(summary.gradedGames).toBe(1);
    expect(summary.mistakeRate).toBe(0.5);
  });

  it("picks the variant with the best win rate, breaking ties by games", () => {
    const summary = summarizeGameProgress([
      played(GameVariants.VANISH, "win", 0),
      played(GameVariants.VANISH, "loss", 1),
      played(GameVariants.MOVE, "win", 2),
      played(GameVariants.MOVE, "loss", 3),
      played(GameVariants.SLIDE, "win", 4),
      played(GameVariants.SLIDE, "win", 5),
    ]);
    expect(summary.bestVariant).toEqual({
      variant: GameVariants.SLIDE,
      games: 2,
      wins: 2,
      winRate: 1,
    });

    const tied = summarizeGameProgress([
      played(GameVariants.VANISH, "win", 0),
      played(GameVariants.VANISH, "loss", 1),
      played(GameVariants.MOVE, "win", 2),
      played(GameVariants.MOVE, "loss", 3),
      played(GameVariants.MOVE, "win", 4),
      played(GameVariants.MOVE, "loss", 5),
    ]);
    expect(tied.bestVariant?.variant).toBe(GameVariants.MOVE);
    expect(tied.bestVariant?.winRate).toBe(0.5);
    expect(tied.bestVariant?.games).toBe(4);
  });

  it("counts the current win streak from the newest game", () => {
    const summary = summarizeGameProgress([
      played(GameVariants.VANISH, "win", 0),
      played(GameVariants.VANISH, "loss", 1),
      played(GameVariants.VANISH, "win", 2),
      played(GameVariants.VANISH, "win", 3),
    ]);
    expect(summary.currentStreak).toBe(2);

    const broken = summarizeGameProgress([
      played(GameVariants.VANISH, "win", 0),
      played(GameVariants.VANISH, "draw", 1),
    ]);
    expect(broken.currentStreak).toBe(0);
  });

  it("reads out-of-order history in date order", () => {
    const summary = summarizeGameProgress([
      played(GameVariants.VANISH, "win", 3),
      played(GameVariants.VANISH, "loss", 1),
      played(GameVariants.VANISH, "win", 2),
    ]);
    expect(summary.currentStreak).toBe(2);
    expect(summary.gamesPlayed).toBe(3);
  });
});
