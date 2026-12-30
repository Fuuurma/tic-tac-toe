import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abandonTicket, runQuickMatch, type MatchmakingDeps } from "./matchmaking";
import {
  buildRoomWsUrl,
  findMatch,
  getMatchPollDelay,
  leaveMatch,
  pollMatch,
  type MatchmakingResponse,
} from "@/lib/matchmaking";
import { reportError } from "@/lib/errorReporting";
import { t } from "@/i18n/language";

vi.mock("@/lib/matchmaking", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/matchmaking")>();
  return {
    ...actual,
    findMatch: vi.fn(),
    pollMatch: vi.fn(),
    leaveMatch: vi.fn(() => Promise.resolve()),
    buildRoomWsUrl: vi.fn(() => "wss://relay.example/room/r1"),
    // Zero backoff — real 1-4s sleeps would trip the test timeout.
    getMatchPollDelay: vi.fn(() => 0),
  };
});

vi.mock("@/lib/identity", () => ({
  getOrCreateGuestIdentity: vi.fn(() => ({ guestId: "guest-1" })),
}));

vi.mock("@/lib/errorReporting", () => ({ reportError: vi.fn() }));

const mockedFindMatch = vi.mocked(findMatch);
const mockedPollMatch = vi.mocked(pollMatch);
const mockedLeaveMatch = vi.mocked(leaveMatch);
const mockedBuildRoomWsUrl = vi.mocked(buildRoomWsUrl);
const mockedReportError = vi.mocked(reportError);

function makeMatch(overrides: { roomId: string; wsUrl?: string; role?: "host" | "guest" }) {
  return {
    roomId: overrides.roomId,
    role: overrides.role ?? ("guest" as const),
    host: { peerId: "p1", displayName: "Host", guestId: "g1" },
    guest: { peerId: "p2", displayName: "Guest", guestId: "g2" },
    wsUrl: overrides.wsUrl,
  };
}

