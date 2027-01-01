import { getBrowserStorage } from "./storage";

export const USAGE_EVENTS = [
  "usage_opted_in",
  "usage_opted_out",
  "app_started",
  "challenge_link_opened",
  "play_link_opened",
  "play_link_sent",
  "daily_puzzle_started",
  "daily_puzzle_solved",
  "daily_variant_started",
  "gauntlet_started",
  "rival_round_finished",
  "replay_opened",
  "transfer_code_exported",
  "transfer_code_imported",
  "compass_opened",
  "tournament_started",
  "championship_started",
  "drill_solved",
  "puzzle_rush_started",
] as const;

export type UsageEvent = (typeof USAGE_EVENTS)[number];

export const USAGE_QUEUE_LIMIT = 200;
export const USAGE_QUEUE_STORAGE_KEY = "tic-tac-toe:usage-queue:v1";
export const USAGE_CONSENT_STORAGE_KEY = "tic-tac-toe:usage-consent";
export const USAGE_BATCH_SEQ_STORAGE_KEY = "tic-tac-toe:usage-batch-seq";

export type UsageEventCounts = Readonly<Partial<Record<UsageEvent, number>>>;

export type UsageFlushTransport = (
  counts: UsageEventCounts,
  context: { batchId: string },
) => Promise<void> | void;

export interface UsageCounterOptions {
  storage?: Storage | null;
  isEnabled?: () => boolean;
}

export interface UsageCounter {
  record(name: UsageEvent): void;
  flush(transport: UsageFlushTransport): Promise<void>;
}

const USAGE_EVENT_SET: ReadonlySet<string> = new Set(USAGE_EVENTS);

const isUsageEvent = (value: unknown): value is UsageEvent =>
  typeof value === "string" && USAGE_EVENT_SET.has(value);

const readQueue = (storage: Storage | null): UsageEvent[] => {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(USAGE_QUEUE_STORAGE_KEY);
  } catch {
    return [];
  }
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const queue: UsageEvent[] = [];
  for (const value of parsed) {
    if (!isUsageEvent(value)) return [];
    queue.push(value);
  }
  return queue.slice(-USAGE_QUEUE_LIMIT);
};

