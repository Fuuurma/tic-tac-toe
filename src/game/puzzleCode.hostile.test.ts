import { describe, expect, it } from "vitest";
import { decodePuzzle, encodePuzzle } from "./puzzleCode";
import { solve } from "./solver";
import {
  applyMove,
  createInitialGameState,
  type GameState,
} from "./logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "./constants";

solve(GameVariants.VANISH);

const vanishState = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const crc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
};

const b64 = (bytes: readonly number[]): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += ALPHABET[(n >> 18) & 63];
    out += ALPHABET[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += ALPHABET[n & 63];
  }
  return out;
};

const packCode = (
  head: number,
  xNibbles: readonly number[],
  oNibbles: readonly number[],
): string => {
  const body = [
    head,
    (xNibbles[0] << 4) | xNibbles[1],
    (xNibbles[2] << 4) | oNibbles[0],
    (oNibbles[1] << 4) | oNibbles[2],
  ];
  body.push(crc8(body));
  return `v${b64(body)}`;
};

const HEAD_X_TO_MOVE = 0x00;
const HEAD_O_TO_MOVE = 0x80;
const EMPTY = 15;

describe("decodePuzzle hostile inputs", () => {
  const state = play(vanishState(), [1, 0, 3, 2]);
  const valid = encodePuzzle(state)!;

  it("the reference packer reproduces the encoder's output", () => {
    expect(packCode(HEAD_X_TO_MOVE, [1, 3, EMPTY], [0, 2, EMPTY])).toBe(valid);
  });

  it("rejects truncated, extended and non-prefixed codes", () => {
    const bad = [
      "",
      "v",
      valid.slice(0, -1),
      valid.slice(0, 4),
      valid.slice(1),
      `${valid}A`,
      `${valid}${valid}`,
      "x".repeat(200),
      `v${"A".repeat(40)}`,
      `V${valid.slice(1)}`,
      `1${valid.slice(1)}`,
      ` ${valid.slice(1)}`,
    ];
    for (const code of bad) {
      expect(decodePuzzle(code), JSON.stringify(code)).toBeNull();
    }
  });

  it("rejects every single-character substitution", () => {
    for (let i = 0; i < valid.length; i += 1) {
      for (const char of ALPHABET) {
        if (char === valid[i]) continue;
        const mutated = valid.slice(0, i) + char + valid.slice(i + 1);
        expect(decodePuzzle(mutated), `pos ${i} -> ${char}`).toBeNull();
      }
      for (const char of ["+", "/", "=", " ", "%", "é"]) {
        const mutated = valid.slice(0, i) + char + valid.slice(i + 1);
        expect(decodePuzzle(mutated), `pos ${i} -> ${char}`).toBeNull();
      }
    }
  });

  it("rejects non-string input", () => {
    for (const input of [null, undefined, 0, 42, true, {}, [], [valid]]) {
      expect(decodePuzzle(input as unknown as string)).toBeNull();
    }
  });

  it("rejects duplicated marks", () => {
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [1, 1, EMPTY], [2, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [5, EMPTY, EMPTY], [5, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [1, 2, EMPTY], [2, 3, EMPTY]))).toBeNull();
  });

  it("rejects impossible ledgers", () => {
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [5, EMPTY, 2], [EMPTY, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [1, 2, 3], [EMPTY, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [EMPTY, EMPTY, EMPTY], [5, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [9, EMPTY, EMPTY], [EMPTY, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_O_TO_MOVE, [EMPTY, EMPTY, EMPTY], [EMPTY, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [5, EMPTY, EMPTY], [EMPTY, EMPTY, EMPTY]))).toBeNull();
  });

  it("rejects wrong-variant and reserved head bits", () => {
    for (const head of [0x10, 0x20, 0x30, 0x04, 0x01, 0x02, 0x08]) {
      expect(
        decodePuzzle(packCode(head, [1, 3, EMPTY], [0, 2, EMPTY])),
        `head ${head}`,
      ).toBeNull();
    }
  });

  it("rejects structurally valid codes that are not solver wins", () => {
    expect(decodePuzzle(packCode(HEAD_O_TO_MOVE, [4, EMPTY, EMPTY], [EMPTY, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_O_TO_MOVE, [1, EMPTY, EMPTY], [EMPTY, EMPTY, EMPTY]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_X_TO_MOVE, [0, 1, 2], [3, 4, 5]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_O_TO_MOVE, [3, 4, 5], [0, 1, 2]))).toBeNull();
    expect(decodePuzzle(packCode(HEAD_O_TO_MOVE, [1, 3, EMPTY], [0, 2, EMPTY]))).toBeNull();
  });
});