function makeDeps(overrides: Partial<MatchmakingDeps> = {}) {
  const matchmakingTicketRef = { current: null as string | null };
  const hasStartedRef = { current: false };
  return {
    deps: {
      matchmakingTicketRef,
      hasStartedRef,
      stopTimer: vi.fn(),
      setStatus: vi.fn(),
      patchStatus: vi.fn(),
      hostDisplayName: "Host",
      startAsHost: vi.fn(),
      joinAsGuest: vi.fn(),
      markQuickMatchHost: vi.fn(),
      // Shrink the poll ceiling so the timeout path runs in ms, and
      // zero the backoff so the loop doesn't sleep between polls.
      maxPollMs: 25,
      ...overrides,
    } satisfies MatchmakingDeps,
    matchmakingTicketRef,
    hasStartedRef,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("abandonTicket", () => {
  it("fires leaveMatch for a held ticket and nils the ref", () => {
    const { deps, matchmakingTicketRef } = makeDeps();
    matchmakingTicketRef.current = "t1";
    abandonTicket(deps, "test");
    expect(matchmakingTicketRef.current).toBeNull();
    expect(mockedLeaveMatch).toHaveBeenCalledWith(expect.any(String), "t1");
  });

  it("is a no-op when the ref is already nil", () => {
    const { deps } = makeDeps();
    abandonTicket(deps, "test");
    expect(mockedLeaveMatch).not.toHaveBeenCalled();
  });
});

describe("runQuickMatch", () => {
  it("joins as guest immediately on an instant match without touching leave", async () => {
    const { deps, hasStartedRef } = makeDeps();
    mockedFindMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r2", wsUrl: "wss://relay.example/room/r2" }),
      slotToken: "guest-slot-tok",
    });

    await runQuickMatch(deps);

    expect(deps.joinAsGuest).toHaveBeenCalledWith("r2", "wss://relay.example/room/r2", "guest-slot-tok");
    expect(deps.startAsHost).not.toHaveBeenCalled();
    expect(mockedLeaveMatch).not.toHaveBeenCalled();
    expect(hasStartedRef.current).toBe(false);
  });

  it("clears the in-flight flag when secure session ID creation fails, allowing retry", async () => {
    const { deps, hasStartedRef } = makeDeps();
    vi.spyOn(globalThis.crypto, "randomUUID").mockImplementationOnce(() => {
      throw new Error("secure randomness unavailable");
    });
    mockedFindMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r2", wsUrl: "wss://relay.example/room/r2" }),
    });

    await runQuickMatch(deps);

    expect(mockedFindMatch).not.toHaveBeenCalled();
    expect(deps.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: "error", message: t("mm.failed") }),
    );
    expect(hasStartedRef.current).toBe(false);

    await runQuickMatch(deps);

    expect(mockedFindMatch).toHaveBeenCalledTimes(1);
    expect(deps.joinAsGuest).toHaveBeenCalledWith("r2", "wss://relay.example/room/r2", undefined);
    expect(hasStartedRef.current).toBe(false);
  });

  it("hosts + polls, and does NOT leaveMatch a ticket the poll consumed", async () => {
    const startAsHost = vi.fn();
    const { deps, matchmakingTicketRef, hasStartedRef } = makeDeps({ startAsHost });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r1", role: "host" }),
      slotToken: "host-slot",
    });

    await runQuickMatch(deps);

    expect(startAsHost).toHaveBeenCalledWith("r1", "wss://relay.example/room/r1", "host-slot");
    expect(startAsHost.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockedPollMatch.mock.invocationCallOrder[0],
    );
    expect(mockedPollMatch).toHaveBeenCalledWith(expect.any(String), "t1");
    // The bug (fleet 2026-09-07): matched path must not fire leaveMatch
    // for the just-consumed ticket.
    expect(mockedLeaveMatch).not.toHaveBeenCalled();
    expect(matchmakingTicketRef.current).toBeNull();
    // F738 follow-up: the mode flag rides the caller, not the token.
    expect(deps.markQuickMatchHost).toHaveBeenCalledTimes(1);
    expect(hasStartedRef.current).toBe(false);
    expect(deps.patchStatus).not.toHaveBeenCalled();
  });

  it("joins the opponent's room as guest when the poll reports role guest (deferred room bind)", async () => {
    const { deps, matchmakingTicketRef, hasStartedRef } = makeDeps();
    // The room bind failed at join time: the Worker answers `waiting` with
    // the joiner's OWN room id, then later pairs it into the opponent's room.
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "roomA" });
    mockedPollMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "roomB", role: "guest", wsUrl: "wss://relay.example/room/roomB" }),
      slotToken: "guest-slot",
    });

    await runQuickMatch(deps);

    expect(deps.joinAsGuest).toHaveBeenCalledWith("roomB", "wss://relay.example/room/roomB", "guest-slot");
    expect(deps.startAsHost).not.toHaveBeenCalled();
    expect(deps.markQuickMatchHost).not.toHaveBeenCalled();
    expect(mockedLeaveMatch).not.toHaveBeenCalled();
    expect(matchmakingTicketRef.current).toBeNull();
    expect(hasStartedRef.current).toBe(false);
  });

  it("leaves the ticket and surfaces an error when polling times out", async () => {
    const { deps, matchmakingTicketRef } = makeDeps();
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });

    await runQuickMatch(deps);

    expect(mockedLeaveMatch).toHaveBeenCalledWith(expect.any(String), "t1");
    expect(matchmakingTicketRef.current).toBeNull();
    expect(deps.startAsHost).not.toHaveBeenCalled();
    expect(deps.patchStatus).toHaveBeenCalledTimes(1);
    const updater = vi.mocked(deps.patchStatus).mock.calls[0][0] as (
      prev: { status: string },
    ) => { status: string; message?: string };
    const next = updater({ status: "waiting" });
    expect(next.status).toBe("error");
    expect(next.message).toContain("No opponent found");
  });

  it("does not surface the timeout error when the user cancelled via leave()", async () => {
    const { deps, matchmakingTicketRef } = makeDeps();
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    // First poll: the user's leave() nils the ticket ref mid-flight.
    mockedPollMatch.mockImplementation(async () => {
      matchmakingTicketRef.current = null;
      return { status: "waiting", ticket: "t1", roomId: "r1" };
    });

    await runQuickMatch(deps);

    // leave() itself owns the leaveMatch call — runQuickMatch must not
    // double-fire it, and must not show the timeout error.
    expect(mockedLeaveMatch).not.toHaveBeenCalled();
    expect(deps.patchStatus).not.toHaveBeenCalled();
    expect(deps.setStatus).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "error" }),
    );
  });

  it("ends the visible search when pagehide retires a queued attempt", async () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const { deps, matchmakingTicketRef, hasStartedRef } = makeDeps();
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });

    let finishPoll!: () => void;
    mockedPollMatch.mockImplementation(
      () => new Promise((resolve) => {
        finishPoll = () => resolve({ status: "waiting", ticket: "t1", roomId: "r1" });
      }),
    );

    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedPollMatch).toHaveBeenCalledTimes(1));
    page.dispatchEvent(new Event("pagehide"));

    expect(matchmakingTicketRef.current).toBeNull();
    expect(hasStartedRef.current).toBe(false);
    expect(deps.setStatus).toHaveBeenLastCalledWith({
      status: "error",
      queue: "none",
      message: "Quick Match ended while this page was away. Try again or go back to setup.",
      messageKey: "mm.quickEndedAway",
    });
    expect(mockedLeaveMatch).toHaveBeenCalledWith(
      expect.any(String),
      "t1",
      undefined,
      { keepalive: true },
    );

    finishPoll();
    await attempt;
  });

  it("retries a transient join failure with the same peerId and guestId", async () => {
    const { deps } = makeDeps();
    mockedFindMatch
      .mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"))
      .mockResolvedValueOnce({ status: "waiting", ticket: "t-retry", roomId: "r2" });
    mockedPollMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r2", role: "guest", wsUrl: "wss://relay.example/room/r2" }),
      slotToken: "guest-slot-tok",
    });

    await runQuickMatch(deps);

    expect(mockedFindMatch).toHaveBeenCalledTimes(2);
    const first = mockedFindMatch.mock.calls[0][0];
    const second = mockedFindMatch.mock.calls[1][0];
    expect(second.peerId).toBe(first.peerId);
    expect(second.guestId).toBe(first.guestId);
    expect(mockedPollMatch).toHaveBeenCalledWith(expect.any(String), "t-retry");
    expect(deps.joinAsGuest).toHaveBeenCalledWith("r2", "wss://relay.example/room/r2", "guest-slot-tok");
    expect(deps.setStatus).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "error" }),
    );
  });

  it("stops retrying the join after the failure bound and shows mm.failed", async () => {
    const { deps, hasStartedRef } = makeDeps();
    mockedFindMatch.mockRejectedValue(new TypeError("Failed to fetch"));

    await runQuickMatch(deps);

    expect(mockedFindMatch).toHaveBeenCalledTimes(5);
    expect(deps.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: "error", message: t("mm.failed") }),
    );
    expect(hasStartedRef.current).toBe(false);
    expect(mockedLeaveMatch).not.toHaveBeenCalled();
  });

  it("fails immediately on a non-transient join error", async () => {
    const { deps } = makeDeps();
    mockedFindMatch.mockRejectedValueOnce(new Error(t("lobby.backendMissing")));

    await runQuickMatch(deps);

    expect(mockedFindMatch).toHaveBeenCalledTimes(1);
    expect(deps.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: "error", message: t("mm.failed") }),
    );
  });

  it("does not retry the join after cancellation during backoff", async () => {
    const { deps, hasStartedRef } = makeDeps();
    vi.mocked(getMatchPollDelay).mockReturnValueOnce(30);
    mockedFindMatch.mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"));

    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedFindMatch).toHaveBeenCalledTimes(1));
    cancelLikeLeave(deps, hasStartedRef);
    await attempt;

    expect(mockedFindMatch).toHaveBeenCalledTimes(1);
    expect(deps.startAsHost).not.toHaveBeenCalled();
    expect(deps.joinAsGuest).not.toHaveBeenCalled();
  });

  it("gives up after 5 consecutive poll failures and shows the failure", async () => {
    // The default 25ms poll ceiling is a WALL-CLOCK budget: under load the
    // five back-to-back attempts can outrun it and the loop exits on the
    // timer rather than on the failure rule, so this test asserted a race.
    // Bound it by the rule under test instead — the failure count — and give
    // the loop room it can never exhaust.
    const { deps, hasStartedRef } = makeDeps({ maxPollMs: 60_000 });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch.mockRejectedValue(new Error("relay down"));

    await runQuickMatch(deps);

    expect(mockedPollMatch).toHaveBeenCalledTimes(5);
    // The catch path fires a best-effort leave: when the failure is partial
    // (poll route down, service up) it frees the still-queued ticket; when
    // the service is truly unreachable the leave fails harmlessly (fleet
    // 2026-09-13 ticket-leak finding). The UI is told either way.
    expect(mockedLeaveMatch).toHaveBeenCalledWith("tictactoe", "t1");
    expect(deps.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: "error", message: expect.stringContaining("Matchmaking failed") }),
    );
    expect(hasStartedRef.current).toBe(false);
  });

  it("treats a ticket-not-found 404 as terminal: polls once and shows the expired message", async () => {
    const { deps, hasStartedRef } = makeDeps({ maxPollMs: 60_000 });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    const { TicketExpiredError } = await import("@/lib/matchmaking");
    mockedPollMatch.mockRejectedValue(new TicketExpiredError("t1"));

    await runQuickMatch(deps);

    // One poll proves the ticket is gone; retrying could never pair it.
    expect(mockedPollMatch).toHaveBeenCalledTimes(1);
    expect(mockedLeaveMatch).toHaveBeenCalledWith("tictactoe", "t1");
    const messages = vi
      .mocked(deps.setStatus)
      .mock.calls.map((call) => (call[0] as { message?: string }).message ?? "")
      .join(" ");
    expect(messages).toContain("expired");
    expect(messages).not.toContain("404");
    expect(hasStartedRef.current).toBe(false);
  });

  it("recovers from transient poll failures when a match then arrives", async () => {
    const { deps } = makeDeps();
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch
      .mockRejectedValueOnce(new Error("flash 502"))
      .mockRejectedValueOnce(new Error("flash 503"))
      .mockResolvedValue({ status: "matched", match: makeMatch({ roomId: "r1", role: "host" }) });

    await runQuickMatch(deps);

    expect(mockedPollMatch).toHaveBeenCalledTimes(3);
    expect(mockedLeaveMatch).not.toHaveBeenCalled();
    expect(deps.setStatus).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "error" }),
    );
  });

  it("is a no-op while a match attempt is already in flight... via hasStarted", async () => {
    const { deps, hasStartedRef } = makeDeps();
    hasStartedRef.current = true;
    mockedFindMatch.mockResolvedValue({ status: "matched", match: makeMatch({ roomId: "r", wsUrl: "wss://x" }) });

    await runQuickMatch(deps);

    expect(mockedFindMatch).not.toHaveBeenCalled();
    expect(deps.joinAsGuest).not.toHaveBeenCalled();
  });

  it("builds the relay ws url from the matched waiting room", async () => {
    const { deps } = makeDeps();
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r9" });
    mockedBuildRoomWsUrl.mockReturnValueOnce("wss://relay.example/room/r9");
    mockedPollMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r9", role: "host" }),
      slotToken: "host-slot",
    });

    await runQuickMatch(deps);

    expect(mockedBuildRoomWsUrl).toHaveBeenCalledWith("r9");
    expect(deps.startAsHost).toHaveBeenCalledWith("r9", "wss://relay.example/room/r9", "host-slot");
  });
});

