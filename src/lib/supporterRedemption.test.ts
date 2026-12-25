import { describe, expect, it } from "vitest";
import {
  PROGRESS_KEY_PREFIX,
  TRANSIENT_PROGRESS_KEYS,
  createProgressBackup,
  parseProgressBackup,
} from "./progressBackup";
import {
  SUPPORTER_PACKS,
  SUPPORTER_STORAGE_KEY,
  formatSupporterCode,
  isPackUnlocked,
  readSupporterEntitlement,
} from "./supporterPacks";
import {
  decodeSupporterRedemptionCode,
  encodeSupporterRedemptionCode,
  redeemSupporterCode,
} from "./supporterRedemption";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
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

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const craftCrc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
};

const craftBase64Url = (bytes: readonly number[]): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64URL_ALPHABET[(triple >> 18) & 0x3f];
    out += BASE64URL_ALPHABET[(triple >> 12) & 0x3f];
    if (i + 1 < bytes.length) out += BASE64URL_ALPHABET[(triple >> 6) & 0x3f];
    if (i + 2 < bytes.length) out += BASE64URL_ALPHABET[triple & 0x3f];
  }
  return out;
};

const craftRedemptionCode = (packName: string): string => {
  const body = [...new TextEncoder().encode(packName)];
  body.push(craftCrc8(body));
  return `SUP1${craftBase64Url(body)}`;
};

describe("supporter redemption codes", () => {
  it("round-trips a code for every supporter pack", () => {
    expect(SUPPORTER_PACKS.length).toBeGreaterThan(0);
    for (const pack of SUPPORTER_PACKS) {
      const code = encodeSupporterRedemptionCode(pack.id);
      expect(code).not.toBeNull();
      expect(code?.startsWith("SUP1")).toBe(true);
      expect(decodeSupporterRedemptionCode(code as string)).toBe(pack.id);
    }
  });

  it("decodes hostile, truncated, wrong-checksum, and unknown-pack codes to null", () => {
    const valid = encodeSupporterRedemptionCode("premium-themes") as string;
    const wrongChecksum = `${valid.slice(0, -1)}${valid.endsWith("0") ? "1" : "0"}`;
    const hostile = [
      "",
      "   ",
      "SUP1",
      "SUP1!!!",
      "SUP2cHJlbWl1bS10aGVtZXM",
      "not-a-code",
      "TTT1.e30.00000000",
      formatSupporterCode(["premium-themes"]),
      wrongChecksum,
      valid.slice(0, valid.length - 3),
      valid.slice(0, 12),
      craftRedemptionCode("premium-gold"),
      craftRedemptionCode(""),
    ];
    for (const code of hostile) {
      expect(decodeSupporterRedemptionCode(code)).toBeNull();
    }
    expect(decodeSupporterRedemptionCode(null as unknown as string)).toBeNull();
    expect(
      decodeSupporterRedemptionCode(undefined as unknown as string),
    ).toBeNull();
  });

  it("accepts codes minted outside the module for known packs", () => {
    expect(decodeSupporterRedemptionCode(craftRedemptionCode("premium-marks"))).toBe(
      "premium-marks",
    );
  });
});

describe("redeemSupporterCode", () => {
  it("records the entitlement through the supporter packs store", () => {
    const { storage, data } = memoryStorage();
    const code = encodeSupporterRedemptionCode("premium-themes") as string;
    const result = redeemSupporterCode(code, storage);
    expect(result).toEqual({
      ok: true,
      packId: "premium-themes",
      alreadyUnlocked: false,
    });
    const entitlement = readSupporterEntitlement(storage);
    expect(isPackUnlocked(entitlement, "premium-themes")).toBe(true);
    expect(isPackUnlocked(entitlement, "premium-marks")).toBe(false);
    expect(data.has(SUPPORTER_STORAGE_KEY)).toBe(true);
  });

  it("unlocks packs cumulatively and stays idempotent on repeat redemption", () => {
    const { storage } = memoryStorage();
    const themes = encodeSupporterRedemptionCode("premium-themes") as string;
    const marks = encodeSupporterRedemptionCode("premium-marks") as string;
    expect(redeemSupporterCode(themes, storage)).toEqual({
      ok: true,
      packId: "premium-themes",
      alreadyUnlocked: false,
    });
    expect(redeemSupporterCode(themes, storage)).toEqual({
      ok: true,
      packId: "premium-themes",
      alreadyUnlocked: true,
    });
    expect(redeemSupporterCode(marks, storage)).toEqual({
      ok: true,
      packId: "premium-marks",
      alreadyUnlocked: false,
    });
    expect(readSupporterEntitlement(storage).packs).toEqual([
      "premium-themes",
      "premium-marks",
    ]);
  });

  it("changes nothing when the code does not decode", () => {
    const { storage, data } = memoryStorage({
      "tic-tac-toe:guestId": "guest:1",
    });
    expect(redeemSupporterCode("SUP1.bogus", storage)).toEqual({ ok: false });
    expect(readSupporterEntitlement(storage).packs).toEqual([]);
    expect(data.has(SUPPORTER_STORAGE_KEY)).toBe(false);
    expect(data.get("tic-tac-toe:guestId")).toBe("guest:1");
  });

  it("carries the redeemed entitlement inside a progress transfer backup", () => {
    const { storage } = memoryStorage();
    const code = encodeSupporterRedemptionCode("premium-marks") as string;
    redeemSupporterCode(code, storage);
    const backup = parseProgressBackup(createProgressBackup(storage));
    expect(backup).not.toBeNull();
    expect(backup?.entries[SUPPORTER_STORAGE_KEY]).toBeTruthy();
    expect(SUPPORTER_STORAGE_KEY.startsWith(PROGRESS_KEY_PREFIX)).toBe(true);
    expect(TRANSIENT_PROGRESS_KEYS).not.toContain(SUPPORTER_STORAGE_KEY);
  });

  it("leaves free defaults and unrelated progress untouched before any redemption", () => {
    const { storage, data } = memoryStorage({
      "tic-tac-toe:guestId": "guest:1",
      "tic-tac-toe:local-game-snapshot": '{"turn":1}',
    });
    expect(readSupporterEntitlement(storage).packs).toEqual([]);
    redeemSupporterCode("not-a-real-code", storage);
    expect(data.get("tic-tac-toe:guestId")).toBe("guest:1");
    expect(data.get("tic-tac-toe:local-game-snapshot")).toBe('{"turn":1}');
    expect(data.has(SUPPORTER_STORAGE_KEY)).toBe(false);
  });
});
