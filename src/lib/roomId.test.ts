import { afterEach, describe, expect, it, vi } from "vitest";
import { generateRoomId, normalizeRoomId, readRoomInvite, ROOM_ID_PATTERN } from "@/lib/roomId";

describe("normalizeRoomId", () => {
  it("accepts generated and URL-safe room IDs", () => {
    expect(normalizeRoomId(" a1b2-c3_d4 ")).toBe("a1b2-c3_d4");
    expect(normalizeRoomId("x".repeat(64))).toHaveLength(64);
  });

  it("rejects malformed room IDs", () => {
    expect(normalizeRoomId("../admin")).toBe("");
    expect(normalizeRoomId("abc")).toBe("");
    expect(normalizeRoomId("x".repeat(65))).toBe("");
    expect(normalizeRoomId(null)).toBe("");
  });
});

describe("readRoomInvite", () => {
  it("keeps the code the link carried, trimmed and decoded", () => {
    expect(readRoomInvite("?room=friday-game")).toEqual({
      seed: "friday-game",
      present: true,
    });
    expect(readRoomInvite("?room=bad%20code")).toEqual({
      seed: "bad code",
      present: true,
    });
    expect(readRoomInvite("?room=%20friday-game%20")).toEqual({
      seed: "friday-game",
      present: true,
    });
  });

  it("tells an empty room parameter apart from no room parameter", () => {
    expect(readRoomInvite("?room=")).toEqual({ seed: "", present: true });
    expect(readRoomInvite("")).toEqual({ seed: "", present: false });
    expect(readRoomInvite("?mode=online")).toEqual({ seed: "", present: false });
  });
});

describe("generateRoomId", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns a room id long enough that guessing is not trivial", () => {
    const roomId = generateRoomId();
    expect(roomId.length).toBeGreaterThanOrEqual(32);
    expect(roomId.length).toBeLessThanOrEqual(64);
    expect(roomId).toMatch(ROOM_ID_PATTERN);
  });

  it("falls back to crypto.getRandomValues when randomUUID is unavailable", () => {
    const mathRandom = vi.spyOn(Math, "random");
    vi.stubGlobal("crypto", {
      getRandomValues: (array: Uint8Array) => {
        for (let i = 0; i < array.length; i += 1) {
          array[i] = i;
        }
        return array;
      },
    });

    const roomId = generateRoomId();

    expect(roomId).toBe("abcdefghijklmnopqrstuvwxyzABCDEF");
    expect(generateRoomId()).toBe(roomId);
    expect(roomId).toMatch(ROOM_ID_PATTERN);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it("maps every byte into the room id alphabet", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (array: Uint8Array) => {
        array.fill(255);
        return array;
      },
    });

    const roomId = generateRoomId();

    expect(roomId).toBe("-".repeat(32));
    expect(roomId).toMatch(ROOM_ID_PATTERN);
  });

  it("throws when no crypto randomness is available", () => {
    vi.stubGlobal("crypto", {});
    expect(() => generateRoomId()).toThrow();

    vi.stubGlobal("crypto", undefined);
    expect(() => generateRoomId()).toThrow();
  });
});
