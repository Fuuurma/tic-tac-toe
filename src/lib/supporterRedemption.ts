import { getBrowserStorage } from "@/lib/storage";
import {
  formatSupporterCode,
  grantSupporterCode,
  isPackUnlocked,
  isSupporterPackId,
  readSupporterEntitlement,
  type SupporterPackId,
} from "@/lib/supporterPacks";

const CODE_PREFIX = "SUP1";
const CRC_POLY = 0x07;
const MAX_CODE_LENGTH = 64;
const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const crc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ CRC_POLY) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
};

const base64UrlEncode = (bytes: readonly number[]): string => {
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

const base64UrlDecode = (text: string): number[] | null => {
  if (text.length % 4 === 1) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const char of text) {
    const value = BASE64URL_ALPHABET.indexOf(char);
    if (value === -1) return null;
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return out;
};

const encodeUtf8 = (text: string): number[] => [
  ...new TextEncoder().encode(text),
];

const decodeUtf8 = (bytes: readonly number[]): string =>
  new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));

export function encodeSupporterRedemptionCode(
  packId: SupporterPackId,
): string | null {
  try {
    if (!isSupporterPackId(packId)) return null;
    const body = encodeUtf8(packId);
    body.push(crc8(body));
    return CODE_PREFIX + base64UrlEncode(body);
  } catch {
    return null;
  }
}

export function decodeSupporterRedemptionCode(
  code: string,
): SupporterPackId | null {
  try {
    if (typeof code !== "string") return null;
    const text = code.replace(/\s+/g, "");
    if (
      text.length === 0 ||
      text.length > MAX_CODE_LENGTH ||
      !text.startsWith(CODE_PREFIX)
    ) {
      return null;
    }
    const payload = text.slice(CODE_PREFIX.length);
    const bytes = base64UrlDecode(payload);
    if (bytes === null || bytes.length < 2) return null;
    if (base64UrlEncode(bytes) !== payload) return null;
    if (crc8(bytes.slice(0, bytes.length - 1)) !== bytes[bytes.length - 1]) {
      return null;
    }
    const packId: unknown = decodeUtf8(bytes.slice(0, bytes.length - 1));
    return isSupporterPackId(packId) ? packId : null;
  } catch {
    return null;
  }
}

export type SupporterRedemption =
  | { ok: true; packId: SupporterPackId; alreadyUnlocked: boolean }
  | { ok: false };

export function redeemSupporterCode(
  code: string,
  storage: Storage | null = getBrowserStorage(),
): SupporterRedemption {
  const packId = decodeSupporterRedemptionCode(code);
  if (packId === null) return { ok: false };
  const alreadyUnlocked = isPackUnlocked(
    readSupporterEntitlement(storage),
    packId,
  );
  const grant = grantSupporterCode(formatSupporterCode([packId]), storage);
  return grant.ok ? { ok: true, packId, alreadyUnlocked } : { ok: false };
}
