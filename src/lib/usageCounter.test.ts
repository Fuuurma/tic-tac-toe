"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  USAGE_EVENTS,
  USAGE_QUEUE_LIMIT,
  USAGE_FLUSH_TIMEOUT_MS,
  USAGE_QUEUE_STORAGE_KEY,
  USAGE_BATCH_SEQ_STORAGE_KEY,
  createUsageCounter,
  createUsagePostTransport,
  flushUsage,
  isUsageOptedIn,
  recordUsage,
  resetUsageCounterForTests,
  setUsageOptedIn,
  type UsageEvent,
  type UsageEventCounts,
  type UsageFlushTransport,
} from "./usageCounter";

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

const enabled = () => true;

const SPEC_EVENTS = [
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
];

type StoredUsageOutbox = {
  v: 1;
  batchSeq: number;
  queue: unknown[];
  pending: { counts: Record<string, number> } | null;
};

const storedOutbox = (data: Map<string, string>): StoredUsageOutbox => {
  const raw = data.get(USAGE_QUEUE_STORAGE_KEY);
  expect(raw).toBeDefined();
  return JSON.parse(raw as string) as StoredUsageOutbox;
};

const storedQueue = (data: Map<string, string>): unknown[] =>
  storedOutbox(data).queue;

const flushTransport = () =>
  vi.fn<UsageFlushTransport>(async (_counts: UsageEventCounts) => {});

describe("usage counter vocabulary", () => {
  it("exposes exactly the closed event union, cap, and storage key", () => {
    expect([...USAGE_EVENTS].sort()).toEqual([...SPEC_EVENTS].sort());
    expect(USAGE_EVENTS).toHaveLength(SPEC_EVENTS.length);
    expect(USAGE_QUEUE_LIMIT).toBe(200);
    expect(USAGE_QUEUE_STORAGE_KEY).toBe("tic-tac-toe:usage-queue:v1");
  });
});

describe("record", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("persists only event names under the single queue key", () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("app_started");
    counter.record("daily_puzzle_solved");
    expect(storedQueue(data)).toEqual([
      "app_started",
      "app_started",
      "daily_puzzle_solved",
    ]);
    expect(data.size).toBe(1);
  });

  it("is a no-op and persists nothing while the opt-in predicate is false", () => {
    const { storage, data } = fakeStorage();
    let optedIn = false;
    const counter = createUsageCounter({
      storage,
      isEnabled: () => optedIn,
    });
    counter.record("app_started");
    counter.record("usage_opted_in");
    expect(data.size).toBe(0);
    optedIn = true;
    counter.record("app_started");
    expect(storedQueue(data)).toEqual(["app_started"]);
  });

  it("defaults to disabled when no predicate is injected", () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage });
    counter.record("app_started");
    expect(data.size).toBe(0);
  });

  it("ignores names outside the closed union at runtime", () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("not_an_event" as UsageEvent);
    counter.record("app_started");
    expect(storedQueue(data)).toEqual(["app_started"]);
  });

  it("evicts the oldest entries once the queue passes the cap", () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    for (let i = 0; i < USAGE_QUEUE_LIMIT; i += 1) {
      counter.record("app_started");
    }
    counter.record("replay_opened");
    const queue = storedQueue(data);
    expect(queue).toHaveLength(USAGE_QUEUE_LIMIT);
    expect(queue[queue.length - 1]).toBe("replay_opened");
    expect(queue.filter((name) => name === "app_started")).toHaveLength(
      USAGE_QUEUE_LIMIT - 1,
    );
  });

  it("uses the browser storage by default so events survive a reload", async () => {
    const counter = createUsageCounter({ isEnabled: enabled });
    counter.record("app_started");
    expect(JSON.parse(localStorage.getItem(USAGE_QUEUE_STORAGE_KEY) as string)).toEqual({
      v: 1,
      batchSeq: 0,
      queue: ["app_started"],
      pending: null,
    });
    const reloaded = createUsageCounter({ isEnabled: enabled });
    const transport = flushTransport();
    await reloaded.flush(transport);
    expect(transport).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });
});

