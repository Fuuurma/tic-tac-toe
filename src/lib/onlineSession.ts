import {
  Color,
  SymbolShape,
  type PeerSide,
  type TurnAction,
} from "@/game/constants";
import { sanitizeDisplayName } from "@/lib/identity";
import { ROOM_ID_PATTERN } from "@/lib/roomId";
import { getBrowserStorage } from "@/lib/storage";

export const ONLINE_SESSION_KEY = "tic-tac-toe:online-session";
export const ONLINE_SESSION_VERSION = 1;
export const ONLINE_SESSION_RESUME_MS = 30_000;

export interface OnlineSession {
  version: typeof ONLINE_SESSION_VERSION;
  roomId: string;
  role: PeerSide;
  onlineAction: TurnAction;
  displayName: string;
  color: Color;
  playerShape: SymbolShape;
  opponentName?: string;
  opponentShape?: SymbolShape;
  resultRecorded: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isPeerSide = (value: unknown): value is PeerSide =>
  value === "host" || value === "guest";

const isTurnAction = (value: unknown): value is TurnAction =>
  value === "create" || value === "join" || value === "quick";

const isColor = (value: unknown): value is Color =>
  typeof value === "string" &&
  (Object.values(Color) as string[]).includes(value);

const isSymbolShape = (value: unknown): value is SymbolShape =>
  typeof value === "string" &&
  (Object.values(SymbolShape) as string[]).includes(value);

const isCanonicalDisplayName = (value: unknown): value is string =>
  typeof value === "string" && sanitizeDisplayName(value) === value;

const isRoomId = (value: unknown): value is string =>
  typeof value === "string" && ROOM_ID_PATTERN.test(value);

function isOnlineSession(value: unknown): value is OnlineSession {
  if (!isRecord(value)) return false;
  return (
    value.version === ONLINE_SESSION_VERSION &&
    isRoomId(value.roomId) &&
    isPeerSide(value.role) &&
    isTurnAction(value.onlineAction) &&
    isCanonicalDisplayName(value.displayName) &&
    isColor(value.color) &&
    isSymbolShape(value.playerShape) &&
    (value.opponentName === undefined ||
      isCanonicalDisplayName(value.opponentName)) &&
    (value.opponentShape === undefined || isSymbolShape(value.opponentShape)) &&
    typeof value.resultRecorded === "boolean"
  );
}

function removeStoredOnlineSession(storage: Storage): void {
  try {
    storage.removeItem(ONLINE_SESSION_KEY);
  } catch {
    return;
  }
}

export function readOnlineSession(
  storage: Storage | null = getBrowserStorage(),
): OnlineSession | null {
  if (!storage) return null;
  let stored: string | null;
  try {
    stored = storage.getItem(ONLINE_SESSION_KEY);
  } catch {
    return null;
  }
  if (stored === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(stored);
  } catch {
    removeStoredOnlineSession(storage);
    return null;
  }
  const savedAt = isRecord(raw) ? raw.savedAt : undefined;
  if (!isOnlineSession(raw)) {
    removeStoredOnlineSession(storage);
    return null;
  }
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) {
    removeStoredOnlineSession(storage);
    return null;
  }
  if (Math.abs(Date.now() - savedAt) > ONLINE_SESSION_RESUME_MS) {
    removeStoredOnlineSession(storage);
    return null;
  }
  return {
    version: ONLINE_SESSION_VERSION,
    roomId: raw.roomId,
    role: raw.role,
    onlineAction: raw.onlineAction,
    displayName: raw.displayName,
    color: raw.color,
    playerShape: raw.playerShape,
    ...(raw.opponentName === undefined
      ? {}
      : { opponentName: raw.opponentName }),
    ...(raw.opponentShape === undefined
      ? {}
      : { opponentShape: raw.opponentShape }),
    resultRecorded: raw.resultRecorded,
  };
}

export function isExpiredOnlineSessionStored(
  storage: Storage | null = getBrowserStorage(),
): boolean {
  if (!storage) return false;
  let stored: string | null;
  try {
    stored = storage.getItem(ONLINE_SESSION_KEY);
  } catch {
    return false;
  }
  if (stored === null) return false;
  let raw: unknown;
  try {
    raw = JSON.parse(stored);
  } catch {
    return false;
  }
  const savedAt = isRecord(raw) ? raw.savedAt : undefined;
  if (!isOnlineSession(raw)) return false;
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) return false;
  return Math.abs(Date.now() - savedAt) > ONLINE_SESSION_RESUME_MS;
}

const storedRecord = (session: OnlineSession, savedAt: number) => ({
  version: ONLINE_SESSION_VERSION,
  roomId: session.roomId,
  role: session.role,
  onlineAction: session.onlineAction,
  displayName: session.displayName,
  color: session.color,
  playerShape: session.playerShape,
  ...(session.opponentName === undefined
    ? {}
    : { opponentName: session.opponentName }),
  ...(session.opponentShape === undefined
    ? {}
    : { opponentShape: session.opponentShape }),
  resultRecorded: session.resultRecorded,
  savedAt,
});

export function writeOnlineSession(
  session: OnlineSession,
  storage: Storage | null = getBrowserStorage(),
): boolean {
  if (!storage || !isOnlineSession(session)) return false;
  try {
    storage.setItem(
      ONLINE_SESSION_KEY,
      JSON.stringify(storedRecord(session, Date.now())),
    );
    return true;
  } catch {
    return false;
  }
}

export function refreshOnlineSession(
  storage: Storage | null = getBrowserStorage(),
): boolean {
  if (!storage) return false;
  let raw: unknown;
  try {
    raw = JSON.parse(storage.getItem(ONLINE_SESSION_KEY) ?? "null");
  } catch {
    return false;
  }
  if (!isOnlineSession(raw)) return false;
  try {
    storage.setItem(
      ONLINE_SESSION_KEY,
      JSON.stringify(storedRecord(raw, Date.now())),
    );
    return true;
  } catch {
    return false;
  }
}

export function opponentSessionFields(
  player: { username: string; shape: SymbolShape } | null,
): Pick<OnlineSession, "opponentName" | "opponentShape"> {
  if (player === null) return {};
  return {
    ...(isCanonicalDisplayName(player.username)
      ? { opponentName: player.username }
      : {}),
    ...(isSymbolShape(player.shape) ? { opponentShape: player.shape } : {}),
  };
}

export function clearOnlineSession(
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(ONLINE_SESSION_KEY);
  } catch {
    return;
  }
}

export function readOnlineSessionResultRecorded(
  roomId: string,
  storage: Storage | null = getBrowserStorage(),
): boolean {
  if (!roomId) return false;
  const session = readOnlineSession(storage);
  return session?.roomId === roomId ? session.resultRecorded : false;
}
