import { describe, expect, it } from "vitest";
import {
  PROGRESS_BACKUP_MAX_LENGTH,
  PROGRESS_KEY_PREFIX,
  TRANSIENT_PROGRESS_KEYS,
  applyProgressRestore,
  createProgressBackup,
  parseProgressBackup,
  planProgressRestore,
} from "./progressBackup";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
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

function checksumOf(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function encodePayload(payload: string): string {
  const bytes = new TextEncoder().encode(payload);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function craftCode(value: unknown): string {
  const payload = encodePayload(JSON.stringify(value));
  return `TTT1.${payload}.${checksumOf(payload)}`;
}

describe("progress backup constants", () => {
  it("names the progress prefix and the transient keys", () => {
    expect(PROGRESS_KEY_PREFIX).toBe("tic-tac-toe:");
    expect([...TRANSIENT_PROGRESS_KEYS].sort()).toEqual(
      [
        "tic-tac-toe:host-snapshot",
        "tic-tac-toe:local-game-snapshot",
        "tic-tac-toe:online-session",
        "tic-tac-toe:usage-queue:v1",
      ].sort(),
    );
  });
});

describe("createProgressBackup and parseProgressBackup", () => {
  it("round-trips every prefixed key", () => {
    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:displayName": "Veloz Fox",
      "tic-tac-toe:stats:guest:old-1": '{"wins":3}',
      "tic-tac-toe:preferences": '{"theme":"dark"}',
      "tic-tac-toe:language": "es",
      "tic-tac-toe:challenge-best:guest:old-1": "7",
      "tic-tac-toe:ladder:guest:old-1": '{"tier":2}',
    });
    const code = createProgressBackup(storage);
    expect(code).toMatch(/^TTT1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);
    const parsed = parseProgressBackup(code);
    expect(parsed).not.toBeNull();
    expect(parsed?.v).toBe(1);
    expect(parsed?.guestId).toBe("guest:old-1");
    expect(typeof parsed?.savedAt).toBe("number");
    expect(parsed?.entries).toEqual({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:displayName": "Veloz Fox",
      "tic-tac-toe:stats:guest:old-1": '{"wins":3}',
      "tic-tac-toe:preferences": '{"theme":"dark"}',
      "tic-tac-toe:language": "es",
      "tic-tac-toe:challenge-best:guest:old-1": "7",
      "tic-tac-toe:ladder:guest:old-1": '{"tier":2}',
    });
  });

  it("excludes non-prefixed and transient keys", () => {
    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:online-session": '{"room":"abc"}',
      "tic-tac-toe:host-snapshot": '{"board":[]}',
      "tic-tac-toe:local-game-snapshot": '{"turn":1}',
      "other-app:settings": "{}",
      theme: "dark",
    });
    const parsed = parseProgressBackup(createProgressBackup(storage));
    expect(parsed?.entries).toEqual({ "tic-tac-toe:guestId": "guest:old-1" });
  });

  it("excludes the pending usage queue so queued events are never transferred", () => {
    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:usage-queue:v1": '["app_started","daily_puzzle_solved","app_started"]',
      "tic-tac-toe:language": "es",
    });
    const parsed = parseProgressBackup(createProgressBackup(storage));
    expect(parsed?.entries).toEqual({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:language": "es",
    });
  });

  it("reports an empty guest id when none is stored", () => {
    const { storage } = memoryStorage({ "tic-tac-toe:language": "en" });
    const parsed = parseProgressBackup(createProgressBackup(storage));
    expect(parsed?.guestId).toBe("");
    expect(parsed?.entries).toEqual({ "tic-tac-toe:language": "en" });
  });

  it("round-trips non-ASCII values byte for byte", () => {
    const displayName = "María José 🎮 ñandú";
    const preferences = JSON.stringify({ greeting: "¡Hola! ¿Qué tal? 🐺", lang: "español" });
    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:displayName": displayName,
      "tic-tac-toe:preferences": preferences,
    });
    const parsed = parseProgressBackup(createProgressBackup(storage));
    expect(parsed?.entries["tic-tac-toe:displayName"]).toBe(displayName);
    expect(parsed?.entries["tic-tac-toe:preferences"]).toBe(preferences);
  });

  it("parses a whitespace-wrapped pasted code", () => {
    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:language": "es",
    });
    const code = createProgressBackup(storage);
    const wrapped = `  ${code.slice(0, 9)} \n${code.slice(9, 21)}\r\n\t${code.slice(21)}  `;
    expect(parseProgressBackup(wrapped)).toEqual(parseProgressBackup(code));
  });

  it("returns null without throwing on an oversized pasted code", () => {
    const limit = PROGRESS_BACKUP_MAX_LENGTH;
    expect(PROGRESS_BACKUP_MAX_LENGTH).toBe(262_144);
    expect(() => parseProgressBackup("A".repeat(limit + 1))).not.toThrow();
    expect(parseProgressBackup("A".repeat(limit + 1))).toBeNull();
    const oversizedValid = craftCode({
      v: 1,
      guestId: "guest:old-1",
      savedAt: 1700000000000,
      entries: { "tic-tac-toe:language": "x".repeat(limit) },
    });
    expect(oversizedValid.length).toBeGreaterThan(limit);
    expect(() => parseProgressBackup(oversizedValid)).not.toThrow();
    expect(parseProgressBackup(oversizedValid)).toBeNull();
  });

  it("returns null on a corrupted checksum, a truncated code and a foreign string", () => {
    const { storage } = memoryStorage({ "tic-tac-toe:language": "es" });
    const code = createProgressBackup(storage);
    const last = code[code.length - 1];
    const corrupted = `${code.slice(0, -1)}${last === "0" ? "1" : "0"}`;
    expect(parseProgressBackup(corrupted)).toBeNull();
    expect(parseProgressBackup(code.slice(0, Math.floor(code.length / 2)))).toBeNull();
    expect(parseProgressBackup("hello world")).toBeNull();
    expect(parseProgressBackup("")).toBeNull();
    expect(parseProgressBackup(`TTT2.${code.split(".")[1]}.${code.split(".")[2]}`)).toBeNull();
  });

  it("returns null on bad base64url and non-JSON payloads", () => {
    expect(parseProgressBackup(`TTT1.!!!invalid!!!.${checksumOf("!!!invalid!!!")}`)).toBeNull();
    expect(parseProgressBackup(craftCode("not an object"))).toBeNull();
    const notJsonPayload = encodePayload("{oops");
    expect(parseProgressBackup(`TTT1.${notJsonPayload}.${checksumOf(notJsonPayload)}`)).toBeNull();
  });

  it("returns null on a version other than 1, non-string values and foreign or transient keys", () => {
    const base = { guestId: "guest:old-1", savedAt: 1700000000000 };
    expect(
      parseProgressBackup(craftCode({ ...base, v: 2, entries: {} })),
    ).toBeNull();
    expect(
      parseProgressBackup(
        craftCode({ ...base, v: 1, entries: { "tic-tac-toe:language": 42 } }),
      ),
    ).toBeNull();
    expect(
      parseProgressBackup(craftCode({ ...base, v: 1, entries: { "other-app:x": "1" } })),
    ).toBeNull();
    expect(
      parseProgressBackup(
        craftCode({ ...base, v: 1, entries: { "tic-tac-toe:online-session": "{}" } }),
      ),
    ).toBeNull();
  });

  it("never throws on hostile storage", () => {
    const hostile: Storage = {
      get length(): number {
        throw new Error("denied");
      },
      clear: () => undefined,
      getItem: () => {
        throw new Error("denied");
      },
      key: () => null,
      removeItem: () => undefined,
      setItem: () => undefined,
    };
    expect(() => createProgressBackup(hostile)).not.toThrow();
    const parsed = parseProgressBackup(createProgressBackup(hostile));
    expect(parsed?.entries).toEqual({});
  });
});

