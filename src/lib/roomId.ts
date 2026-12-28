export const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

export const normalizeRoomId = (value: string | null | undefined): string => {
  const roomId = value?.trim() ?? "";
  return ROOM_ID_PATTERN.test(roomId) ? roomId : "";
};

export interface RoomInvite {
  seed: string;
  present: boolean;
}

export const NO_ROOM_INVITE: RoomInvite = { seed: "", present: false };

export const roomInvite = (seed: string): RoomInvite => ({
  seed: seed.trim(),
  present: true,
});

export const readRoomInvite = (search: string): RoomInvite => {
  const raw = new URLSearchParams(search).get("room");
  return raw === null ? NO_ROOM_INVITE : roomInvite(raw);
};

const ROOM_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

const ROOM_ID_LENGTH = 32;

const fallbackRoomId = (): string => {
  if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") {
    throw new Error("Secure random number generation is unavailable");
  }
  const bytes = new Uint8Array(ROOM_ID_LENGTH);
  crypto.getRandomValues(bytes);
  let roomId = "";
  for (const byte of bytes) {
    roomId += ROOM_ID_ALPHABET[byte & 63];
  }
  return roomId;
};

export const generateRoomId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return fallbackRoomId();
};
