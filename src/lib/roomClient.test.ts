import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageDataEvent, RoomEnvelope, RoomStatus, StorageLike } from "@fuurma/online-client";
import { RoomClient } from "./roomClient";

/** S6: the SDK-backed RoomClient must keep the fork's method surface and
 *  the game's persisted reconnect-token prefix. */

class FakeSocket {
  static instances: FakeSocket[] = [];
  readyState = 0;
  readonly sent: string[] = [];
  readonly closeCalls: Array<{ code?: number; reason?: string }> = [];
  private readonly handlers = new Map<string, Array<(event: MessageDataEvent) => void>>();

  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }

  addEventListener(type: string, fn: (event: MessageDataEvent) => void): void {
    const list = this.handlers.get(type) ?? [];
    list.push(fn);
    this.handlers.set(type, list);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
    this.readyState = 3;
    this.emit("close");
  }

  emit(type: string, event: MessageDataEvent = {}): void {
    if (type === "open") this.readyState = 1;
    for (const fn of this.handlers.get(type) ?? []) fn(event);
  }
}

function memStorage(seed: Record<string, string> = {}): StorageLike & { map: Map<string, string> } {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const BASE = {
  displayName: "Tester",
  game: "tictactoe",
  guestId: "guest:1",
  role: "guest" as const,
  wsUrl: "ws://relay.test/room/ABCD",
};

function makeClient(storage = memStorage()) {
  FakeSocket.instances = [];
  return {
    storage,
    client: new RoomClient({
      ...BASE,
      socket: (url: string) => new FakeSocket(url),
      storage,
    }),
  };
}

describe("RoomClient SDK adapter (S6)", () => {
  it("keeps the fork's method surface", () => {
    const { client } = makeClient();
    for (const method of [
      "connect",
      "send",
      "close",
      "closeForReconnect",
      "setMessageHandler",
      "setStatusHandler",
      "setSlotToken",
      "reconnectNow",
      "getStatus",
      "getRole",
      "isConnected",
    ] as const) {
      expect(typeof client[method], method).toBe("function");
    }
  });

  it("echoes a retained tictactoe:room-token: credential in hello", async () => {
    const { client } = makeClient(
      memStorage({ "tictactoe:room-token:ABCD": "tok-1" }),
    );
    const pending = client.connect();
    const ws = FakeSocket.instances[0];
    ws.emit("open");
    const hello = JSON.parse(ws.sent[0]) as Record<string, unknown>;
    expect(hello).toMatchObject({ type: "hello", reconnectToken: "tok-1" });
    ws.emit("message", {
      data: JSON.stringify({ opponent: null, role: "guest", type: "welcome" }),
    });
    await expect(pending).resolves.toMatchObject({ role: "guest" });
    client.close();
  });

  it("persists the welcome reconnectToken under the game's prefix", async () => {
    const { client, storage } = makeClient();
    const pending = client.connect();
    const ws = FakeSocket.instances[0];
    ws.emit("open");
    ws.emit("message", {
      data: JSON.stringify({
        opponent: null,
        reconnectToken: "tok-2",
        role: "guest",
        type: "welcome",
      }),
    });
    await pending;
    expect(storage.map.get("tictactoe:room-token:ABCD")).toBe("tok-2");
    client.close();
  });

  it("rejects connect() with an Error carrying the relay's message", async () => {
    const { client } = makeClient();
    const pending = client.connect();
    const ws = FakeSocket.instances[0];
    ws.emit("message", {
      data: JSON.stringify({ code: "room-full", message: "Room is full", type: "error" }),
    });
    ws.close();
    await expect(pending).rejects.toThrow("Room is full");
  });
});

describe("RoomClient heartbeat", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function connectWelcomed() {
    const storage = memStorage({ "tictactoe:room-token:ABCD": "tok-1" });
    FakeSocket.instances = [];
    const client = new RoomClient({
      ...BASE,
      socket: (url: string) => new FakeSocket(url),
      storage,
    });
    const messages: RoomEnvelope[] = [];
    const statuses: RoomStatus[] = [];
    client.setMessageHandler((msg) => messages.push(msg));
    client.setStatusHandler((status) => statuses.push(status));
    const pending = client.connect();
    const ws = FakeSocket.instances[0];
    ws.emit("open");
    ws.emit("message", {
      data: JSON.stringify({ opponent: null, role: "guest", type: "welcome" }),
    });
    await pending;
    return { client, messages, statuses, storage, ws };
  }

  function sentFrames(ws: FakeSocket): Array<Record<string, unknown>> {
    return ws.sent.map((data) => JSON.parse(data) as Record<string, unknown>);
  }

  function sentTypes(ws: FakeSocket): string[] {
    return sentFrames(ws).map((frame) => frame.type as string);
  }

  function welcomeReplacement(ws: FakeSocket): void {
    ws.emit("open");
    ws.emit("message", {
      data: JSON.stringify({ opponent: null, role: "guest", type: "welcome" }),
    });
  }

  it("sends a ping five seconds after welcome and not before", async () => {
    const { client, ws } = await connectWelcomed();

    vi.advanceTimersByTime(4_999);
    expect(sentTypes(ws)).toEqual(["hello"]);

    vi.advanceTimersByTime(1);
    expect(sentFrames(ws)).toEqual([
      expect.objectContaining({ type: "hello" }),
      { type: "ping" },
    ]);

    client.close();
  });

  it("consumes pong, counts it as liveness, and pings again without recycling", async () => {
    const { client, messages, statuses, ws } = await connectWelcomed();

    vi.advanceTimersByTime(5_000);
    ws.emit("message", { data: JSON.stringify({ type: "pong" }) });
    vi.advanceTimersByTime(5_000);

    expect(messages.map((msg) => msg.type)).toEqual(["welcome"]);
    expect(sentTypes(ws)).toEqual(["hello", "ping", "ping"]);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(statuses).not.toContain("reconnecting");

    client.close();
  });

  it("counts a game frame as liveness and forwards it", async () => {
    const { client, messages, statuses, ws } = await connectWelcomed();

    vi.advanceTimersByTime(5_000);
    ws.emit("message", { data: JSON.stringify({ index: 4, type: "move" }) });
    vi.advanceTimersByTime(5_000);

    expect(messages).toContainEqual(expect.objectContaining({ index: 4, type: "move" }));
    expect(sentTypes(ws)).toEqual(["hello", "ping", "ping"]);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(statuses).not.toContain("reconnecting");

    client.close();
  });

  it("recycles a silently dead socket inside the reconnect flow", async () => {
    const { client, statuses, ws } = await connectWelcomed();

    vi.advanceTimersByTime(5_000);
    expect(sentTypes(ws)).toEqual(["hello", "ping"]);

    vi.advanceTimersByTime(5_000);

    expect(statuses).toEqual(["connecting", "connected", "reconnecting"]);
    expect(ws.closeCalls).toEqual([{ code: 4000, reason: "reconnecting" }]);
    expect(FakeSocket.instances).toHaveLength(2);

    const replacement = FakeSocket.instances[1];
    replacement.emit("open");
    expect(sentFrames(replacement)[0]).toMatchObject({
      reconnectToken: "tok-1",
      type: "hello",
    });

    replacement.emit("message", {
      data: JSON.stringify({ opponent: null, role: "guest", type: "welcome" }),
    });
    expect(statuses).toEqual(["connecting", "connected", "reconnecting", "connected"]);

    vi.advanceTimersByTime(5_000);
    expect(sentTypes(replacement)).toEqual(["hello", "ping"]);
    expect(FakeSocket.instances).toHaveLength(2);

    client.close();
    expect(statuses.at(-1)).toBe("disconnected");
  });

  it("forwards connecting again after a recycled client is closed and reconnected manually", async () => {
    const { client, statuses, ws } = await connectWelcomed();

    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(ws.closeCalls).toEqual([{ code: 4000, reason: "reconnecting" }]);

    client.close();
    await vi.advanceTimersByTimeAsync(0);
    const pending = client.connect();
    const reopened = FakeSocket.instances[2];
    reopened.emit("open");
    reopened.emit("message", {
      data: JSON.stringify({ opponent: null, role: "guest", type: "welcome" }),
    });
    await pending;

    expect(statuses).toEqual([
      "connecting",
      "connected",
      "reconnecting",
      "disconnected",
      "disconnected",
      "connecting",
      "connected",
    ]);

    client.close();
  });

  it("does not let a late pong revive the recycled socket", async () => {
    const { client, messages, statuses, ws } = await connectWelcomed();

    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.instances).toHaveLength(2);
    const statusesAfterRecycle = [...statuses];
    const messageTypesAfterRecycle = messages.map((msg) => msg.type);

    ws.emit("message", { data: JSON.stringify({ type: "pong" }) });

    expect(FakeSocket.instances).toHaveLength(2);
    expect(ws.closeCalls).toEqual([{ code: 4000, reason: "reconnecting" }]);
    expect(statuses).toEqual(statusesAfterRecycle);
    expect(messages.map((msg) => msg.type)).toEqual(messageTypesAfterRecycle);

    const replacement = FakeSocket.instances[1];
    welcomeReplacement(replacement);
    expect(statuses.at(-1)).toBe("connected");

    client.close();
  });

  it("stops heartbeat timers on deliberate close", async () => {
    const { client, statuses, ws } = await connectWelcomed();

    vi.advanceTimersByTime(5_000);
    client.close();
    expect(statuses.at(-1)).toBe("disconnected");
    const sentAfterClose = [...ws.sent];

    vi.advanceTimersByTime(20_000);

    expect(ws.sent).toEqual(sentAfterClose);
    expect(sentTypes(ws)).toEqual(["hello", "ping"]);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("stops heartbeat timers on an external closeForReconnect without reconnecting", async () => {
    const { client, statuses, ws } = await connectWelcomed();

    client.closeForReconnect();
    expect(statuses.at(-1)).toBe("disconnected");
    vi.advanceTimersByTime(20_000);

    expect(ws.closeCalls).toEqual([{ code: 4000, reason: "reconnecting" }]);
    expect(sentTypes(ws)).toEqual(["hello"]);
    expect(FakeSocket.instances).toHaveLength(1);
  });
});