describe("planProgressRestore and applyProgressRestore", () => {
  it("re-keys per-guest keys to the importing guest and skips the identity keys", () => {
    const source = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:displayName": "Old Name",
      "tic-tac-toe:stats:guest:old-1": '{"wins":9}',
      "tic-tac-toe:challenge-best:guest:old-1": "5",
      "tic-tac-toe:preferences": '{"theme":"light"}',
    });
    const backup = parseProgressBackup(createProgressBackup(source.storage));
    expect(backup).not.toBeNull();
    if (!backup) return;
    const plan = planProgressRestore(backup, "guest:new-2");
    expect(plan.skipped).toContain("tic-tac-toe:guestId");
    expect(plan.skipped).toContain("tic-tac-toe:displayName");

    const target = memoryStorage({
      "tic-tac-toe:guestId": "guest:new-2",
      "tic-tac-toe:displayName": "New Name",
    });
    expect(applyProgressRestore(target.storage, plan)).toBe(true);
    expect(target.storage.getItem("tic-tac-toe:stats:guest:new-2")).toBe('{"wins":9}');
    expect(target.storage.getItem("tic-tac-toe:stats:guest:old-1")).toBeNull();
    expect(target.storage.getItem("tic-tac-toe:challenge-best:guest:new-2")).toBe("5");
    expect(target.storage.getItem("tic-tac-toe:preferences")).toBe('{"theme":"light"}');
    expect(target.storage.getItem("tic-tac-toe:guestId")).toBe("guest:new-2");
    expect(target.storage.getItem("tic-tac-toe:displayName")).toBe("New Name");
  });

  it("keeps per-guest keys as they are when the backup carries no guest id", () => {
    const plan = planProgressRestore(
      {
        v: 1,
        guestId: "",
        savedAt: 1700000000000,
        entries: { "tic-tac-toe:stats:guest:old-1": '{"wins":1}' },
      },
      "guest:new-2",
    );
    const target = memoryStorage();
    expect(applyProgressRestore(target.storage, plan)).toBe(true);
    expect(target.storage.getItem("tic-tac-toe:stats:guest:old-1")).toBe('{"wins":1}');
  });

  it("rolls back earlier writes when a setItem throws mid-apply", () => {
    const target = memoryStorage({
      "tic-tac-toe:preferences": '{"theme":"dark"}',
      "tic-tac-toe:guestId": "guest:new-2",
    });
    let setCalls = 0;
    const baseSetItem = target.storage.setItem.bind(target.storage);
    target.storage.setItem = (key: string, value: string) => {
      setCalls += 1;
      if (setCalls === 2) throw new Error("quota exceeded");
      baseSetItem(key, value);
    };
    const plan = planProgressRestore(
      {
        v: 1,
        guestId: "guest:old-1",
        savedAt: 1700000000000,
        entries: {
          "tic-tac-toe:preferences": '{"theme":"light"}',
          "tic-tac-toe:stats:guest:old-1": '{"wins":9}',
          "tic-tac-toe:language": "es",
        },
      },
      "guest:new-2",
    );
    expect(applyProgressRestore(target.storage, plan)).toBe(false);
    expect(target.storage.getItem("tic-tac-toe:preferences")).toBe('{"theme":"dark"}');
    expect(target.storage.getItem("tic-tac-toe:stats:guest:new-2")).toBeNull();
    expect(target.storage.getItem("tic-tac-toe:language")).toBeNull();
    expect(target.storage.getItem("tic-tac-toe:guestId")).toBe("guest:new-2");
  });

  it("removes a newly written key again when a later write rolls back", () => {
    const target = memoryStorage();
    let setCalls = 0;
    const baseSetItem = target.storage.setItem.bind(target.storage);
    target.storage.setItem = (key: string, value: string) => {
      setCalls += 1;
      if (setCalls === 2) throw new Error("quota exceeded");
      baseSetItem(key, value);
    };
    const plan = planProgressRestore(
      {
        v: 1,
        guestId: "guest:old-1",
        savedAt: 1700000000000,
        entries: {
          "tic-tac-toe:language": "es",
          "tic-tac-toe:preferences": '{"theme":"light"}',
        },
      },
      "guest:new-2",
    );
    expect(applyProgressRestore(target.storage, plan)).toBe(false);
    expect(target.storage.getItem("tic-tac-toe:language")).toBeNull();
    expect(target.storage.getItem("tic-tac-toe:preferences")).toBeNull();
  });
});
