import { afterEach, describe, expect, it, vi } from "vitest";
import { isRecord } from "@/lib/guards";
import {
  buildRoomWsUrl,
  getMatchPollDelay,
  MATCH_POLL_INITIAL_DELAY_MS,
  MATCH_POLL_MAX_DELAY_MS,
  parseMatchmakingHealth,
  parseMatchmakingResponse,
  totalOnlinePlayers,
} from "@/lib/matchmaking";
import { PEER_MAX_NAME_LENGTH } from "@/lib/peer.wire";

describe("getMatchPollDelay", () => {
  it("starts with a short delay and backs off to the cap", () => {
    expect(getMatchPollDelay(0)).toBe(MATCH_POLL_INITIAL_DELAY_MS);
    expect(getMatchPollDelay(1)).toBe(MATCH_POLL_INITIAL_DELAY_MS * 2);
    expect(getMatchPollDelay(2)).toBe(MATCH_POLL_MAX_DELAY_MS);
    expect(getMatchPollDelay(20)).toBe(MATCH_POLL_MAX_DELAY_MS);
  });

  it("uses the initial delay for invalid attempts", () => {
    expect(getMatchPollDelay(-1)).toBe(MATCH_POLL_INITIAL_DELAY_MS);
    expect(getMatchPollDelay(Number.NaN)).toBe(MATCH_POLL_INITIAL_DELAY_MS);
    expect(getMatchPollDelay(1.5)).toBe(MATCH_POLL_INITIAL_DELAY_MS);
  });
});

