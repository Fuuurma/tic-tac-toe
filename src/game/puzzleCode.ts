import {
  AI_Difficulty,
  Color,
  GAME_RULES,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "./constants";
import {
  createInitialGameState,
  isGameActive,
  variantOf,
  type Board,
  type GameState,
} from "./logic";
import { isSupportedPosition, lookup } from "./solver";
import { ensureSolution } from "@/lib/solverClient";

const VERSION_PREFIX = "v";
const PAYLOAD_BYTES = 5;
const MAX_CODE_LENGTH = 32;
const EMPTY_CELL = 15;
const LEDGER_SLOTS = GAME_RULES.MAX_MOVES_PER_PLAYER;
const FLAG_SIDE_O = 0x80;
const FLAG_CHALLENGE = 0x40;
const KNOWN_HEAD_BITS = FLAG_SIDE_O | FLAG_CHALLENGE;
const CRC_POLY = 0x07;
const ALPHABET =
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

const base64Encode = (bytes: readonly number[]): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += ALPHABET[(triple >> 18) & 0x3f];
    out += ALPHABET[(triple >> 12) & 0x3f];
    if (i + 1 < bytes.length) out += ALPHABET[(triple >> 6) & 0x3f];
    if (i + 2 < bytes.length) out += ALPHABET[triple & 0x3f];
  }
  return out;
};

