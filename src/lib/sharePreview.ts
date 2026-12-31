import { en } from "../i18n/en";
import {
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "../game/constants";
import { decodePuzzle } from "../game/puzzleCode";
import { installSolution, readySolution } from "../game/solver";
import { decodeMoveLink, replayLinkState } from "./moveLink";
import { decodeAnalysisPosition } from "./positionLink";
import { normalizeRoomId } from "./roomId";
import { decodeReplayCode } from "./replayCode";
import { OG_WIN_BITS_0 } from "../../functions/_og/winBits0";
import { OG_WIN_BITS_1 } from "../../functions/_og/winBits1";
import { OG_WIN_BITS_2 } from "../../functions/_og/winBits2";
import { OG_WIN_BITS_3 } from "../../functions/_og/winBits3";

export interface SharePreview {
  title: string;
  description: string;
  canonicalUrl?: string;
}

const VARIANT_LABEL: Record<GameVariant, string> = {
  [GameVariants.VANISH]: en["variant.vanish"],
  [GameVariants.MOVE]: en["variant.move"],
  [GameVariants.SLIDE]: en["variant.slide"],
};

const VARIANT_DESCRIPTION: Record<GameVariant, string> = {
  [GameVariants.VANISH]: en["variant.vanish.desc"],
  [GameVariants.MOVE]: en["variant.move.desc"],
  [GameVariants.SLIDE]: en["variant.slide.desc"],
};

const markPhrase = (count: number): string =>
  `${count} mark${count === 1 ? "" : "s"}`;

const movePhrase = (count: number): string =>
  `${count} move${count === 1 ? "" : "s"} played`;

const previewPosition = (raw: string): SharePreview | null => {
  try {
    const decoded = decodeAnalysisPosition(raw.trim());
    if (!decoded.ok) return null;
    const { setup } = decoded;
    const marks = setup.xQueue.length + setup.oQueue.length;
    const label = VARIANT_LABEL[setup.variant];
    return {
      title: `Shared position: ${label} variant, ${setup.sideToMove} to move`,
      description: `${markPhrase(marks)} on the board. ${label} rules apply.`,
    };
  } catch {
    return null;
  }
};

const previewPlay = (raw: string): SharePreview | null => {
  const link = decodeMoveLink(raw);
  if (link === null) return null;
  const label = VARIANT_LABEL[link.variant];
  const side = link.state.currentPlayer;
  return {
    title: `Correspondence game: ${label} variant, ${side} to move`,
    description: `${movePhrase(link.moves.length)}. Open the game to take the turn as ${side}.`,
  };
};

const previewReplay = (raw: string): SharePreview | null => {
  const decoded = decodeReplayCode(raw);
  if (decoded === null) return null;
  const end = replayLinkState(decoded.variant, decoded.moves);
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
      title: `Puzzle: ${side} to move`,
      description: `A Vanish puzzle with ${markPhrase(marks)} on the board. What would you play as ${side}?`,
    };
  } catch {
    return null;
  }
};

const previewRoom = (raw: string): SharePreview | null => {
  if (normalizeRoomId(raw) === "") return null;
  return {
    title: "A friend is waiting — Tic Tac Toe Disappear",
    description:
      "Your friend opened a private room and is waiting for you. Join as a guest in seconds — no account needed.",
  };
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
    canonicalUrl: `${PRODUCTION_ORIGIN}/?variant=${variant}`,
  };
};

export const sharePreviewFor = (url: URL): SharePreview | null => {
  try {
    if (url.pathname !== "/" && url.pathname !== "/index.html") return null;
    const room = url.searchParams.get("room");
    if (room !== null) return previewRoom(room);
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

const setLinkHref = (
  html: string,
  relValue: string,
  href: string,
): string => {
  const escaped = escapeAttribute(href);
  const pattern = new RegExp(
    `(<link\\b[^>]*\\brel="${relValue}"[^>]*\\bhref=")[^"]*(")`,
  );
  if (pattern.test(html)) {
    return html.replace(pattern, (_match, before: string, after: string) =>
      `${before}${escaped}${after}`,
    );
  }
  if (!html.includes("</head>")) return html;
  const inserted = `<link rel="${relValue}" href="${escaped}" />`;
  return html.replace("</head>", `${inserted}\n</head>`);
};

const escapeText = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const setDocumentTitle = (html: string, title: string): string => {
  const escaped = escapeText(title);
  const pattern = /(<title>)[^<]*(<\/title>)/;
  if (pattern.test(html)) {
    return html.replace(pattern, (_match, before: string, after: string) =>
      `${before}${escaped}${after}`,
    );
  }
  if (!html.includes("</head>")) return html;
  return html.replace("</head>", `<title>${escaped}</title>\n</head>`);
};

const PRODUCTION_ORIGIN = "https://tic-tac-toe-1ou.pages.dev";
const PRODUCTION_ROOT_URL = `${PRODUCTION_ORIGIN}/`;

export const SHARE_IMAGE_URL = `${PRODUCTION_ORIGIN}/icon-512.png`;

export const rewriteSharePreviewHtml = (
  html: string,
  preview: SharePreview,
): string => {
  let out = setMetaContent(html, "property", "og:title", preview.title);
  out = setMetaContent(out, "property", "og:description", preview.description);
  out = setMetaContent(out, "property", "og:image", SHARE_IMAGE_URL);
  out = setMetaContent(out, "name", "twitter:title", preview.title);
  out = setMetaContent(out, "name", "twitter:description", preview.description);
  out = setMetaContent(out, "name", "twitter:image", SHARE_IMAGE_URL);
  out = setDocumentTitle(out, preview.title);
  const canonicalUrl = preview.canonicalUrl ?? PRODUCTION_ROOT_URL;
  out = setLinkHref(out, "canonical", canonicalUrl);
  out = setMetaContent(out, "property", "og:url", canonicalUrl);
  return out;
};
