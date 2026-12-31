import { afterEach, describe, expect, it, vi } from "vitest";
import { Color, SymbolShape } from "@/game/constants";
import {
  ONLINE_SESSION_KEY,
  ONLINE_SESSION_RESUME_MS,
  ONLINE_SESSION_VERSION,
  clearOnlineSession,
  isExpiredOnlineSessionStored,
  readOnlineSession,
  readOnlineSessionResultRecorded,
  refreshOnlineSession,
  writeOnlineSession,
  type OnlineSession,
} from "./onlineSession";

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();

  constructor(seed: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(seed)) this.map.set(key, value);
  }

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

const session: OnlineSession = {
  version: ONLINE_SESSION_VERSION,
  roomId: "ROOM42",
  role: "guest",
  onlineAction: "join",
  displayName: "Ada",
  color: Color.BLUE,
  playerShape: SymbolShape.X,
  resultRecorded: false,
};

const raw = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({ ...session, savedAt: Date.now(), ...overrides });

describe("readOnlineSession", () => {
  it("round-trips a written session", () => {
    const storage = new MemoryStorage();
    expect(writeOnlineSession(session, storage)).toBe(true);
    expect(readOnlineSession(storage)).toEqual(session);
  });

  it("round-trips the recorded-result flag", () => {
    const storage = new MemoryStorage();
    expect(writeOnlineSession({ ...session, resultRecorded: true }, storage)).toBe(true);
    expect(readOnlineSession(storage)?.resultRecorded).toBe(true);
  });

  it("round-trips the opponent's stored name and shape", () => {
    const storage = new MemoryStorage();
    const withOpponent: OnlineSession = {
      ...session,
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    };
    expect(writeOnlineSession(withOpponent, storage)).toBe(true);
    expect(readOnlineSession(storage)).toEqual(withOpponent);
  });

  it("omits the opponent fields when the stored record lacks them", () => {
    const storage = new MemoryStorage();
    writeOnlineSession(session, storage);
    const restored = readOnlineSession(storage);
    expect(restored).toEqual(session);
    expect(restored).not.toHaveProperty("opponentName");
    expect(restored).not.toHaveProperty("opponentShape");
  });

  it.each([
    ["a padded name", { opponentName: " House " }],
    ["a one-letter name", { opponentName: "H" }],
    ["a null name", { opponentName: null }],
    ["an unknown shape", { opponentShape: "hexagon" }],
    ["a null shape", { opponentShape: null }],
  ])("reads null and removes the record when a stored opponent field is invalid (%s)", (_label, overrides) => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw(overrides) });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("stores the version, the facts and the resume stamp, and nothing else", () => {
    const storage = new MemoryStorage();
    writeOnlineSession(session, storage);
    const stored = JSON.parse(storage.getItem(ONLINE_SESSION_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    expect(Object.keys(stored).sort()).toEqual([
      "color",
      "displayName",
      "onlineAction",
      "playerShape",
      "resultRecorded",
      "role",
      "roomId",
      "savedAt",
      "version",
    ]);
    expect(typeof stored.savedAt).toBe("number");
    expect(stored).not.toHaveProperty("token");
    expect(stored).not.toHaveProperty("slotToken");
    expect(stored).not.toHaveProperty("reconnectToken");
  });

  it("reads null for malformed JSON and removes the unusable record", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: "{not json" });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null for a wrong version and removes the unusable record", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ version: 99 }) });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null for a missing version and removes the unusable record", () => {
    const { version: _version, ...withoutVersion } = session;
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: JSON.stringify({
        ...withoutVersion,
        savedAt: Date.now(),
      }),
    });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it.each([
    "roomId",
    "role",
    "onlineAction",
    "displayName",
    "color",
    "playerShape",
    "resultRecorded",
  ])("reads null and removes the record when %s is missing", (field) => {
    const record: Record<string, unknown> = { ...session, savedAt: Date.now() };
    delete record[field];
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: JSON.stringify(record),
    });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it.each(["has space", "ab", "", "room/42"])(
    "reads null and removes the record for the invalid room id %j",
    (roomId) => {
      const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ roomId }) });
      expect(readOnlineSession(storage)).toBeNull();
      expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
    },
  );

  it("reads null and removes the record for an unknown role", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ role: "spectator" }) });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null and removes the record for an unknown action", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ onlineAction: "duel" }) });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null and removes the record for an unknown colour", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ color: "chartreuse" }) });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null and removes the record for an unknown shape", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ playerShape: "hexagon" }) });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null and removes the record when the recorded-result flag is not a boolean", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({ resultRecorded: "yes" }),
    });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it.each([
    ["padded", " Ada"],
    ["trailing space", "Ada "],
    ["collapsed space", "Ada  Lovelace"],
    ["too short", "A"],
    ["too long", "A".repeat(21)],
  ])("reads null and removes the record for a non-canonical display name (%s)", (_label, displayName) => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ displayName }) });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null when storage throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
    } as unknown as Storage;
    expect(readOnlineSession(storage)).toBeNull();
  });

  it("reads null for an absent key without attempting removal", () => {
    let removed = 0;
    const storage = {
      getItem: () => null,
      removeItem: () => {
        removed += 1;
      },
    } as unknown as Storage;
    expect(readOnlineSession(storage)).toBeNull();
    expect(removed).toBe(0);
  });

  it("removes an unusable record once and still returns null when removal throws", () => {
    let removed = 0;
    const storage = {
      getItem: () => "{not json",
      removeItem: () => {
        removed += 1;
        throw new Error("SecurityError");
      },
    } as unknown as Storage;
    expect(readOnlineSession(storage)).toBeNull();
    expect(removed).toBe(1);
  });

  it("reads null and removes the record once savedAt leaves the resume window", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({
        savedAt: Date.now() - ONLINE_SESSION_RESUME_MS - 1_000,
      }),
    });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("reads null and removes a record dated beyond the resume window in the future", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({
        savedAt: Date.now() + ONLINE_SESSION_RESUME_MS + 1_000,
      }),
    });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("still reads a record dated inside the resume window in the future", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({ savedAt: Date.now() + 5_000 }),
    });
    expect(readOnlineSession(storage)).toEqual(session);
  });

  it("expires a record one tick past the resume window's future edge", () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const storage = new MemoryStorage({
        [ONLINE_SESSION_KEY]: raw({ savedAt: now + ONLINE_SESSION_RESUME_MS }),
      });
      expect(readOnlineSession(storage)).toEqual(session);
      vi.setSystemTime(now - 1);
      expect(readOnlineSession(storage)).toBeNull();
      expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads null and removes the record when the record has no savedAt", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: JSON.stringify(session),
    });
    expect(readOnlineSession(storage)).toBeNull();
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it.each([["a string", "yes"], ["null", null], ["an object", {}]])(
    "reads null and removes the record when savedAt is %s",
    (_label, savedAt) => {
      const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw({ savedAt }) });
      expect(readOnlineSession(storage)).toBeNull();
      expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
    },
  );

  it("reads null with no window (the build pass)", () => {
    expect(readOnlineSession()).toBeNull();
  });
});