describe("parseMatchmakingResponse", () => {
  const match = {
    roomId: "room-1",
    role: "guest",
    host: { peerId: "h", displayName: "Host", guestId: "gh" },
    guest: { peerId: "g", displayName: "Guest", guestId: "gg" },
  };

  it("accepts well-formed waiting and matched responses", () => {
    expect(
      parseMatchmakingResponse({ status: "waiting", ticket: "t1", roomId: "r1" }),
    ).toEqual({ status: "waiting", ticket: "t1", roomId: "r1" });
    expect(parseMatchmakingResponse({ status: "matched", match })).toEqual({
      status: "matched",
      match,
    });
    expect(
      parseMatchmakingResponse(
        {
          status: "matched",
          match: { ...match, wsUrl: "wss://relay.example/room-1" },
          slotToken: "token-123",
        },
        "https://relay.example",
      ),
    ).toEqual({
      status: "matched",
      match: { ...match, wsUrl: "wss://relay.example/room-1" },
      slotToken: "token-123",
    });
  });

  it("accepts ws and wss wsUrl values", () => {
    expect(
      parseMatchmakingResponse(
        {
          status: "matched",
          match: { ...match, wsUrl: "ws://relay.example/room-1" },
        },
        "http://relay.example",
      ),
    ).toEqual({
      status: "matched",
      match: { ...match, wsUrl: "ws://relay.example/room-1" },
    });
    expect(
      parseMatchmakingResponse(
        {
          status: "matched",
          match: { ...match, wsUrl: "wss://relay.example/room-1" },
        },
        "https://relay.example",
      ),
    ).toEqual({
      status: "matched",
      match: { ...match, wsUrl: "wss://relay.example/room-1" },
    });
  });

  it("rejects non-websocket and malformed wsUrl values", () => {
    for (const wsUrl of [
      "https://relay.example/room-1",
      "http://relay.example/room-1",
      "javascript:alert(1)",
      "/room-1",
      "room-1",
      "not a url",
      "",
      "ws://",
    ]) {
      expect(() =>
        parseMatchmakingResponse({ status: "matched", match: { ...match, wsUrl } }),
      ).toThrow("Malformed matchmaking response");
    }
    expect(() =>
      parseMatchmakingResponse({ status: "matched", match: { ...match, wsUrl: 42 } }),
    ).toThrow("Malformed matchmaking response");
  });

  it("rejects a wsUrl whose origin differs from the configured relay origin", () => {
    for (const wsUrl of [
      "wss://evil.example/room-1",
      "wss://relay.example.evil.example/room-1",
      "ws://relay.example/room-1",
      "wss://relay.example@evil.example/room-1",
      "wss://relay.example:8443/room-1",
    ]) {
      expect(() =>
        parseMatchmakingResponse(
          { status: "matched", match: { ...match, wsUrl } },
          "https://relay.example",
        ),
      ).toThrow("Malformed matchmaking response");
    }
    expect(() =>
      parseMatchmakingResponse(
        {
          status: "matched",
          match: { ...match, wsUrl: "wss://relay.example/room-1" },
          slotToken: "token-123",
        },
        "https://other.example",
      ),
    ).toThrow("Malformed matchmaking response");
  });

  it("rejects a matched roomId that fails the room pattern", () => {
    for (const roomId of ["", "ab", "has space", "a/b/cd", "room!", "x".repeat(65)]) {
      expect(() =>
        parseMatchmakingResponse({ status: "matched", match: { ...match, roomId } }),
      ).toThrow("Malformed matchmaking response");
    }
  });

  it("rejects participants beyond the peer-wire bounds", () => {
    const hostileHosts = [
      { ...match.host, displayName: "x".repeat(PEER_MAX_NAME_LENGTH + 1) },
      { ...match.host, displayName: "Bad\nName" },
      { ...match.host, displayName: "Bad\u0000Name" },
      { ...match.host, displayName: "Bad\uD800Name" },
      { ...match.host, peerId: "p".repeat(65) },
      { ...match.host, peerId: "bad\uD800id" },
      { ...match.host, peerId: "bad\nid" },
      { ...match.host, guestId: "g".repeat(65) },
      { ...match.host, guestId: "bad\uDC00id" },
      { ...match.host, guestId: "" },
      { ...match.host, displayName: "" },
    ];
    for (const host of hostileHosts) {
      expect(() =>
        parseMatchmakingResponse({ status: "matched", match: { ...match, host } }),
      ).toThrow("Malformed matchmaking response");
    }
    expect(() =>
      parseMatchmakingResponse({
        status: "matched",
        match: {
          ...match,
          guest: { ...match.guest, displayName: "y".repeat(PEER_MAX_NAME_LENGTH + 1) },
        },
      }),
    ).toThrow("Malformed matchmaking response");
  });

  it("accepts participants at the peer-wire bounds", () => {
    const atBounds = {
      ...match,
      host: {
        peerId: "p".repeat(64),
        displayName: "x".repeat(PEER_MAX_NAME_LENGTH),
        guestId: "g".repeat(64),
      },
    };
    expect(parseMatchmakingResponse({ status: "matched", match: atBounds })).toEqual({
      status: "matched",
      match: atBounds,
    });
  });

  it("ignores fields the Worker contract does not define", () => {
    expect(
      parseMatchmakingResponse({ status: "waiting", ticket: "t1", roomId: "r1", position: 3 }),
    ).toEqual({ status: "waiting", ticket: "t1", roomId: "r1" });
  });

  it("rejects malformed bodies instead of casting them through", () => {
    // `{}` would otherwise poll forever on `?ticket=undefined`; a matched
    // body without a match would crash on `match.roomId`.
    expect(() => parseMatchmakingResponse({})).toThrow("Malformed");
    expect(() => parseMatchmakingResponse(null)).toThrow("Malformed");
    expect(() => parseMatchmakingResponse("matched")).toThrow("Malformed");
    expect(() => parseMatchmakingResponse({ status: "waiting" })).toThrow("Malformed");
    expect(() => parseMatchmakingResponse({ status: "matched" })).toThrow("Malformed");
    expect(() =>
      parseMatchmakingResponse({ status: "matched", match: { roomId: 5 } }),
    ).toThrow("Malformed");
    expect(() => parseMatchmakingResponse({ status: "unknown" })).toThrow("Malformed");
  });

  it("rejects array bodies as not-an-object", () => {
    expect(() => parseMatchmakingResponse([])).toThrow(
      "Malformed matchmaking response: not an object",
    );
    expect(() => parseMatchmakingResponse(["matched"])).toThrow(
      "Malformed matchmaking response: not an object",
    );
  });
});

