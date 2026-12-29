import { getBrowserSessionStorage } from "@/lib/storage";

export const ONLINE_ARCHIVE_SESSION_KEY = "tic-tac-toe:online-archive";

const fallbackRecorded = new Set<string>();

const keyForRoom = (roomId: string): string =>
  `${ONLINE_ARCHIVE_SESSION_KEY}:${roomId}`;

export function isOnlineArchiveRecorded(
  roomId: string,
  storage: Storage | null = getBrowserSessionStorage(),
): boolean {
  const key = keyForRoom(roomId);
  if (!storage) return fallbackRecorded.has(key);
  try {
    return storage.getItem(key) !== null;
  } catch {
    return fallbackRecorded.has(key);
  }
}

export function markOnlineArchiveRecorded(
  roomId: string,
  storage: Storage | null = getBrowserSessionStorage(),
): void {
  const key = keyForRoom(roomId);
  if (!storage) {
    fallbackRecorded.add(key);
    return;
  }
  try {
    storage.setItem(key, "1");
    fallbackRecorded.delete(key);
  } catch {
    fallbackRecorded.add(key);
  }
}

export function clearOnlineArchiveRecorded(
  roomId: string,
  storage: Storage | null = getBrowserSessionStorage(),
): void {
  const key = keyForRoom(roomId);
  fallbackRecorded.delete(key);
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    return;
  }
}