/** Deferred promise: the test resolves a pending network call on its own schedule. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Mirrors usePeerRoom.leave(): the user-cancel path shared with unmount. */
function cancelLikeLeave(deps: MatchmakingDeps, hasStartedRef: { current: boolean }) {
  abandonTicket(deps, "on leave");
  hasStartedRef.current = false;
}

describe("runQuickMatch cancellation and attempt identity (F86, F307)", () => {
  it("retires a pending findMatch on pagehide and releases its late waiting ticket", async () => {
    const { deps, matchmakingTicketRef, hasStartedRef } = makeDeps();
    const join = deferred<MatchmakingResponse>();
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();
    vi.stubGlobal("window", { addEventListener, removeEventListener });
    mockedFindMatch.mockReturnValue(join.promise);

    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedFindMatch).toHaveBeenCalledTimes(1));

    const pagehideHandler = addEventListener.mock.calls[0]?.[1] as (() => void) | undefined;
    expect(pagehideHandler).toBeTypeOf("function");
    pagehideHandler?.();
    expect(hasStartedRef.current).toBe(false);
    expect(matchmakingTicketRef.current).toBeNull();
    const statusCallsBeforeLateResponse = vi.mocked(deps.setStatus).mock.calls.length;

    join.resolve({ status: "waiting", ticket: "late-ticket", roomId: "r1" });
    await attempt;

    expect(deps.startAsHost).not.toHaveBeenCalled();
    expect(deps.joinAsGuest).not.toHaveBeenCalled();
    expect(mockedPollMatch).not.toHaveBeenCalled();
    expect(mockedLeaveMatch).toHaveBeenCalledTimes(1);
    expect(mockedLeaveMatch).toHaveBeenCalledWith(expect.any(String), "late-ticket", undefined, { keepalive: true });
    expect(matchmakingTicketRef.current).toBeNull();
    expect(hasStartedRef.current).toBe(false);
    expect(deps.setStatus).toHaveBeenCalledTimes(statusCallsBeforeLateResponse);
    expect(deps.patchStatus).not.toHaveBeenCalled();
    expect(removeEventListener).toHaveBeenCalledWith("pagehide", pagehideHandler);
  });

  it("(A) cancel while findMatch is pending starts no room and abandons the ticket it got back", async () => {
    const { deps, matchmakingTicketRef, hasStartedRef } = makeDeps();
    const join = deferred<MatchmakingResponse>();
    mockedFindMatch.mockReturnValue(join.promise);

    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedFindMatch).toHaveBeenCalledTimes(1));

    // The user cancels while the initial join request is still in flight.
    cancelLikeLeave(deps, hasStartedRef);
    join.resolve({ status: "waiting", ticket: "t1", roomId: "r1" });
    await attempt;

    expect(deps.startAsHost).not.toHaveBeenCalled();
    expect(deps.joinAsGuest).not.toHaveBeenCalled();
    expect(mockedLeaveMatch).toHaveBeenCalledWith(expect.any(String), "t1", undefined, { keepalive: true });
    expect(matchmakingTicketRef.current).toBeNull();
    expect(hasStartedRef.current).toBe(false);
    expect(deps.setStatus).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "error" }),
    );
  });

  it("(A) cancel while findMatch is pending does not join a room on an instant match", async () => {
    const { deps, hasStartedRef } = makeDeps();
    const join = deferred<MatchmakingResponse>();
    mockedFindMatch.mockReturnValue(join.promise);

    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedFindMatch).toHaveBeenCalledTimes(1));
    cancelLikeLeave(deps, hasStartedRef);
    join.resolve({
      status: "matched",
      match: makeMatch({ roomId: "r2", wsUrl: "wss://relay.example/room/r2" }),
      slotToken: "guest-slot-tok",
    });
    await attempt;

    expect(deps.joinAsGuest).not.toHaveBeenCalled();
    expect(deps.startAsHost).not.toHaveBeenCalled();
    expect(hasStartedRef.current).toBe(false);
  });

  it("(B1) a stale poll loop from attempt 1 does not leave or abandon attempt 2's live ticket", async () => {
    const { deps, matchmakingTicketRef, hasStartedRef } = makeDeps();
    const stalePoll = deferred<MatchmakingResponse>();
    const livePoll = deferred<MatchmakingResponse>();
    mockedFindMatch
      .mockResolvedValueOnce({ status: "waiting", ticket: "t1", roomId: "r1" })
      .mockResolvedValueOnce({ status: "waiting", ticket: "t2", roomId: "r2" });
    mockedPollMatch.mockImplementation((_game, ticket) =>
      ticket === "t1" ? stalePoll.promise : livePoll.promise,
    );

    const attempt1 = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedPollMatch).toHaveBeenCalledWith(expect.any(String), "t1"));
    cancelLikeLeave(deps, hasStartedRef);
    mockedLeaveMatch.mockClear();

    const attempt2 = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedPollMatch).toHaveBeenCalledWith(expect.any(String), "t2"));
    expect(matchmakingTicketRef.current).toBe("t2");

    // The stale loop's poll lands while attempt 2 owns the live ticket.
    stalePoll.resolve({ status: "waiting", ticket: "t1", roomId: "r1" });
    await attempt1;

    expect(mockedLeaveMatch).not.toHaveBeenCalledWith(expect.any(String), "t2");
    expect(matchmakingTicketRef.current).toBe("t2");

    livePoll.resolve({ status: "matched", match: makeMatch({ roomId: "r2", role: "host" }) });
    await attempt2;
    expect(mockedLeaveMatch).not.toHaveBeenCalledWith(expect.any(String), "t2");
  });

  it("(B2) a stale poll loop does not clobber attempt 2's hasStarted flag or post a timeout error", async () => {
    // maxPollMs 25 (makeDeps default): attempt 1's budget expires while its
    // poll is pending, so the stale loop reaches its timeout branch.
    const { deps, matchmakingTicketRef, hasStartedRef } = makeDeps();
    const stalePoll = deferred<MatchmakingResponse>();
    const livePoll = deferred<MatchmakingResponse>();
    mockedFindMatch
      .mockResolvedValueOnce({ status: "waiting", ticket: "t1", roomId: "r1" })
      .mockResolvedValueOnce({ status: "waiting", ticket: "t2", roomId: "r2" });
    mockedPollMatch.mockImplementation((_game, ticket) =>
      ticket === "t1" ? stalePoll.promise : livePoll.promise,
    );

    const attempt1 = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedPollMatch).toHaveBeenCalledWith(expect.any(String), "t1"));
    cancelLikeLeave(deps, hasStartedRef);

    const attempt2 = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedPollMatch).toHaveBeenCalledWith(expect.any(String), "t2"));
    await new Promise((resolve) => setTimeout(resolve, 40));

    stalePoll.resolve({ status: "waiting", ticket: "t1", roomId: "r1" });
    await attempt1;

    expect(hasStartedRef.current).toBe(true);
    expect(matchmakingTicketRef.current).toBe("t2");
    expect(deps.patchStatus).not.toHaveBeenCalled();

    livePoll.resolve({ status: "matched", match: makeMatch({ roomId: "r2", role: "host" }) });
    await attempt2;
  });


  it("marks the host quick-match even when the matched response carries no slotToken (F738 follow-up)", async () => {
    // An older Worker or a race can omit the slot token; deriving the mode
    // flag from Boolean(token) would silently disarm the absent-peer
    // deadline for a real quick-match host — the F726 wait returns.
    // The two deps write the same ref exactly as the real ones do
    // (roomLifecycle.startAsHost derives it from the token it is given), so
    // the pin fails if the mark runs before startAsHost (F744).
    const quickMatchHostRef = { current: false };
    const startAsHost = vi.fn((_roomId?: string, _wsUrl?: string, slotToken?: string) => {
      quickMatchHostRef.current = Boolean(slotToken);
    });
    const markQuickMatchHost = vi.fn(() => {
      quickMatchHostRef.current = true;
    });
    const { deps } = makeDeps({ startAsHost, markQuickMatchHost });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r1", role: "host" }),
    });

    await runQuickMatch(deps);

    expect(startAsHost).toHaveBeenCalledWith("r1", "wss://relay.example/room/r1", undefined);
    expect(markQuickMatchHost).toHaveBeenCalledTimes(1);
    expect(quickMatchHostRef.current).toBe(true);
  });
});