describe("isRecord", () => {
  it("accepts plain objects and rejects arrays, null and primitives", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord([1, 2])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord("x")).toBe(false);
    expect(isRecord(0)).toBe(false);
  });
});

// The module used to `throw` at import scope when VITE_MATCHMAKING_URL was
// unset. That throw shipped inside the lazily-loaded online chunk, so it
// escalated to the app-wide ErrorBoundary: one missing build variable
// replaced the WHOLE app — including the single-player games already in
// progress — with a developer-facing error screen. The blast radius is now
// confined to the online call that needs the URL.
describe("module import safety without VITE_MATCHMAKING_URL", () => {
  it("imports without throwing in a build with no backend configured", async () => {
    // This spec file already imports the module at the top, so simply
    // reaching here proves the import did not throw. Assert the exported
    // shape so a future regression fails loudly rather than silently.
    const mod = await import("@/lib/matchmaking");
    expect(typeof mod.findMatch).toBe("function");
    expect(typeof mod.pollMatch).toBe("function");
    expect(typeof mod.leaveMatch).toBe("function");
    expect(typeof mod.MATCHMAKING_UNAVAILABLE_MESSAGE).toBe("string");
    expect(mod.MATCHMAKING_UNAVAILABLE_MESSAGE.length).toBeGreaterThan(0);
  });

  it("reports the configured state as a boolean the UI can gate on", async () => {
    const mod = await import("@/lib/matchmaking");
    expect(typeof mod.MATCHMAKING_CONFIGURED).toBe("boolean");
  });

  it("resolves the base URL at call time, not at import time", async () => {
    const mod = await import("@/lib/matchmaking");
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        return {
          ok: true,
          json: async () => ({ status: "waiting", ticket: "t", roomId: "r" }),
        };
      }),
    );
    try {
      await mod.findMatch({
        game: "ttt",
        peerId: "p",
        displayName: "P",
        guestId: "g",
      });
    } finally {
      vi.unstubAllGlobals();
    }
    // The call reached a real URL rather than exploding at module scope.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("/api/matchmaking/ttt/join");
  });
});

// Create/Join build their socket URL from the same base as the HTTP calls.
// buildRoomWsUrl used to fall back to the 127.0.0.1 dev default on its own, so
// a production build with no backend dialled the visitor's own machine.
describe("buildRoomWsUrl backend resolution", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function freshModule(env: { PROD: boolean; url: string }) {
    vi.stubEnv("PROD", env.PROD);
    vi.stubEnv("VITE_MATCHMAKING_URL", env.url);
    vi.resetModules();
    return import("@/lib/matchmaking");
  }

  it("refuses a production build with no backend instead of dialling localhost", async () => {
    const mod = await freshModule({ PROD: true, url: "" });
    expect(mod.ONLINE_UNAVAILABLE).toBe(true);
    expect(() => mod.buildRoomWsUrl("abc")).toThrow(mod.MATCHMAKING_UNAVAILABLE_MESSAGE);
  });

  it("uses the configured backend in a production build", async () => {
    const mod = await freshModule({ PROD: true, url: "https://relay.example" });
    expect(mod.ONLINE_UNAVAILABLE).toBe(false);
    expect(mod.buildRoomWsUrl("abc")).toBe("wss://relay.example/room/abc");
  });

  it("keeps the local-dev default when no backend is configured", async () => {
    const mod = await freshModule({ PROD: false, url: "" });
    expect(mod.ONLINE_UNAVAILABLE).toBe(false);
    expect(mod.buildRoomWsUrl("abc")).toBe("ws://127.0.0.1:8787/room/abc");
  });

  it("still honours an explicit base URL", () => {
    expect(buildRoomWsUrl("abc", "https://other.example")).toBe("wss://other.example/room/abc");
  });

  it("rejects blank roomId values", () => {
    for (const roomId of ["", " ", "   ", "\t\n"]) {
      expect(() => buildRoomWsUrl(roomId, "https://other.example")).toThrow(Error);
    }
  });

  it("encodes path, query and fragment characters in roomId", () => {
    expect(buildRoomWsUrl("a/b", "https://other.example")).toBe(
      "wss://other.example/room/a%2Fb",
    );
    expect(buildRoomWsUrl("../evil", "https://other.example")).toBe(
      "wss://other.example/room/..%2Fevil",
    );
    expect(buildRoomWsUrl("a?b=c", "https://other.example")).toBe(
      "wss://other.example/room/a%3Fb%3Dc",
    );
    expect(buildRoomWsUrl("a#b", "https://other.example")).toBe(
      "wss://other.example/room/a%23b",
    );
    expect(buildRoomWsUrl("a/b?c#d", "https://other.example")).toBe(
      "wss://other.example/room/a%2Fb%3Fc%23d",
    );
  });
});

