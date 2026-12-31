"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MATCH_HISTORY_LIMIT,
  MATCH_HISTORY_STORAGE_KEY,
  archiveEntryForFinishedRound,
  clearMatchHistory,
  deleteMatch,
  filterMatches,
  loadMatchHistory,
  onlineArchiveEntryId,
  replayForArchivedMatch,
  saveMatch,
  type ArchivedMatch,
} from "./matchHistory";
import {
  isBoundedIdentifier,
  PEER_MAX_ID_LENGTH,
  PEER_MAX_NAME_LENGTH,
} from "./peer.wire";
import { decodeReplayCode, encodeReplayCode } from "./replayCode";
import { projectReplayStates } from "./replayLink";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  SymbolShape,
  localIsoDate,
  type GameVariant,
} from "@/game/constants";
import type { GameState, Move } from "@/game/logic";

function fakeStorage() {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
  return { storage, data };
}

function throwingStorage(): Storage {
  return {
    get length() {
      return 0;
    },
    clear: () => {},
    getItem: () => {
      throw new Error("denied");
    },
    key: () => null,
    removeItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota exceeded");
    },
  };
}

function quotaStorage(byteBudget: number, seed: readonly ArchivedMatch[] = []) {
  const data = new Map<string, string>();
  if (seed.length > 0) {
    data.set(MATCH_HISTORY_STORAGE_KEY, JSON.stringify(seed));
  }
  let budget = byteBudget;
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      if (value.length > budget) {
        throw new Error("quota exceeded");
      }
      data.set(key, value);
    },
  };
  return {
    storage,
    data,
    setBudget(next: number) {
      budget = next;
    },
  };
}

const sampleMoves: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 4 },
  { from: 0, to: 1 },
  { from: null, to: 2 },
];

const sampleMatch = (
  overrides: Partial<Omit<ArchivedMatch, "id" | "playedAt">> &
    Partial<Pick<ArchivedMatch, "id" | "playedAt">> = {},
): Omit<ArchivedMatch, "id" | "playedAt"> &
  Partial<Pick<ArchivedMatch, "id" | "playedAt">> => ({
  variant: GameVariants.VANISH,
  mode: GameModes.VS_COMPUTER,
  aiDifficulty: AI_Difficulty.HARD,
  players: { X: "Ada", O: "Computer" },
  winner: PlayerSymbol.X,
  moves: sampleMoves,
  ...overrides,
});

