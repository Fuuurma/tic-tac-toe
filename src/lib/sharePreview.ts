import { decodePuzzle } from "../game/puzzleCode";
import {
  buildAnalysisPosition,
  type AnalysisPositionSetup,
} from "../game/analysisPosition";
import {
  GameModes,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  type GameVariant,
} from "../game/constants";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  legalMoves,
  variantOf,
  type GameState,
  type Move,
} from "../game/logic";

export interface SharePreview {
  title: string;
  description: string;
}

const REPLAY_VERSION = 1;
const REPLAY_MAX_MOVES = 200;
const REPLAY_NULL_FROM = 15;
const REPLAY_CRC_POLY = 0x07;
const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const REPLAY_VARIANTS: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];
const MAX_REPLAY_CODE_LENGTH = Math.ceil((3 + REPLAY_MAX_MOVES + 1) / 3) * 4;

const crc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ REPLAY_CRC_POLY) & 0xff : (crc << 1) & 0xff;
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

const decodeReplayWire = (
  code: string,
): { variant: GameVariant; moves: Move[] } | null => {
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
    const variant = REPLAY_VARIANTS[bytes[1]];
    if (variant === undefined) return null;
    const moveCount = bytes[2];
    if (moveCount > REPLAY_MAX_MOVES) return null;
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
};

const POSITION_VERSION = "v1";
const POSITION_FIELD_COUNT = 5;
const POSITION_MAX_CODE_LENGTH = 200;
const POSITION_VARIANT_TAG: Record<GameVariant, string> = {
  [GameVariants.VANISH]: "V",
  [GameVariants.MOVE]: "M",
  [GameVariants.SLIDE]: "S",
};

const variantFromTag = (tag: string): GameVariant | undefined => {
  for (const variant of Object.values(GameVariants)) {
    if (POSITION_VARIANT_TAG[variant] === tag) return variant;
  }
  return undefined;
};

const isSideTag = (field: string): field is PlayerSymbol =>
  field === PlayerSymbol.X || field === PlayerSymbol.O;

const cellFromChar = (char: string): number => {
  if (char >= "0" && char <= "8") return char.charCodeAt(0) - 48;
  return -1;
};

const queueFromField = (field: string): number[] => {
  const queue: number[] = [];
  for (const char of field) queue.push(cellFromChar(char));
  return queue;
};

const decodePosition = (code: string): AnalysisPositionSetup | null => {
  try {
    if (code.trim().length === 0) return null;
    if (code.length > POSITION_MAX_CODE_LENGTH) return null;
    const fields = code.split(".");
    if (fields[0] !== POSITION_VERSION) return null;
    if (fields.length !== POSITION_FIELD_COUNT) return null;
    const variant = variantFromTag(fields[1]);
    if (variant === undefined) return null;
    const sideField = fields[4];
    if (!isSideTag(sideField)) return null;
    const setup: AnalysisPositionSetup = {
      variant,
      xQueue: queueFromField(fields[2]),
      oQueue: queueFromField(fields[3]),
      sideToMove: sideField,
    };
    return buildAnalysisPosition(setup).ok ? setup : null;
  } catch {
    return null;
  }
};

const linkSeedState = (variant: GameVariant): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant,
      playerXName: PLAYER_CONFIG[PlayerSymbol.X].label,
      playerOName: PLAYER_CONFIG[PlayerSymbol.O].label,
      playerColor: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
      opponentColor: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
      humanSymbol: PlayerSymbol.X,
      turnDurationMs: null,
    },
    0,
  );

const replayWireMoves = (
  variant: GameVariant,
  moves: readonly Move[],
): GameState | null => {
  try {
    let state = linkSeedState(variant);
    for (const move of moves) {
      const legal = legalMoves(state).some(
        (candidate) =>
          candidate.from === move.from && candidate.to === move.to,
      );
      if (!legal) return null;
      const next = applyMove(state, move, 0);
      if (next === null) return null;
      state = next;
    }
    return state;
  } catch {
    return null;
  }
};

const VARIANT_LABEL: Record<GameVariant, string> = {
  [GameVariants.VANISH]: "Vanish",
  [GameVariants.MOVE]: "Move",
  [GameVariants.SLIDE]: "Slide",
};

const PITCH =
  "Play the strategic three-piece variant against AI, a local friend, or an online opponent.";

const movePhrase = (count: number): string =>
  `${count} ${count === 1 ? "move" : "moves"}`;

const labelOf = (state: GameState): string =>
  VARIANT_LABEL[variantOf(state)];

const positionPreview = (
  setup: AnalysisPositionSetup,
): SharePreview => ({
  title: `${VARIANT_LABEL[setup.variant]} position — ${setup.sideToMove} to move`,
  description: `A ${VARIANT_LABEL[setup.variant]} position shared from Analysis Lab — ${setup.sideToMove} to move. ${PITCH}`,
});

