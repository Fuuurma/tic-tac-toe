"@vitest-environment jsdom";

import { describe, expect, it, vi } from "vitest";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  TURN_DURATION_MS,
  localIsoDate,
  type GameSetup,
  type GameVariant,
} from "@/game/constants";
import {
  createInitialGameState,
  makeMove,
  makeShift,
  type GameState,
} from "@/game/logic";
import {
  LOCAL_GAME_SNAPSHOT_STORAGE_KEY,
  clearLocalGameSnapshot,
  loadLocalGameSnapshot,
  restoreLocalGameClock,
  saveLocalGameSnapshot,
  saveLocalGameSnapshotOnDisplayTicks,
  type LocalGameSnapshot,
} from "./localGameSnapshot";
import {
  startLocalTurnTimer,
  stopLocalTurnTimer,
  type LocalTurnTimerDeps,
} from "@/hooks/localTurnTimer";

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

const setupFixture = (overrides: Partial<GameSetup> = {}): GameSetup => ({
  displayName: "Ada",
  color: Color.BLUE,
  opponentColor: Color.RED,
  playerShape: SymbolShape.X,
  opponentShape: SymbolShape.O,
  gameMode: GameModes.VS_FRIEND,
  variant: GameVariants.VANISH,
  aiDifficulty: AI_Difficulty.EASY,
  opponentName: "Bob",
  opponentType: PlayerTypes.HUMAN,
  onlineRoomId: "",
  onlineAction: "create",
  ...overrides,
});

const played = (state: GameState, index: number): GameState => {
  const next = makeMove(state, index);
  if (!next) throw new Error("fixture move rejected");
  return next;
};

const activeState = (): GameState =>
  played(
    played(
      createInitialGameState({
        gameMode: GameModes.VS_FRIEND,
        playerXName: "Ada",
        playerOName: "Bob",
        playerColor: Color.BLUE,
        opponentColor: Color.RED,
      }),
      0,
    ),
    4,
  );

const snapshotFixture = (
  overrides: Partial<LocalGameSnapshot> = {},
): LocalGameSnapshot => ({
  version: 1,
  savedAtIso: localIsoDate(),
  setup: setupFixture(),
  humanSymbol: PlayerSymbol.X,
  gameState: activeState(),
  ...overrides,
});

const sequence = (
  variant: GameVariant,
  moves: number[],
  gameMode: GameSetup["gameMode"] = GameModes.VS_FRIEND,
): GameState => {
  let state = createInitialGameState({
    gameMode,
    variant,
    playerXName: "Ada",
    playerOName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });
  for (const move of moves) state = played(state, move);
  return state;
};

const shifted = (state: GameState, from: number, to: number): GameState => {
  const next = makeShift(state, from, to);
  if (!next) throw new Error("fixture shift rejected");
  return next;
};

const snapshotFor = (
  gameState: GameState,
  variant: GameVariant,
  gameMode: GameSetup["gameMode"] = GameModes.VS_FRIEND,
): LocalGameSnapshot => ({
  version: 1,
  savedAtIso: localIsoDate(),
  setup: setupFixture({
    variant,
    gameMode,
    opponentType:
      gameMode === GameModes.VS_COMPUTER ? PlayerTypes.COMPUTER : PlayerTypes.HUMAN,
  }),
  humanSymbol: PlayerSymbol.X,
  gameState,
});

const tamperedSnapshot = (
  mutate: (snapshot: LocalGameSnapshot) => void,
  base: LocalGameSnapshot = snapshotFixture(),
): LocalGameSnapshot => {
  const snapshot = JSON.parse(JSON.stringify(base)) as LocalGameSnapshot;
  mutate(snapshot);
  return snapshot;
};

const seedRaw = (storage: Storage, value: unknown) => {
  storage.setItem(
    LOCAL_GAME_SNAPSHOT_STORAGE_KEY,
    typeof value === "string" ? value : JSON.stringify(value),
  );
};

const expectClearedOnLoad = (
  storage: Storage,
  snapshot: unknown,
  label?: string,
) => {
  seedRaw(storage, snapshot);
  expect(loadLocalGameSnapshot(localIsoDate(), storage), label).toBeNull();
  expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
};