describe("match history archive", () => {
  beforeEach(() => {
    clearMatchHistory();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("exposes the bounded limit and storage key", () => {
    expect(MATCH_HISTORY_LIMIT).toBe(40);
    expect(MATCH_HISTORY_STORAGE_KEY).toBe("tic-tac-toe:match-history:v1");
  });

  it("saves with generated id and playedAt, newest first, and persists", () => {
    const { storage, data } = fakeStorage();
    const first = saveMatch(sampleMatch(), storage);
    expect(first).toHaveLength(1);
    expect(first[0].id.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(first[0].playedAt))).toBe(false);
    const second = saveMatch(sampleMatch({ variant: GameVariants.MOVE }), storage);
    expect(second).toHaveLength(2);
    expect(second[0].variant).toBe(GameVariants.MOVE);
    expect(second[1].id).toBe(first[0].id);
    expect(second[0].id).not.toBe(first[0].id);
    expect(loadMatchHistory(storage)).toEqual(second);
    expect(data.get(MATCH_HISTORY_STORAGE_KEY)).toBe(JSON.stringify(second));
  });

  it("preserves caller-supplied id and playedAt", () => {
    const { storage } = fakeStorage();
    const saved = saveMatch(
      sampleMatch({ id: "fixed-id", playedAt: "2026-01-02T03:04:05.000Z" }),
      storage,
    );
    expect(saved[0].id).toBe("fixed-id");
    expect(saved[0].playedAt).toBe("2026-01-02T03:04:05.000Z");
  });

  it("uses the browser storage by default so a guest round-trip survives reload", () => {
    const saved = saveMatch(sampleMatch({ id: "browser-id" }));
    expect(loadMatchHistory()).toEqual(saved);
    clearMatchHistory();
    expect(loadMatchHistory()).toEqual([]);
  });

  it("deduplicates by id and moves the replacement to the front", () => {
    const { storage } = fakeStorage();
    saveMatch(sampleMatch({ id: "a" }), storage);
    saveMatch(sampleMatch({ id: "b" }), storage);
    const replaced = saveMatch(
      sampleMatch({ id: "a", winner: PlayerSymbol.O }),
      storage,
    );
    expect(replaced).toHaveLength(2);
    expect(replaced.map((match) => match.id)).toEqual(["a", "b"]);
    expect(replaced[0].winner).toBe(PlayerSymbol.O);
    expect(loadMatchHistory(storage)).toEqual(replaced);
  });

  it("keeps the first playedAt when an id is saved again without one", () => {
    const { storage } = fakeStorage();
    const first = saveMatch(
      sampleMatch({
        id: "dup",
        playedAt: "2026-01-01T00:00:00.000Z",
      }),
      storage,
    );
    const second = saveMatch(
      sampleMatch({ id: "dup", winner: PlayerSymbol.O }),
      storage,
    );
    expect(second).toHaveLength(1);
    expect(second[0]!.id).toBe("dup");
    expect(second[0]!.playedAt).toBe(first[0]!.playedAt);
    expect(second[0]!.winner).toBe(PlayerSymbol.O);
    const third = saveMatch(
      sampleMatch({ id: "dup", playedAt: "2026-03-03T03:03:03.000Z" }),
      storage,
    );
    expect(third[0]!.playedAt).toBe("2026-03-03T03:03:03.000Z");
  });

  it("caps the archive at the limit, dropping the oldest", () => {
    const { storage } = fakeStorage();
    let saved: ArchivedMatch[] = [];
    for (let i = 0; i < MATCH_HISTORY_LIMIT + 5; i += 1) {
      saved = saveMatch(sampleMatch({ id: `m-${i}` }), storage);
    }
    expect(saved).toHaveLength(MATCH_HISTORY_LIMIT);
    expect(saved[0].id).toBe(`m-${MATCH_HISTORY_LIMIT + 4}`);
    expect(saved[saved.length - 1].id).toBe("m-5");
    expect(loadMatchHistory(storage)).toHaveLength(MATCH_HISTORY_LIMIT);
  });

  it("deletes only the matching entry and persists the result", () => {
    const { storage } = fakeStorage();
    saveMatch(sampleMatch({ id: "keep" }), storage);
    saveMatch(sampleMatch({ id: "drop" }), storage);
    const remaining = deleteMatch("drop", storage);
    expect(remaining.map((match) => match.id)).toEqual(["keep"]);
    expect(loadMatchHistory(storage).map((match) => match.id)).toEqual(["keep"]);
    expect(deleteMatch("missing", storage)).toEqual(remaining);
  });

  it("clears the stored archive", () => {
    const { storage, data } = fakeStorage();
    saveMatch(sampleMatch({ id: "x" }), storage);
    expect(data.has(MATCH_HISTORY_STORAGE_KEY)).toBe(true);
    clearMatchHistory(storage);
    expect(data.has(MATCH_HISTORY_STORAGE_KEY)).toBe(false);
    expect(loadMatchHistory(storage)).toEqual([]);
  });

  it("returns an empty history when storage is missing or unreadable", () => {
    expect(loadMatchHistory(null)).toEqual([]);
    expect(loadMatchHistory(throwingStorage())).toEqual([]);
    expect(() => clearMatchHistory(throwingStorage())).not.toThrow();
  });

  it("never throws when persistence fails on quota or private mode", () => {
    const storage = throwingStorage();
    let saved: ArchivedMatch[] = [];
    expect(() => {
      saved = saveMatch(sampleMatch({ id: "quota" }), storage);
    }).not.toThrow();
    expect(saved.map((match) => match.id)).toEqual(["quota"]);
    expect(() => deleteMatch("quota", storage)).not.toThrow();
  });

  it("keeps the newest entry readable when quota allows only a trimmed archive", () => {
    const seedStorage = fakeStorage();
    for (let i = 0; i < 6; i += 1) {
      saveMatch(
        sampleMatch({
          id: `old-${i}`,
          playedAt: "2026-01-02T03:04:05.000Z",
          variant: GameVariants.VANISH,
          mode: GameModes.VS_FRIEND,
          aiDifficulty: undefined,
        }),
        seedStorage.storage,
      );
    }
    const seed = loadMatchHistory(seedStorage.storage);
    const newestStorage = fakeStorage();
    const newest = saveMatch(
      sampleMatch({
        id: "newest",
        playedAt: "2026-01-02T03:04:05.000Z",
        variant: GameVariants.VANISH,
        mode: GameModes.VS_FRIEND,
        aiDifficulty: undefined,
      }),
      newestStorage.storage,
    )[0];
    const full = [newest, ...seed];
    const fullSize = JSON.stringify(full).length;
    const newestOnlySize = JSON.stringify([newest]).length;
    const { storage } = quotaStorage(newestOnlySize, seed);

    const saved = saveMatch(
      sampleMatch({
        id: "newest",
        playedAt: "2026-01-02T03:04:05.000Z",
        variant: GameVariants.VANISH,
        mode: GameModes.VS_FRIEND,
        aiDifficulty: undefined,
      }),
      storage,
    );

    expect(saved[0]?.id).toBe("newest");
    const loaded = loadMatchHistory(storage);
    expect(loaded[0]?.id).toBe("newest");
    expect(loaded.every((match) => match.id !== undefined)).toBe(true);
    expect(JSON.stringify(loaded).length).toBeLessThanOrEqual(newestOnlySize);
    expect(fullSize).toBeGreaterThan(newestOnlySize);
  });

  it("drops oldest entries first and keeps newest when quota fits part of the archive", () => {
    const seedStorage = fakeStorage();
    for (let i = 0; i < 5; i += 1) {
      saveMatch(
        sampleMatch({
          id: `old-${i}`,
          playedAt: "2026-01-02T03:04:05.000Z",
          variant: GameVariants.VANISH,
          mode: GameModes.VS_FRIEND,
          aiDifficulty: undefined,
        }),
        seedStorage.storage,
      );
    }
    const seed = loadMatchHistory(seedStorage.storage);
    const newestStorage = fakeStorage();
    const newest = saveMatch(
      sampleMatch({
        id: "newest",
        playedAt: "2026-01-02T03:04:05.000Z",
        variant: GameVariants.VANISH,
        mode: GameModes.VS_FRIEND,
        aiDifficulty: undefined,
      }),
      newestStorage.storage,
    )[0];
    const full = [newest, ...seed];
    const threeEntriesSize = JSON.stringify(full.slice(0, 3)).length;
    const { storage } = quotaStorage(threeEntriesSize, seed);

    saveMatch(
      sampleMatch({
        id: "newest",
        playedAt: "2026-01-02T03:04:05.000Z",
        variant: GameVariants.VANISH,
        mode: GameModes.VS_FRIEND,
        aiDifficulty: undefined,
      }),
      storage,
    );

    const loaded = loadMatchHistory(storage);
    expect(loaded[0]?.id).toBe("newest");
    expect(loaded.map((match) => match.id)).toEqual(["newest", "old-4", "old-3"]);
  });

  it("fails silently when even the newest entry cannot be written", () => {
    const { storage, data } = fakeStorage();
    saveMatch(sampleMatch({ id: "existing" }), storage);
    const before = data.get(MATCH_HISTORY_STORAGE_KEY);
    const alwaysThrows = throwingStorage();

    expect(() => saveMatch(sampleMatch({ id: "newest" }), alwaysThrows)).not.toThrow();

    const { storage: tiny } = quotaStorage(2);
    expect(() => saveMatch(sampleMatch({ id: "newest" }), tiny)).not.toThrow();
    expect(loadMatchHistory(tiny)).toEqual([]);
    expect(data.get(MATCH_HISTORY_STORAGE_KEY)).toBe(before);
  });

  it("returns an empty history for corrupt or non-array stored payloads", () => {
    const { storage, data } = fakeStorage();
    for (const raw of ["not json", "", "{}", "42", "null", '"text"']) {
      data.set(MATCH_HISTORY_STORAGE_KEY, raw);
      expect(loadMatchHistory(storage), raw).toEqual([]);
    }
  });

  it("drops corrupt entries and keeps the valid ones", () => {
    const { storage, data } = fakeStorage();
    const valid: ArchivedMatch = {
      id: "valid",
      playedAt: "2026-01-02T03:04:05.000Z",
      variant: GameVariants.SLIDE,
      mode: GameModes.VS_FRIEND,
      players: { X: "Ada", O: "Bob" },
      winner: null,
      moves: [{ from: null, to: 8 }],
    };
    const variants: unknown[] = [
      { ...valid, id: "" },
      { ...valid, id: 7 },
      { ...valid, playedAt: "not-a-date" },
      { ...valid, playedAt: 123 },
      { ...valid, variant: "CLASSIC" },
      { ...valid, mode: "SOLO" },
      { ...valid, aiDifficulty: "IMPOSSIBLE" },
      { ...valid, aiDifficulty: null },
      { ...valid, players: { X: "Ada" } },
      { ...valid, players: { X: 1, O: "Bob" } },
      { ...valid, players: null },
      { ...valid, winner: "Z" },
      { ...valid, winner: 0 },
      { ...valid, forfeited: "yes" },
      { ...valid, appearance: "purple" },
      { ...valid, appearance: null },
      { ...valid, appearance: [] },
      { ...valid, appearance: { X: { color: "blue", shape: "X" } } },
      {
        ...valid,
        appearance: {
          X: { color: "blue" },
          O: { color: "red", shape: "O" },
        },
      },
      {
        ...valid,
        appearance: {
          X: { color: "mauve", shape: "X" },
          O: { color: "red", shape: "O" },
        },
      },
      {
        ...valid,
        appearance: {
          X: { color: "blue", shape: "hexagon" },
          O: { color: "red", shape: "O" },
        },
      },
      { ...valid, moves: "0,1" },
      { ...valid, moves: [{ from: null, to: 9 }] },
      { ...valid, moves: [{ from: null, to: -1 }] },
      { ...valid, moves: [{ from: null, to: 1.5 }] },
      { ...valid, moves: [{ from: 9, to: 1 }] },
      { ...valid, moves: [{ from: 2, to: 2 }] },
      { ...valid, moves: [null] },
      { ...valid, moves: [{ from: null, to: "3" }] },
      {
        ...valid,
        moves: Array.from({ length: 201 }, () => ({ from: null, to: 0 })),
      },
      null,
      "entry",
      42,
    ];
    data.set(
      MATCH_HISTORY_STORAGE_KEY,
      JSON.stringify([valid, ...variants]),
    );
    expect(loadMatchHistory(storage)).toEqual([valid]);
  });

  it("keeps valid optional fields and allows the move-count bound", () => {
    const { storage, data } = fakeStorage();
    const entry: ArchivedMatch = {
      id: "full",
      playedAt: "2026-01-02T03:04:05.000Z",
      variant: GameVariants.MOVE,
      mode: GameModes.ONLINE,
      aiDifficulty: AI_Difficulty.MASTER,
      players: { X: "Ada", O: "Bob" },
      winner: PlayerSymbol.O,
      forfeited: true,
      appearance: {
        [PlayerSymbol.X]: { color: Color.PURPLE, shape: SymbolShape.STAR },
        [PlayerSymbol.O]: { color: Color.GRAY, shape: SymbolShape.CRESCENT },
      },
      moves: Array.from({ length: 200 }, (_, i) => ({
        from: null,
        to: i % 9,
      })),
    };
    data.set(MATCH_HISTORY_STORAGE_KEY, JSON.stringify([entry]));
    expect(loadMatchHistory(storage)).toEqual([entry]);
  });

  it("drops entries whose player names are empty, over-length, control-bearing or ill-formed", () => {
    const { storage, data } = fakeStorage();
    const valid: ArchivedMatch = {
      id: "valid",
      playedAt: "2026-01-02T03:04:05.000Z",
      variant: GameVariants.SLIDE,
      mode: GameModes.VS_FRIEND,
      players: { X: "Ada", O: "Bob" },
      winner: null,
      moves: [{ from: null, to: 8 }],
    };
    const atLimit: ArchivedMatch = {
      ...valid,
      id: "at-limit",
      players: { X: "A".repeat(PEER_MAX_NAME_LENGTH), O: "Bob" },
    };
    const rejected: unknown[] = [
      {
        ...valid,
        id: "long-x",
        players: { X: "A".repeat(PEER_MAX_NAME_LENGTH + 1), O: "Bob" },
      },
      {
        ...valid,
        id: "long-o",
        players: { X: "Ada", O: "B".repeat(PEER_MAX_NAME_LENGTH + 1) },
      },
      { ...valid, id: "empty-x", players: { X: "", O: "Bob" } },
      { ...valid, id: "empty-o", players: { X: "Ada", O: "" } },
      { ...valid, id: "c0", players: { X: "Ada\u0000", O: "Bob" } },
      { ...valid, id: "c1", players: { X: "Ada", O: "Bob\u0085" } },
      { ...valid, id: "del", players: { X: "Ada\u007f", O: "Bob" } },
      { ...valid, id: "lone-high", players: { X: "Ada\uD800", O: "Bob" } },
      { ...valid, id: "lone-low", players: { X: "Ada", O: "\uDC00Bob" } },
    ];
    data.set(
      MATCH_HISTORY_STORAGE_KEY,
      JSON.stringify([valid, atLimit, ...rejected]),
    );
    expect(loadMatchHistory(storage)).toEqual([valid, atLimit]);
  });

  it("drops entries with an over-length id or a playedAt outside canonical ISO", () => {
    const { storage, data } = fakeStorage();
    const valid: ArchivedMatch = {
      id: "valid",
      playedAt: "2026-01-02T03:04:05.000Z",
      variant: GameVariants.SLIDE,
      mode: GameModes.VS_FRIEND,
      players: { X: "Ada", O: "Bob" },
      winner: null,
      moves: [{ from: null, to: 8 }],
    };
    const atLimitId: ArchivedMatch = {
      ...valid,
      id: "i".repeat(PEER_MAX_ID_LENGTH),
    };
    const rejected: unknown[] = [
      { ...valid, id: "x".repeat(PEER_MAX_ID_LENGTH + 1) },
      { ...valid, id: "bad\uD800id" },
      { ...valid, playedAt: "garbage" },
      { ...valid, playedAt: "2026-01-02" },
      { ...valid, playedAt: "2026-01-02T03:04:05Z" },
      { ...valid, playedAt: "Tue, 02 Jan 2026 03:04:05 GMT" },
      { ...valid, playedAt: "2026-01-02T03:04:05.000Z ".repeat(3) },
    ];
    data.set(
      MATCH_HISTORY_STORAGE_KEY,
      JSON.stringify([valid, atLimitId, ...rejected]),
    );
    expect(loadMatchHistory(storage)).toEqual([valid, atLimitId]);
  });

  it("refuses to save an invalid entry and returns existing entries unchanged", () => {
    const { storage, data } = fakeStorage();
    const existing = saveMatch(sampleMatch({ id: "keep" }), storage);
    const before = data.get(MATCH_HISTORY_STORAGE_KEY);
    expect(
      saveMatch(
        sampleMatch({ id: "keep", players: { X: "Ada\u0001", O: "Bob" } }),
        storage,
      ),
    ).toEqual(existing);
    expect(
      saveMatch(sampleMatch({ id: "x".repeat(PEER_MAX_ID_LENGTH + 1) }), storage),
    ).toEqual(existing);
    expect(
      saveMatch(sampleMatch({ id: "keep", playedAt: "garbage" }), storage),
    ).toEqual(existing);
    expect(data.get(MATCH_HISTORY_STORAGE_KEY)).toBe(before);

    const { storage: emptyStorage, data: emptyData } = fakeStorage();
    expect(
      saveMatch(sampleMatch({ players: { X: "", O: "Bob" } }), emptyStorage),
    ).toEqual([]);
    expect(emptyData.has(MATCH_HISTORY_STORAGE_KEY)).toBe(false);
  });

  it("fails closed without crypto.randomUUID instead of persisting a weak id", () => {
    const { storage, data } = fakeStorage();
    const existing = saveMatch(sampleMatch({ id: "keep" }), storage);
    const before = data.get(MATCH_HISTORY_STORAGE_KEY);
    const mathRandom = vi.spyOn(Math, "random");
    vi.stubGlobal("crypto", {});
    expect(saveMatch(sampleMatch(), storage)).toEqual(existing);
    expect(data.get(MATCH_HISTORY_STORAGE_KEY)).toBe(before);

    const { storage: emptyStorage, data: emptyData } = fakeStorage();
    vi.stubGlobal("crypto", undefined);
    expect(saveMatch(sampleMatch(), emptyStorage)).toEqual([]);
    expect(emptyData.has(MATCH_HISTORY_STORAGE_KEY)).toBe(false);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it("preserves player appearance through a save and load round-trip", () => {
    const { storage } = fakeStorage();
    const appearance = {
      [PlayerSymbol.X]: { color: Color.PURPLE, shape: SymbolShape.STAR },
      [PlayerSymbol.O]: { color: Color.GRAY, shape: SymbolShape.HEART },
    };
    saveMatch(sampleMatch({ appearance }), storage);
    expect(loadMatchHistory(storage)[0]?.appearance).toEqual(appearance);
  });
});

describe("filterMatches", () => {
  const matches: ArchivedMatch[] = [
    {
      id: "1",
      playedAt: "2026-01-01T00:00:00.000Z",
      variant: GameVariants.VANISH,
      mode: GameModes.VS_COMPUTER,
      players: { X: "A", O: "B" },
      winner: PlayerSymbol.X,
      moves: [],
    },
    {
      id: "2",
      playedAt: "2026-01-02T00:00:00.000Z",
      variant: GameVariants.MOVE,
      mode: GameModes.VS_FRIEND,
      players: { X: "A", O: "B" },
      winner: PlayerSymbol.O,
      moves: [],
    },
    {
      id: "3",
      playedAt: "2026-01-03T00:00:00.000Z",
      variant: GameVariants.VANISH,
      mode: GameModes.VS_FRIEND,
      players: { X: "A", O: "B" },
      winner: null,
      moves: [],
    },
  ];

  it("returns every match for an empty filter", () => {
    expect(filterMatches(matches, {})).toEqual(matches);
  });

  it("filters by variant, mode, and winner independently", () => {
    expect(filterMatches(matches, { variant: GameVariants.VANISH })).toEqual([
      matches[0],
      matches[2],
    ]);
    expect(filterMatches(matches, { mode: GameModes.VS_FRIEND })).toEqual([
      matches[1],
      matches[2],
    ]);
    expect(filterMatches(matches, { winner: PlayerSymbol.O })).toEqual([
      matches[1],
    ]);
  });

  it("treats a null winner filter as draws only", () => {
    expect(filterMatches(matches, { winner: null })).toEqual([matches[2]]);
  });

  it("combines filters and returns empty when nothing matches", () => {
    expect(
      filterMatches(matches, {
        variant: GameVariants.VANISH,
        mode: GameModes.VS_FRIEND,
        winner: null,
      }),
    ).toEqual([matches[2]]);
    expect(filterMatches(matches, { variant: GameVariants.SLIDE })).toEqual(
      [],
    );
    expect(filterMatches([], {})).toEqual([]);
  });
});

describe("replay codes from archived matches", () => {
  it("encodes the variant and moves of a saved match", () => {
    const { storage } = fakeStorage();
    const saved = saveMatch(
      sampleMatch({ id: "shared", variant: GameVariants.MOVE }),
      storage,
    );
    const code = encodeReplayCode(saved[0]);
    const decoded = decodeReplayCode(code);
    expect(decoded).not.toBeNull();
    expect(decoded?.variant).toBe(GameVariants.MOVE);
    expect(decoded?.moves).toEqual(sampleMoves);
  });
});

const VANISH_WIN: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 3 },
  { from: null, to: 1 },
  { from: null, to: 4 },
  { from: null, to: 2 },
];

const finishedRound = (
  moves: readonly Move[] = VANISH_WIN,
  variant: GameVariant = GameVariants.VANISH,
): GameState => {
  const states = projectReplayStates(variant, moves);
  if (states === null) throw new Error("fixture moves must replay cleanly");
  const state = states[states.length - 1]!;
  state.players[PlayerSymbol.X].username = "Ada";
  state.players[PlayerSymbol.O].username = "Bob";
  state.gameMode = GameModes.VS_FRIEND;
  state.gameStatus = GameStatus.COMPLETED;
  state.winner = PlayerSymbol.X;
  return state;
};

describe("archiveEntryForFinishedRound", () => {
  it("maps a finished local round into stored-entry fields with a copied move list", () => {
    const state = finishedRound();
    const entry = archiveEntryForFinishedRound(state, GameModes.VS_FRIEND, VANISH_WIN);
    expect(entry).toEqual({
      variant: GameVariants.VANISH,
      mode: GameModes.VS_FRIEND,
      players: { X: "Ada", O: "Bob" },
      appearance: {
        [PlayerSymbol.X]: { color: Color.BLUE, shape: SymbolShape.X },
        [PlayerSymbol.O]: { color: Color.RED, shape: SymbolShape.O },
      },
      winner: PlayerSymbol.X,
      moves: VANISH_WIN,
    });
    expect(entry?.moves).not.toBe(VANISH_WIN);
    expect(entry !== null && "aiDifficulty" in entry).toBe(false);
  });

  it("records the color and shape each player was using", () => {
    const state = finishedRound();
    state.players[PlayerSymbol.X].color = Color.PURPLE;
    state.players[PlayerSymbol.X].shape = SymbolShape.STAR;
    state.players[PlayerSymbol.O].color = Color.GRAY;
    state.players[PlayerSymbol.O].shape = SymbolShape.HEART;
    const entry = archiveEntryForFinishedRound(state, GameModes.VS_FRIEND, VANISH_WIN);
    expect(entry?.appearance).toEqual({
      [PlayerSymbol.X]: { color: Color.PURPLE, shape: SymbolShape.STAR },
      [PlayerSymbol.O]: { color: Color.GRAY, shape: SymbolShape.HEART },
    });
  });

  it("carries the difficulty the computer round was created at", () => {
    const state = finishedRound();
    state.gameMode = GameModes.VS_COMPUTER;
    state.aiDifficulty = AI_Difficulty.HARD;
    const entry = archiveEntryForFinishedRound(state, GameModes.VS_COMPUTER, VANISH_WIN);
    expect(entry).toMatchObject({
      mode: GameModes.VS_COMPUTER,
      aiDifficulty: AI_Difficulty.HARD,
    });
  });

  it("keeps a draw and a forfeit result on the entry", () => {
    const draw = finishedRound();
    draw.winner = null;
    expect(
      archiveEntryForFinishedRound(draw, GameModes.VS_FRIEND, VANISH_WIN),
    ).toMatchObject({ winner: null });

    const forfeitMoves = VANISH_WIN.slice(0, 4);
    const forfeit = finishedRound(forfeitMoves);
    forfeit.gameStatus = GameStatus.COMPLETED;
    forfeit.winner = PlayerSymbol.X;
    forfeit.forfeited = true;
    expect(
      archiveEntryForFinishedRound(forfeit, GameModes.VS_FRIEND, forfeitMoves),
    ).toMatchObject({ winner: PlayerSymbol.X, forfeited: true });
  });

  it("requires a finished round with matching moves in every mode", () => {
    const done = finishedRound();
    const active = { ...done, gameStatus: GameStatus.ACTIVE, winner: null };
    expect(
      archiveEntryForFinishedRound(active, GameModes.VS_FRIEND, VANISH_WIN),
    ).toBeNull();
    const waiting = { ...done, gameStatus: GameStatus.WAITING, winner: null };
    expect(
      archiveEntryForFinishedRound(waiting, GameModes.VS_FRIEND, VANISH_WIN),
    ).toBeNull();
    expect(
      archiveEntryForFinishedRound(done, GameModes.ONLINE, VANISH_WIN),
    ).toMatchObject({ mode: GameModes.ONLINE, moves: VANISH_WIN });
    expect(
      archiveEntryForFinishedRound(done, GameModes.VS_FRIEND, VANISH_WIN.slice(0, 3)),
    ).toBeNull();
    const tampered = { ...done, board: [...done.board] };
    tampered.board[8] = PlayerSymbol.O;
    expect(
      archiveEntryForFinishedRound(tampered, GameModes.VS_FRIEND, VANISH_WIN),
    ).toBeNull();
  });
});

describe("onlineArchiveEntryId", () => {
  const onlineEntry = (
    overrides: Partial<Omit<ArchivedMatch, "id" | "playedAt">> = {},
  ): Omit<ArchivedMatch, "id" | "playedAt"> => ({
    variant: GameVariants.VANISH,
    mode: GameModes.ONLINE,
    players: { X: "Ada", O: "Bob" },
    winner: PlayerSymbol.X,
    moves: VANISH_WIN,
    ...overrides,
  });

  it("is deterministic and stays a bounded identifier for a max-length room id", () => {
    const roomId = "r".repeat(PEER_MAX_ID_LENGTH);
    const entry = onlineEntry();
    const id = onlineArchiveEntryId(roomId, entry);
    expect(id).toBe(onlineArchiveEntryId(roomId, onlineEntry()));
    expect(id.length).toBeLessThanOrEqual(PEER_MAX_ID_LENGTH);
    expect(isBoundedIdentifier(id)).toBe(true);
  });

  it("changes when the room or any canonical round field changes", () => {
    const entry = onlineEntry();
    const base = onlineArchiveEntryId("room-1", entry);
    const variants: Array<Omit<ArchivedMatch, "id" | "playedAt">> = [
      onlineEntry({ variant: GameVariants.MOVE }),
      onlineEntry({ mode: GameModes.VS_FRIEND }),
      onlineEntry({ winner: PlayerSymbol.O }),
      onlineEntry({ winner: null }),
      onlineEntry({ forfeited: true }),
      onlineEntry({ players: { X: "Ada", O: "Cy" } }),
      onlineEntry({ moves: VANISH_WIN.slice(0, 4) }),
      onlineEntry({ moves: [...VANISH_WIN].reverse() }),
    ];
    for (const candidate of variants) {
      expect(onlineArchiveEntryId("room-1", candidate)).not.toBe(base);
    }
    expect(onlineArchiveEntryId("room-2", entry)).not.toBe(base);
  });
});

describe("replayForArchivedMatch", () => {
  const archived = (
    overrides: Partial<ArchivedMatch> = {},
  ): ArchivedMatch => ({
    id: "arc-1",
    playedAt: "2026-12-20T10:00:00.000Z",
    variant: GameVariants.VANISH,
    mode: GameModes.VS_FRIEND,
    players: { X: "Ada", O: "Bob" },
    winner: PlayerSymbol.X,
    moves: VANISH_WIN,
    ...overrides,
  });

  it("returns null when the stored moves cannot be projected through the rules", () => {
    expect(
      replayForArchivedMatch(
        archived({
          moves: [
            { from: null, to: 0 },
            { from: null, to: 0 },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      replayForArchivedMatch(archived({ moves: [{ from: 0, to: 1 }] })),
    ).toBeNull();
    expect(replayForArchivedMatch(archived({ variant: GameVariants.MOVE }))).not.toBeNull();
  });

  it("returns the variant, a copied move list, states and a share-ready final state", () => {
    const match = archived();
    const replay = replayForArchivedMatch(match);
    expect(replay).not.toBeNull();
    expect(replay?.variant).toBe(GameVariants.VANISH);
    expect(replay?.moves).toEqual(VANISH_WIN);
    expect(replay?.moves).not.toBe(match.moves);
    expect(replay?.states).toHaveLength(VANISH_WIN.length + 1);
    expect(replay?.gameState).toBe(replay?.states[VANISH_WIN.length]);
    expect(replay?.gameState.players[PlayerSymbol.X].username).toBe("Ada");
    expect(replay?.gameState.players[PlayerSymbol.O].username).toBe("Bob");
    expect(replay?.gameState.winner).toBe(PlayerSymbol.X);
    expect(replay?.gameState.gameStatus).toBe(GameStatus.COMPLETED);
    expect(replay?.transcriptDate).toBe(localIsoDate(new Date(match.playedAt)));
  });

  it("marks the final state completed when the archive records a result the moves do not reach", () => {
    const replay = replayForArchivedMatch(
      archived({
        winner: PlayerSymbol.O,
        forfeited: true,
        moves: VANISH_WIN.slice(0, 3),
      }),
    );
    expect(replay?.states).toHaveLength(4);
    expect(replay?.gameState.gameStatus).toBe(GameStatus.COMPLETED);
    expect(replay?.gameState.winner).toBe(PlayerSymbol.O);
    expect(replay?.gameState.forfeited).toBe(true);
    expect(replay?.gameState.players[PlayerSymbol.O].username).toBe("Bob");
  });

  it("replays every projected state in the archived appearance on cloned player objects", () => {
    const states =
      replayForArchivedMatch(
        archived({
          appearance: {
            [PlayerSymbol.X]: { color: Color.PURPLE, shape: SymbolShape.STAR },
            [PlayerSymbol.O]: { color: Color.GRAY, shape: SymbolShape.HEART },
          },
        }),
      )?.states ?? [];
    expect(states).toHaveLength(VANISH_WIN.length + 1);
    for (const state of states) {
      expect(state.players[PlayerSymbol.X].color).toBe(Color.PURPLE);
      expect(state.players[PlayerSymbol.X].shape).toBe(SymbolShape.STAR);
      expect(state.players[PlayerSymbol.O].color).toBe(Color.GRAY);
      expect(state.players[PlayerSymbol.O].shape).toBe(SymbolShape.HEART);
    }
    for (let index = 0; index + 1 < states.length; index += 1) {
      expect(states[index].players[PlayerSymbol.X]).not.toBe(
        states[index + 1].players[PlayerSymbol.X],
      );
      expect(states[index].players[PlayerSymbol.O]).not.toBe(
        states[index + 1].players[PlayerSymbol.O],
      );
    }
  });

  it("keeps the projected player objects shared when the entry has no appearance", () => {
    const states = replayForArchivedMatch(archived())?.states ?? [];
    expect(states.length).toBeGreaterThan(1);
    expect(states[0].players[PlayerSymbol.O]).toBe(states[1].players[PlayerSymbol.O]);
    expect(states[0].players[PlayerSymbol.X]).not.toBe(
      states[1].players[PlayerSymbol.X],
    );
    expect(states[0].players[PlayerSymbol.X].color).toBe(Color.BLUE);
    expect(states[0].players[PlayerSymbol.O].shape).toBe(SymbolShape.O);
  });
});