const writeQueue = (
  storage: Storage | null,
  queue: readonly UsageEvent[],
): void => {
  if (!storage) return;
  try {
    storage.setItem(USAGE_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  } catch {
    return;
  }
};

const countEvents = (queue: readonly UsageEvent[]): UsageEventCounts => {
  const counts: Partial<Record<UsageEvent, number>> = {};
  for (const name of queue) {
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
};

const dropAcknowledged = (
  queue: readonly UsageEvent[],
  sent: UsageEventCounts,
): UsageEvent[] => {
  const budgets = new Map<UsageEvent, number>();
  for (const name of USAGE_EVENTS) {
    const count = sent[name];
    if (count !== undefined && count > 0) budgets.set(name, count);
  }
  if (budgets.size === 0) return [...queue];
  const remaining: UsageEvent[] = [];
  for (const name of queue) {
    const budget = budgets.get(name);
    if (budget !== undefined && budget > 0) {
      budgets.set(name, budget - 1);
    } else {
      remaining.push(name);
    }
  }
  return remaining;
};

const serializeCounts = (counts: UsageEventCounts): string => {
  const parts: string[] = [];
  for (const name of USAGE_EVENTS) {
    const count = counts[name];
    if (count !== undefined && count > 0) parts.push(`${name}:${count}`);
  }
  return parts.join(",");
};

const hashCounts = (counts: UsageEventCounts): string => {
  const payload = serializeCounts(counts);
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
};

const readBatchSeq = (storage: Storage | null): number | null => {
  if (!storage) return null;
  try {
    const raw = storage.getItem(USAGE_BATCH_SEQ_STORAGE_KEY);
    if (raw === null) return 0;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0 || !Number.isSafeInteger(value))
      return 0;
    return value;
  } catch {
    return null;
  }
};

const writeBatchSeq = (storage: Storage | null, value: number): void => {
  if (!storage) return;
  try {
    storage.setItem(USAGE_BATCH_SEQ_STORAGE_KEY, String(value));
  } catch {
    return;
  }
};

const buildBatchId = (counts: UsageEventCounts, seq: number | null): string => {
  const hash = hashCounts(counts);
  return seq === null ? hash : `${seq}:${hash}`;
};

export function createUsageCounter(
  options: UsageCounterOptions = {},
): UsageCounter {
  const storage =
    options.storage === undefined ? getBrowserStorage() : options.storage;
  const isEnabled = options.isEnabled ?? (() => false);
  let inFlight: Promise<void> | null = null;
  return {
    record(name: UsageEvent): void {
      if (!isEnabled() || !isUsageEvent(name)) return;
      const queue = readQueue(storage);
      queue.push(name);
      if (queue.length > USAGE_QUEUE_LIMIT) {
        queue.splice(0, queue.length - USAGE_QUEUE_LIMIT);
      }
      writeQueue(storage, queue);
    },
    flush(transport: UsageFlushTransport): Promise<void> {
      if (inFlight !== null) return inFlight;
      const snapshot = readQueue(storage);
      if (snapshot.length === 0) return Promise.resolve();
      const counts = countEvents(snapshot);
      const seq = readBatchSeq(storage);
      const batchId = buildBatchId(counts, seq);
      const delivery = (async () => {
        await Promise.resolve();
        try {
          await transport({ ...counts }, { batchId });
        } catch {
          return;
        }
        writeQueue(storage, dropAcknowledged(readQueue(storage), counts));
        if (seq !== null) writeBatchSeq(storage, seq + 1);
      })();
      inFlight = delivery.finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}

const USAGE_OPTED_IN_VALUE = "usage_opted_in";
const USAGE_OPTED_OUT_VALUE = "usage_opted_out";

const readUsageConsent = (storage: Storage | null): boolean => {
  if (!storage) return false;
  try {
    return storage.getItem(USAGE_CONSENT_STORAGE_KEY) === USAGE_OPTED_IN_VALUE;
  } catch {
    return false;
  }
};

const writeUsageConsent = (storage: Storage | null, value: string): void => {
  if (!storage) return;
  try {
    storage.setItem(USAGE_CONSENT_STORAGE_KEY, value);
  } catch {
    return;
  }
};

export function isUsageOptedIn(): boolean {
  return readUsageConsent(getBrowserStorage());
}

export const USAGE_FLUSH_TIMEOUT_MS = 10_000;

export function createUsagePostTransport(
  timeoutMs: number = USAGE_FLUSH_TIMEOUT_MS,
): UsageFlushTransport {
  return async (counts, context) => {
    const baseUrl = import.meta.env.VITE_MATCHMAKING_URL?.trim().replace(/\/+$/, "");
    if (!baseUrl) throw new Error("Usage counts endpoint is not configured");
    const response = await fetch(`${baseUrl}/usage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Usage-Batch-Id": context.batchId,
      },
      body: JSON.stringify(counts),
      keepalive: true,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Usage flush failed: ${response.status}`);
  };
}

const postUsageCounts: UsageFlushTransport = createUsagePostTransport();

let usageCounterSingleton: UsageCounter | null = null;
let usageFlushOnPageHide: (() => void) | null = null;
let usageFlushOnVisibilityChange: (() => void) | null = null;

function installUsageFlushListeners(): void {
  if (usageFlushOnPageHide !== null || typeof window === "undefined") return;
  usageFlushOnPageHide = () => {
    void flushUsage();
  };
  usageFlushOnVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      void flushUsage();
    }
  };
  window.addEventListener("pagehide", usageFlushOnPageHide);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", usageFlushOnVisibilityChange);
  }
}

const getUsageCounterSingleton = (): UsageCounter => {
  if (usageCounterSingleton === null) {
    const storage = getBrowserStorage();
    usageCounterSingleton = createUsageCounter({
      storage,
      isEnabled: () => readUsageConsent(storage),
    });
    installUsageFlushListeners();
  }
  return usageCounterSingleton;
};

export function recordUsage(name: UsageEvent): void {
  getUsageCounterSingleton().record(name);
}

export async function flushUsage(
  transport: UsageFlushTransport = postUsageCounts,
): Promise<void> {
  try {
    await getUsageCounterSingleton().flush(transport);
  } catch {
    return;
  }
}

export function setUsageOptedIn(enabled: boolean): void {
  const storage = getBrowserStorage();
  if (enabled) {
    writeUsageConsent(storage, USAGE_OPTED_IN_VALUE);
    recordUsage("usage_opted_in");
    return;
  }
  recordUsage("usage_opted_out");
  writeUsageConsent(storage, USAGE_OPTED_OUT_VALUE);
}

export function resetUsageCounterForTests(): void {
  if (typeof window !== "undefined" && usageFlushOnPageHide !== null) {
    window.removeEventListener("pagehide", usageFlushOnPageHide);
  }
  if (typeof document !== "undefined" && usageFlushOnVisibilityChange !== null) {
    document.removeEventListener("visibilitychange", usageFlushOnVisibilityChange);
  }
  usageFlushOnPageHide = null;
  usageFlushOnVisibilityChange = null;
  usageCounterSingleton = null;
}