describe("isExpiredOnlineSessionStored", () => {
  it("reports false for a fresh record and leaves it in place", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: raw() });
    expect(isExpiredOnlineSessionStored(storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).not.toBeNull();
  });

  it("reports true for a record past the resume window without deleting it", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({
        savedAt: Date.now() - ONLINE_SESSION_RESUME_MS - 1_000,
      }),
    });
    expect(isExpiredOnlineSessionStored(storage)).toBe(true);
    expect(storage.getItem(ONLINE_SESSION_KEY)).not.toBeNull();
  });

  it("reports true for a record dated beyond the window in the future", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({
        savedAt: Date.now() + ONLINE_SESSION_RESUME_MS + 1_000,
      }),
    });
    expect(isExpiredOnlineSessionStored(storage)).toBe(true);
    expect(storage.getItem(ONLINE_SESSION_KEY)).not.toBeNull();
  });

  it("reports false for an absent key", () => {
    expect(isExpiredOnlineSessionStored(new MemoryStorage())).toBe(false);
  });

  it("reports false for corrupt JSON and leaves it in place", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: "{not json" });
    expect(isExpiredOnlineSessionStored(storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBe("{not json");
  });

  it("reports false for a stale record that is not a valid session", () => {
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({
        role: "spectator",
        savedAt: Date.now() - ONLINE_SESSION_RESUME_MS - 1_000,
      }),
    });
    expect(isExpiredOnlineSessionStored(storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).not.toBeNull();
  });

  it("reports false when the record has no usable savedAt", () => {
    const unstamped = new MemoryStorage({
      [ONLINE_SESSION_KEY]: JSON.stringify(session),
    });
    expect(isExpiredOnlineSessionStored(unstamped)).toBe(false);
    const badStamp = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({ savedAt: "soon" }),
    });
    expect(isExpiredOnlineSessionStored(badStamp)).toBe(false);
  });

  it("reports false with no storage or when storage throws", () => {
    expect(isExpiredOnlineSessionStored(null)).toBe(false);
    const storage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
    } as unknown as Storage;
    expect(isExpiredOnlineSessionStored(storage)).toBe(false);
  });
});

