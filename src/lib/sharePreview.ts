import { buildAnalysisPosition } from "../game/analysisPosition";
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
  type Move,
} from "../game/logic";
import { decodePuzzle } from "../game/puzzleCode";
import { installSolution, readySolution } from "../game/solver";
import { OG_WIN_BITS_0 } from "../../functions/_og/winBits0";
import { OG_WIN_BITS_1 } from "../../functions/_og/winBits1";
import { OG_WIN_BITS_2 } from "../../functions/_og/winBits2";
import { OG_WIN_BITS_3 } from "../../functions/_og/winBits3";

export interface SharePreview {
  title: string;
  description: string;
}

const VARIANT_LABEL: Record<GameVariant, string> = {
  [GameVariants.VANISH]: "Vanish",
  [GameVariants.MOVE]: "Move",
  [GameVariants.SLIDE]: "Slide",
};

const VARIANT_DESCRIPTION: Record<GameVariant, string> = {
  [GameVariants.VANISH]:
    "Your oldest mark disappears on your 4th move",
  [GameVariants.MOVE]:
    "After 3 marks, move one of yours to any empty cell",
  [GameVariants.SLIDE]:
    "Place (oldest vanishes) or slide a mark one step",
};

const markPhrase = (count: number): string =>
  `${count} mark${count === 1 ? "" : "s"}`;

const movePhrase = (count: number): string =>
  `${count} move${count === 1 ? "" : "s"} played`;

const POSITION_VERSION = "v1";
const POSITION_FIELD_COUNT = 5;
const POSITION_MAX_CODE_LENGTH = 200;
const POSITION_VARIANT_BY_TAG: Record<string, GameVariant> = {
  V: GameVariants.VANISH,
  M: GameVariants.MOVE,
  S: GameVariants.SLIDE,
};

const cellFromChar = (char: string): number => {
  if (char >= "0" && char <= "8") return char.charCodeAt(0) - 48;
  return -1;
};

const previewPosition = (raw: string): SharePreview | null => {
  try {
    const code = raw.trim();
    if (code.length === 0 || code.length > POSITION_MAX_CODE_LENGTH) {
      return null;
    }
    const fields = code.split(".");
    if (fields[0] !== POSITION_VERSION) return null;
    if (fields.length !== POSITION_FIELD_COUNT) return null;
    const [, variantTag, xField, oField, sideField] = fields;
    const variant = POSITION_VARIANT_BY_TAG[variantTag];
    if (variant === undefined) return null;
    if (sideField !== PlayerSymbol.X && sideField !== PlayerSymbol.O) {
      return null;
    }
    const xQueue = [...xField].map(cellFromChar);
    const oQueue = [...oField].map(cellFromChar);
    const built = buildAnalysisPosition({
      variant,
      xQueue,
      oQueue,
      sideToMove: sideField,
    });
    if (!built.ok) return null;
    const marks = xQueue.length + oQueue.length;
    const label = VARIANT_LABEL[variant];
    return {
      title: `Analysis position: ${label} variant, ${sideField} to move`,
      description: `${markPhrase(marks)} on the board. Open this ${label} position in the analysis lab.`,
    };
  } catch {
    return null;
  }
};

const REPLAY_MAX_MOVES = 200;
const REPLAY_VERSION = 1;
const REPLAY_NULL_FROM = 15;
const REPLAY_CRC_POLY = 0x07;
const REPLAY_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const REPLAY_VARIANT_VALUES: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];
const REPLAY_MAX_CODE_LENGTH =
  Math.ceil((3 + REPLAY_MAX_MOVES + 1) / 3) * 4;

const replayCrc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ REPLAY_CRC_POLY) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
};

const replayBase64Encode = (bytes: readonly number[]): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += REPLAY_ALPHABET[(triple >> 18) & 0x3f];
    out += REPLAY_ALPHABET[(triple >> 12) & 0x3f];
    if (i + 1 < bytes.length) out += REPLAY_ALPHABET[(triple >> 6) & 0x3f];
    if (i + 2 < bytes.length) out += REPLAY_ALPHABET[triple & 0x3f];
  }
  return out;
};

