"@vitest-environment jsdom";

import { describe, expect, it, vi } from "vitest";
import {
  Color,
  GameModes,
  PlayerSymbol,
  TURN_DURATION_MS,
} from "@/game/constants";
import { createInitialGameState, makeMove, type GameState } from "@/game/logic";
import {
  HOST_SNAPSHOT_RESUME_MS,
  HOST_SNAPSHOT_STORAGE_KEY,
  clearHostSnapshot,
  isExpiredHostSnapshotStored,
  loadHostSnapshot,
  saveHostSnapshot,
  type HostSnapshot,
} from "./hostSnapshot";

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
      throw new Error("denied");
    },
  };
}

const played = (state: GameState, index: number): GameState => {
  const next = makeMove(state, index);
  if (!next) throw new Error("fixture move rejected");
  return next;
};

const snapshotFixture = (): HostSnapshot => {
  const base = createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "Host",
    playerOName: "Guest",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });
  return {
    version: 1,
    roomId: "ROOM1234",
    hostSymbol: PlayerSymbol.X,
    gameState: played(played(base, 0), 4),
  };
};

const storedFixture = (overrides: Record<string, unknown> = {}) => ({
  ...snapshotFixture(),
  savedAt: Date.now(),
  ...overrides,
});

const seedRaw = (storage: Storage, value: unknown) => {
  storage.setItem(
    HOST_SNAPSHOT_STORAGE_KEY,
    typeof value === "string" ? value : JSON.stringify(value),
  );
};

