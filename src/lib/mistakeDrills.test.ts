import { beforeAll, describe, expect, it } from "vitest";
import { bestMoves } from "@/game/challenge";
import { Color, GameModes, GameVariants, PlayerSymbol } from "@/game/constants";
import {
  createInitialGameState,
  isGameActive,
  makeMove,
  type GameState,
  type Move,
} from "@/game/logic";
import { decodePuzzle, encodePuzzle } from "@/game/puzzleCode";
import { reviewGame } from "@/game/review";
import { solve } from "@/game/solver";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import {
  MAX_MISTAKE_DRILLS,
  MISTAKE_DRILLS_STORAGE_PREFIX,
  addMistakeDrills,
  extractMissedWinCodes,
  readMistakeDrills,
  removeMistakeDrill,
} from "./mistakeDrills";

const GUEST_ID = "guest:drills";
const NOW = new Date("2026-01-02T03:04:05.000Z");

const memoryStorage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => data.set(key, value),
  };
};

const guestStorage = (): Storage => {
  const storage = memoryStorage();
  storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST_ID);
  return storage;
};

const drillsKey = (): string => `${MISTAKE_DRILLS_STORAGE_PREFIX}${GUEST_ID}`;

const withFailingWrite = (base: Storage): Storage => ({
  get length() {
    return base.length;
  },
  clear: () => base.clear(),
  getItem: (key) => base.getItem(key),
  key: (index) => base.key(index),
  removeItem: (key) => base.removeItem(key),
  setItem: () => {
    throw new Error("quota exceeded");
  },
});

const withFailingRead = (base: Storage): Storage => ({
  get length() {
    return base.length;
  },
  clear: () => base.clear(),
  getItem: () => {
    throw new Error("storage blocked");
  },
  key: (index) => base.key(index),
  removeItem: (key) => base.removeItem(key),
  setItem: (key, value) => base.setItem(key, value),
});

const startState = (
  variant: (typeof GameVariants)[keyof typeof GameVariants] = GameVariants.VANISH,
): GameState =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.RED,
    opponentColor: Color.BLUE,
  });

const cells = (list: number[]): Move[] => list.map((to) => ({ from: null, to }));

const corrupt = (code: string): string =>
  code.slice(0, -1) + (code.endsWith("A") ? "B" : "A");

let codes: string[] = [];

const distinctCodes = (count: number): string[] => {
  const found: string[] = [];
  const codeSet = new Set<string>();
  const visited = new Set<string>();
  const walk = (state: GameState): void => {
    if (found.length >= count) return;
    const key = `${state.currentPlayer}:${state.moves.X.join(",")}/${state.moves.O.join(",")}`;
    if (visited.has(key)) return;
    visited.add(key);
    const code = encodePuzzle(state);
    if (code !== null && !codeSet.has(code)) {
      codeSet.add(code);
      found.push(code);
    }
    if (found.length >= count || !isGameActive(state)) return;
    for (let cell = 0; cell < 9 && found.length < count; cell += 1) {
      const next = makeMove(state, cell, 0);
      if (next) walk(next);
    }
  };
  walk(startState());
  return found;
};

beforeAll(() => {
  solve(GameVariants.VANISH);
  codes = distinctCodes(MAX_MISTAKE_DRILLS + 5);
});

