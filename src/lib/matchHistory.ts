import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  PlayerSymbol,
  type AI_Difficulty as AiDifficulty,
  type GameMode,
  type GameVariant,
} from "@/game/constants";
import type { Move } from "@/game/logic";
import { getBrowserStorage } from "@/lib/storage";

export interface ArchivedMatch {
  id: string;
  playedAt: string;
  variant: GameVariant;
  mode: GameMode;
  aiDifficulty?: AiDifficulty;
  players: { X: string; O: string };
  winner: PlayerSymbol | null;
  forfeited?: boolean;
  moves: Move[];
}

export const MATCH_HISTORY_LIMIT = 40;
export const MATCH_HISTORY_STORAGE_KEY = "tic-tac-toe:match-history:v1";

const MAX_MOVES = 200;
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
const MAX_REPLAY_BYTES = 3 + MAX_MOVES + 1;
const MAX_REPLAY_CODE_LENGTH = Math.ceil(MAX_REPLAY_BYTES / 3) * 4;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(
  values: Record<string, T>,
  value: unknown,
): value is T =>
  typeof value === "string" &&
  (Object.values(values) as string[]).includes(value);

const isVariant = (value: unknown): value is GameVariant =>
  isOneOf(GameVariants, value);

const isMode = (value: unknown): value is GameMode => isOneOf(GameModes, value);

const isDifficulty = (value: unknown): value is AiDifficulty =>
  isOneOf(AI_Difficulty, value);

const isPlayerSymbol = (value: unknown): value is PlayerSymbol =>
  value === PlayerSymbol.X || value === PlayerSymbol.O;

const isCell = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 8;

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  !Number.isNaN(Date.parse(value));

const parseMoves = (value: unknown): Move[] | null => {
  if (!Array.isArray(value) || value.length > MAX_MOVES) return null;
  const moves: Move[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const { from, to } = entry;
    if (!isCell(to)) return null;
    if (from !== null && !isCell(from)) return null;
    if (from !== null && from === to) return null;
    moves.push({ from: from as number | null, to });
  }
  return moves;
};

const parseMatch = (value: unknown): ArchivedMatch | null => {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (!isIsoTimestamp(value.playedAt)) return null;
  if (!isVariant(value.variant)) return null;
  if (!isMode(value.mode)) return null;
  if (value.aiDifficulty !== undefined && !isDifficulty(value.aiDifficulty)) {
    return null;
  }
  if (!isRecord(value.players)) return null;
  if (
    typeof value.players[PlayerSymbol.X] !== "string" ||
    typeof value.players[PlayerSymbol.O] !== "string"
  ) {
    return null;
  }
  if (value.winner !== null && !isPlayerSymbol(value.winner)) return null;
  if (value.forfeited !== undefined && typeof value.forfeited !== "boolean") {
    return null;
  }
  const moves = parseMoves(value.moves);
  if (moves === null) return null;
  return {
    id: value.id,
    playedAt: value.playedAt,
    variant: value.variant,
    mode: value.mode,
    ...(value.aiDifficulty !== undefined
      ? { aiDifficulty: value.aiDifficulty }
      : {}),
    players: {
      [PlayerSymbol.X]: value.players[PlayerSymbol.X] as string,
      [PlayerSymbol.O]: value.players[PlayerSymbol.O] as string,
    },
    winner: value.winner as PlayerSymbol | null,
    ...(value.forfeited !== undefined ? { forfeited: value.forfeited } : {}),
    moves,
  };
};

const generateId = (): string => {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
};

const persistMatches = (
  matches: readonly ArchivedMatch[],
  storage: Storage | null,
): void => {
  if (!storage) return;
  try {
    storage.setItem(MATCH_HISTORY_STORAGE_KEY, JSON.stringify(matches));
  } catch {
    return;
  }
};

export function loadMatchHistory(
  storage: Storage | null = getBrowserStorage(),
): ArchivedMatch[] {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(MATCH_HISTORY_STORAGE_KEY);
  } catch {
    return [];
  }
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const matches: ArchivedMatch[] = [];
  for (const entry of parsed) {
    const match = parseMatch(entry);
    if (match !== null) matches.push(match);
  }
  return matches.slice(0, MATCH_HISTORY_LIMIT);
}

export function saveMatch(
  match: Omit<ArchivedMatch, "id" | "playedAt"> &
    Partial<Pick<ArchivedMatch, "id" | "playedAt">>,
  storage: Storage | null = getBrowserStorage(),
): ArchivedMatch[] {
  const entry: ArchivedMatch = {
    ...match,
    id: match.id && match.id.length > 0 ? match.id : generateId(),
    playedAt:
      match.playedAt && match.playedAt.length > 0
        ? match.playedAt
        : new Date().toISOString(),
  };
  const existing = loadMatchHistory(storage).filter(
    (candidate) => candidate.id !== entry.id,
  );
  const matches = [entry, ...existing].slice(0, MATCH_HISTORY_LIMIT);
  persistMatches(matches, storage);
  return matches;
}

export function deleteMatch(
  id: string,
  storage: Storage | null = getBrowserStorage(),
): ArchivedMatch[] {
  const matches = loadMatchHistory(storage).filter(
    (candidate) => candidate.id !== id,
  );
  persistMatches(matches, storage);
  return matches;
}

export function clearMatchHistory(
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(MATCH_HISTORY_STORAGE_KEY);
  } catch {
    return;
  }
}

export function filterMatches(
  matches: readonly ArchivedMatch[],
  filter: {
    variant?: GameVariant;
    mode?: GameMode;
    winner?: PlayerSymbol | null;
  },
): ArchivedMatch[] {
  return matches.filter((match) => {
    if (filter.variant !== undefined && match.variant !== filter.variant) {
      return false;
    }
    if (filter.mode !== undefined && match.mode !== filter.mode) return false;
    if (filter.winner !== undefined && match.winner !== filter.winner) {
      return false;
    }
    return true;
  });
}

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

export function encodeReplayCode(
  match: Pick<ArchivedMatch, "variant" | "moves">,
): string {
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
    if (moveCount > MAX_MOVES) return null;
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
