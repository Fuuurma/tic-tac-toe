import { type PeerSide } from "@/game/constants";
import { t } from "@/i18n/language";
import { isPeerMessage } from "@/lib/peer.wire";
import { ROOM_ID_PATTERN } from "@/lib/roomId";

type Match = {
  roomId: string;
  role: PeerSide;
  host: {
    peerId: string;
    displayName: string;
    guestId: string;
  };
  guest: {
    peerId: string;
    displayName: string;
    guestId: string;
  };
  /**
   * Direct WebSocket URL for the room relay. Only set when the
   * matchmaking service knows the room ID format (in our stack,
   * the Cloudflare Durable Object WebSocket relay). When present,
   * the client should open this URL directly.
   */
  wsUrl?: string;
};

export type MatchmakingResponse =
  | { status: "waiting"; ticket: string; roomId: string }
  | { status: "matched"; match: Match; slotToken?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

function isParticipant(value: unknown): value is Match["host"] {
  if (!isRecord(value)) return false;
  const { peerId, displayName, guestId } = value;
  if (
    typeof peerId !== "string" ||
    typeof displayName !== "string" ||
    typeof guestId !== "string"
  ) {
    return false;
  }
  if (hasControlCharacters(peerId) || hasControlCharacters(guestId)) {
    return false;
  }
  return (
    isPeerMessage({ type: "join", displayName, guestId }) &&
    isPeerMessage({ type: "join", displayName, guestId: peerId })
  );
}

function expectedWsOrigin(baseUrl?: string): string | null {
  try {
    const url = new URL(resolveBaseUrl(baseUrl));
    const protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${url.host}`;
  } catch {
    return null;
  }
}

function isValidWsUrlValue(wsUrl: unknown, baseUrl?: string): wsUrl is string | undefined {
  if (wsUrl === undefined) return true;
  if (typeof wsUrl !== "string") return false;
  const expectedOrigin = expectedWsOrigin(baseUrl);
  if (expectedOrigin === null) return false;
  try {
    return new URL(wsUrl).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function parseMatched(matchRaw: unknown, baseUrl?: string): Match | null {
  if (!isRecord(matchRaw)) return null;
  const { roomId, role, host, guest, wsUrl } = matchRaw;
  const isValidRole = role === "host" || role === "guest";
  const isValidWsUrl = isValidWsUrlValue(wsUrl, baseUrl);
  if (
    typeof roomId !== "string" ||
    !ROOM_ID_PATTERN.test(roomId) ||
    !isValidRole ||
    !isParticipant(host) ||
    !isParticipant(guest) ||
    !isValidWsUrl
  ) {
    return null;
  }
  return wsUrl === undefined
    ? { roomId, role, host, guest }
    : { roomId, role, host, guest, wsUrl };
}

/** The wire is not the type system: a 200 with `{}`, an error body, or a
 *  newer response shape must not flow through as a cast — downstream reads
 *  `response.ticket` (→ `?ticket=undefined` poll loop) and `match.roomId`
 *  (→ crash) verbatim (devin 2026-09-10 finding). */
export function parseMatchmakingResponse(data: unknown, baseUrl?: string): MatchmakingResponse {
  if (!isRecord(data)) {
    throw new Error("Malformed matchmaking response: not an object");
  }
  if (data.status === "waiting" && typeof data.ticket === "string" && typeof data.roomId === "string") {
    return { status: "waiting", ticket: data.ticket, roomId: data.roomId };
  }
  if (data.status === "matched") {
    const match = parseMatched(data.match, baseUrl);
    if (match) {
      const slotToken = typeof data.slotToken === "string" ? data.slotToken : undefined;
      return {
        status: "matched",
        match,
        ...(slotToken === undefined ? {} : { slotToken }),
      };
    }
  }
  throw new Error("Malformed matchmaking response: unexpected shape");
}

interface FindMatchOptions {
  game: string;
  peerId: string;
  displayName: string;
  guestId: string;
  baseUrl?: string;
}

const _matchmakingUrl = import.meta.env.VITE_MATCHMAKING_URL;

/**
 * Whether this build can reach a matchmaking backend at all.
 *
 * A production build without `VITE_MATCHMAKING_URL` is a build misconfig,
 * and it used to be enforced with a throw at module scope. That throw was
 * inside the lazily-loaded online chunk, so it escalated to the app-wide
 * ErrorBoundary: one missing variable replaced the whole product, including
 * the single-player games the visitor was playing, with a developer-facing
 * message. The URL is now resolved per call so only online play fails, and
 * only when it is actually used.
 */
export const MATCHMAKING_CONFIGURED = Boolean(_matchmakingUrl);

const MATCHMAKING_BASE_URL =
  _matchmakingUrl || "http://127.0.0.1:8787";

/** Thrown when online play is invoked in a build with no backend configured. */
export const MATCHMAKING_UNAVAILABLE_MESSAGE =
  "Online play isn't available in this build.";

/**
 * A production build with no backend: every online entry point (quick,
 * create, join) is unusable, and resolveBaseUrl refuses rather than let a
 * visitor's browser dial its own 127.0.0.1. Local dev keeps the default.
 */
export const ONLINE_UNAVAILABLE = import.meta.env.PROD && !_matchmakingUrl;

const resolveBaseUrl = (override?: string): string => {
  if (override) return override;
  if (ONLINE_UNAVAILABLE) throw new Error(t("lobby.backendMissing"));
  return MATCHMAKING_BASE_URL;
};

export const MATCH_POLL_INITIAL_DELAY_MS = 1_000;
export const MATCH_POLL_MAX_DELAY_MS = 4_000;

/** Hard fetch timeout — a hung connection must not stall the poll loop. */
const MATCHMAKING_TIMEOUT_MS = 10_000;
const LEAVE_TIMEOUT_MS = 5_000;

function matchmakingEndpoint(game: string, path: string, baseUrl?: string): string {
  return `${resolveBaseUrl(baseUrl)}/api/matchmaking/${game}/${path}`;
}

function fetchJson(
  url: string,
  method: "GET" | "POST",
  timeoutMs: number,
  body?: unknown,
  keepalive = false,
): Promise<Response> {
  return fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
    keepalive,
  });
}

async function throwMatchmakingError(action: string, response: Response): Promise<never> {
  const body = await response.text();
  throw new Error(`Matchmaking ${action} failed: ${response.status} ${body}`);
}

/**
 * The queue no longer knows this ticket: it expired (or was consumed) and
 * no further poll can pair it. Terminal, unlike a 5xx or a hung fetch —
 * callers stop polling on this error instead of burning retries and
 * showing the raw 404 body to the player.
 */
export class TicketExpiredError extends Error {
  readonly ticket: string;
  constructor(ticket: string) {
    super(`Matchmaking ticket expired: ${ticket}`);
    this.name = "TicketExpiredError";
    this.ticket = ticket;
  }
}

export function getMatchPollDelay(attempt: number): number {
  if (!isNonNegativeInteger(attempt)) return MATCH_POLL_INITIAL_DELAY_MS;
  return Math.min(
    MATCH_POLL_INITIAL_DELAY_MS * 2 ** attempt,
    MATCH_POLL_MAX_DELAY_MS,
  );
}

/**
 * Live queue/match depth for a game, used for the "N players online"
 * readout. Counts are the Worker's own and are approximate by nature:
 * tickets expire, tabs close without a clean leave, and a match is only
 * known once both tickets have been consumed.
 */
export interface MatchmakingHealth {
  game: string;
  /** Players sitting in the matchmaking queue right now. */
  waiting: number;
  /** Matches formed and not yet expired. Each one is two players. */
  matches: number;
}

/**
 * The wire is not the type system, same rule as the matchmaking response:
 * a proxy error page, an HTML body, or a future shape must not reach the
 * UI as a number. Anything unexpected yields `null`, which the UI renders
 * as "count unavailable" rather than as a confident wrong 0.
 */
export function parseMatchmakingHealth(data: unknown): MatchmakingHealth | null {
  if (!isRecord(data) || data.ok !== true || typeof data.game !== "string") {
    return null;
  }
  const { waiting, matches } = data;
  if (!isNonNegativeInteger(waiting) || !isNonNegativeInteger(matches)) {
    return null;
  }
  return { game: data.game, waiting, matches };
}

/** Players a visitor could plausibly meet: everyone queued plus both
 *  players of every live match. */
export function totalOnlinePlayers(health: MatchmakingHealth): number {
  return health.waiting + health.matches * 2;
}

/**
 * Best-effort queue depth. Callers treat a throw as "unknown", never as 0 —
 * a hard 0 next to the Quick Match button would read as "nobody is playing"
 * and talk people out of pressing it.
 */
export async function fetchMatchmakingHealth(
  game: string,
  baseUrl?: string,
): Promise<MatchmakingHealth> {
  const response = await fetchJson(
    matchmakingEndpoint(game, "health", baseUrl),
    "GET",
    MATCHMAKING_TIMEOUT_MS,
  );
  if (!response.ok) {
    throw new Error(`Matchmaking health failed: ${response.status}`);
  }
  const parsed = parseMatchmakingHealth(await response.json());
  if (!parsed || parsed.game !== game) {
    throw new Error("Malformed matchmaking health response");
  }
  return parsed;
}

export async function findMatch(options: FindMatchOptions): Promise<MatchmakingResponse> {
  const response = await fetchJson(
    matchmakingEndpoint(options.game, "join", options.baseUrl),
    "POST",
    MATCHMAKING_TIMEOUT_MS,
    {
      peerId: options.peerId,
      displayName: options.displayName,
      guestId: options.guestId,
    },
  );

  if (!response.ok) {
    await throwMatchmakingError("join", response);
  }

  return parseMatchmakingResponse(await response.json(), options.baseUrl);
}

export async function pollMatch(
  game: string,
  ticket: string,
  baseUrl?: string,
): Promise<MatchmakingResponse> {
  const response = await fetchJson(
    matchmakingEndpoint(game, `poll?ticket=${encodeURIComponent(ticket)}`, baseUrl),
    "GET",
    MATCHMAKING_TIMEOUT_MS,
  );

  if (!response.ok) {
    const body = await response.text();
    if (response.status === 404 && body.includes("ticket not found")) {
      throw new TicketExpiredError(ticket);
    }
    throw new Error(`Matchmaking poll failed: ${response.status} ${body}`);
  }

  return parseMatchmakingResponse(await response.json(), baseUrl);
}

export async function leaveMatch(
  game: string,
  ticket: string,
  baseUrl?: string,
  options?: { keepalive?: boolean },
): Promise<void> {
  const response = await fetchJson(
    matchmakingEndpoint(game, "leave", baseUrl),
    "POST",
    LEAVE_TIMEOUT_MS,
    { ticket },
    // `keepalive` lets the request outlive the page — required for the
    // pagehide cancel-on-disconnect path, where an ordinary fetch is
    // killed with the tab before it reaches the Worker.
    options?.keepalive === true,
  );
  if (!response.ok) {
    await throwMatchmakingError("leave", response);
  }
}

/**
 * Build a WebSocket URL for the given room when the matchmaking service
 * uses the Cloudflare Durable Object relay.
 *
 * Used as a fallback when the matchmaking response doesn't pre-include
 * `match.wsUrl` — typically the host (a "waiting" response from matchmaking).
 */
export function buildRoomWsUrl(roomId: string, baseUrl?: string): string {
  const trimmedRoomId = roomId.trim();
  if (!trimmedRoomId) {
    throw new Error("roomId must not be blank");
  }
  // Note: the `game` query param is intentionally NOT set here —
  // RoomClient.openSocket owns it (single writer, devin 09-07 20:05
  // finding 6); a double-set silently overwrote whatever the caller's
  // wsUrl carried.
  const url = new URL(`/room/${encodeURIComponent(trimmedRoomId)}`, resolveBaseUrl(baseUrl));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}