const replayBase64Decode = (text: string): number[] | null => {
  if (text.length % 4 === 1) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const char of text) {
    const value = REPLAY_ALPHABET.indexOf(char);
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

const decodeReplay = (
  raw: string,
): { variant: GameVariant; moves: Move[] } | null => {
  try {
    const text = raw.trim();
    if (text.length === 0 || text.length > REPLAY_MAX_CODE_LENGTH) {
      return null;
    }
    const bytes = replayBase64Decode(text);
    if (bytes === null || bytes.length < 4) return null;
    if (replayBase64Encode(bytes) !== text) return null;
    if (replayCrc8(bytes.slice(0, bytes.length - 1)) !== bytes[bytes.length - 1]) {
      return null;
    }
    if (bytes[0] !== REPLAY_VERSION) return null;
    const variant = REPLAY_VARIANT_VALUES[bytes[1]];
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

const linkSeedState = (variant: GameVariant) =>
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

const replayMoves = (
  variant: GameVariant,
  moves: readonly Move[],
) => {
  try {
    let state = linkSeedState(variant);
    for (const move of moves) {
      const legal = legalMoves(state).some(
        (candidate) => candidate.from === move.from && candidate.to === move.to,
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

const previewPlay = (raw: string): SharePreview | null => {
  const decoded = decodeReplay(raw);
  if (decoded === null) return null;
  const end = replayMoves(decoded.variant, decoded.moves);
  if (end === null || !isGameActive(end)) return null;
  const label = VARIANT_LABEL[decoded.variant];
  const side = end.currentPlayer;
  return {
    title: `Correspondence game: ${label} variant, ${side} to move`,
    description: `${movePhrase(decoded.moves.length)}. Open the game to take the turn as ${side}.`,
  };
};

const previewReplay = (raw: string): SharePreview | null => {
  const decoded = decodeReplay(raw);
  if (decoded === null) return null;
  const end = replayMoves(decoded.variant, decoded.moves);
  if (end === null) return null;
  const label = VARIANT_LABEL[decoded.variant];
  if (end.winner !== null) {
    return {
      title: `Replay: ${label} game, ${end.winner} won`,
      description: `${movePhrase(decoded.moves.length)}. ${end.winner} won this ${label} game — watch the replay.`,
    };
  }
  return {
    title: `Replay: ${label} game`,
    description: `${movePhrase(decoded.moves.length)}, unfinished. Watch this ${label} game unfold.`,
  };
};

const LEDGER_EMPTY = 15;

const buildLedgerSequences = (): readonly (readonly [number, number, number])[] => {
  const sequences: [number, number, number][] = [[LEDGER_EMPTY, LEDGER_EMPTY, LEDGER_EMPTY]];
  for (let a = 0; a < 9; a += 1) sequences.push([a, LEDGER_EMPTY, LEDGER_EMPTY]);
  for (let a = 0; a < 9; a += 1) {
    for (let b = 0; b < 9; b += 1) {
      if (b !== a) sequences.push([a, b, LEDGER_EMPTY]);
    }
  }
  for (let a = 0; a < 9; a += 1) {
    for (let b = 0; b < 9; b += 1) {
      if (b === a) continue;
      for (let c = 0; c < 9; c += 1) {
        if (c !== a && c !== b) sequences.push([a, b, c]);
      }
    }
  }
  return sequences;
};

export const ogLedgerSequences = buildLedgerSequences();

const OG_SEQUENCE_COUNT = ogLedgerSequences.length;

const ogSequenceIdByKey = new Map<number, number>();
ogLedgerSequences.forEach((sequence, id) => {
  ogSequenceIdByKey.set(
    (sequence[0] << 8) | (sequence[1] << 4) | sequence[2],
    id,
  );
});

export const ogSequenceId = (ledger: readonly number[]): number => {
  const padded = [
    ledger[0] ?? LEDGER_EMPTY,
    ledger[1] ?? LEDGER_EMPTY,
    ledger[2] ?? LEDGER_EMPTY,
  ];
  return (
    ogSequenceIdByKey.get((padded[0] << 8) | (padded[1] << 4) | padded[2]) ??
    -1
  );
};

export const ogWinBitIndex = (
  side: number,
  xLedger: readonly number[],
  oLedger: readonly number[],
): number => {
  const xId = ogSequenceId(xLedger);
  const oId = ogSequenceId(oLedger);
  if (xId === -1 || oId === -1) return -1;
  return ((side * OG_SEQUENCE_COUNT + xId) * OG_SEQUENCE_COUNT) + oId;
};

let cachedWinBytes: Uint8Array | null = null;

export const ogVanishWinBytes = (): Uint8Array => {
  if (cachedWinBytes !== null) return cachedWinBytes;
  const combined =
    OG_WIN_BITS_0 + OG_WIN_BITS_1 + OG_WIN_BITS_2 + OG_WIN_BITS_3;
  if (combined.length === 0) {
    cachedWinBytes = new Uint8Array(0);
    return cachedWinBytes;
  }
  const binary = atob(combined);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  cachedWinBytes = bytes;
  return bytes;
};

export const ogVanishBitIsWin = (bitIndex: number): boolean => {
  if (bitIndex < 0) return false;
  const bytes = ogVanishWinBytes();
  const byte = bytes[bitIndex >> 3];
  if (byte === undefined) return false;
  return ((byte >> (bitIndex & 7)) & 1) === 1;
};

let vanishSolutionReady = false;

const ensureVanishWinSolution = (): void => {
  if (vanishSolutionReady) return;
  if (readySolution(GameVariants.VANISH) !== null) {
    vanishSolutionReady = true;
    return;
  }
  const bytes = ogVanishWinBytes();
  if (bytes.length === 0) return;
  const winKeys: number[] = [];
  for (let side = 0; side < 2; side += 1) {
    for (let xId = 0; xId < OG_SEQUENCE_COUNT; xId += 1) {
      const xSequence = ogLedgerSequences[xId];
      for (let oId = 0; oId < OG_SEQUENCE_COUNT; oId += 1) {
        const bitIndex =
          ((side * OG_SEQUENCE_COUNT + xId) * OG_SEQUENCE_COUNT) + oId;
        const byte = bytes[bitIndex >> 3];
        if (byte === undefined || ((byte >> (bitIndex & 7)) & 1) !== 1) {
          continue;
        }
        const oSequence = ogLedgerSequences[oId];
        winKeys.push(
          side |
            (xSequence[0] << 1) |
            (xSequence[1] << 5) |
            (xSequence[2] << 9) |
            (oSequence[0] << 13) |
            (oSequence[1] << 17) |
            (oSequence[2] << 21),
        );
      }
    }
  }
  winKeys.sort((a, b) => a - b);
  installSolution(GameVariants.VANISH, {
    keys: Int32Array.from(winKeys),
    outcome: new Uint8Array(winKeys.length).fill(1),
    plies: new Int32Array(winKeys.length),
  });
  vanishSolutionReady = true;
};

const previewPuzzle = (raw: string): SharePreview | null => {
  try {
    const code = raw.trim();
    if (code.length === 0) return null;
    ensureVanishWinSolution();
    const state = decodePuzzle(code);
    if (state === null) return null;
    const side = state.currentPlayer;
    const marks =
      state.moves[PlayerSymbol.X].length +
      state.moves[PlayerSymbol.O].length;
    return {
      title: `Puzzle: ${side} to move can force a win`,
      description: `A Vanish puzzle with ${markPhrase(marks)} on the board. ${side} to move has a forced win — open it to find the winning move.`,
    };
  } catch {
    return null;
  }
};

const previewVariant = (raw: string): SharePreview | null => {
  const variant = (Object.values(GameVariants) as GameVariant[]).find(
    (candidate) => candidate === raw,
  );
  if (variant === undefined) return null;
  const label = VARIANT_LABEL[variant];
  return {
    title: `${label} variant — Tic Tac Toe Disappear`,
    description: `${VARIANT_DESCRIPTION[variant]}. Play against AI, a local friend, or an online opponent.`,
  };
};

export const sharePreviewFor = (url: URL): SharePreview | null => {
  try {
    if (url.pathname !== "/" && url.pathname !== "/index.html") return null;
    const puzzle = url.searchParams.get("puzzle");
    if (puzzle !== null) return previewPuzzle(puzzle);
    const position = url.searchParams.get("position");
    if (position !== null) return previewPosition(position);
    const play = url.searchParams.get("play");
    if (play !== null) return previewPlay(play);
    const replay = url.searchParams.get("replay");
    if (replay !== null) return previewReplay(replay);
    const variant = url.searchParams.get("variant");
    if (variant !== null) return previewVariant(variant);
    return null;
  } catch {
    return null;
  }
};

const escapeAttribute = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const setMetaContent = (
  html: string,
  keyAttribute: string,
  keyValue: string,
  content: string,
): string => {
  const escaped = escapeAttribute(content);
  const pattern = new RegExp(
    `(<meta\\b[^>]*\\b${keyAttribute}="${keyValue}"[^>]*\\bcontent=")[^"]*(")`,
  );
  if (pattern.test(html)) {
    return html.replace(pattern, (_match, before: string, after: string) =>
      `${before}${escaped}${after}`,
    );
  }
  if (!html.includes("</head>")) return html;
  const inserted =
    keyAttribute === "property"
      ? `<meta property="${keyValue}" content="${escaped}" />`
      : `<meta name="${keyValue}" content="${escaped}" />`;
  return html.replace("</head>", `${inserted}\n</head>`);
};

export const SHARE_IMAGE_PATH = "/icon-512.png";

export const rewriteSharePreviewHtml = (
  html: string,
  preview: SharePreview,
): string => {
  let out = setMetaContent(html, "property", "og:title", preview.title);
  out = setMetaContent(out, "property", "og:description", preview.description);
  out = setMetaContent(out, "property", "og:image", SHARE_IMAGE_PATH);
  out = setMetaContent(out, "name", "twitter:title", preview.title);
  out = setMetaContent(out, "name", "twitter:description", preview.description);
  out = setMetaContent(out, "name", "twitter:image", SHARE_IMAGE_PATH);
  return out;
};