describe("extractMissedWinCodes", () => {
  it("saves the position before a thrown win as a drill", () => {
    const result = extractMissedWinCodes(
      startState(),
      cells([1, 4, 8]),
      PlayerSymbol.X,
    );
    expect(result).toHaveLength(1);
    const position = decodePuzzle(result[0]);
    expect(position).not.toBeNull();
    expect(position!.currentPlayer).toBe(PlayerSymbol.X);
    expect(position!.moves).toEqual({ X: [1], O: [4] });
    expect(bestMoves(position!).length).toBeGreaterThan(0);
  });

  it("saves the position before a blunder as a drill", () => {
    const review = reviewGame(startState(), cells([1, 4, 3]));
    expect(review.plies[2]).toMatchObject({
      mover: PlayerSymbol.X,
      grade: "blunder",
      outcomeBefore: "win",
    });
    const result = extractMissedWinCodes(
      startState(),
      cells([1, 4, 3]),
      PlayerSymbol.X,
    );
    expect(result).toHaveLength(1);
    const position = decodePuzzle(result[0]);
    expect(position!.currentPlayer).toBe(PlayerSymbol.X);
    expect(position!.moves).toEqual({ X: [1], O: [4] });
    expect(bestMoves(position!).length).toBeGreaterThan(0);
  });

  it("saves a mistake on the very first ply", () => {
    const review = reviewGame(startState(), cells([4, 0]));
    expect(review.plies[0]).toMatchObject({
      mover: PlayerSymbol.X,
      grade: "mistake",
      outcomeBefore: "win",
    });
    const result = extractMissedWinCodes(
      startState(),
      cells([4, 0]),
      PlayerSymbol.X,
    );
    expect(result).toHaveLength(1);
    expect(decodePuzzle(result[0])!.moves).toEqual({ X: [], O: [] });
  });

  it("returns nothing for a clean line", () => {
    expect(
      extractMissedWinCodes(startState(), cells([1, 3, 0, 4, 2]), PlayerSymbol.X),
    ).toEqual([]);
  });

  it("ignores the opponent's mistakes", () => {
    const review = reviewGame(startState(), cells([4, 0]));
    expect(review.plies[0]?.grade).toBe("mistake");
    expect(
      extractMissedWinCodes(startState(), cells([4, 0]), PlayerSymbol.O),
    ).toEqual([]);
  });

  it("returns nothing for Move and Slide", () => {
    for (const variant of [GameVariants.MOVE, GameVariants.SLIDE]) {
      expect(
        extractMissedWinCodes(startState(variant), cells([1, 4, 3]), PlayerSymbol.X),
      ).toEqual([]);
    }
  });

  it("returns nothing when the line contains only invalid moves", () => {
    expect(
      extractMissedWinCodes(startState(), cells([1, 1, 3]), PlayerSymbol.X),
    ).toEqual([]);
    expect(
      extractMissedWinCodes(startState(), [{ from: 0, to: 1 }], PlayerSymbol.X),
    ).toEqual([]);
  });

  it("does not mutate the initial state or the moves", () => {
    const initial = startState();
    const moves = cells([1, 4, 8]);
    const initialSnapshot = JSON.parse(JSON.stringify(initial)) as GameState;
    const movesSnapshot = JSON.parse(JSON.stringify(moves)) as Move[];
    extractMissedWinCodes(initial, moves, PlayerSymbol.X);
    expect(initial).toEqual(initialSnapshot);
    expect(moves).toEqual(movesSnapshot);
  });

  it("builds enough distinct positions for the cap tests", () => {
    expect(codes.length).toBeGreaterThanOrEqual(MAX_MISTAKE_DRILLS + 5);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("mistake drill bank", () => {
  it("stores drills under the guest-scoped key and reads them newest-first", () => {
    const storage = guestStorage();
    addMistakeDrills([codes[0]], storage, new Date("2026-01-01T00:00:00.000Z"));
    addMistakeDrills([codes[1]], storage, new Date("2026-01-02T00:00:00.000Z"));

    const stored = readMistakeDrills(storage);
    expect(stored.map((drill) => drill.code)).toEqual([codes[1], codes[0]]);
    expect(stored.map((drill) => drill.addedAt)).toEqual([
      "2026-01-02T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    ]);
    const raw: unknown = JSON.parse(storage.getItem(drillsKey()) ?? "null");
    expect(raw).toEqual(stored);
  });

  it("prepends new entries ahead of the existing bank", () => {
    const storage = guestStorage();
    addMistakeDrills([codes[0]], storage, NOW);
    addMistakeDrills([codes[1]], storage, NOW);
    expect(readMistakeDrills(storage).map((drill) => drill.code)).toEqual([
      codes[1],
      codes[0],
    ]);
  });

  it("dedupes within a batch, against the bank, and across reads", () => {
    const storage = guestStorage();
    const first = addMistakeDrills([codes[0], codes[0], codes[1]], storage, NOW);
    expect(first.map((drill) => drill.code)).toEqual([codes[0], codes[1]]);
    const second = addMistakeDrills([codes[1], codes[0]], storage, NOW);
    expect(second.map((drill) => drill.code)).toEqual([codes[0], codes[1]]);

    storage.setItem(
      drillsKey(),
      JSON.stringify([
        { code: codes[2], addedAt: "2026-01-01T00:00:00.000Z" },
        { code: codes[2], addedAt: "2026-01-03T00:00:00.000Z" },
      ]),
    );
    expect(readMistakeDrills(storage).map((drill) => drill.code)).toEqual([codes[2]]);
    expect(readMistakeDrills(storage)[0].addedAt).toBe("2026-01-03T00:00:00.000Z");
  });

  it("caps the bank at MAX_MISTAKE_DRILLS and keeps the newest", () => {
    const storage = guestStorage();
    const capped = addMistakeDrills(codes, storage, NOW);
    expect(capped).toHaveLength(MAX_MISTAKE_DRILLS);
    expect(capped.map((drill) => drill.code)).toEqual(codes.slice(0, MAX_MISTAKE_DRILLS));
    expect(readMistakeDrills(storage)).toHaveLength(MAX_MISTAKE_DRILLS);

    const extra = addMistakeDrills(codes.slice(MAX_MISTAKE_DRILLS), storage, NOW);
    expect(extra).toHaveLength(MAX_MISTAKE_DRILLS);
    expect(extra[0].code).toBe(codes[MAX_MISTAKE_DRILLS]);
    expect(extra.map((drill) => drill.code)).not.toContain(
      codes[MAX_MISTAKE_DRILLS - 3],
    );
  });

  it("ignores incoming codes that do not decode", () => {
    const storage = guestStorage();
    const result = addMistakeDrills(
      ["not-a-code", corrupt(codes[0])],
      storage,
      NOW,
    );
    expect(result).toEqual([]);
    expect(storage.getItem(drillsKey())).toBeNull();
  });

  it("drops malformed JSON and malformed shapes on read", () => {
    const storage = guestStorage();
    for (const raw of [
      "not json",
      JSON.stringify({ code: codes[0], addedAt: NOW.toISOString() }),
      JSON.stringify([null, 42, "text", {}]),
      JSON.stringify([{ code: codes[0] }]),
      JSON.stringify([{ code: 7, addedAt: NOW.toISOString() }]),
      JSON.stringify([{ code: codes[0], addedAt: "not a date" }]),
      JSON.stringify([{ code: codes[0], addedAt: 12 }]),
    ]) {
      storage.setItem(drillsKey(), raw);
      expect(readMistakeDrills(storage)).toEqual([]);
    }
  });

  it("drops stored codes that decodePuzzle rejects", () => {
    const storage = guestStorage();
    storage.setItem(
      drillsKey(),
      JSON.stringify([
        { code: corrupt(codes[0]), addedAt: NOW.toISOString() },
        { code: "not-a-code", addedAt: NOW.toISOString() },
        { code: codes[1], addedAt: NOW.toISOString() },
      ]),
    );
    expect(readMistakeDrills(storage).map((drill) => drill.code)).toEqual([codes[1]]);
  });

  it("removes one drill and leaves the rest", () => {
    const storage = guestStorage();
    addMistakeDrills([codes[0], codes[1]], storage, NOW);
    const remaining = removeMistakeDrill(codes[0], storage);
    expect(remaining.map((drill) => drill.code)).toEqual([codes[1]]);
    expect(readMistakeDrills(storage).map((drill) => drill.code)).toEqual([codes[1]]);
    expect(removeMistakeDrill("not-stored", storage).map((drill) => drill.code)).toEqual([
      codes[1],
    ]);
  });

  it("survives storage that refuses to write", () => {
    const base = guestStorage();
    const storage = withFailingWrite(base);
    expect(() => addMistakeDrills([codes[0]], storage, NOW)).not.toThrow();
    expect(addMistakeDrills([codes[0]], storage, NOW)).toHaveLength(1);
    expect(readMistakeDrills(base)).toEqual([]);
  });

  it("survives storage that refuses to read", () => {
    const storage = withFailingRead(guestStorage());
    expect(readMistakeDrills(storage)).toEqual([]);
    expect(() => addMistakeDrills([codes[0]], storage, NOW)).not.toThrow();
    expect(removeMistakeDrill(codes[0], storage)).toEqual([]);
  });

  it("works without storage", () => {
    expect(readMistakeDrills(null)).toEqual([]);
    expect(addMistakeDrills([codes[0]], null, NOW)).toHaveLength(1);
    expect(removeMistakeDrill(codes[0], null)).toEqual([]);
  });
});
