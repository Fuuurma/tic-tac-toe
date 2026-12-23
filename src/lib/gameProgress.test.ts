import { describe, expect, it } from "vitest";
import { GameVariants, type GameVariant } from "@/game/constants";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import {
  GAME_PROGRESS_STORAGE_PREFIX,
  MAX_PROGRESS_GAMES,
  RECENT_GRADED_GAMES,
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

const guestStorage = (guest = "guest:progress-test"): Storage => {
  const storage = memoryStorage();
  storage.setItem(IDENTITY_STORAGE_KEYS.guestId, guest);
  return storage;
};

const GUEST = "guest:progress-test";
const KEY = `${GAME_PROGRESS_STORAGE_PREFIX}${GUEST}`;
const BASE = Date.UTC(2026, 11, 1, 12);

const grades = (partial: Partial<GradeCounts> = {}): GradeCounts => ({
  ...emptyGradeCounts(),
  ...partial,
});

const entry = (
  overrides: Partial<GameProgressEntry> = {},
): GameProgressEntry => ({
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

describe("gameProgress storage", () => {
  it("round-trips an appended record under the guest namespace", () => {
    const storage = guestStorage();

    record(storage, {
      variant: GameVariants.SLIDE,
      result: "loss",
      grades: grades({ good: 3, blunder: 2, unknown: 1 }),
    });

    expect(storage.getItem(KEY)).not.toBeNull();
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
    const storage = guestStorage();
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

  it(`reads an oversized stored payload down to the most recent ${MAX_PROGRESS_GAMES}`, () => {
    const storage = guestStorage();
    const oversized = Array.from({ length: MAX_PROGRESS_GAMES + 12 }, (_, index) =>
      entry({ date: new Date(BASE + index * 1000).toISOString() }),
    );
    storage.setItem(KEY, JSON.stringify(oversized));

    const history = readGameProgress(storage);
    expect(history).toHaveLength(MAX_PROGRESS_GAMES);
    expect(history[0].date).toBe(new Date(BASE + 12 * 1000).toISOString());
  });

  it("reads wholly corrupt payloads as empty", () => {
    const storage = guestStorage();

    storage.setItem(KEY, "not json");
    expect(readGameProgress(storage)).toEqual([]);

    storage.setItem(KEY, JSON.stringify({ entries: [entry()] }));
    expect(readGameProgress(storage)).toEqual([]);

    storage.setItem(KEY, JSON.stringify([42, null, "nope"]));
    expect(readGameProgress(storage)).toEqual([]);
  });

  it("skips corrupt entries beside valid ones", () => {
    const storage = guestStorage();
    storage.setItem(KEY, JSON.stringify([42, null, "nope", entry()]));
    expect(readGameProgress(storage)).toEqual([entry()]);
  });

  it("drops legacy entries without complete grade counts", () => {
    const storage = guestStorage();
    const legacy = {
      date: new Date(BASE).toISOString(),
      variant: GameVariants.VANISH,
      result: "win",
    };
    storage.setItem(
      KEY,
      JSON.stringify([legacy, { ...legacy, grades: { best: 1 } }]),
    );
    expect(readGameProgress(storage)).toEqual([]);
  });

  it("ignores invalid grade values and extra grade keys", () => {
    const storage = guestStorage();
    const withExtra = { ...grades({ best: 1 }), extra: 4 };
    storage.setItem(
      KEY,
      JSON.stringify([
        { ...entry(), grades: withExtra },
        { ...entry(), grades: { ...emptyGradeCounts(), best: -1 } },
        { ...entry(), grades: { ...emptyGradeCounts(), good: 1.5 } },
      ]),
    );
    expect(readGameProgress(storage)).toEqual([
      entry({ grades: grades({ best: 1 }) }),
    ]);
  });

  it("scopes history per guest", () => {
    const storage = guestStorage("guest:one");
    record(storage);

    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:two");
    expect(readGameProgress(storage)).toEqual([]);

    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:one");
    expect(readGameProgress(storage)).toHaveLength(1);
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

  it("falls back to now for an invalid date and ignores invalid entries", () => {
    const storage = guestStorage();
    const invalid = new Date(Number.NaN);
    const written = recordGameProgress(entry(), storage, invalid);
    expect(written).toHaveLength(1);
    expect(Number.isNaN(Date.parse(written[0].date))).toBe(false);

    const before = readGameProgress(storage);
    const rejected = recordGameProgress(
      { variant: "NOPE" as GameVariant, result: "win", grades: emptyGradeCounts() },
      storage,
      new Date(BASE + 5000),
    );
    expect(rejected).toEqual(before);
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

  it(`computes the mistake rate over the last ${RECENT_GRADED_GAMES} graded games only`, () => {
    const early = Array.from({ length: 2 }, (_, index) =>
      entry({
        date: new Date(BASE + index * 1000).toISOString(),
        grades: grades({ mistake: 5 }),
      }),
    );
    const recent = Array.from({ length: RECENT_GRADED_GAMES }, (_, index) =>
      entry({
        date: new Date(BASE + (index + 2) * 1000).toISOString(),
        grades: grades({ best: 1, mistake: 1 }),
      }),
    );

    const summary = summarizeGameProgress([...early, ...recent]);
    expect(summary.gradedGames).toBe(12);
    expect(summary.mistakeRate).toBe(0.5);
  });

  it("counts mistakes and blunders over graded plies, ignoring unknown plies", () => {
    const summary = summarizeGameProgress([
      entry({ grades: grades({ good: 1, mistake: 1, blunder: 2, unknown: 6 }) }),
      entry({ grades: grades({ best: 4, unknown: 3 }) }),
    ]);
    expect(summary.gradedGames).toBe(2);
    expect(summary.mistakeRate).toBe(3 / 8);
  });

  it("ignores games with no graded plies when picking recent games", () => {
    const summary = summarizeGameProgress([
      entry({ grades: emptyGradeCounts() }),
      entry({ grades: grades({ unknown: 4 }) }),
      entry({ grades: grades({ good: 1, blunder: 1 }) }),
    ]);
    expect(summary.gamesPlayed).toBe(3);
    expect(summary.gradedGames).toBe(1);
    expect(summary.mistakeRate).toBe(0.5);
  });

  it("skips ungraded games when taking the last ten graded games", () => {
    const early = entry({
      date: new Date(BASE - 1000).toISOString(),
      grades: grades({ mistake: 10 }),
    });
    const graded = Array.from({ length: RECENT_GRADED_GAMES }, (_, index) =>
      entry({
        date: new Date(BASE + index * 1000).toISOString(),
        grades: grades({ best: 1, mistake: 1 }),
      }),
    );
    const ungraded = Array.from({ length: 3 }, (_, index) =>
      entry({
        date: new Date(BASE + (RECENT_GRADED_GAMES + index) * 1000).toISOString(),
        grades: emptyGradeCounts(),
      }),
    );

    const summary = summarizeGameProgress([early, ...graded, ...ungraded]);
    expect(summary.gamesPlayed).toBe(14);
    expect(summary.gradedGames).toBe(11);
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
  });

  it("counts the current win streak back from the latest game", () => {
    const summary = summarizeGameProgress([
      played(GameVariants.VANISH, "loss", 0),
      played(GameVariants.VANISH, "win", 1),
      played(GameVariants.VANISH, "win", 2),
      played(GameVariants.VANISH, "win", 3),
    ]);
    expect(summary.currentStreak).toBe(3);

    const broken = summarizeGameProgress([
      played(GameVariants.VANISH, "win", 0),
      played(GameVariants.VANISH, "win", 1),
      played(GameVariants.VANISH, "draw", 2),
      played(GameVariants.VANISH, "win", 3),
    ]);
    expect(broken.currentStreak).toBe(1);
  });

  it("orders input by date before computing the streak", () => {
    const summary = summarizeGameProgress([
      played(GameVariants.VANISH, "win", 3),
      played(GameVariants.VANISH, "loss", 1),
      played(GameVariants.VANISH, "win", 2),
    ]);
    expect(summary.currentStreak).toBe(2);
    expect(summary.gamesPlayed).toBe(3);
  });
});