const base64Decode = (text: string): number[] | null => {
  if (text.length % 4 === 1) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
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

const ledgerFromCells = (value: unknown): number[] | null => {
  if (!Array.isArray(value) || value.length > LEDGER_SLOTS) return null;
  const out: number[] = [];
  for (const cell of value) {
    if (
      typeof cell !== "number" ||
      !Number.isInteger(cell) ||
      cell < 0 ||
      cell >= GAME_RULES.BOARD_SIZE ||
      out.includes(cell)
    ) {
      return null;
    }
    out.push(cell);
  }
  return out;
};

const ledgerFromNibbles = (nibbles: readonly number[]): number[] | null => {
  const out: number[] = [];
  let padded = false;
  for (const nibble of nibbles) {
    if (nibble === EMPTY_CELL) {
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

const packLedgers = (
  xLedger: readonly number[],
  oLedger: readonly number[],
): number[] => {
  const cell = (ledger: readonly number[], index: number): number =>
    index < ledger.length ? ledger[index] : EMPTY_CELL;
  return [
    (cell(xLedger, 0) << 4) | cell(xLedger, 1),
    (cell(xLedger, 2) << 4) | cell(oLedger, 0),
    (cell(oLedger, 1) << 4) | cell(oLedger, 2),
  ];
};

const ledgersConflict = (
  xLedger: readonly number[],
  oLedger: readonly number[],
): boolean => xLedger.some((cell) => oLedger.includes(cell));

const ledgerLengthsPlausible = (
  xLedger: readonly number[],
  oLedger: readonly number[],
): boolean =>
  xLedger.length === oLedger.length ||
  xLedger.length === oLedger.length + 1;

const buildDecodedState = (
  sideToMove: PlayerSymbol,
  challenge: boolean,
  xLedger: readonly number[],
  oLedger: readonly number[],
): GameState | null => {
  const xCount = xLedger.length;
  const oCount = oLedger.length;
  let moveCount: number;
  let lastMoveIndex: number | null;
  if (sideToMove === PlayerSymbol.O) {
    if (xCount === 0) return null;
    const base = xCount + oCount;
    moveCount = base % 2 === 1 ? base : base + 1;
    lastMoveIndex = xLedger[xCount - 1];
  } else if (xCount + oCount === 0) {
    moveCount = 0;
    lastMoveIndex = null;
  } else {
    if (oCount === 0) return null;
    const base = xCount + oCount;
    moveCount = base % 2 === 0 ? base : base + 1;
    lastMoveIndex = oLedger[oCount - 1];
  }
  const board: Board = Array(GAME_RULES.BOARD_SIZE).fill(null);
  for (const cell of xLedger) board[cell] = PlayerSymbol.X;
  for (const cell of oLedger) board[cell] = PlayerSymbol.O;
  const humanIsO = sideToMove === PlayerSymbol.O;
  const seed = createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      challenge: challenge ? true : undefined,
      playerXName: humanIsO ? "Master" : "You",
      playerOName: humanIsO ? "You" : "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: sideToMove,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );
  return {
    ...seed,
    board,
    currentPlayer: sideToMove,
    moves: {
      [PlayerSymbol.X]: [...xLedger],
      [PlayerSymbol.O]: [...oLedger],
    },
    moveCount,
    lastMoveIndex,
    nextToRemove: {
      [PlayerSymbol.X]:
        xCount === GAME_RULES.MAX_MOVES_PER_PLAYER ? xLedger[0] : null,
      [PlayerSymbol.O]:
        oCount === GAME_RULES.MAX_MOVES_PER_PLAYER ? oLedger[0] : null,
    },
  };
};

export const encodePuzzle = (state: GameState): string | null => {
  try {
    if (variantOf(state) !== GameVariants.VANISH) return null;
    if (
      state.currentPlayer !== PlayerSymbol.X &&
      state.currentPlayer !== PlayerSymbol.O
    ) {
      return null;
    }
    if (!isGameActive(state) || !isSupportedPosition(state)) return null;
    const xLedger = ledgerFromCells(state.moves[PlayerSymbol.X]);
    const oLedger = ledgerFromCells(state.moves[PlayerSymbol.O]);
    if (xLedger === null || oLedger === null) return null;
    if (ledgersConflict(xLedger, oLedger)) return null;
    for (let cell = 0; cell < GAME_RULES.BOARD_SIZE; cell += 1) {
      const expected = xLedger.includes(cell)
        ? PlayerSymbol.X
        : oLedger.includes(cell)
          ? PlayerSymbol.O
          : null;
      if (state.board[cell] !== expected) return null;
    }
    if (!ensureSolution(GameVariants.VANISH)) return null;
    if (lookup(state)?.outcome !== "win") return null;
    const head =
      (state.currentPlayer === PlayerSymbol.O ? FLAG_SIDE_O : 0) |
      (state.challenge === true ? FLAG_CHALLENGE : 0);
    const body = [head, ...packLedgers(xLedger, oLedger)];
    body.push(crc8(body));
    return VERSION_PREFIX + base64Encode(body);
  } catch {
    return null;
  }
};

export const decodePuzzle = (code: string): GameState | null => {
  try {
    if (
      typeof code !== "string" ||
      code.length === 0 ||
      code.length > MAX_CODE_LENGTH ||
      code[0] !== VERSION_PREFIX
    ) {
      return null;
    }
    const payload = code.slice(VERSION_PREFIX.length);
    const bytes = base64Decode(payload);
    if (bytes === null || bytes.length !== PAYLOAD_BYTES) return null;
    if (base64Encode(bytes) !== payload) return null;
    if (crc8(bytes.slice(0, PAYLOAD_BYTES - 1)) !== bytes[PAYLOAD_BYTES - 1]) {
      return null;
    }
    const head = bytes[0];
    if ((head & ~KNOWN_HEAD_BITS) !== 0) return null;
    const nibbles = [
      bytes[1] >> 4,
      bytes[1] & 0x0f,
      bytes[2] >> 4,
      bytes[2] & 0x0f,
      bytes[3] >> 4,
      bytes[3] & 0x0f,
    ];
    const xLedger = ledgerFromNibbles(nibbles.slice(0, LEDGER_SLOTS));
    const oLedger = ledgerFromNibbles(nibbles.slice(LEDGER_SLOTS));
    if (xLedger === null || oLedger === null) return null;
    if (ledgersConflict(xLedger, oLedger)) return null;
    if (!ledgerLengthsPlausible(xLedger, oLedger)) return null;
    const state = buildDecodedState(
      (head & FLAG_SIDE_O) !== 0 ? PlayerSymbol.O : PlayerSymbol.X,
      (head & FLAG_CHALLENGE) !== 0,
      xLedger,
      oLedger,
    );
    if (state === null) return null;
    if (!ensureSolution(GameVariants.VANISH)) return null;
    return lookup(state)?.outcome === "win" ? state : null;
  } catch {
    return null;
  }
};