describe("parseMatchmakingHealth", () => {
  it("accepts a well-formed health body", () => {
    expect(
      parseMatchmakingHealth({ ok: true, game: "tictactoe", waiting: 3, matches: 2 }),
    ).toEqual({ game: "tictactoe", waiting: 3, matches: 2 });
  });

  it("accepts an empty queue", () => {
    expect(
      parseMatchmakingHealth({ ok: true, game: "tictactoe", waiting: 0, matches: 0 }),
    ).toEqual({ game: "tictactoe", waiting: 0, matches: 0 });
  });

  // The readout sits next to the Quick Match button. A confident 0 read as
  // "nobody is playing" and talked people out of pressing it, so anything
  // unexpected has to collapse to "unknown" instead of to a number.
  it("rejects bodies that are not a healthy service report", () => {
    expect(parseMatchmakingHealth(null)).toBeNull();
    expect(parseMatchmakingHealth("nope")).toBeNull();
    expect(parseMatchmakingHealth({})).toBeNull();
    expect(parseMatchmakingHealth({ ok: false, game: "g", waiting: 1, matches: 1 })).toBeNull();
    expect(parseMatchmakingHealth({ ok: true, waiting: 1, matches: 1 })).toBeNull();
  });

  it("rejects counts that are not whole non-negative numbers", () => {
    const base = { ok: true, game: "tictactoe", matches: 0 };
    expect(parseMatchmakingHealth({ ...base, waiting: -1 })).toBeNull();
    expect(parseMatchmakingHealth({ ...base, waiting: 1.5 })).toBeNull();
    expect(parseMatchmakingHealth({ ...base, waiting: "3" })).toBeNull();
    expect(parseMatchmakingHealth({ ...base, waiting: Number.NaN })).toBeNull();
    expect(parseMatchmakingHealth({ ok: true, game: "g", waiting: 1, matches: null })).toBeNull();
  });
});

describe("totalOnlinePlayers", () => {
  it("counts both players of every live match alongside the queue", () => {
    expect(totalOnlinePlayers({ game: "g", waiting: 3, matches: 2 })).toBe(7);
    expect(totalOnlinePlayers({ game: "g", waiting: 0, matches: 0 })).toBe(0);
    expect(totalOnlinePlayers({ game: "g", waiting: 1, matches: 0 })).toBe(1);
  });
});

// A dead ticket is terminal: the queue dropped our seat (expiry, not a
// blip), so another poll can never pair it. The caller stops polling on
// this error instead of burning retries and showing raw 404 JSON.
describe("pollMatch ticket expiry", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(status: number, body: unknown) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: status >= 200 && status < 300,
        status,
        text: async () => JSON.stringify(body),
        json: async () => body,
      })),
    );
  }

  it("throws TicketExpiredError when the ticket is gone (404)", async () => {
    const mod = await import("@/lib/matchmaking");
    expect(typeof mod.TicketExpiredError).toBe("function");
    stubFetch(404, { error: "ticket not found" });
    const err = await mod.pollMatch("tictactoe", "dead-ticket").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(mod.TicketExpiredError);
  });

  it("keeps throwing a plain error on transient poll failures", async () => {
    const mod = await import("@/lib/matchmaking");
    expect(typeof mod.TicketExpiredError).toBe("function");
    stubFetch(503, { error: "queue full" });
    const err = await mod.pollMatch("tictactoe", "t1").catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(mod.TicketExpiredError);
    expect(err).toMatchObject({ message: expect.stringContaining("503") });
  });
});

