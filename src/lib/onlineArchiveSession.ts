import { getBrowserSessionStorage } from "@/lib/storage";

const fallback = new Map<string, boolean>();

const keyForRoom = (roomId: string) => `tic-tac-toe:online-archive:${roomId}`;

export function isOnlineArchiveRecorded(roomId: string): boolean {
  const recorded = fallback.get(roomId);
  if (recorded !== undefined) return recorded;
  try {
    return getBrowserSessionStorage()?.getItem(keyForRoom(roomId)) === "1";
  } catch {
    return false;
  }
}

export function setOnlineArchiveRecorded(roomId: string, recorded: boolean): void {
  fallback.set(roomId, recorded);
  const storage = getBrowserSessionStorage();
  if (!storage) return;
  try {
    if (recorded) storage.setItem(keyForRoom(roomId), "1");
    else storage.removeItem(keyForRoom(roomId));
    fallback.delete(roomId);
  } catch {
    return;
  }
}