describe("default browser storage", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");

  afterEach(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  });

  it("persists in localStorage, so a fresh page load still reads the session", () => {
    const local = new MemoryStorage();
    const tab = new MemoryStorage();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { localStorage: local, sessionStorage: tab },
    });

    expect(writeOnlineSession(session)).toBe(true);
    expect(local.getItem(ONLINE_SESSION_KEY)).not.toBeNull();
    expect(tab.getItem(ONLINE_SESSION_KEY)).toBeNull();
    expect(readOnlineSession()).toEqual(session);
    clearOnlineSession();
    expect(local.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });
});

describe("writeOnlineSession", () => {
  it("rejects an invalid session and leaves storage untouched", () => {
    const storage = new MemoryStorage();
    const invalid = { ...session, color: "chartreuse" } as unknown as OnlineSession;
    expect(writeOnlineSession(invalid, storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("rejects a session whose version is not the current one", () => {
    const storage = new MemoryStorage();
    const stale = { ...session, version: 99 } as unknown as OnlineSession;
    expect(writeOnlineSession(stale, storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("stores only the session fields even when the caller's object carries credentials", () => {
    const storage = new MemoryStorage();
    const withCredentials = {
      ...session,
      slotToken: "slot-secret",
      reconnectToken: "reconnect-secret",
    };
    expect(writeOnlineSession(withCredentials, storage)).toBe(true);
    const stored = JSON.parse(storage.getItem(ONLINE_SESSION_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    expect(stored).not.toHaveProperty("slotToken");
    expect(stored).not.toHaveProperty("reconnectToken");
    expect(readOnlineSession(storage)).toEqual(session);
  });

  it("stores the opponent identity next to the session facts", () => {
    const storage = new MemoryStorage();
    writeOnlineSession(
      { ...session, opponentName: "House", opponentShape: SymbolShape.STAR },
      storage,
    );
    const stored = JSON.parse(storage.getItem(ONLINE_SESSION_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    expect(stored).toMatchObject({
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    });
    expect(readOnlineSession(storage)).toMatchObject({
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    });
  });

  it("rejects a session whose opponent name is not canonical", () => {
    const storage = new MemoryStorage();
    expect(writeOnlineSession({ ...session, opponentName: "  House  " }, storage)).toBe(
      false,
    );
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("rejects a session whose opponent shape is unknown", () => {
    const storage = new MemoryStorage();
    const invalid = {
      ...session,
      opponentShape: "hexagon",
    } as unknown as OnlineSession;
    expect(writeOnlineSession(invalid, storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("overwrites the previous session", () => {
    const storage = new MemoryStorage();
    writeOnlineSession(session, storage);
    const next: OnlineSession = {
      ...session,
      roomId: "ROOM99",
      onlineAction: "quick",
      role: "host",
      resultRecorded: true,
    };
    expect(writeOnlineSession(next, storage)).toBe(true);
    expect(readOnlineSession(storage)).toEqual(next);
  });

  it("never throws when storage throws", () => {
    const storage = {
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    } as unknown as Storage;
    expect(writeOnlineSession(session, storage)).toBe(false);
  });

  it("returns false with no storage at all", () => {
    expect(writeOnlineSession(session, null)).toBe(false);
  });
});

describe("refreshOnlineSession", () => {
  it("re-stamps a stored session so it stays inside the resume window", () => {
    const savedAt = Date.now() - ONLINE_SESSION_RESUME_MS - 5_000;
    const storage = new MemoryStorage({
      [ONLINE_SESSION_KEY]: raw({ savedAt }),
    });

    expect(refreshOnlineSession(storage)).toBe(true);

    const stored = JSON.parse(storage.getItem(ONLINE_SESSION_KEY) ?? "{}") as {
      savedAt: number;
    };
    expect(stored.savedAt).toBeGreaterThan(savedAt);
    expect(readOnlineSession(storage)).toEqual(session);
  });

  it("preserves the stored opponent identity when re-stamping", () => {
    const storage = new MemoryStorage();
    writeOnlineSession(
      { ...session, opponentName: "House", opponentShape: SymbolShape.STAR },
      storage,
    );

    expect(refreshOnlineSession(storage)).toBe(true);

    expect(readOnlineSession(storage)).toMatchObject({
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    });
  });

  it("leaves an absent record absent", () => {
    const storage = new MemoryStorage();
    expect(refreshOnlineSession(storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("rejects a corrupt record", () => {
    const storage = new MemoryStorage({ [ONLINE_SESSION_KEY]: "{not json" });
    expect(refreshOnlineSession(storage)).toBe(false);
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBe("{not json");
  });

  it("never throws when storage throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
    } as unknown as Storage;
    expect(refreshOnlineSession(storage)).toBe(false);
  });

  it("returns false with no storage at all", () => {
    expect(refreshOnlineSession(null)).toBe(false);
  });
});

describe("clearOnlineSession", () => {
  it("removes the record", () => {
    const storage = new MemoryStorage();
    writeOnlineSession(session, storage);
    clearOnlineSession(storage);
    expect(storage.getItem(ONLINE_SESSION_KEY)).toBeNull();
    expect(readOnlineSession(storage)).toBeNull();
  });

  it("is a no-op on an empty storage", () => {
    const storage = new MemoryStorage();
    expect(() => clearOnlineSession(storage)).not.toThrow();
  });

  it("never throws when storage throws", () => {
    const storage = {
      removeItem: () => {
        throw new Error("SecurityError");
      },
    } as unknown as Storage;
    expect(() => clearOnlineSession(storage)).not.toThrow();
  });

  it("is a no-op with no storage at all", () => {
    expect(() => clearOnlineSession(null)).not.toThrow();
  });
});

describe("readOnlineSessionResultRecorded", () => {
  it("reports the flag for the room it was recorded in", () => {
    const storage = new MemoryStorage();
    writeOnlineSession({ ...session, resultRecorded: true }, storage);
    expect(readOnlineSessionResultRecorded("ROOM42", storage)).toBe(true);
  });

  it("says nothing about another room", () => {
    const storage = new MemoryStorage();
    writeOnlineSession({ ...session, resultRecorded: true }, storage);
    expect(readOnlineSessionResultRecorded("ROOM99", storage)).toBe(false);
  });

  it("is false without a room and without a session", () => {
    const storage = new MemoryStorage();
    expect(readOnlineSessionResultRecorded("", storage)).toBe(false);
    expect(readOnlineSessionResultRecorded("ROOM42", storage)).toBe(false);
  });
});