describe("matchmaking api requests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("findMatch posts participant details and parses matched response", async () => {
    const mod = await import("@/lib/matchmaking");
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        status: "waiting",
        ticket: "t-1",
        roomId: "r-1",
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await mod.findMatch({
      game: "ttt",
      peerId: "p1",
      displayName: "Player 1",
      guestId: "g1",
      baseUrl: "https://api.example",
    });

    expect(res).toEqual({ status: "waiting", ticket: "t-1", roomId: "r-1" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example/api/matchmaking/ttt/join",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          peerId: "p1",
          displayName: "Player 1",
          guestId: "g1",
        }),
      }),
    );
  });

  it("findMatch throws formatted error on non-ok response", async () => {
    const mod = await import("@/lib/matchmaking");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 500,
        text: async () => "Internal server error",
      })),
    );

    await expect(
      mod.findMatch({
        game: "ttt",
        peerId: "p1",
        displayName: "Player 1",
        guestId: "g1",
      }),
    ).rejects.toThrow("Matchmaking join failed: 500 Internal server error");
  });

  it("leaveMatch posts ticket with keepalive option", async () => {
    const mod = await import("@/lib/matchmaking");
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => "ok",
    }));
    vi.stubGlobal("fetch", fetchMock);

    await mod.leaveMatch("ttt", "ticket-1", "https://api.example", { keepalive: true });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example/api/matchmaking/ttt/leave",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ ticket: "ticket-1" }),
        keepalive: true,
      }),
    );
  });

  it("leaveMatch throws formatted error on non-ok response", async () => {
    const mod = await import("@/lib/matchmaking");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 400,
        text: async () => "ticket missing",
      })),
    );

    await expect(mod.leaveMatch("ttt", "ticket-1")).rejects.toThrow(
      "Matchmaking leave failed: 400 ticket missing",
    );
  });

  it("fetchMatchmakingHealth gets health and parses response", async () => {
    const mod = await import("@/lib/matchmaking");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ok: true, game: "ttt", waiting: 2, matches: 1 }),
      })),
    );

    const health = await mod.fetchMatchmakingHealth("ttt", "https://api.example");
    expect(health).toEqual({ game: "ttt", waiting: 2, matches: 1 });
  });

  it("fetchMatchmakingHealth throws error on failure or malformed payload", async () => {
    const mod = await import("@/lib/matchmaking");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 502,
      })),
    );
    await expect(mod.fetchMatchmakingHealth("ttt")).rejects.toThrow(
      "Matchmaking health failed: 502",
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ok: false }),
      })),
    );
    await expect(mod.fetchMatchmakingHealth("ttt")).rejects.toThrow(
      "Malformed matchmaking health response",
    );
  });

  it("fetchMatchmakingHealth rejects a health response for a different game", async () => {
    const mod = await import("@/lib/matchmaking");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ok: true, game: "chess", waiting: 2, matches: 1 }),
      })),
    );

    await expect(mod.fetchMatchmakingHealth("ttt")).rejects.toThrow(
      "Malformed matchmaking health response",
    );
  });

  it("fetchMatchmakingHealth accepts a health response for the requested game", async () => {
    const mod = await import("@/lib/matchmaking");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ok: true, game: "ttt", waiting: 2, matches: 1 }),
      })),
    );

    await expect(mod.fetchMatchmakingHealth("ttt")).resolves.toEqual({
      game: "ttt",
      waiting: 2,
      matches: 1,
    });
  });
});