describe("hostSnapshot", () => {
  it("restores complete history and rejects corrupted history", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    const roundMoves = [{ from: null, to: 0 }, { from: null, to: 4 }];
    saveHostSnapshot({ ...snapshot, roundMoves }, storage);
    expect(loadHostSnapshot(storage)?.roundMoves).toEqual(roundMoves);
    for (const invalid of [null, [], [roundMoves[0], { from: 4, to: 4 }]]) {
      seedRaw(storage, storedFixture({ roundMoves: invalid }));
      expect(loadHostSnapshot(storage)).toBeNull();
    }
  });

  it("round-trips roomId, hostSymbol and board", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();

    saveHostSnapshot(snapshot, storage);
    const loaded = loadHostSnapshot(storage);

    expect(loaded).toEqual(snapshot);
    expect(loaded?.roomId).toBe("ROOM1234");
    expect(loaded?.hostSymbol).toBe(PlayerSymbol.X);
    expect(loaded?.gameState.board).toEqual(snapshot.gameState.board);
    expect(loaded?.gameState.board).not.toEqual(Array(9).fill(null));
  });

  it("rejects wire-invalid game-state scalars and removes the key", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    const invalidGameStates = [
      { ...snapshot.gameState, turnTimeRemaining: TURN_DURATION_MS + 1 },
      { ...snapshot.gameState, moveCount: 1 },
      { ...snapshot.gameState, maxMoves: snapshot.gameState.maxMoves + 1 },
    ];

    for (const gameState of invalidGameStates) {
      seedRaw(storage, storedFixture({ gameState }));
      expect(loadHostSnapshot(storage)).toBeNull();
      expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
    }
  });

  it("returns null when nothing was saved", () => {
    const { storage } = fakeStorage();
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("returns null without storage", () => {
    expect(loadHostSnapshot(null)).toBeNull();
  });

  it("returns null after clear", () => {
    const { storage } = fakeStorage();
    saveHostSnapshot(snapshotFixture(), storage);
    clearHostSnapshot(storage);
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("rejects a wrong version", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, storedFixture({ version: 2 }));
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("rejects a room id outside the room pattern", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, storedFixture({ roomId: "bad room!" }));
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("rejects a host symbol that is not X or O", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, storedFixture({ hostSymbol: "Q" }));
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("rejects malformed JSON", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, "{not json");
    expect(loadHostSnapshot(storage)).toBeNull();
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rejects a game state with no players key", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    seedRaw(
      storage,
      storedFixture({
        gameState: { ...snapshot.gameState, players: undefined },
      }),
    );
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("treats a snapshot with empty-object player records as absent and removes the key", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    seedRaw(
      storage,
      storedFixture({
        gameState: {
          ...snapshot.gameState,
          players: { X: {}, O: snapshot.gameState.players[PlayerSymbol.O] },
        },
      }),
    );
    expect(loadHostSnapshot(storage)).toBeNull();
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("treats a snapshot with a symbol/key mismatch as absent and removes the key", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    seedRaw(
      storage,
      storedFixture({
        gameState: {
          ...snapshot.gameState,
          players: {
            ...snapshot.gameState.players,
            [PlayerSymbol.X]: {
              ...snapshot.gameState.players[PlayerSymbol.X],
              symbol: PlayerSymbol.O,
            },
          },
        },
      }),
    );
    expect(loadHostSnapshot(storage)).toBeNull();
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rejects a board that is not nine cells", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    seedRaw(
      storage,
      storedFixture({
        gameState: {
          ...snapshot.gameState,
          board: snapshot.gameState.board.slice(0, 8),
        },
      }),
    );
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("rejects a board cell that is not X, O or null", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    seedRaw(
      storage,
      storedFixture({
        gameState: {
          ...snapshot.gameState,
          board: ["Q", ...snapshot.gameState.board.slice(1)],
        },
      }),
    );
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("rejects an unknown game status", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    seedRaw(
      storage,
      storedFixture({
        gameState: { ...snapshot.gameState, gameStatus: "PAUSED" },
      }),
    );
    expect(loadHostSnapshot(storage)).toBeNull();
  });

  it("save and clear are no-ops when storage is null", () => {
    expect(() => saveHostSnapshot(snapshotFixture(), null)).not.toThrow();
    expect(() => clearHostSnapshot(null)).not.toThrow();
  });

  it("save and clear swallow storage errors", () => {
    const storage = throwingStorage();
    expect(() => saveHostSnapshot(snapshotFixture(), storage)).not.toThrow();
    expect(() => clearHostSnapshot(storage)).not.toThrow();
  });

  it("load returns null when storage reads throw", () => {
    expect(loadHostSnapshot(throwingStorage())).toBeNull();
  });

  it("uses window.localStorage by default, never sessionStorage", () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const snapshot = snapshotFixture();

    saveHostSnapshot(snapshot);

    expect(
      window.localStorage.getItem(HOST_SNAPSHOT_STORAGE_KEY),
    ).not.toBeNull();
    expect(
      window.sessionStorage.getItem(HOST_SNAPSHOT_STORAGE_KEY),
    ).toBeNull();
    expect(loadHostSnapshot()).toEqual(snapshot);

    clearHostSnapshot();
    expect(loadHostSnapshot()).toBeNull();
    expect(window.localStorage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("ignores a snapshot that only exists in sessionStorage", () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.sessionStorage.setItem(
      HOST_SNAPSHOT_STORAGE_KEY,
      JSON.stringify(storedFixture()),
    );

    expect(loadHostSnapshot()).toBeNull();
  });

  it("stamps savedAt on every save so the resume window slides", () => {
    vi.useFakeTimers();
    try {
      const { storage } = fakeStorage();
      const t0 = Date.now();
      saveHostSnapshot(snapshotFixture(), storage);
      vi.setSystemTime(t0 + HOST_SNAPSHOT_RESUME_MS - 1_000);
      saveHostSnapshot(snapshotFixture(), storage);
      vi.setSystemTime(t0 + HOST_SNAPSHOT_RESUME_MS + 2_000);

      expect(loadHostSnapshot(storage)).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats a snapshot older than the resume window as absent and removes the key", () => {
    vi.useFakeTimers();
    try {
      const { storage } = fakeStorage();
      const now = Date.now();
      seedRaw(
        storage,
        storedFixture({ savedAt: now - HOST_SNAPSHOT_RESUME_MS }),
      );
      expect(loadHostSnapshot(storage)).not.toBeNull();

      vi.setSystemTime(now + 1);
      expect(loadHostSnapshot(storage)).toBeNull();
      expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats a snapshot dated beyond the resume window in the future as absent and removes the key", () => {
    vi.useFakeTimers();
    try {
      const { storage } = fakeStorage();
      const now = Date.now();
      seedRaw(
        storage,
        storedFixture({ savedAt: now + HOST_SNAPSHOT_RESUME_MS }),
      );
      expect(loadHostSnapshot(storage)).not.toBeNull();

      vi.setSystemTime(now - 1);
      expect(loadHostSnapshot(storage)).toBeNull();
      expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("still loads a snapshot dated inside the resume window in the future", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, storedFixture({ savedAt: Date.now() + 5_000 }));
    expect(loadHostSnapshot(storage)).not.toBeNull();
  });

  it("rejects a snapshot with a missing or invalid savedAt", () => {
    const { storage } = fakeStorage();
    for (const savedAt of [null, "soon", {}, []]) {
      seedRaw(storage, storedFixture({ savedAt }));
      expect(loadHostSnapshot(storage)).toBeNull();
      expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
    }
    seedRaw(storage, snapshotFixture());
    expect(loadHostSnapshot(storage)).toBeNull();
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });
});

describe("isExpiredHostSnapshotStored", () => {
  it("reports false for a fresh snapshot and leaves it in place", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, storedFixture());
    expect(isExpiredHostSnapshotStored(storage)).toBe(false);
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).not.toBeNull();
  });

  it("reports true for a snapshot past the resume window without deleting it", () => {
    const { storage } = fakeStorage();
    seedRaw(
      storage,
      storedFixture({ savedAt: Date.now() - HOST_SNAPSHOT_RESUME_MS - 1_000 }),
    );
    expect(isExpiredHostSnapshotStored(storage)).toBe(true);
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).not.toBeNull();
  });

  it("reports true for a snapshot dated beyond the window in the future", () => {
    const { storage } = fakeStorage();
    seedRaw(
      storage,
      storedFixture({ savedAt: Date.now() + HOST_SNAPSHOT_RESUME_MS + 1_000 }),
    );
    expect(isExpiredHostSnapshotStored(storage)).toBe(true);
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).not.toBeNull();
  });

  it("reports false for an absent key", () => {
    const { storage } = fakeStorage();
    expect(isExpiredHostSnapshotStored(storage)).toBe(false);
  });

  it("reports false for corrupt JSON and leaves it in place", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, "{not json");
    expect(isExpiredHostSnapshotStored(storage)).toBe(false);
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBe("{not json");
  });

  it("reports false for a stale record that is not a valid snapshot", () => {
    const { storage } = fakeStorage();
    seedRaw(
      storage,
      storedFixture({
        version: 2,
        savedAt: Date.now() - HOST_SNAPSHOT_RESUME_MS - 1_000,
      }),
    );
    expect(isExpiredHostSnapshotStored(storage)).toBe(false);
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).not.toBeNull();
  });

  it("reports false for a stale record whose game state fails wire validation", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();
    seedRaw(
      storage,
      storedFixture({
        savedAt: Date.now() - HOST_SNAPSHOT_RESUME_MS - 1_000,
        gameState: { ...snapshot.gameState, moveCount: 1 },
      }),
    );
    expect(isExpiredHostSnapshotStored(storage)).toBe(false);
    expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).not.toBeNull();
  });

  it("reports false when the record has no usable savedAt", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, snapshotFixture());
    expect(isExpiredHostSnapshotStored(storage)).toBe(false);
  });

  it("reports false with no storage or when storage throws", () => {
    expect(isExpiredHostSnapshotStored(null)).toBe(false);
    expect(isExpiredHostSnapshotStored(throwingStorage())).toBe(false);
  });
});

describe("hostSnapshot round", () => {
  it("round-trips a valid round", () => {
    const { storage } = fakeStorage();

    saveHostSnapshot({ ...snapshotFixture(), round: 4 }, storage);

    expect(loadHostSnapshot(storage)?.round).toBe(4);
  });

  it("rejects an invalid round and removes the key", () => {
    const { storage } = fakeStorage();
    for (const round of [0, -1, 1.5, "4", null, 1_000_001]) {
      seedRaw(storage, storedFixture({ round }));
      expect(loadHostSnapshot(storage)).toBeNull();
      expect(storage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
    }
  });
});