describe("runQuickMatch queue stage", () => {
  // The surface cannot tell "still in line" from "paired, room being built"
  // by status: both hold `creating`. `queue` is the explicit signal the
  // search UI (and the play-while-you-wait handoff) keys on.
  const patches = (deps: { setStatus: unknown }) =>
    vi.mocked(deps.setStatus as (p: Record<string, unknown>) => void).mock.calls.map(
      (call) => call[0] as Record<string, unknown>,
    );

  it("enters the queue as searching with the first status patch", async () => {
    const { deps } = makeDeps();
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });

    await runQuickMatch(deps);

    expect(patches(deps)[0]).toMatchObject({ status: "creating", queue: "searching" });
  });

  it("marks the pairing before the host room is built, so the handoff shows first", async () => {
    const startAsHost = vi.fn();
    const { deps } = makeDeps({ startAsHost });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r1", role: "host" }),
      slotToken: "host-slot",
    });

    await runQuickMatch(deps);

    const matchedAt = patches(deps).findIndex((p) => p.queue === "matched");
    expect(matchedAt).toBeGreaterThan(0);
    expect(vi.mocked(deps.setStatus).mock.invocationCallOrder[matchedAt]).toBeLessThan(
      startAsHost.mock.invocationCallOrder[0],
    );
  });

  it("marks an instant match and a deferred-bind guest match the same way", async () => {
    const joinAsGuest = vi.fn();
    const instant = makeDeps({ joinAsGuest });
    mockedFindMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r2" }),
    });
    await runQuickMatch(instant.deps);
    expect(patches(instant.deps).some((p) => p.queue === "matched")).toBe(true);
    expect(
      vi.mocked(instant.deps.setStatus).mock.invocationCallOrder.at(-1),
    ).toBeLessThan(joinAsGuest.mock.invocationCallOrder[0]);

    const deferred = makeDeps({ joinAsGuest: vi.fn() });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t2", roomId: "r3" });
    mockedPollMatch.mockResolvedValue({
      status: "matched",
      match: makeMatch({ roomId: "r4", role: "guest" }),
    });
    await runQuickMatch(deferred.deps);
    expect(patches(deferred.deps).some((p) => p.queue === "matched")).toBe(true);
  });

  it("leaves the queue when the search times out", async () => {
    const { deps } = makeDeps();
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    mockedPollMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });

    await runQuickMatch(deps);

    const updater = vi.mocked(deps.patchStatus).mock.calls[0][0] as (
      prev: Record<string, unknown>,
    ) => Record<string, unknown>;
    expect(updater({ status: "creating", queue: "searching" })).toMatchObject({
      status: "error",
      queue: "none",
    });
  });

  it("leaves the queue when the ticket expires or the service fails", async () => {
    const expired = makeDeps({ maxPollMs: 60_000 });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    const { TicketExpiredError } = await import("@/lib/matchmaking");
    mockedPollMatch.mockRejectedValue(new TicketExpiredError("t1"));
    await runQuickMatch(expired.deps);
    expect(patches(expired.deps).at(-1)).toMatchObject({ status: "error", queue: "none" });

    const failed = makeDeps();
    mockedFindMatch.mockRejectedValue(new Error("boom"));
    await runQuickMatch(failed.deps);
    expect(patches(failed.deps).at(-1)).toMatchObject({ status: "error", queue: "none" });
  });

  it("leaves the queue when the page was away", async () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const { deps } = makeDeps({ maxPollMs: 60_000 });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    let finishPoll!: () => void;
    mockedPollMatch.mockImplementation(
      () => new Promise((resolve) => {
        finishPoll = () => resolve({ status: "waiting", ticket: "t1", roomId: "r1" });
      }),
    );
    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedPollMatch).toHaveBeenCalledTimes(1));

    page.dispatchEvent(new Event("pagehide"));

    expect(patches(deps).at(-1)).toMatchObject({ status: "error", queue: "none" });
    finishPoll();
    await attempt;
  });
});

