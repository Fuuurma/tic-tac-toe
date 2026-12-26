import {
  GAME_RULES,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "@/game/constants";
import { decodeReplayCode } from "@/lib/matchHistory";
import { decodeMoveLink } from "@/lib/moveLink";
import { decodeAnalysisPosition } from "@/lib/positionLink";

export interface SharePreview {
  title: string;
  description: string;
}

export interface SharePreviewContext {
  request: Request;
  next: () => Promise<Response>;
}

const MAX_PARAM_LENGTH = 2048;

const VARIANT_LABEL: Record<GameVariant, string> = {
  [GameVariants.VANISH]: "Vanish",
  [GameVariants.MOVE]: "Move",
  [GameVariants.SLIDE]: "Slide",
};

const VARIANT_DESCRIPTION: Record<GameVariant, string> = {
  [GameVariants.VANISH]: "Your oldest mark disappears on your 4th move.",
  [GameVariants.MOVE]:
    "After 3 marks, move one of yours to any empty cell.",
  [GameVariants.SLIDE]:
    "Place (oldest vanishes) or slide a mark one step.",
};

const PUZZLE_PREFIX = "v";
const PUZZLE_PAYLOAD_BYTES = 5;
const PUZZLE_MAX_CODE_LENGTH = 32;
const PUZZLE_EMPTY_CELL = 15;
const PUZZLE_FLAG_SIDE_O = 0x80;
const PUZZLE_FLAG_CHALLENGE = 0x40;
const PUZZLE_KNOWN_HEAD_BITS = PUZZLE_FLAG_SIDE_O | PUZZLE_FLAG_CHALLENGE;
const PUZZLE_CRC_POLY = 0x07;
const PUZZLE_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const puzzleCrc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc =
        crc & 0x80 ? ((crc << 1) ^ PUZZLE_CRC_POLY) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
};

const puzzleBase64Encode = (bytes: readonly number[]): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += PUZZLE_ALPHABET[(triple >> 18) & 0x3f];
    out += PUZZLE_ALPHABET[(triple >> 12) & 0x3f];
    if (i + 1 < bytes.length) out += PUZZLE_ALPHABET[(triple >> 6) & 0x3f];
    if (i + 2 < bytes.length) out += PUZZLE_ALPHABET[triple & 0x3f];
  }
  return out;
};

