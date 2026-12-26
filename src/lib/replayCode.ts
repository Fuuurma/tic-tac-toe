import { GameVariants, type GameVariant } from "../game/constants";
import type { Move } from "../game/logic";

export const MAX_REPLAY_MOVES = 200;

const REPLAY_VERSION = 1;
const REPLAY_NULL_FROM = 15;
const CRC_POLY = 0x07;
const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const VARIANT_VALUES: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];
const MAX_REPLAY_BYTES = 3 + MAX_REPLAY_MOVES + 1;
const MAX_REPLAY_CODE_LENGTH = Math.ceil(MAX_REPLAY_BYTES / 3) * 4;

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

export function encodeReplayCode(match: {
  variant: GameVariant;
  moves: readonly Move[];
}): string {
  const variantIndex = Math.max(0, VARIANT_VALUES.indexOf(match.variant));
  const body: number[] = [
    REPLAY_VERSION,
    variantIndex,
    match.moves.length & 0xff,
  ];
  for (const move of match.moves) {
    const fromNibble = move.from === null ? REPLAY_NULL_FROM : move.from;
    body.push(((fromNibble & 0x0f) << 4) | (move.to & 0x0f));
  }
  body.push(crc8(body));
  return base64UrlEncode(body);
}

export function decodeReplayCode(
  code: string,
): { variant: GameVariant; moves: Move[] } | null {
  try {
    if (typeof code !== "string") return null;
    const text = code.trim();
    if (text.length === 0 || text.length > MAX_REPLAY_CODE_LENGTH) return null;
    const bytes = base64UrlDecode(text);
    if (bytes === null || bytes.length < 4) return null;
    if (base64UrlEncode(bytes) !== text) return null;
    if (crc8(bytes.slice(0, bytes.length - 1)) !== bytes[bytes.length - 1]) {
      return null;
    }
    if (bytes[0] !== REPLAY_VERSION) return null;
    const variant = VARIANT_VALUES[bytes[1]];
    if (variant === undefined) return null;
    const moveCount = bytes[2];
    if (moveCount > MAX_REPLAY_MOVES) return null;
    if (bytes.length !== 3 + moveCount + 1) return null;
    const moves: Move[] = [];
    for (let i = 0; i < moveCount; i += 1) {
      const byte = bytes[3 + i];
      const fromNibble = byte >> 4;
      const to = byte & 0x0f;
      if (to > 8) return null;
      if (fromNibble !== REPLAY_NULL_FROM && fromNibble > 8) return null;
      const from = fromNibble === REPLAY_NULL_FROM ? null : fromNibble;
      if (from !== null && from === to) return null;
      moves.push({ from, to });
    }
    return { variant, moves };
  } catch {
    return null;
  }
}