describe("single error reporter (fire-and-forget leaves)", () => {
  it("reports a failed abandonTicket leave with the caller label", async () => {
    const { deps, matchmakingTicketRef } = makeDeps();
    matchmakingTicketRef.current = "t1";
    const error = new Error("leave failed");
    mockedLeaveMatch.mockRejectedValueOnce(error);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    abandonTicket(deps, "test");

    await vi.waitFor(() =>
      expect(mockedReportError).toHaveBeenCalledWith(error, {
        source: "matchmaking.leave",
        label: "test",
      }),
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("reports a failed pagehide keepalive leave with the unload label", async () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const { deps } = makeDeps({ maxPollMs: 60_000 });
    mockedFindMatch.mockResolvedValue({ status: "waiting", ticket: "t1", roomId: "r1" });
    const error = new Error("leave failed");
    mockedLeaveMatch.mockRejectedValueOnce(error);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    let finishPoll!: () => void;
    mockedPollMatch.mockImplementation(
      () => new Promise((resolve) => {
        finishPoll = () => resolve({ status: "waiting", ticket: "t1", roomId: "r1" });
      }),
    );

    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedPollMatch).toHaveBeenCalledTimes(1));
    page.dispatchEvent(new Event("pagehide"));

    await vi.waitFor(() =>
      expect(mockedReportError).toHaveBeenCalledWith(error, {
        source: "matchmaking.leave",
        label: "on unload",
      }),
    );

    finishPoll();
    await attempt;
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("reports a failed late-ticket leave after cancellation", async () => {
    const { deps, hasStartedRef } = makeDeps();
    const join = deferred<MatchmakingResponse>();
    mockedFindMatch.mockReturnValue(join.promise);
    const error = new Error("leave failed");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const attempt = runQuickMatch(deps);
    await vi.waitFor(() => expect(mockedFindMatch).toHaveBeenCalledTimes(1));

    cancelLikeLeave(deps, hasStartedRef);
    mockedLeaveMatch.mockRejectedValueOnce(error);
    join.resolve({ status: "waiting", ticket: "late-ticket", roomId: "r1" });
    await attempt;

    await vi.waitFor(() =>
      expect(mockedReportError).toHaveBeenCalledWith(error, {
        source: "matchmaking.leave",
        label: "after cancel",
      }),
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