const puzzleBase64Decode = (text: string): number[] | null => {
  if (text.length % 4 === 1) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const char of text) {
    const value = PUZZLE_ALPHABET.indexOf(char);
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

const puzzleLedgerFromNibbles = (nibbles: readonly number[]): number[] | null => {
  const out: number[] = [];
  let padded = false;
  for (const nibble of nibbles) {
    if (nibble === PUZZLE_EMPTY_CELL) {
      padded = true;
      continue;
    }
    if (padded || nibble >= GAME_RULES.BOARD_SIZE || out.includes(nibble)) {
      return null;
    }
    out.push(nibble);
  }
  return out;
};

const decodePuzzleSideToMove = (code: string): PlayerSymbol | null => {
  const text = code.trim();
  if (
    text.length === 0 ||
    text.length > PUZZLE_MAX_CODE_LENGTH ||
    text[0] !== PUZZLE_PREFIX
  ) {
    return null;
  }
  const payload = text.slice(PUZZLE_PREFIX.length);
  const bytes = puzzleBase64Decode(payload);
  if (bytes === null || bytes.length !== PUZZLE_PAYLOAD_BYTES) return null;
  if (puzzleBase64Encode(bytes) !== payload) return null;
  if (puzzleCrc8(bytes.slice(0, PUZZLE_PAYLOAD_BYTES - 1)) !== bytes[4]) {
    return null;
  }
  const head = bytes[0];
  if ((head & ~PUZZLE_KNOWN_HEAD_BITS) !== 0) return null;
  const slots = GAME_RULES.MAX_MOVES_PER_PLAYER;
  const nibbles = [
    bytes[1] >> 4,
    bytes[1] & 0x0f,
    bytes[2] >> 4,
    bytes[2] & 0x0f,
    bytes[3] >> 4,
    bytes[3] & 0x0f,
  ];
  const xLedger = puzzleLedgerFromNibbles(nibbles.slice(0, slots));
  const oLedger = puzzleLedgerFromNibbles(nibbles.slice(slots));
  if (xLedger === null || oLedger === null) return null;
  if (xLedger.some((cell) => oLedger.includes(cell))) return null;
  if (xLedger.length !== oLedger.length && xLedger.length !== oLedger.length + 1) {
    return null;
  }
  const sideToMove =
    (head & PUZZLE_FLAG_SIDE_O) !== 0 ? PlayerSymbol.O : PlayerSymbol.X;
  if (sideToMove === PlayerSymbol.O && xLedger.length === 0) return null;
  if (
    sideToMove === PlayerSymbol.X &&
    xLedger.length + oLedger.length > 0 &&
    oLedger.length === 0
  ) {
    return null;
  }
  return sideToMove;
};

const variantFromParam = (raw: string): GameVariant | null => {
  const text = raw.trim().toUpperCase();
  for (const variant of Object.values(GameVariants)) {
    if (variant === text) return variant;
  }
  return null;
};

export const sharePreviewForSearch = (search: string): SharePreview | null => {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }
  const rawParam = (name: string): string | null => {
    const value = params.get(name);
    if (value === null || value.length > MAX_PARAM_LENGTH) return null;
    return value;
  };

  const puzzle = rawParam("puzzle");
  if (puzzle !== null) {
    const sideToMove = decodePuzzleSideToMove(puzzle);
    if (sideToMove !== null) {
      return {
        title: `Tic Tac Toe Disappear puzzle — ${sideToMove} to move`,
        description: `A Vanish puzzle is waiting, ${sideToMove} to move. Open the link to solve it.`,
      };
    }
  }

  const position = rawParam("position");
  if (position !== null) {
    const decoded = decodeAnalysisPosition(position.trim());
    if (decoded.ok) {
      const label = VARIANT_LABEL[decoded.setup.variant];
      const side = decoded.setup.sideToMove;
      return {
        title: `Analysis Lab position — ${label}, ${side} to move`,
        description: `A ${label} position set up in the Analysis Lab, ${side} to move. Open the link to explore it.`,
      };
    }
  }

  const play = rawParam("play");
  if (play !== null) {
    const link = decodeMoveLink(play.trim());
    if (link !== null) {
      const label = VARIANT_LABEL[link.variant];
      const side = link.state.currentPlayer;
      return {
        title: `Correspondence game — ${label}, ${link.moves.length} moves played`,
        description: `A ${label} game in progress after ${link.moves.length} moves, ${side} to move. Open the link to play your move.`,
      };
    }
  }

  const replay = rawParam("replay");
  if (replay !== null) {
    const decoded = decodeReplayCode(replay.trim());
    if (decoded !== null) {
      const label = VARIANT_LABEL[decoded.variant];
      return {
        title: `Game replay — ${label}, ${decoded.moves.length} moves`,
        description: `Watch this ${label} game replay move by move.`,
      };
    }
  }

  const variant = rawParam("variant");
  if (variant !== null) {
    const parsed = variantFromParam(variant);
    if (parsed !== null) {
      const label = VARIANT_LABEL[parsed];
      return {
        title: `Tic Tac Toe Disappear — ${label} variant`,
        description: VARIANT_DESCRIPTION[parsed],
      };
    }
  }

  return null;
};

const escapeHtmlAttribute = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const escapeHtmlText = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const replaceMetaContent = (
  html: string,
  attribute: "property" | "name",
  key: string,
  value: string,
): string =>
  html.replace(
    new RegExp(
      `(<meta\\s+${attribute}="${key}"\\s+content=")[^"]*(")`,
      "i",
    ),
    `$1${escapeHtmlAttribute(value)}$2`,
  );

export const applySharePreview = (
  html: string,
  preview: SharePreview,
): string => {
  let out = replaceMetaContent(html, "property", "og:title", preview.title);
  out = replaceMetaContent(out, "property", "og:description", preview.description);
  out = replaceMetaContent(out, "name", "twitter:title", preview.title);
  out = replaceMetaContent(out, "name", "twitter:description", preview.description);
  out = out.replace(
    /<title>[^<]*<\/title>/i,
    `<title>${escapeHtmlText(preview.title)}</title>`,
  );
  if (out.includes('property="og:title"')) return out;
  if (!out.includes("</head>")) return html;
  const injected =
    `<meta property="og:title" content="${escapeHtmlAttribute(preview.title)}" />` +
    `<meta property="og:description" content="${escapeHtmlAttribute(preview.description)}" />` +
    `<meta name="twitter:title" content="${escapeHtmlAttribute(preview.title)}" />` +
    `<meta name="twitter:description" content="${escapeHtmlAttribute(preview.description)}" />` +
    `<meta name="twitter:card" content="summary" />`;
  return out.replace("</head>", `${injected}</head>`);
};

export const sharePreviewOnRequest = async (
  context: SharePreviewContext,
): Promise<Response> => {
  if (context.request.method !== "GET") return context.next();
  let preview: SharePreview | null;
  try {
    preview = sharePreviewForSearch(new URL(context.request.url).search);
  } catch {
    return context.next();
  }
  if (preview === null) return context.next();
  const response = await context.next();
  const contentType = response.headers.get("content-type") ?? "";
  if (response.status !== 200 || !contentType.includes("text/html")) {
    return response;
  }
  const html = await response.text();
  const rewritten = applySharePreview(html, preview);
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  return new Response(rewritten, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
