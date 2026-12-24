"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import {
  MATCH_HISTORY_LIMIT,
  MATCH_HISTORY_STORAGE_KEY,
  clearMatchHistory,
  decodeReplayCode,
  deleteMatch,
  encodeReplayCode,
  filterMatches,
  loadMatchHistory,
  saveMatch,
  type ArchivedMatch,
} from "./matchHistory";
import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "@/game/constants";
import type { Move } from "@/game/logic";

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

const crc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
};

const craftCode = (body: readonly number[]): string => {
  const withCrc = [...body, crc8(body)];
  return Buffer.from(withCrc).toString("base64url");
};

describe("match history archive", () => {
  beforeEach(() => {
    clearMatchHistory();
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
      moves: Array.from({ length: 200 }, (_, i) => ({
        from: null,
        to: i % 9,
      })),
    };
    data.set(MATCH_HISTORY_STORAGE_KEY, JSON.stringify([entry]));
    expect(loadMatchHistory(storage)).toEqual([entry]);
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

describe("replay codes", () => {
  it("round-trips every variant, placements, slides, and empty games", () => {
    const cases: Array<{ variant: GameVariant; moves: Move[] }> = [
      { variant: GameVariants.VANISH, moves: sampleMoves },
      { variant: GameVariants.MOVE, moves: [{ from: 0, to: 8 }] },
      { variant: GameVariants.SLIDE, moves: [] },
      {
        variant: GameVariants.SLIDE,
        moves: [
          { from: null, to: 0 },
          { from: null, to: 1 },
          { from: 0, to: 3 },
          { from: 1, to: 4 },
          { from: 3, to: 6 },
        ],
      },
    ];
    for (const expected of cases) {
      const code = encodeReplayCode(expected);
      expect(decodeReplayCode(code)).toEqual(expected);
    }
  });

  it("round-trips the maximum move count", () => {
    const moves: Move[] = Array.from({ length: 200 }, (_, i) => ({
      from: null,
      to: i % 9,
    }));
    const code = encodeReplayCode({ variant: GameVariants.MOVE, moves });
    expect(decodeReplayCode(code)).toEqual({
      variant: GameVariants.MOVE,
      moves,
    });
  });

  it("produces URL-safe codes without padding", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: sampleMoves,
    });
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code).not.toContain("=");
  });

  it("is deterministic for the same match", () => {
    const input = { variant: GameVariants.MOVE, moves: sampleMoves };
    expect(encodeReplayCode(input)).toBe(encodeReplayCode(input));
  });

  it("rejects empty, whitespace, and non-string payloads", () => {
    expect(decodeReplayCode("")).toBeNull();
    expect(decodeReplayCode("   ")).toBeNull();
    expect(
      decodeReplayCode(null as unknown as string),
    ).toBeNull();
  });

  it("rejects garbage and non-alphabet characters", () => {
    for (const code of ["!!!", "not a code", "abcd=", "a+b/c", "####"]) {
      expect(decodeReplayCode(code), code).toBeNull();
    }
  });

  it("rejects truncated and extended codes", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: sampleMoves,
    });
    expect(decodeReplayCode(code.slice(0, -1))).toBeNull();
    expect(decodeReplayCode(code.slice(0, 3))).toBeNull();
    expect(decodeReplayCode(`${code}A`)).toBeNull();
    expect(decodeReplayCode(`${code}extra`)).toBeNull();
  });

  it("rejects tampered codes", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: sampleMoves,
    });
    const flipped = `${code[0] === "A" ? "B" : "A"}${code.slice(1)}`;
    expect(decodeReplayCode(flipped)).toBeNull();
    const midFlip = `${code.slice(0, 2)}${code[2] === "A" ? "B" : "A"}${code.slice(3)}`;
    expect(decodeReplayCode(midFlip)).toBeNull();
    const lastFlip = `${code.slice(0, -1)}${code.endsWith("A") ? "B" : "A"}`;
    expect(decodeReplayCode(lastFlip)).toBeNull();
  });

  it("rejects wrong-version payloads even with a valid checksum", () => {
    expect(decodeReplayCode(craftCode([2, 0, 0]))).toBeNull();
    expect(decodeReplayCode(craftCode([0, 0, 0]))).toBeNull();
    expect(decodeReplayCode(craftCode([255, 0, 0]))).toBeNull();
  });

  it("rejects unknown variants and out-of-bounds cells with a valid checksum", () => {
    expect(decodeReplayCode(craftCode([1, 9, 0]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0x09]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0xf9]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0x90]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0xee]))).toBeNull();
  });

  it("rejects self-moves and move-count mismatches with a valid checksum", () => {
    expect(decodeReplayCode(craftCode([1, 0, 1, 0x44]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 2, 0xf0]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 0, 0xf0]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 201]))).toBeNull();
  });

  it("accepts a hand-crafted valid payload", () => {
    const code = craftCode([1, 2, 2, 0xf4, 0x01]);
    expect(decodeReplayCode(code)).toEqual({
      variant: GameVariants.SLIDE,
      moves: [
        { from: null, to: 4 },
        { from: 0, to: 1 },
      ],
    });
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
    const decoded = decodeReplayCode(code) as {
      variant: GameVariant;
      moves: Move[];
    } | null;
    expect(decoded).not.toBeNull();
    expect(decoded?.variant).toBe(GameVariants.MOVE);
    expect(decoded?.moves).toEqual(sampleMoves);
  });
});
