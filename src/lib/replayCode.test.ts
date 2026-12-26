import { describe, expect, it } from "vitest";
import { GameVariants, type GameVariant } from "../game/constants";
import type { Move } from "../game/logic";
import { decodeReplayCode, encodeReplayCode } from "./replayCode";

const sampleMoves: Move[] = [
  { from: null, to: 0 },
  { from: null, to: 4 },
  { from: 0, to: 1 },
  { from: null, to: 2 },
];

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

const craftCode = (body: readonly number[]): string => {
  const withCrc = [...body, crc8(body)];
  return Buffer.from(withCrc).toString("base64url");
};

describe("replay codes", () => {
  it("round-trips every variant, placements, slides, and empty games", () => {
    const cases: Array<{ variant: GameVariant; moves: Move[] }> = [
      { variant: GameVariants.VANISH, moves: sampleMoves },
      { variant: GameVariants.MOVE, moves: [{ from: 0, to: 8 }] },
      { variant: GameVariants.SLIDE, moves: [] },
      {
        variant: GameVariants.SLIDE,
        moves: [
          { from: null, to: 0 },
          { from: null, to: 1 },
          { from: 0, to: 3 },
          { from: 1, to: 4 },
          { from: 3, to: 6 },
        ],
      },
    ];
    for (const expected of cases) {
      const code = encodeReplayCode(expected);
      expect(decodeReplayCode(code)).toEqual(expected);
    }
  });

  it("round-trips the maximum move count", () => {
    const moves: Move[] = Array.from({ length: 200 }, (_, i) => ({
      from: null,
      to: i % 9,
    }));
    const code = encodeReplayCode({ variant: GameVariants.MOVE, moves });
    expect(decodeReplayCode(code)).toEqual({
      variant: GameVariants.MOVE,
      moves,
    });
  });

  it("produces URL-safe codes without padding", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: sampleMoves,
    });
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code).not.toContain("=");
  });

  it("is deterministic for the same match", () => {
    const input = { variant: GameVariants.MOVE, moves: sampleMoves };
    expect(encodeReplayCode(input)).toBe(encodeReplayCode(input));
  });

  it("rejects empty, whitespace, and non-string payloads", () => {
    expect(decodeReplayCode("")).toBeNull();
    expect(decodeReplayCode("   ")).toBeNull();
    expect(
      decodeReplayCode(null as unknown as string),
    ).toBeNull();
  });

  it("rejects garbage and non-alphabet characters", () => {
    for (const code of ["!!!", "not a code", "abcd=", "a+b/c", "####"]) {
      expect(decodeReplayCode(code), code).toBeNull();
    }
  });

  it("rejects truncated and extended codes", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: sampleMoves,
    });
    expect(decodeReplayCode(code.slice(0, -1))).toBeNull();
    expect(decodeReplayCode(code.slice(0, 3))).toBeNull();
    expect(decodeReplayCode(`${code}A`)).toBeNull();
    expect(decodeReplayCode(`${code}extra`)).toBeNull();
  });

  it("rejects tampered codes", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: sampleMoves,
    });
    const flipped = `${code[0] === "A" ? "B" : "A"}${code.slice(1)}`;
    expect(decodeReplayCode(flipped)).toBeNull();
    const midFlip = `${code.slice(0, 2)}${code[2] === "A" ? "B" : "A"}${code.slice(3)}`;
    expect(decodeReplayCode(midFlip)).toBeNull();
    const lastFlip = `${code.slice(0, -1)}${code.endsWith("A") ? "B" : "A"}`;
    expect(decodeReplayCode(lastFlip)).toBeNull();
  });

  it("rejects wrong-version payloads even with a valid checksum", () => {
    expect(decodeReplayCode(craftCode([2, 0, 0]))).toBeNull();
    expect(decodeReplayCode(craftCode([0, 0, 0]))).toBeNull();
    expect(decodeReplayCode(craftCode([255, 0, 0]))).toBeNull();
  });

  it("rejects unknown variants and out-of-bounds cells with a valid checksum", () => {
    expect(decodeReplayCode(craftCode([1, 9, 0]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0x09]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0xf9]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0x90]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 1, 0xee]))).toBeNull();
  });

  it("rejects self-moves and move-count mismatches with a valid checksum", () => {
    expect(decodeReplayCode(craftCode([1, 0, 1, 0x44]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 2, 0xf0]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 0, 0xf0]))).toBeNull();
    expect(decodeReplayCode(craftCode([1, 0, 201]))).toBeNull();
  });

  it("accepts a hand-crafted valid payload", () => {
    const code = craftCode([1, 2, 2, 0xf4, 0x01]);
    expect(decodeReplayCode(code)).toEqual({
      variant: GameVariants.SLIDE,
      moves: [
        { from: null, to: 4 },
        { from: 0, to: 1 },
      ],
    });
  });
});