const playPreview = (state: GameState): SharePreview => ({
  title: `${labelOf(state)} game — ${state.currentPlayer} to move`,
  description: `A ${labelOf(state)} game in progress — ${state.currentPlayer} to move after ${movePhrase(state.moveCount)}. ${PITCH}`,
});

const replayOutcome = (state: GameState): string => {
  if (state.winner !== null) return `${state.winner} wins`;
  if (!isGameActive(state)) return "draw";
  return `${state.currentPlayer} to move`;
};

const replayPreview = (state: GameState): SharePreview => {
  const outcome = replayOutcome(state);
  return {
    title: `${labelOf(state)} replay — ${outcome}`,
    description: `A ${labelOf(state)} match replay — ${outcome} after ${movePhrase(state.moveCount)}. ${PITCH}`,
  };
};

const puzzlePreview = (state: GameState): SharePreview => ({
  title: `${labelOf(state)} puzzle — ${state.currentPlayer} to move`,
  description: `A ${labelOf(state)} puzzle someone shared — you're on the side to move. ${PITCH}`,
});

const SHARE_PARAMS = ["position", "play", "replay", "puzzle"] as const;
const MAX_PARAM_LENGTH = 1024;

const previewForParam = (name: string, raw: string): SharePreview | null => {
  const code = raw.trim();
  if (code.length === 0 || code.length > MAX_PARAM_LENGTH) return null;
  switch (name) {
    case "position": {
      const setup = decodePosition(code);
      return setup === null ? null : positionPreview(setup);
    }
    case "play": {
      const decoded = decodeReplayWire(code);
      if (decoded === null) return null;
      const state = replayWireMoves(decoded.variant, decoded.moves);
      if (state === null || !isGameActive(state)) return null;
      return playPreview(state);
    }
    case "replay": {
      const decoded = decodeReplayWire(code);
      if (decoded === null) return null;
      const state = replayWireMoves(decoded.variant, decoded.moves);
      if (state === null) return null;
      return replayPreview(state);
    }
    case "puzzle": {
      const state = decodePuzzle(code);
      return state === null ? null : puzzlePreview(state);
    }
    default:
      return null;
  }
};

export const sharePreviewForSearch = (search: string): SharePreview | null => {
  try {
    if (typeof search !== "string" || search.length === 0) return null;
    const params = new URLSearchParams(search);
    for (const name of SHARE_PARAMS) {
      const raw = params.get(name);
      if (raw === null) continue;
      const preview = previewForParam(name, raw);
      if (preview !== null) return preview;
    }
    return null;
  } catch {
    return null;
  }
};

const escapeAttr = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const rewriteMetaContent = (
  html: string,
  attr: "property" | "name",
  key: string,
  content: string,
): string =>
  html.replace(
    new RegExp(`<meta\\s[^>]*\\b${attr}="${key}"[^>]*>`),
    (tag) =>
      tag.replace(
        /(\bcontent=")[^"]*(")/,
        (_match, open: string, close: string) =>
          `${open}${escapeAttr(content)}${close}`,
      ),
  );

const PREVIEW_TAGS: ReadonlyArray<
  readonly ["property" | "name", string, (preview: SharePreview) => string]
> = [
  ["property", "og:title", (preview) => preview.title],
  ["property", "og:description", (preview) => preview.description],
  ["name", "twitter:title", (preview) => preview.title],
  ["name", "twitter:description", (preview) => preview.description],
];

export const applySharePreview = (
  html: string,
  preview: SharePreview,
): string | null => {
  try {
    if (typeof html !== "string" || html.length === 0) return null;
    let out = html;
    let touched = false;
    for (const [attr, key, pick] of PREVIEW_TAGS) {
      const next = rewriteMetaContent(out, attr, key, pick(preview));
      if (next !== out) touched = true;
      out = next;
    }
    return touched ? out : null;
  } catch {
    return null;
  }
};

export interface SharePreviewContext {
  request: Request;
  next: (input?: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

export const sharePreviewOnRequest = async (
  context: SharePreviewContext,
): Promise<Response> => {
  const { request } = context;
  if (request.method !== "GET") return context.next();
  let preview: SharePreview | null;
  try {
    preview = sharePreviewForSearch(new URL(request.url).search);
  } catch {
    preview = null;
  }
  if (preview === null) return context.next();
  const asset = await context.next();
  const contentType = (asset.headers.get("content-type") ?? "").toLowerCase();
  const encoding = (asset.headers.get("content-encoding") ?? "").toLowerCase();
  if (
    asset.status !== 200 ||
    !contentType.includes("text/html") ||
    (encoding !== "" && encoding !== "identity")
  ) {
    return asset;
  }
  const html = await asset.text();
  const rewritten = applySharePreview(html, preview);
  const headers = new Headers(asset.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  return new Response(rewritten ?? html, {
    status: asset.status,
    statusText: asset.statusText,
    headers,
  });
};
