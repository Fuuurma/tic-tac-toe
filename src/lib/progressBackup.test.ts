import { describe, expect, it } from "vitest";
import {
  PROGRESS_BACKUP_MAX_LENGTH,
  PROGRESS_KEY_PREFIX,
  TRANSIENT_PROGRESS_KEYS,
  applyProgressRestore,
  createProgressBackup,
  parseProgressBackup,
  planProgressRestore,
  type ProgressBackup,
} from "./progressBackup";
import {
  SUPPORTER_ACTIVE_PACK_STORAGE_KEY,
  SUPPORTER_STORAGE_KEY,
  SUPPORTER_THEME_STORAGE_KEY,
} from "./supporterPacks";
import {
  USAGE_BATCH_SEQ_STORAGE_KEY,
  USAGE_CONSENT_STORAGE_KEY,
  USAGE_QUEUE_STORAGE_KEY,
} from "./usageCounter";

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

function decodePayload(payload: string): unknown {
  let base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i) & 0xff;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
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

  it("excludes the usage outbox so pending events and batch sequence are never transferred", () => {
    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:usage-queue:v1": JSON.stringify({
        v: 1,
        batchSeq: 7,
        queue: ["daily_puzzle_solved"],
        pending: { counts: { app_started: 2 } },
      }),
      "tic-tac-toe:language": "es",
    });
    const parsed = parseProgressBackup(createProgressBackup(storage));
    expect(parsed?.entries).toEqual({
      "tic-tac-toe:guestId": "guest:old-1",
      "tic-tac-toe:language": "es",
    });
  });

  it("omits the usage consent key from new exports for both consent values", () => {
    for (const consent of ["usage_opted_in", "usage_opted_out"]) {
      const { storage } = memoryStorage({
        "tic-tac-toe:guestId": "guest:old-1",
        [USAGE_CONSENT_STORAGE_KEY]: consent,
        "tic-tac-toe:language": "es",
      });
      const code = createProgressBackup(storage);
      const raw = decodePayload(code.split(".")[1]) as ProgressBackup;
      expect(raw.entries).not.toHaveProperty(USAGE_CONSENT_STORAGE_KEY);
      const parsed = parseProgressBackup(code);
      expect(parsed?.entries).not.toHaveProperty(USAGE_CONSENT_STORAGE_KEY);
      expect(parsed?.entries["tic-tac-toe:language"]).toBe("es");
    }
  });

  it("omits supporter entitlement and usage batch-sequence keys from new exports", () => {
    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
      [SUPPORTER_STORAGE_KEY]: '{"v":1,"packs":["premium-themes"]}',
      [SUPPORTER_THEME_STORAGE_KEY]: "ocean",
      [SUPPORTER_ACTIVE_PACK_STORAGE_KEY]: "premium-themes",
      [USAGE_BATCH_SEQ_STORAGE_KEY]: "7",
      "tic-tac-toe:language": "es",
    });
    const code = createProgressBackup(storage);
    const raw = decodePayload(code.split(".")[1]) as ProgressBackup;
    expect(raw.entries).not.toHaveProperty(SUPPORTER_STORAGE_KEY);
    expect(raw.entries).not.toHaveProperty(SUPPORTER_THEME_STORAGE_KEY);
    expect(raw.entries).not.toHaveProperty(SUPPORTER_ACTIVE_PACK_STORAGE_KEY);
    expect(raw.entries).not.toHaveProperty(USAGE_BATCH_SEQ_STORAGE_KEY);
    const parsed = parseProgressBackup(code);
    expect(parsed?.entries).not.toHaveProperty(SUPPORTER_STORAGE_KEY);
    expect(parsed?.entries).not.toHaveProperty(SUPPORTER_THEME_STORAGE_KEY);
    expect(parsed?.entries).not.toHaveProperty(SUPPORTER_ACTIVE_PACK_STORAGE_KEY);
    expect(parsed?.entries).not.toHaveProperty(USAGE_BATCH_SEQ_STORAGE_KEY);
    expect(parsed?.entries["tic-tac-toe:language"]).toBe("es");
  });

  it("drops a consent entry from an otherwise valid legacy code but keeps legitimate records", () => {
    for (const consent of ["usage_opted_in", "usage_opted_out"]) {
      const parsed = parseProgressBackup(
        craftCode({
          v: 1,
          guestId: "guest:old-1",
          savedAt: 1700000000000,
          entries: {
            [USAGE_CONSENT_STORAGE_KEY]: consent,
            "tic-tac-toe:stats:guest:old-1": '{"wins":3}',
            "tic-tac-toe:language": "es",
          },
        }),
      );
      expect(parsed).not.toBeNull();
      expect(parsed?.entries).toEqual({
        "tic-tac-toe:stats:guest:old-1": '{"wins":3}',
        "tic-tac-toe:language": "es",
      });
    }
  });

  it("drops supporter and batch-sequence entries from a crafted code but keeps legitimate records", () => {
    const parsed = parseProgressBackup(
      craftCode({
        v: 1,
        guestId: "guest:old-1",
        savedAt: 1700000000000,
        entries: {
          [SUPPORTER_STORAGE_KEY]: '{"v":1,"packs":["premium-themes"]}',
          [SUPPORTER_THEME_STORAGE_KEY]: "ocean",
          [SUPPORTER_ACTIVE_PACK_STORAGE_KEY]: "premium-themes",
          [USAGE_BATCH_SEQ_STORAGE_KEY]: "7",
          "tic-tac-toe:stats:guest:old-1": '{"wins":3}',
          "tic-tac-toe:language": "es",
        },
      }),
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.entries).toEqual({
      "tic-tac-toe:stats:guest:old-1": '{"wins":3}',
      "tic-tac-toe:language": "es",
    });
  });

  it("still rejects a legacy code that also carries transient session state", () => {
    const parsed = parseProgressBackup(
      craftCode({
        v: 1,
        guestId: "guest:old-1",
        savedAt: 1700000000000,
        entries: {
          [USAGE_CONSENT_STORAGE_KEY]: "usage_opted_in",
          "tic-tac-toe:online-session": "{}",
          "tic-tac-toe:language": "es",
        },
      }),
    );
    expect(parsed).toBeNull();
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

  it("never plans a consent write even when a supplied backup carries the key", () => {
    const plan = planProgressRestore(
      {
        v: 1,
        guestId: "guest:old-1",
        savedAt: 1700000000000,
        entries: {
          [USAGE_CONSENT_STORAGE_KEY]: "usage_opted_in",
          "tic-tac-toe:stats:guest:old-1": '{"wins":9}',
          "tic-tac-toe:language": "es",
        },
      },
      "guest:new-2",
    );
    expect(plan.writes).toEqual([
      { key: "tic-tac-toe:stats:guest:new-2", value: '{"wins":9}' },
      { key: "tic-tac-toe:language", value: "es" },
    ]);
    expect(plan.skipped).toContain(USAGE_CONSENT_STORAGE_KEY);
  });

  it("never plans writes for supporter entitlement or batch-sequence keys even when a supplied backup carries them", () => {
    const plan = planProgressRestore(
      {
        v: 1,
        guestId: "guest:old-1",
        savedAt: 1700000000000,
        entries: {
          [SUPPORTER_STORAGE_KEY]: '{"v":1,"packs":["premium-themes"]}',
          [SUPPORTER_THEME_STORAGE_KEY]: "ocean",
          [SUPPORTER_ACTIVE_PACK_STORAGE_KEY]: "premium-themes",
          [USAGE_BATCH_SEQ_STORAGE_KEY]: "7",
          "tic-tac-toe:stats:guest:old-1": '{"wins":9}',
          "tic-tac-toe:language": "es",
        },
      },
      "guest:new-2",
    );
    expect(plan.writes).toEqual([
      { key: "tic-tac-toe:stats:guest:new-2", value: '{"wins":9}' },
      { key: "tic-tac-toe:language", value: "es" },
    ]);
    expect(plan.skipped).toContain(SUPPORTER_STORAGE_KEY);
    expect(plan.skipped).toContain(SUPPORTER_THEME_STORAGE_KEY);
    expect(plan.skipped).toContain(SUPPORTER_ACTIVE_PACK_STORAGE_KEY);
    expect(plan.skipped).toContain(USAGE_BATCH_SEQ_STORAGE_KEY);
  });

  it.each([
    { source: "usage_opted_in", targetConsent: null },
    { source: "usage_opted_in", targetConsent: "usage_opted_out" },
    { source: "usage_opted_in", targetConsent: "usage_opted_in" },
    { source: "usage_opted_out", targetConsent: null },
    { source: "usage_opted_out", targetConsent: "usage_opted_out" },
    { source: "usage_opted_out", targetConsent: "usage_opted_in" },
  ])(
    "restore of a $source backup into consent=$targetConsent leaves the target's choice untouched",
    ({ source, targetConsent }) => {
      const pendingOutbox = JSON.stringify({
        v: 1,
        batchSeq: 3,
        queue: ["daily_puzzle_solved"],
        pending: { counts: { app_started: 1 } },
      });
      const code = craftCode({
        v: 1,
        guestId: "guest:old-1",
        savedAt: 1700000000000,
        entries: {
          [USAGE_CONSENT_STORAGE_KEY]: source,
          "tic-tac-toe:stats:guest:old-1": '{"wins":9}',
          "tic-tac-toe:language": "es",
        },
      });
      const backup = parseProgressBackup(code);
      expect(backup).not.toBeNull();
      if (!backup) return;
      const plan = planProgressRestore(backup, "guest:new-2");
      expect(plan.writes).toEqual([
        { key: "tic-tac-toe:stats:guest:new-2", value: '{"wins":9}' },
        { key: "tic-tac-toe:language", value: "es" },
      ]);

      const initial: Record<string, string> = {
        "tic-tac-toe:guestId": "guest:new-2",
        "tic-tac-toe:stats:guest:new-2": '{"wins":1}',
        [USAGE_QUEUE_STORAGE_KEY]: pendingOutbox,
      };
      if (targetConsent !== null) {
        initial[USAGE_CONSENT_STORAGE_KEY] = targetConsent;
      }
      const target = memoryStorage(initial);
      expect(applyProgressRestore(target.storage, plan)).toBe(true);
      expect(target.storage.getItem(USAGE_CONSENT_STORAGE_KEY)).toBe(targetConsent);
      expect(target.storage.getItem(USAGE_QUEUE_STORAGE_KEY)).toBe(pendingOutbox);
      expect(target.storage.getItem("tic-tac-toe:stats:guest:new-2")).toBe('{"wins":9}');
      expect(target.storage.getItem("tic-tac-toe:language")).toBe("es");
      expect(target.storage.getItem("tic-tac-toe:guestId")).toBe("guest:new-2");
    },
  );
});