describe("localGameSnapshot", () => {
  it("round-trips setup, humanSymbol and board", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture();

    saveLocalGameSnapshot(snapshot, storage);
    const loaded = loadLocalGameSnapshot(localIsoDate(), storage);

    expect(loaded?.setup).toEqual(snapshot.setup);
    expect(loaded?.humanSymbol).toBe(PlayerSymbol.X);
    expect(loaded?.gameState.board).toEqual(snapshot.gameState.board);
    expect(loaded?.gameState.board).not.toEqual(Array(9).fill(null));
    expect(loaded?.gameState.moveCount).toBe(snapshot.gameState.moveCount);
  });

  it("freezes the turn clock and strips the absolute deadline on save", () => {
    const { storage } = fakeStorage();
    const now = 1_000_000;
    const snapshot = snapshotFixture({
      gameState: {
        ...activeState(),
        turnDurationMs: TURN_DURATION_MS,
        turnTimeRemaining: TURN_DURATION_MS,
        turnDeadlineAt: now + 4_000,
      },
    });

    saveLocalGameSnapshot(snapshot, storage, now);

    const raw = JSON.parse(
      storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY) ?? "null",
    ) as { gameState: Record<string, unknown> };
    expect(raw.gameState.turnDeadlineAt).toBeUndefined();
    expect(raw.gameState.turnTimeRemaining).toBe(4_000);
    expect(loadLocalGameSnapshot(localIsoDate(), storage)?.gameState.turnTimeRemaining).toBe(4_000);
  });

  it("keeps an off clock off", () => {
    const { storage } = fakeStorage();
    const snapshot = snapshotFixture({
      gameState: {
        ...activeState(),
        turnDurationMs: null,
        turnTimeRemaining: undefined,
        turnDeadlineAt: undefined,
      },
    });

    saveLocalGameSnapshot(snapshot, storage);
    const loaded = loadLocalGameSnapshot(localIsoDate(), storage);

    expect(loaded?.gameState.turnDurationMs).toBeNull();
    expect(loaded?.gameState.turnTimeRemaining).toBeUndefined();
    expect(loaded?.gameState.turnDeadlineAt).toBeUndefined();
  });

  it("returns null when nothing was saved", () => {
    const { storage } = fakeStorage();
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
  });

  it("returns null without storage", () => {
    expect(loadLocalGameSnapshot(localIsoDate(), null)).toBeNull();
  });

  it("returns null after clear", () => {
    const { storage } = fakeStorage();
    saveLocalGameSnapshot(snapshotFixture(), storage);
    clearLocalGameSnapshot(storage);
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
  });

  it("rejects a wrong version and clears it", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, { ...snapshotFixture(), version: 2 });
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
    expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rejects malformed JSON and clears it", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, "{not json");
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
    expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rejects missing required fields and clears them", () => {
    const { storage } = fakeStorage();
    for (const missing of [
      { setup: undefined },
      { gameState: undefined },
      { humanSymbol: undefined },
      { savedAtIso: undefined },
    ]) {
      seedRaw(storage, { ...snapshotFixture(), ...missing });
      expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
      expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
    }
  });

  it("rejects an online or room setup and clears it", () => {
    const { storage } = fakeStorage();
    seedRaw(
      storage,
      snapshotFixture({ setup: setupFixture({ gameMode: GameModes.ONLINE }) }),
    );
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
    expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();

    seedRaw(
      storage,
      snapshotFixture({ setup: setupFixture({ resumeRole: "host" }) }),
    );
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
    expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rejects a waiting state and clears it", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, {
      ...snapshotFixture(),
      gameState: { ...activeState(), gameStatus: GameStatus.WAITING },
    });
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
    expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rejects a completed state and clears it", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, {
      ...snapshotFixture(),
      gameState: {
        ...activeState(),
        gameStatus: GameStatus.COMPLETED,
        winner: PlayerSymbol.X,
      },
    });
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
    expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rejects a daily puzzle saved on another day", () => {
    const { storage } = fakeStorage();
    const daily = snapshotFixture({
      savedAtIso: "2026-12-20",
      setup: setupFixture({ dailyPuzzle: true, challenge: true }),
    });
    seedRaw(storage, daily);
    expect(loadLocalGameSnapshot("2026-12-21", storage)).toBeNull();
    expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();

    seedRaw(storage, daily);
    expect(loadLocalGameSnapshot("2026-12-20", storage)?.savedAtIso).toBe(
      "2026-12-20",
    );
  });

  it("keeps a boolean gauntlet flag through a reload", () => {
    const { storage } = fakeStorage();
    seedRaw(
      storage,
      snapshotFixture({ setup: setupFixture({ gauntlet: true }) }),
    );

    expect(
      loadLocalGameSnapshot(localIsoDate(), storage)?.setup.gauntlet,
    ).toBe(true);
  });

  it("rejects a non-boolean gauntlet flag and clears it", () => {
    const { storage } = fakeStorage();
    for (const gauntlet of ["yes", 1, null]) {
      const snapshot = JSON.parse(JSON.stringify(snapshotFixture())) as {
        setup: Record<string, unknown>;
      };
      snapshot.setup.gauntlet = gauntlet;
      seedRaw(storage, snapshot);
      expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
      expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
    }
  });

  it("never throws on corrupt storage", () => {
    const storage = throwingStorage();
    expect(() => saveLocalGameSnapshot(snapshotFixture(), storage)).not.toThrow();
    expect(loadLocalGameSnapshot(localIsoDate(), storage)).toBeNull();
    expect(() => clearLocalGameSnapshot(storage)).not.toThrow();
  });

  it("uses window.sessionStorage by default, never localStorage", () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    saveLocalGameSnapshot(snapshotFixture());

    expect(
      window.sessionStorage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY),
    ).not.toBeNull();
    expect(
      window.localStorage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY),
    ).toBeNull();
    expect(loadLocalGameSnapshot()).not.toBeNull();

    clearLocalGameSnapshot();
    expect(window.sessionStorage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("rebuilds the deadline from the saved remaining time", () => {
    const state: GameState = {
      ...activeState(),
      turnDurationMs: TURN_DURATION_MS,
      turnTimeRemaining: 2_500,
      turnDeadlineAt: undefined,
    };

    const restored = restoreLocalGameClock(state, 50_000);

    expect(restored.turnDeadlineAt).toBe(52_500);
    expect(restored.turnTimeRemaining).toBe(2_500);
  });

  it("does not rebuild a deadline for an off clock", () => {
    const state: GameState = {
      ...activeState(),
      turnDurationMs: null,
      turnTimeRemaining: undefined,
      turnDeadlineAt: undefined,
    };

    expect(restoreLocalGameClock(state, 50_000).turnDeadlineAt).toBeUndefined();
  });

  it("accepts an absent rivalLevel and keeps a valid one across reload", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, snapshotFixture());
    expect(
      loadLocalGameSnapshot(localIsoDate(), storage)?.gameState.rivalLevel,
    ).toBeUndefined();

    seedRaw(storage, {
      ...snapshotFixture(),
      gameState: { ...activeState(), rivalLevel: 7 },
    });
    expect(loadLocalGameSnapshot(localIsoDate(), storage)?.gameState.rivalLevel).toBe(7);
  });

  it("rejects a rivalLevel outside the ten levels and clears it", () => {
    const { storage } = fakeStorage();
    for (const rivalLevel of [0, 11, -1, 4.5, "5", null, NaN]) {
      seedRaw(storage, {
        ...snapshotFixture(),
        gameState: { ...activeState(), rivalLevel },
      });
      expect(
        loadLocalGameSnapshot(localIsoDate(), storage),
        String(rivalLevel),
      ).toBeNull();
      expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
    }
  });

  it("re-saves on display ticks so a mid-turn refresh keeps the time left", () => {
    vi.useFakeTimers();
    try {
      const { storage } = fakeStorage();
      const state: GameState = {
        ...activeState(),
        turnDurationMs: TURN_DURATION_MS,
        turnTimeRemaining: TURN_DURATION_MS,
        turnDeadlineAt: Date.now() + TURN_DURATION_MS,
      };
      const deps: LocalTurnTimerDeps = {
        stateRef: { current: state },
        tickRef: { current: null },
        pausedRef: { current: false },
        setGameState: vi.fn(),
      };
      startLocalTurnTimer(deps);
      const unsubscribe = saveLocalGameSnapshotOnDisplayTicks(
        (tickState) => ({
          version: 1,
          savedAtIso: localIsoDate(),
          setup: setupFixture(),
          humanSymbol: PlayerSymbol.X,
          gameState: tickState,
        }),
        storage,
      );
      try {
        vi.advanceTimersByTime(4_000);

        const loaded = loadLocalGameSnapshot(localIsoDate(), storage);
        expect(loaded?.gameState.turnTimeRemaining).toBe(
          TURN_DURATION_MS - 4_000,
        );
        const restored = restoreLocalGameClock(loaded!.gameState, Date.now());
        expect(restored.turnDeadlineAt).toBe(
          Date.now() + TURN_DURATION_MS - 4_000,
        );
      } finally {
        unsubscribe();
        stopLocalTurnTimer(deps);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("writes nothing on a tick the snapshot builder declines", () => {
    vi.useFakeTimers();
    try {
      const { storage } = fakeStorage();
      const state: GameState = {
        ...activeState(),
        turnDurationMs: TURN_DURATION_MS,
        turnTimeRemaining: TURN_DURATION_MS,
        turnDeadlineAt: Date.now() + TURN_DURATION_MS,
      };
      const deps: LocalTurnTimerDeps = {
        stateRef: { current: state },
        tickRef: { current: null },
        pausedRef: { current: false },
        setGameState: vi.fn(),
      };
      startLocalTurnTimer(deps);
      const unsubscribe = saveLocalGameSnapshotOnDisplayTicks(
        () => null,
        storage,
      );
      try {
        vi.advanceTimersByTime(3_000);
        expect(storage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
      } finally {
        unsubscribe();
        stopLocalTurnTimer(deps);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("cannot be drained by a stored absolute deadline", () => {
    const { storage } = fakeStorage();
    seedRaw(storage, {
      ...snapshotFixture(),
      gameState: {
        ...activeState(),
        turnDurationMs: TURN_DURATION_MS,
        turnTimeRemaining: 4_000,
        turnDeadlineAt: 1,
      },
    });

    const loaded = loadLocalGameSnapshot(localIsoDate(), storage);
    const restored = restoreLocalGameClock(loaded!.gameState, 90_000);

    expect(restored.turnDeadlineAt).toBe(94_000);
  });

  it("restores engine positions in every variant, including evictions and shifts", () => {
    const { storage } = fakeStorage();
    const cases: LocalGameSnapshot[] = [
      snapshotFor(
        sequence(GameVariants.VANISH, [0, 3, 1, 4, 8]),
        GameVariants.VANISH,
      ),
      snapshotFor(
        sequence(GameVariants.VANISH, [0, 3, 1, 4, 8, 6, 2]),
        GameVariants.VANISH,
      ),
      snapshotFor(sequence(GameVariants.MOVE, [0, 3, 1, 4, 8]), GameVariants.MOVE),
      snapshotFor(
        shifted(sequence(GameVariants.MOVE, [0, 3, 1, 4, 8, 6]), 8, 5),
        GameVariants.MOVE,
      ),
      snapshotFor(
        sequence(GameVariants.SLIDE, [0, 3, 1, 4, 8]),
        GameVariants.SLIDE,
      ),
      snapshotFor(
        shifted(sequence(GameVariants.SLIDE, [0, 3, 1, 4, 8, 6]), 8, 5),
        GameVariants.SLIDE,
      ),
      snapshotFor(
        sequence(GameVariants.VANISH, [0, 4], GameModes.VS_COMPUTER),
        GameVariants.VANISH,
        GameModes.VS_COMPUTER,
      ),
    ];
    for (const snapshot of cases) {
      saveLocalGameSnapshot(snapshot, storage);
      const loaded = loadLocalGameSnapshot(localIsoDate(), storage);
      expect(loaded?.gameState.board).toEqual(snapshot.gameState.board);
      expect(loaded?.gameState.moves).toEqual(snapshot.gameState.moves);
      expect(loaded?.gameState.nextToRemove).toEqual(
        snapshot.gameState.nextToRemove,
      );
      expect(loaded?.gameState.moveCount).toBe(snapshot.gameState.moveCount);
      expect(loaded?.gameState.currentPlayer).toBe(
        snapshot.gameState.currentPlayer,
      );
      expect(loaded?.gameState.lastMoveIndex).toBe(
        snapshot.gameState.lastMoveIndex,
      );
    }
  });

  it("restores a snapshot at the smallest allowed maxMoves", () => {
    const { storage } = fakeStorage();
    seedRaw(
      storage,
      tamperedSnapshot((snapshot) => {
        snapshot.gameState.maxMoves = 1;
        snapshot.gameState.nextToRemove = {
          [PlayerSymbol.X]: 0,
          [PlayerSymbol.O]: 4,
        };
      }),
    );
    expect(loadLocalGameSnapshot(localIsoDate(), storage)?.gameState.maxMoves).toBe(1);
  });

  it("rejects ledgers and boards that contradict each other", () => {
    const { storage } = fakeStorage();
    const cases: Array<[string, LocalGameSnapshot]> = [
      [
        "ledger index on an empty cell",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moves[PlayerSymbol.X] = [0, 1];
          snapshot.gameState.moveCount = 3;
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
          snapshot.gameState.lastMoveIndex = 1;
        }),
      ],
      [
        "board cell missing from its ledger",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.board[1] = PlayerSymbol.X;
        }),
      ],
      [
        "ledger index holding the other symbol",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moves[PlayerSymbol.O] = [4, 0];
          snapshot.gameState.moves[PlayerSymbol.X] = [0];
          snapshot.gameState.board[0] = PlayerSymbol.X;
          snapshot.gameState.moveCount = 3;
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
          snapshot.gameState.lastMoveIndex = 0;
        }),
      ],
      ...([9, -1, 1.5] as const).map(
        (entry): [string, LocalGameSnapshot] => [
          `out-of-board ledger entry ${entry}`,
          tamperedSnapshot((snapshot) => {
            snapshot.gameState.moves[PlayerSymbol.X] = [entry];
            snapshot.gameState.lastMoveIndex = 4;
          }),
        ],
      ),
    ];
    for (const [label, snapshot] of cases) {
      expectClearedOnLoad(storage, snapshot, label);
    }
  });

  it("rejects duplicate, overlong ledgers and impossible maxMoves", () => {
    const { storage } = fakeStorage();
    const cases: Array<[string, LocalGameSnapshot]> = [
      [
        "duplicate ledger index",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moves[PlayerSymbol.X] = [0, 0];
          snapshot.gameState.moveCount = 3;
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
          snapshot.gameState.lastMoveIndex = 0;
        }),
      ],
      [
        "ledger longer than maxMoves",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moves[PlayerSymbol.X] = [0, 1];
          snapshot.gameState.board[1] = PlayerSymbol.X;
          snapshot.gameState.maxMoves = 1;
          snapshot.gameState.moveCount = 3;
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
          snapshot.gameState.lastMoveIndex = 1;
          snapshot.gameState.nextToRemove = {
            [PlayerSymbol.X]: null,
            [PlayerSymbol.O]: 4,
          };
        }),
      ],
      [
        "maxMoves zero",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.maxMoves = 0;
        }),
      ],
      [
        "maxMoves above the engine maximum",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.maxMoves = 4;
        }),
      ],
    ];
    for (const [label, snapshot] of cases) {
      expectClearedOnLoad(storage, snapshot, label);
    }
  });

  it("rejects turn parity the engine cannot produce", () => {
    const { storage } = fakeStorage();
    const cases: Array<[string, LocalGameSnapshot]> = [
      [
        "wrong currentPlayer on an even moveCount",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
        }),
      ],
      [
        "wrong currentPlayer on an odd moveCount",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moveCount = 3;
          snapshot.gameState.currentPlayer = PlayerSymbol.X;
          snapshot.gameState.lastMoveIndex = 0;
        }),
      ],
      [
        "ledger lengths more than one apart",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moves[PlayerSymbol.X] = [0, 1];
          snapshot.gameState.board[1] = PlayerSymbol.X;
          snapshot.gameState.moves[PlayerSymbol.O] = [];
          snapshot.gameState.board[4] = null;
          snapshot.gameState.moveCount = 3;
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
          snapshot.gameState.lastMoveIndex = 1;
        }),
      ],
      [
        "O ahead of X in the ledgers",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moves[PlayerSymbol.O] = [4, 5];
          snapshot.gameState.board[5] = PlayerSymbol.O;
          snapshot.gameState.moveCount = 3;
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
          snapshot.gameState.lastMoveIndex = 0;
        }),
      ],
      [
        "moveCount below the ledger total",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moveCount = 1;
          snapshot.gameState.currentPlayer = PlayerSymbol.O;
          snapshot.gameState.lastMoveIndex = 0;
        }),
      ],
      [
        "lastMoveIndex from the wrong ledger tail",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.lastMoveIndex = 0;
        }),
      ],
      [
        "missing lastMoveIndex",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.lastMoveIndex = null;
        }),
      ],
      [
        "last mover has an empty ledger",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.moves[PlayerSymbol.O] = [];
          snapshot.gameState.board[4] = null;
          snapshot.gameState.lastMoveIndex = 0;
        }),
      ],
    ];
    for (const [label, snapshot] of cases) {
      expectClearedOnLoad(storage, snapshot, label);
    }
  });

  it("rejects nextToRemove values the engine would not produce", () => {
    const { storage } = fakeStorage();
    const vanishFull = snapshotFor(
      sequence(GameVariants.VANISH, [0, 3, 1, 4, 8]),
      GameVariants.VANISH,
    );
    const vanishBothFull = snapshotFor(
      sequence(GameVariants.VANISH, [0, 3, 1, 4, 8, 6]),
      GameVariants.VANISH,
    );
    const vanishEvicted = snapshotFor(
      sequence(GameVariants.VANISH, [0, 3, 1, 4, 8, 6, 2]),
      GameVariants.VANISH,
    );
    const moveFull = snapshotFor(
      sequence(GameVariants.MOVE, [0, 3, 1, 4, 8]),
      GameVariants.MOVE,
    );
    const movePartial = snapshotFor(
      sequence(GameVariants.MOVE, [0, 3]),
      GameVariants.MOVE,
    );
    const slideFull = snapshotFor(
      sequence(GameVariants.SLIDE, [0, 3, 1, 4, 8]),
      GameVariants.SLIDE,
    );
    const slideShifted = snapshotFor(
      shifted(sequence(GameVariants.SLIDE, [0, 3, 1, 4, 8, 6]), 8, 5),
      GameVariants.SLIDE,
    );
    const cases: Array<[string, LocalGameSnapshot]> = [
      [
        "pointer before the ledger is full",
        tamperedSnapshot((snapshot) => {
          snapshot.gameState.nextToRemove[PlayerSymbol.X] = 0;
        }),
      ],
      [
        "missing pointer for a full Vanish ledger",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.X] = null;
          },
          vanishFull,
        ),
      ],
      [
        "wrong oldest mark for a full Vanish ledger",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.X] = 1;
          },
          vanishFull,
        ),
      ],
      [
        "missing pointer for O once its Vanish ledger fills",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.O] = null;
          },
          vanishBothFull,
        ),
      ],
      [
        "stale pointer after a Vanish eviction",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.X] = 0;
          },
          vanishEvicted,
        ),
      ],
      [
        "pointer in Move despite a full ledger",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.X] = 0;
          },
          moveFull,
        ),
      ],
      [
        "pointer in Move before the ledger fills",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.O] = 3;
          },
          movePartial,
        ),
      ],
      [
        "missing pointer for a full Slide ledger",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.X] = null;
          },
          slideFull,
        ),
      ],
      [
        "wrong pointer after a Slide shift",
        tamperedSnapshot(
          (snapshot) => {
            snapshot.gameState.nextToRemove[PlayerSymbol.X] = 1;
          },
          slideShifted,
        ),
      ],
    ];
    for (const [label, snapshot] of cases) {
      expectClearedOnLoad(storage, snapshot, label);
    }
  });
});
