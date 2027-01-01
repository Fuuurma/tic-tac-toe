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

export const PROGRESS_KEY_PREFIX = "tic-tac-toe:";

export const PROGRESS_BACKUP_MAX_LENGTH = 262_144;

export const TRANSIENT_PROGRESS_KEYS: readonly string[] = [
  "tic-tac-toe:online-session",
  "tic-tac-toe:host-snapshot",
  "tic-tac-toe:local-game-snapshot",
  USAGE_QUEUE_STORAGE_KEY,
];

const NON_TRANSFERABLE_PROGRESS_KEYS: ReadonlySet<string> = new Set([
  SUPPORTER_STORAGE_KEY,
  SUPPORTER_THEME_STORAGE_KEY,
  SUPPORTER_ACTIVE_PACK_STORAGE_KEY,
  USAGE_BATCH_SEQ_STORAGE_KEY,
]);

export type ProgressBackup = {
  v: 1;
  guestId: string;
  savedAt: number;
  entries: Record<string, string>;
};

export type ProgressRestoreWrite = {
  key: string;
  value: string;
};

export type ProgressRestorePlan = {
  writes: ProgressRestoreWrite[];
  skipped: string[];
};

const HEADER = "TTT1";
const GUEST_ID_KEY = "tic-tac-toe:guestId";
const DISPLAY_NAME_KEY = "tic-tac-toe:displayName";
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const CHECKSUM_PATTERN = /^[0-9a-f]{8}$/;

function checksumOf(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function encodeUtf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64UrlToUtf8(payload: string): string {
  if (!BASE64URL_PATTERN.test(payload) || payload.length % 4 === 1) {
    throw new Error("invalid base64url");
  }
  let base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i) & 0xff;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function encodeBackup(backup: ProgressBackup): string {
  const payload = encodeUtf8ToBase64Url(JSON.stringify(backup));
  return `${HEADER}.${payload}.${checksumOf(payload)}`;
}

function safeGetItem(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function createProgressBackup(storage: Storage): string {
  try {
    const entries: Record<string, string> = {};
    try {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== null) keys.push(key);
      }
      keys.sort();
      for (const key of keys) {
        if (!key.startsWith(PROGRESS_KEY_PREFIX)) continue;
        if (TRANSIENT_PROGRESS_KEYS.includes(key)) continue;
        if (key === USAGE_CONSENT_STORAGE_KEY) continue;
        if (NON_TRANSFERABLE_PROGRESS_KEYS.has(key)) continue;
        const value = safeGetItem(storage, key);
        if (typeof value === "string") entries[key] = value;
      }
    } catch {
      for (const key of Object.keys(entries)) {
        delete entries[key];
      }
    }
    const guestId = safeGetItem(storage, GUEST_ID_KEY) ?? "";
    return encodeBackup({ v: 1, guestId, savedAt: Date.now(), entries });
  } catch {
    try {
      return encodeBackup({ v: 1, guestId: "", savedAt: Date.now(), entries: {} });
    } catch {
      return `${HEADER}..00000000`;
    }
  }
}

export function parseProgressBackup(code: string): ProgressBackup | null {
  try {
    if (typeof code !== "string") return null;
    if (code.length > PROGRESS_BACKUP_MAX_LENGTH) return null;
    const stripped = code.replace(/\s+/g, "");
    if (stripped.length > PROGRESS_BACKUP_MAX_LENGTH) return null;
    const parts = stripped.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, checksum] = parts;
    if (header !== HEADER) return null;
    if (!CHECKSUM_PATTERN.test(checksum)) return null;
    if (checksumOf(payload) !== checksum) return null;
    const json = decodeBase64UrlToUtf8(payload);
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.v !== 1) return null;
    const rawEntries = record.entries;
    if (typeof rawEntries !== "object" || rawEntries === null || Array.isArray(rawEntries)) {
      return null;
    }
    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawEntries as Record<string, unknown>)) {
      if (!key.startsWith(PROGRESS_KEY_PREFIX)) return null;
      if (key === USAGE_CONSENT_STORAGE_KEY) continue;
      if (NON_TRANSFERABLE_PROGRESS_KEYS.has(key)) continue;
      if (TRANSIENT_PROGRESS_KEYS.includes(key)) return null;
      if (typeof value !== "string") return null;
      entries[key] = value;
    }
    const guestId = typeof record.guestId === "string" ? record.guestId : "";
    const savedAt = typeof record.savedAt === "number" && Number.isFinite(record.savedAt)
      ? record.savedAt
      : 0;
    return { v: 1, guestId, savedAt, entries };
  } catch {
    return null;
  }
}

export function planProgressRestore(
  backup: ProgressBackup,
  targetGuestId: string,
): ProgressRestorePlan {
  const writes: ProgressRestoreWrite[] = [];
  const skipped: string[] = [];
  const sourceGuestId = typeof backup?.guestId === "string" ? backup.guestId : "";
  const entries = backup?.entries ?? {};
  const guestSuffix = sourceGuestId ? `:${sourceGuestId}` : null;
  for (const [key, value] of Object.entries(entries)) {
    if (
      key === GUEST_ID_KEY ||
      key === DISPLAY_NAME_KEY ||
      key === USAGE_CONSENT_STORAGE_KEY ||
      NON_TRANSFERABLE_PROGRESS_KEYS.has(key)
    ) {
      skipped.push(key);
      continue;
    }
    let targetKey = key;
    if (
      guestSuffix !== null &&
      sourceGuestId !== targetGuestId &&
      key.length > guestSuffix.length &&
      key.endsWith(guestSuffix)
    ) {
      targetKey = `${key.slice(0, key.length - sourceGuestId.length)}${targetGuestId}`;
    }
    writes.push({ key: targetKey, value });
  }
  return { writes, skipped };
}

function planWrites(plan: ProgressRestorePlan): ProgressRestoreWrite[] {
  const raw: unknown = (plan as ProgressRestorePlan | null)?.writes;
  if (Array.isArray(raw)) {
    const writes: ProgressRestoreWrite[] = [];
    for (const item of raw as Array<Partial<ProgressRestoreWrite>>) {
      if (item && typeof item.key === "string" && typeof item.value === "string") {
        writes.push({ key: item.key, value: item.value });
      }
    }
    return writes;
  }
  if (typeof raw === "object" && raw !== null) {
    const writes: ProgressRestoreWrite[] = [];
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "string") writes.push({ key, value });
    }
    return writes;
  }
  return [];
}

export function applyProgressRestore(storage: Storage, plan: ProgressRestorePlan): boolean {
  const written: string[] = [];
  const previousByKey = new Map<string, string | null>();
  try {
    const writes = planWrites(plan);
    for (const write of writes) {
      if (!previousByKey.has(write.key)) {
        previousByKey.set(write.key, storage.getItem(write.key));
      }
    }
    for (const write of writes) {
      storage.setItem(write.key, write.value);
      if (!written.includes(write.key)) written.push(write.key);
    }
    return true;
  } catch {
    for (const key of written) {
      const previous = previousByKey.get(key) ?? null;
      try {
        if (previous === null) {
          storage.removeItem(key);
        } else {
          storage.setItem(key, previous);
        }
      } catch {
        continue;
      }
    }
    return false;
  }
}
