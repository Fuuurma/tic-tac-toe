"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { GameModes, GameVariants } from "@/game/constants";
import {
  applyGame,
  readStats,
  resetStats,
  useGameStats,
  type GameStats,
} from "./useGameStats";

const GUEST_ID = "guest:variants-id";
const STORAGE_KEY = `tic-tac-toe:stats:${GUEST_ID}`;

const DEFAULT_STATS: GameStats = {
  totalGames: 0,
  wins: 0,
  losses: 0,
  currentWinStreak: 0,
  bestWinStreak: 0,
  breakdown: {},
};

const GUEST_STORAGE_KEY = () =>
  `tic-tac-toe:stats:${window.localStorage.getItem("tic-tac-toe:guestId") ?? ""}`;

const stored = (): GameStats | null => {
  const raw = window.localStorage.getItem(GUEST_STORAGE_KEY());
  return raw ? (JSON.parse(raw) as GameStats) : null;
};

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("applyGame rule tallies", () => {
  it("files one game into both the mode bucket and its rule bucket without double-counting the total", () => {
    const next = applyGame(
      DEFAULT_STATS,
      GameModes.VS_FRIEND,
      true,
      GameVariants.MOVE,
    );

    expect(next.totalGames).toBe(1);
    expect(next.wins).toBe(1);
    expect(next.breakdown[GameModes.VS_FRIEND]).toEqual({ wins: 1, losses: 0 });
    expect(next.variantBreakdown).toEqual({
      [GameVariants.MOVE]: { wins: 1, losses: 0 },
    });
  });

  it("keeps a loss in the rule bucket without touching the win streak", () => {
    const next = applyGame(
      { ...DEFAULT_STATS, currentWinStreak: 2, bestWinStreak: 2 },
      GameModes.ONLINE,
      false,
      GameVariants.SLIDE,
    );

    expect(next.totalGames).toBe(1);
    expect(next.losses).toBe(1);
    expect(next.currentWinStreak).toBe(0);
    expect(next.bestWinStreak).toBe(2);
    expect(next.variantBreakdown).toEqual({
      [GameVariants.SLIDE]: { wins: 0, losses: 1 },
    });
  });

  it("leaves the rule breakdown absent when no rule is supplied", () => {
    const next = applyGame(DEFAULT_STATS, GameModes.VS_FRIEND, true);
    expect("variantBreakdown" in next).toBe(false);
  });

  it("accumulates each rule independently", () => {
    let next = applyGame(DEFAULT_STATS, GameModes.VS_FRIEND, true, GameVariants.VANISH);
    next = applyGame(next, GameModes.VS_FRIEND, false, GameVariants.MOVE);
    next = applyGame(next, GameModes.VS_FRIEND, false, GameVariants.VANISH);

    expect(next.totalGames).toBe(3);
    expect(next.variantBreakdown).toEqual({
      [GameVariants.VANISH]: { wins: 1, losses: 1 },
      [GameVariants.MOVE]: { wins: 0, losses: 1 },
    });
    expect(next.breakdown[GameModes.VS_FRIEND]).toEqual({ wins: 1, losses: 2 });
  });
});

describe("readStats rule tallies", () => {
  it("loads valid rule buckets from storage", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        totalGames: 4,
        wins: 2,
        losses: 2,
        variantBreakdown: {
          [GameVariants.VANISH]: { wins: 2, losses: 1 },
          [GameVariants.SLIDE]: { wins: 0, losses: 1 },
        },
      }),
    );

    expect(readStats(GUEST_ID).variantBreakdown).toEqual({
      [GameVariants.VANISH]: { wins: 2, losses: 1 },
      [GameVariants.SLIDE]: { wins: 0, losses: 1 },
    });
  });

  it("drops malformed and unknown rule buckets, keeping well-formed siblings", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        variantBreakdown: {
          [GameVariants.VANISH]: { wins: 2, losses: 0 },
          [GameVariants.MOVE]: { wins: "two", losses: 1 },
          [GameVariants.SLIDE]: { wins: 1, losses: -1 },
          CLASSIC: { wins: 1, losses: 0 },
          junk: "not an object",
        },
      }),
    );

    expect(readStats(GUEST_ID).variantBreakdown).toEqual({
      [GameVariants.VANISH]: { wins: 2, losses: 0 },
    });
  });

  it("leaves a legacy record without the field untouched", () => {
    const legacy = {
      totalGames: 3,
      wins: 2,
      losses: 1,
      currentWinStreak: 0,
      bestWinStreak: 2,
      breakdown: { [GameModes.ONLINE]: { wins: 2, losses: 1 } },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(legacy));

    const loaded = readStats(GUEST_ID);
    expect(loaded).toEqual(legacy);
    expect("variantBreakdown" in loaded).toBe(false);
  });

  it("ignores a non-object rule field", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ variantBreakdown: ["nope"] }),
    );
    expect(readStats(GUEST_ID).variantBreakdown).toBeUndefined();
  });
});

describe("resetStats rule tallies", () => {
  it("clears rule tallies along with the rest of the record", () => {
    const { result } = renderHook(() => useGameStats());

    act(() => {
      result.current.recordWin({
        gameMode: GameModes.VS_FRIEND,
        variant: GameVariants.SLIDE,
      });
    });
    expect(result.current.stats.variantBreakdown).toEqual({
      [GameVariants.SLIDE]: { wins: 1, losses: 0 },
    });

    act(() => {
      resetStats();
    });

    expect(result.current.stats.variantBreakdown).toBeUndefined();
    expect(stored()?.variantBreakdown).toBeUndefined();
  });
});

describe("useGameStats rule tally replay", () => {
  it("replays a pending rule result onto a newer snapshot from another tab", () => {
    const { result } = renderHook(() => useGameStats());
    const key = GUEST_STORAGE_KEY();

    act(() => {
      result.current.recordWin({
        gameMode: GameModes.VS_FRIEND,
        variant: GameVariants.VANISH,
      });
    });

    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("denied", "QuotaExceededError");
      });
    act(() => {
      result.current.recordLoss({
        gameMode: GameModes.ONLINE,
        variant: GameVariants.MOVE,
      });
    });
    setItemSpy.mockRestore();

    const rival = {
      totalGames: 2,
      wins: 1,
      losses: 1,
      currentWinStreak: 0,
      bestWinStreak: 1,
      breakdown: { [GameModes.ONLINE]: { wins: 1, losses: 1 } },
      variantBreakdown: { [GameVariants.SLIDE]: { wins: 1, losses: 1 } },
    };

    act(() => {
      window.localStorage.setItem(key, JSON.stringify(rival));
      window.dispatchEvent(
        new StorageEvent("storage", {
          key,
          newValue: JSON.stringify(rival),
        }),
      );
    });

    expect(result.current.stats.variantBreakdown).toEqual({
      [GameVariants.SLIDE]: { wins: 1, losses: 1 },
      [GameVariants.MOVE]: { wins: 0, losses: 1 },
    });
    expect(result.current.stats.totalGames).toBe(3);
  });
});