describe("stored queue integrity", () => {
  it("reads corrupt or hostile stored JSON as an empty queue", async () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    const hostilePayloads = [
      "not json",
      "",
      "{}",
      "42",
      "null",
      '"text"',
      "[1,2,3]",
      '["bogus_event_name"]',
      '["app_started",42]',
      '[{"name":"app_started"}]',
      '["app_started","replay_opened",null]',
      '["app_started","app_started",{"nested":true}]',
      JSON.stringify({ v: 2, batchSeq: 0, queue: ["app_started"], pending: null }),
      JSON.stringify({ v: 1, batchSeq: 1.5, queue: ["app_started"], pending: null }),
      JSON.stringify({ v: 1, batchSeq: -1, queue: ["app_started"], pending: null }),
      JSON.stringify({
        v: 1,
        batchSeq: Number.MAX_SAFE_INTEGER + 1,
        queue: ["app_started"],
        pending: null,
      }),
      JSON.stringify({ v: 1, batchSeq: "0", queue: ["app_started"], pending: null }),
      JSON.stringify({ v: 1, batchSeq: 0, queue: ["bogus_event_name"], pending: null }),
      JSON.stringify({ v: 1, batchSeq: 0, queue: ["app_started"] }),
      JSON.stringify({ v: 1, batchSeq: 0, queue: [], pending: { counts: {} } }),
      JSON.stringify({
        v: 1,
        batchSeq: 0,
        queue: [],
        pending: { counts: { bogus_event_name: 1 } },
      }),
      JSON.stringify({
        v: 1,
        batchSeq: 0,
        queue: [],
        pending: { counts: { app_started: 1.5 } },
      }),
      JSON.stringify({
        v: 1,
        batchSeq: 0,
        queue: [],
        pending: { counts: { app_started: 0 } },
      }),
      JSON.stringify({
        v: 1,
        batchSeq: 0,
        queue: [],
        pending: { counts: { app_started: -1 } },
      }),
      JSON.stringify({
        v: 1,
        batchSeq: 0,
        queue: [],
        pending: { counts: { app_started: USAGE_QUEUE_LIMIT + 1 } },
      }),
      JSON.stringify({
        v: 1,
        batchSeq: 0,
        queue: [],
        pending: {
          counts: { app_started: USAGE_QUEUE_LIMIT, replay_opened: 1 },
        },
      }),
      JSON.stringify({
        v: 1,
        batchSeq: 0,
        queue: [],
        pending: { counts: { app_started: "1" } },
      }),
    ];
    for (const raw of hostilePayloads) {
      data.set(USAGE_QUEUE_STORAGE_KEY, raw);
      const transport = flushTransport();
      await counter.flush(transport);
      expect(transport, raw).not.toHaveBeenCalled();
      counter.record("app_started");
      expect(storedQueue(data), raw).toEqual(["app_started"]);
    }
  });

  it("bounds an oversized but valid stored queue to the newest entries", async () => {
    const { storage, data } = fakeStorage();
    const oversized = [
      ...Array.from({ length: USAGE_QUEUE_LIMIT }, () => "app_started"),
      "replay_opened",
    ];
    data.set(USAGE_QUEUE_STORAGE_KEY, JSON.stringify(oversized));
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    const transport = flushTransport();
    await counter.flush(transport);
    expect(transport).toHaveBeenCalledWith(
      {
        app_started: USAGE_QUEUE_LIMIT - 1,
        replay_opened: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("never throws when storage reads or writes fail", async () => {
    const counter = createUsageCounter({
      storage: throwingStorage(),
      isEnabled: enabled,
    });
    expect(() => counter.record("app_started")).not.toThrow();
    const transport = flushTransport();
    await expect(counter.flush(transport)).resolves.toBeUndefined();
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("flush", () => {
  it("aggregates queued events into per-name counts and calls transport once", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("app_started");
    counter.record("replay_opened");
    counter.record("daily_puzzle_solved");
    const transport = flushTransport();
    await counter.flush(transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      {
        app_started: 2,
        replay_opened: 1,
        daily_puzzle_solved: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("does not call the transport when the queue is empty", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    const transport = flushTransport();
    await counter.flush(transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it("removes acknowledged events so a second flush sends nothing", async () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("app_started");
    const transport = flushTransport();
    await counter.flush(transport);
    expect(storedQueue(data)).toEqual([]);
    const second = flushTransport();
    await counter.flush(second);
    expect(second).not.toHaveBeenCalled();
  });

  it("keeps every event queued when the transport rejects", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("replay_opened");
    const failing = vi.fn<UsageFlushTransport>(() =>
      Promise.reject(new Error("offline")),
    );
    await expect(counter.flush(failing)).resolves.toBeUndefined();
    expect(failing).toHaveBeenCalledTimes(1);
    const retry = flushTransport();
    await counter.flush(retry);
    expect(retry).toHaveBeenCalledWith(
      { app_started: 1, replay_opened: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("keeps every event queued when the transport throws synchronously", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("daily_puzzle_solved");
    const throwing = vi.fn<UsageFlushTransport>(() => {
      throw new Error("sync failure");
    });
    await expect(counter.flush(throwing)).resolves.toBeUndefined();
    const retry = flushTransport();
    await counter.flush(retry);
    expect(retry).toHaveBeenCalledWith(
      { daily_puzzle_solved: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("keeps events recorded while the transport was in flight", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    const transport = vi.fn<UsageFlushTransport>(async () => {
      counter.record("replay_opened");
    });
    await counter.flush(transport);
    expect(transport).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    const next = flushTransport();
    await counter.flush(next);
    expect(next).toHaveBeenCalledWith(
      { replay_opened: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("is not corrupted when the transport mutates the counts it received", async () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("app_started");
    const mutating = vi.fn<UsageFlushTransport>((counts) => {
      (counts as Record<string, number | undefined>).app_started = 0;
      return Promise.resolve();
    });
    await counter.flush(mutating);
    expect(storedQueue(data)).toEqual([]);
  });

  it("delivers one batch when flushes overlap", async () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("replay_opened");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transport = vi.fn<UsageFlushTransport>(() => gate);
    const first = counter.flush(transport);
    const second = counter.flush(transport);
    release();
    await Promise.all([first, second]);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      {
        app_started: 1,
        replay_opened: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    expect(storedQueue(data)).toEqual([]);
  });

  it("sends events recorded during an overlapping flush on the next flush", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transport = vi.fn<UsageFlushTransport>(() => gate);
    const first = counter.flush(transport);
    const second = counter.flush(transport);
    counter.record("replay_opened");
    release();
    await Promise.all([first, second]);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    const next = flushTransport();
    await counter.flush(next);
    expect(next).toHaveBeenCalledWith(
      { replay_opened: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("coalesces a synchronous re-entrant flush from inside transport", async () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("replay_opened");
    let entered = false;
    let reentrant: Promise<void> | undefined;
    const transport = vi.fn<UsageFlushTransport>(() => {
      if (!entered) {
        entered = true;
        reentrant = counter.flush(transport);
      }
    });
    const first = counter.flush(transport);
    await expect(first).resolves.toBeUndefined();
    expect(reentrant).toBeDefined();
    await expect(reentrant).resolves.toBeUndefined();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      {
        app_started: 1,
        replay_opened: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    expect(storedQueue(data)).toEqual([]);
  });

  it("keeps the full batch queued when an overlapping flush's transport rejects", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("daily_puzzle_solved");
    const failing = vi.fn<UsageFlushTransport>(() =>
      Promise.reject(new Error("offline")),
    );
    const first = counter.flush(failing);
    const second = counter.flush(failing);
    await Promise.all([first, second]);
    expect(failing).toHaveBeenCalledTimes(1);
    const retry = flushTransport();
    await counter.flush(retry);
    expect(retry).toHaveBeenCalledWith(
      {
        app_started: 1,
        daily_puzzle_solved: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("failing-then-retrying flush delivers the same batchId", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("replay_opened");
    const failing = vi.fn<UsageFlushTransport>(() =>
      Promise.reject(new Error("offline")),
    );
    await counter.flush(failing);
    const retry = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(retry);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledTimes(1);
    const firstBatchId = failing.mock.calls[0]?.[1]?.batchId;
    const secondBatchId = retry.mock.calls[0]?.[1]?.batchId;
    expect(typeof firstBatchId).toBe("string");
    expect(firstBatchId).not.toBe("");
    expect(secondBatchId).toBe(firstBatchId);
  });

  it("after a successful flush, an identical-count batch delivers a different batchId", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("replay_opened");
    const first = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(first);
    counter.record("app_started");
    counter.record("replay_opened");
    const second = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(second);
    expect(first).toHaveBeenCalledWith(
      { app_started: 1, replay_opened: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    expect(second).toHaveBeenCalledWith(
      { app_started: 1, replay_opened: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    const firstBatchId = first.mock.calls[0]?.[1]?.batchId;
    const secondBatchId = second.mock.calls[0]?.[1]?.batchId;
    expect(firstBatchId).not.toBe(secondBatchId);
  });

  it("retries an unknown-outcome batch unchanged while later events wait for a new batch id", async () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    const failing = vi.fn<UsageFlushTransport>(() =>
      Promise.reject(new Error("outcome unknown")),
    );
    await counter.flush(failing);

    counter.record("replay_opened");
    expect(storedOutbox(data)).toEqual({
      v: 1,
      batchSeq: 0,
      queue: ["replay_opened"],
      pending: { counts: { app_started: 1 } },
    });
    const retry = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(retry);

    expect(retry).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    const firstBatchId = failing.mock.calls[0]?.[1]?.batchId;
    const retryBatchId = retry.mock.calls[0]?.[1]?.batchId;
    expect(retryBatchId).toBe(firstBatchId);
    expect(storedOutbox(data)).toEqual({
      v: 1,
      batchSeq: 1,
      queue: ["replay_opened"],
      pending: null,
    });

    const later = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(later);
    expect(later).toHaveBeenCalledWith(
      { replay_opened: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    const laterBatchId = later.mock.calls[0]?.[1]?.batchId;
    expect(laterBatchId).not.toBe(firstBatchId);
    expect(storedOutbox(data)).toEqual({
      v: 1,
      batchSeq: 2,
      queue: [],
      pending: null,
    });
  });

  it("preserves a pending batch across a reload before the retry", async () => {
    const { storage } = fakeStorage();
    const first = createUsageCounter({ storage, isEnabled: enabled });
    first.record("app_started");
    first.record("daily_puzzle_solved");
    const failing = vi.fn<UsageFlushTransport>(() =>
      Promise.reject(new Error("outcome unknown")),
    );
    await first.flush(failing);

    const reloaded = createUsageCounter({ storage, isEnabled: enabled });
    reloaded.record("replay_opened");
    const retry = vi.fn<UsageFlushTransport>(async () => {});
    await reloaded.flush(retry);

    expect(retry).toHaveBeenCalledWith(
      { app_started: 1, daily_puzzle_solved: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    expect(retry.mock.calls[0]?.[1]?.batchId).toBe(
      failing.mock.calls[0]?.[1]?.batchId,
    );
  });

  it("writes the pending batch before invoking the transport", async () => {
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("replay_opened");
    let staged: StoredUsageOutbox | undefined;
    const transport = vi.fn<UsageFlushTransport>(() => {
      staged = storedOutbox(data);
    });

    await counter.flush(transport);

    expect(transport).toHaveBeenCalledWith(
      { app_started: 1, replay_opened: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    expect(staged).toEqual({
      v: 1,
      batchSeq: 0,
      queue: [],
      pending: { counts: { app_started: 1, replay_opened: 1 } },
    });
  });

  it("concurrent flushes still share one in-flight delivery and one batchId", async () => {
    const { storage } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transport = vi.fn<UsageFlushTransport>(() => gate);
    const first = counter.flush(transport);
    const second = counter.flush(transport);
    release();
    await Promise.all([first, second]);
    expect(transport).toHaveBeenCalledTimes(1);
    const batchId = transport.mock.calls[0]?.[1]?.batchId;
    expect(typeof batchId).toBe("string");
    expect(batchId).not.toBe("");
  });

  it("does not invoke transport when the pending batch cannot be persisted first", async () => {
    const { storage, data } = fakeStorage();
    data.set(USAGE_QUEUE_STORAGE_KEY, JSON.stringify(["app_started"]));
    const deniedWrite: Storage = {
      ...storage,
      setItem: (key: string, value: string) => {
        if (key === USAGE_QUEUE_STORAGE_KEY) throw new Error("quota exceeded");
        data.set(key, value);
      },
    };
    const counter = createUsageCounter({ storage: deniedWrite, isEnabled: enabled });
    const transport = flushTransport();

    await expect(counter.flush(transport)).resolves.toBeUndefined();

    expect(transport).not.toHaveBeenCalled();
  });

  it("keeps a batch pending when the acknowledgement write fails, so identical counts never reuse its id", async () => {
    const { storage, data } = fakeStorage();
    let failAcknowledgement = true;
    const flaky: Storage = {
      ...storage,
      setItem: (key: string, value: string) => {
        if (key === USAGE_QUEUE_STORAGE_KEY && failAcknowledgement) {
          const parsed = JSON.parse(value) as StoredUsageOutbox;
          if (parsed.pending === null && parsed.batchSeq === 1) {
            failAcknowledgement = false;
            throw new Error("acknowledgement write failed");
          }
        }
        data.set(key, value);
      },
    };
    const counter = createUsageCounter({ storage: flaky, isEnabled: enabled });
    counter.record("app_started");
    const first = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(first);

    expect(storedOutbox(data)).toEqual({
      v: 1,
      batchSeq: 0,
      queue: [],
      pending: { counts: { app_started: 1 } },
    });

    counter.record("app_started");
    const retry = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(retry);
    expect(retry).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: first.mock.calls[0]?.[1]?.batchId }),
    );

    const later = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(later);
    expect(later).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    expect(later.mock.calls[0]?.[1]?.batchId).not.toBe(
      first.mock.calls[0]?.[1]?.batchId,
    );
  });

  it("carries the legacy batch sequence into the atomic outbox", async () => {
    const { storage, data } = fakeStorage();
    data.set(USAGE_QUEUE_STORAGE_KEY, JSON.stringify(["app_started"]));
    data.set(USAGE_BATCH_SEQ_STORAGE_KEY, "7");
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    const first = vi.fn<UsageFlushTransport>(async () => {});

    await counter.flush(first);

    expect(first.mock.calls[0]?.[1]?.batchId).toMatch(/^7:/);
    counter.record("app_started");
    const second = vi.fn<UsageFlushTransport>(async () => {});
    await counter.flush(second);
    expect(second).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    expect(second.mock.calls[0]?.[1]?.batchId).toMatch(/^8:/);
    expect(second.mock.calls[0]?.[1]?.batchId).not.toBe(
      first.mock.calls[0]?.[1]?.batchId,
    );
  });
});

describe("recorder isolation", () => {
  it("shares queued events through storage between two recorders", async () => {
    const { storage } = fakeStorage();
    const first = createUsageCounter({ storage, isEnabled: enabled });
    const second = createUsageCounter({ storage, isEnabled: enabled });
    first.record("app_started");
    second.record("daily_puzzle_solved");
    const transport = flushTransport();
    await first.flush(transport);
    expect(transport).toHaveBeenCalledWith(
      {
        app_started: 1,
        daily_puzzle_solved: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    const drained = flushTransport();
    await second.flush(drained);
    expect(drained).not.toHaveBeenCalled();
  });

  it("keeps queues isolated across different storage instances", async () => {
    const first = fakeStorage();
    const second = fakeStorage();
    const counterA = createUsageCounter({
      storage: first.storage,
      isEnabled: enabled,
    });
    const counterB = createUsageCounter({
      storage: second.storage,
      isEnabled: enabled,
    });
    counterA.record("app_started");
    const transport = flushTransport();
    await counterB.flush(transport);
    expect(transport).not.toHaveBeenCalled();
    await counterA.flush(transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      { app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });
});

describe("singleton usage helpers", () => {
  beforeEach(() => {
    resetUsageCounterForTests();
    localStorage.clear();
  });

  afterEach(() => {
    resetUsageCounterForTests();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("records nothing while opted out", async () => {
    expect(isUsageOptedIn()).toBe(false);
    recordUsage("app_started");
    expect(localStorage.getItem(USAGE_QUEUE_STORAGE_KEY)).toBeNull();
    const transport = flushTransport();
    await flushUsage(transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it("counts reach the transport once after opt-in", async () => {
    setUsageOptedIn(true);
    expect(isUsageOptedIn()).toBe(true);
    recordUsage("app_started");
    recordUsage("app_started");
    recordUsage("daily_puzzle_started");
    const transport = flushTransport();
    await flushUsage(transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      {
        usage_opted_in: 1,
        app_started: 2,
        daily_puzzle_started: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
    const second = flushTransport();
    await flushUsage(second);
    expect(second).not.toHaveBeenCalled();
  });

  it("records the opt-out and stops recording thereafter", async () => {
    setUsageOptedIn(true);
    recordUsage("app_started");
    setUsageOptedIn(false);
    expect(isUsageOptedIn()).toBe(false);
    recordUsage("app_started");
    const transport = flushTransport();
    await flushUsage(transport);
    expect(transport).toHaveBeenCalledWith(
      {
        usage_opted_in: 1,
        app_started: 1,
        usage_opted_out: 1,
      },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("a throwing transport leaves events queued for the next flush", async () => {
    setUsageOptedIn(true);
    recordUsage("app_started");
    const failing = vi.fn<UsageFlushTransport>(() =>
      Promise.reject(new Error("offline")),
    );
    await expect(flushUsage(failing)).resolves.toBeUndefined();
    expect(failing).toHaveBeenCalledTimes(1);
    const retry = flushTransport();
    await flushUsage(retry);
    expect(retry).toHaveBeenCalledWith(
      { usage_opted_in: 1, app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("posts counts as JSON to the matchmaking usage endpoint when configured", async () => {
    vi.stubEnv("VITE_MATCHMAKING_URL", "https://usage.example.test");
    let postedUrl: unknown;
    let postedInit: RequestInit | undefined;
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      postedUrl = url;
      postedInit = init;
      return { ok: true };
    });
    vi.stubGlobal("fetch", fetchMock);
    setUsageOptedIn(true);
    recordUsage("app_started");
    await flushUsage();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(postedUrl).toBe("https://usage.example.test/usage");
    expect(postedInit?.method).toBe("POST");
    expect(JSON.parse(postedInit?.body as string)).toEqual({
      usage_opted_in: 1,
      app_started: 1,
    });
    expect(JSON.parse(localStorage.getItem(USAGE_QUEUE_STORAGE_KEY) as string)).toEqual({
      v: 1,
      batchSeq: 1,
      queue: [],
      pending: null,
    });
  });

  it("sends the batch id as a header while keeping the POST body as counts only", async () => {
    vi.stubEnv("VITE_MATCHMAKING_URL", "https://usage.example.test");
    let postedInit: RequestInit | undefined;
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      postedInit = init;
      return { ok: true };
    });
    vi.stubGlobal("fetch", fetchMock);
    setUsageOptedIn(true);
    recordUsage("app_started");
    await flushUsage();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(postedInit?.body as string)).toEqual({
      usage_opted_in: 1,
      app_started: 1,
    });
    const headers = postedInit?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(typeof headers["X-Usage-Batch-Id"]).toBe("string");
    expect((headers["X-Usage-Batch-Id"] as string).length).toBeGreaterThan(0);
  });

  it("retains queued events when the configured endpoint fails", async () => {
    vi.stubEnv("VITE_MATCHMAKING_URL", "https://usage.example.test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500 })),
    );
    setUsageOptedIn(true);
    recordUsage("app_started");
    await expect(flushUsage()).resolves.toBeUndefined();
    const retry = flushTransport();
    await flushUsage(retry);
    expect(retry).toHaveBeenCalledWith(
      { usage_opted_in: 1, app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });

  it("bounds the usage post with an AbortSignal timeout", async () => {
    vi.stubEnv("VITE_MATCHMAKING_URL", "https://usage.example.test");
    let postedInit: RequestInit | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        postedInit = init;
        return { ok: true };
      }),
    );
    setUsageOptedIn(true);
    recordUsage("app_started");
    await flushUsage();
    expect(postedInit?.signal).toBeInstanceOf(AbortSignal);
    expect(USAGE_FLUSH_TIMEOUT_MS).toBe(10_000);
  });

  it("clears inFlight when the usage post times out so a later flush delivers", async () => {
    vi.stubEnv("VITE_MATCHMAKING_URL", "https://usage.example.test");
    let firstSignal: AbortSignal | undefined;
    let calls = 0;
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      calls += 1;
      if (calls === 1) {
        firstSignal = init?.signal ?? undefined;
        return await new Promise<{ ok: boolean }>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        });
      }
      return { ok: true };
    });
    vi.stubGlobal("fetch", fetchMock);
    const { storage, data } = fakeStorage();
    const counter = createUsageCounter({ storage, isEnabled: enabled });
    counter.record("app_started");
    counter.record("replay_opened");
    const post = createUsagePostTransport(20);
    await expect(counter.flush(post)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstSignal?.aborted).toBe(true);
    expect(storedOutbox(data)).toEqual({
      v: 1,
      batchSeq: 0,
      queue: [],
      pending: { counts: { app_started: 1, replay_opened: 1 } },
    });
    await expect(counter.flush(post)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(storedOutbox(data)).toEqual({
      v: 1,
      batchSeq: 1,
      queue: [],
      pending: null,
    });
  });

  it("retains queued events when no endpoint is configured", async () => {
    vi.stubEnv("VITE_MATCHMAKING_URL", "");
    setUsageOptedIn(true);
    recordUsage("app_started");
    await expect(flushUsage()).resolves.toBeUndefined();
    const retry = flushTransport();
    await flushUsage(retry);
    expect(retry).toHaveBeenCalledWith(
      { usage_opted_in: 1, app_started: 1 },
      expect.objectContaining({ batchId: expect.any(String) }),
    );
  });
});
