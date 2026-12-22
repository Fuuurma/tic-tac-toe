import { describe, expect, it } from "vitest";
import { GameVariants } from "./constants";
import type { Move } from "./logic";
import {
  cellToCoord,
  coordToCell,
  formatMove,
  formatTranscript,
  parseMove,
  parseTranscriptMoves,
  type TranscriptMeta,
} from "./notation";

const COORDS = ["a1", "b1", "c1", "a2", "b2", "c2", "a3", "b3", "c3"];

const placement = (to: number): Move => ({ from: null, to });
const shift = (from: number, to: number): Move => ({ from, to });

const META: TranscriptMeta = {
  playerX: "Alice",
  playerO: "Bob",
  date: "2026-12-22",
};

const VANISH_MOVES = [
  placement(0),
  placement(1),
  placement(4),
  placement(5),
  placement(7),
  placement(6),
  placement(2),
  placement(8),
];

const MOVE_MOVES = [
  placement(0),
  placement(4),
  placement(7),
  placement(1),
  placement(5),
  placement(6),
  shift(0, 8),
];

const SLIDE_MOVES = [
  placement(0),
  placement(4),
  placement(7),
  placement(1),
  placement(5),
  placement(6),
  shift(0, 3),
];

describe("cellToCoord", () => {
  it("maps every board index to its cell, row-major", () => {
    expect(COORDS.map((_, index) => cellToCoord(index))).toEqual(COORDS);
  });

  it("rejects indices outside the board", () => {
    for (const index of [-1, 9, 1.5, Number.NaN]) {
      expect(() => cellToCoord(index)).toThrow(RangeError);
    }
  });
});

describe("coordToCell", () => {
  it("inverts cellToCoord for every cell", () => {
    expect(COORDS.map((coord) => coordToCell(coord))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("parses case-insensitively", () => {
    expect(coordToCell("B2")).toBe(4);
    expect(coordToCell("C3")).toBe(8);
  });

  it("rejects malformed coordinates", () => {
    for (const coord of ["", " ", "a", "1", "d1", "a0", "a4", "1a", "a1b", " a1", "a1 ", "a10"]) {
      expect(coordToCell(coord)).toBeNull();
    }
  });
});

describe("formatMove", () => {
  it("writes placements and shifts", () => {
    expect(formatMove(placement(1))).toBe("b1");
    expect(formatMove(shift(4, 5))).toBe("b2->c2");
  });

  it("annotates an evicted cell only when one is given", () => {
    expect(formatMove(placement(2), 0)).toBe("c1xa1");
    expect(formatMove(placement(2), null)).toBe("c1");
    expect(formatMove(placement(2))).toBe("c1");
  });

  it("rejects an evicted cell outside the board", () => {
    expect(() => formatMove(placement(2), 9)).toThrow(RangeError);
  });
});

describe("parseMove", () => {
  it("round-trips every placement", () => {
    for (let to = 0; to < 9; to += 1) {
      expect(parseMove(formatMove(placement(to)))).toEqual(placement(to));
    }
  });

  it("round-trips shifts", () => {
    expect(parseMove("b2->c2")).toEqual(shift(4, 5));
    expect(parseMove("a1->c3")).toEqual(shift(0, 8));
  });

  it("ignores an eviction annotation", () => {
    expect(parseMove("c1xa1")).toEqual(placement(2));
    expect(parseMove("b2->c2xa1")).toEqual(shift(4, 5));
  });

  it("parses case-insensitively", () => {
    expect(parseMove("B2")).toEqual(placement(4));
    expect(parseMove("A1->C3")).toEqual(shift(0, 8));
  });

  it("rejects hostile tokens and self-shifts", () => {
    for (const token of [
      "",
      " ",
      "a",
      "1",
      "d1",
      "a0",
      "a1b",
      "a1->",
      "->a1",
      "a1x",
      "a1xd1",
      "a1->b1->c1",
      "a1 b2",
      "a1-a2",
      "a1->a1",
      "A1->A1",
    ]) {
      expect(parseMove(token)).toBeNull();
    }
  });
});

describe("formatTranscript", () => {
  it("formats a finished Vanish round with a header and numbered pairs", () => {
    const moves = [placement(0), placement(1), placement(3), placement(4), placement(6)];
    expect(formatTranscript(META, moves)).toBe(
      [
        "Variant: VANISH",
        "Players: Alice (X) vs Bob (O)",
        "Result: X wins",
        "Date: 2026-12-22",
        "",
        "1. a1 b1",
        "2. a2 b2",
        "3. a3 ...",
      ].join("\n"),
    );
  });

  it("annotates Vanish evictions and omits Date when absent", () => {
    expect(formatTranscript({ playerX: "Alice", playerO: "Bob" }, VANISH_MOVES)).toBe(
      [
        "Variant: VANISH",
        "Players: Alice (X) vs Bob (O)",
        "Result: Unfinished",
        "",
        "1. a1 b1",
        "2. b2 c2",
        "3. b3 a3",
        "4. c1xa1 c3xb1",
      ].join("\n"),
    );
  });

  it("formats Move shifts without eviction annotations", () => {
    expect(formatTranscript(META, MOVE_MOVES, GameVariants.MOVE)).toBe(
      [
        "Variant: MOVE",
        "Players: Alice (X) vs Bob (O)",
        "Result: Unfinished",
        "Date: 2026-12-22",
        "",
        "1. a1 b2",
        "2. b3 b1",
        "3. c2 a3",
        "4. a1->c3 ...",
      ].join("\n"),
    );
  });

  it("formats Slide shifts without eviction annotations", () => {
    expect(formatTranscript(META, SLIDE_MOVES, GameVariants.SLIDE)).toBe(
      [
        "Variant: SLIDE",
        "Players: Alice (X) vs Bob (O)",
        "Result: Unfinished",
        "Date: 2026-12-22",
        "",
        "1. a1 b2",
        "2. b3 b1",
        "3. c2 a3",
        "4. a1->a2 ...",
      ].join("\n"),
    );
  });

  it("honours an explicit result", () => {
    expect(formatTranscript({ ...META, result: "Bob wins" }, [placement(0)])).toContain(
      "Result: Bob wins",
    );
  });
});

describe("parseTranscriptMoves", () => {
  it("round-trips formatted transcripts for every variant", () => {
    expect(parseTranscriptMoves(formatTranscript(META, VANISH_MOVES))).toEqual(VANISH_MOVES);
    expect(parseTranscriptMoves(formatTranscript(META, MOVE_MOVES, GameVariants.MOVE))).toEqual(
      MOVE_MOVES,
    );
    expect(parseTranscriptMoves(formatTranscript(META, SLIDE_MOVES, GameVariants.SLIDE))).toEqual(
      SLIDE_MOVES,
    );
  });

  it("accepts a bare token stream with numbers and ellipses", () => {
    expect(parseTranscriptMoves("1. a1 b2\n2. c1 ...")).toEqual([
      placement(0),
      placement(4),
      placement(2),
    ]);
  });

  it("rejects the whole transcript when any token is hostile", () => {
    expect(parseTranscriptMoves("1. a1 b2\n2. z9")).toBeNull();
    expect(parseTranscriptMoves("1. a1->a1")).toBeNull();
  });

  it("returns an empty sequence for a header-only transcript", () => {
    expect(parseTranscriptMoves("Variant: VANISH\nResult: X wins")).toEqual([]);
  });
});
