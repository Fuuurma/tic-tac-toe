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

export type UsageEventCounts = Readonly<Partial<Record<UsageEvent, number>>>;

export type UsageFlushTransport = (
  counts: UsageEventCounts,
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
      const delivery = (async () => {
        await Promise.resolve();
        try {
          await transport({ ...counts });
        } catch {
          return;
        }
        writeQueue(storage, dropAcknowledged(readQueue(storage), counts));
      })();
      inFlight = delivery.finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}
