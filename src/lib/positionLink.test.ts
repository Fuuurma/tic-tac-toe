import { describe, expect, it } from "vitest";
import {
  decodeAnalysisPosition,
  encodeAnalysisPosition,
  NO_POSITION_LINK,
  positionShareUrl,
  readPositionLink,
} from "@/lib/positionLink";
import {
  buildAnalysisPosition,
  type AnalysisPositionSetup,
} from "@/game/analysisPosition";
import {
  GameVariants,
  PlayerSymbol,
  WINNING_COMBINATIONS,
  type GameVariant,
} from "@/game/constants";
import { mustRelocate } from "@/game/logic";

const setup = (
  variant: GameVariant,
  xQueue: readonly number[],
  oQueue: readonly number[],
  sideToMove: PlayerSymbol,
): AnalysisPositionSetup => ({ variant, xQueue, oQueue, sideToMove });

const VANISH = GameVariants.VANISH;
const MOVE = GameVariants.MOVE;
const SLIDE = GameVariants.SLIDE;
const X = PlayerSymbol.X;
const O = PlayerSymbol.O;

const ROUND_TRIP: AnalysisPositionSetup[] = [];
for (const variant of [VANISH, MOVE, SLIDE]) {
  ROUND_TRIP.push(
    setup(variant, [], [], X),
    setup(variant, [4], [], O),
    setup(variant, [0, 4], [2], O),
    setup(variant, [0, 2], [1, 3], X),
    setup(variant, [0, 2, 6], [1, 3, 5], X),
    setup(variant, [0, 2, 6], [1, 3, 5], O),
  );
}

const VALID = encodeAnalysisPosition(
  setup(VANISH, [0, 2, 6], [1, 3, 5], X),
)!;

describe("encodeAnalysisPosition", () => {
  it("returns null exactly when the builder rejects the setup", () => {
    const rejected: AnalysisPositionSetup[] = [
      setup("NOPE" as unknown as GameVariant, [0], [], X),
      setup(VANISH, [9], [], O),
      setup(VANISH, [-1], [], O),
      setup(VANISH, [0, 2, 4, 6], [1], O),
      setup(VANISH, [0, 0], [1], O),
      setup(VANISH, [0, 2], [2], O),
      setup(VANISH, [0, 2], [], X),
      setup(VANISH, [], [], O),
      setup(VANISH, [0, 1, 2], [3, 4], O),
    ];
    for (const input of rejected) {
      expect(buildAnalysisPosition(input).ok, JSON.stringify(input)).toBe(
        false,
      );
      expect(encodeAnalysisPosition(input), JSON.stringify(input)).toBeNull();
    }
    for (const input of [null, undefined, 0, {}, "x", []]) {
      expect(
        encodeAnalysisPosition(input as unknown as AnalysisPositionSetup),
        JSON.stringify(input),
      ).toBeNull();
    }
  });

  it("never throws, even on getter-hostile setups", () => {
    const hostile: Record<string, unknown> = {};
    Object.defineProperty(hostile, "variant", {
      get() {
        throw new Error("boom");
      },
    });
    expect(() =>
      encodeAnalysisPosition(hostile as unknown as AnalysisPositionSetup),
    ).not.toThrow();
    expect(
      encodeAnalysisPosition(hostile as unknown as AnalysisPositionSetup),
    ).toBeNull();
  });

  it("is deterministic and pins the wire format", () => {
    const input = setup(SLIDE, [0, 2, 6], [1, 3, 5], O);
    const code = encodeAnalysisPosition(input);
    expect(code).toBe("v1.S.026.135.O");
    expect(encodeAnalysisPosition(input)).toBe(code);
    expect(
      encodeAnalysisPosition(setup(VANISH, [0, 2], [1, 3], X)),
    ).toBe(encodeAnalysisPosition(setup(VANISH, [0, 2], [1, 3], X)));
  });

  it("keeps the longest valid code well under 64 chars and URL-safe", () => {
    const code = encodeAnalysisPosition(setup(SLIDE, [0, 2, 6], [1, 3, 5], O));
    expect(code).not.toBeNull();
    expect(code!.length).toBeLessThan(64);
    expect(encodeURIComponent(code!)).toBe(code);
  });

  it("preserves each queue oldest-first", () => {
    const older = encodeAnalysisPosition(setup(VANISH, [0, 4], [2], O));
    const newer = encodeAnalysisPosition(setup(VANISH, [4, 0], [2], O));
    expect(older).not.toBe(newer);
    const decoded = decodeAnalysisPosition(older!);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.setup.xQueue).toEqual([0, 4]);
  });
});

describe("decodeAnalysisPosition", () => {
  it("round-trips every matrix setup with builder-equal state", () => {
    for (const input of ROUND_TRIP) {
      const code = encodeAnalysisPosition(input);
      expect(code, JSON.stringify(input)).not.toBeNull();
      const decoded = decodeAnalysisPosition(code!);
      expect(decoded.ok, JSON.stringify(input)).toBe(true);
      if (!decoded.ok) continue;
      expect(decoded.setup).toEqual(input);
      const built = buildAnalysisPosition(input);
      expect(built.ok).toBe(true);
      if (!built.ok) continue;
      expect(decoded.state).toEqual(built.state);
      expect(encodeAnalysisPosition(decoded.setup)).toBe(code);
    }
  });

  it("marks capped MOVE setups as the relocation phase", () => {
    for (const sideToMove of [X, O]) {
      const input = setup(MOVE, [0, 2, 6], [1, 3, 5], sideToMove);
      const decoded = decodeAnalysisPosition(encodeAnalysisPosition(input)!);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) expect(mustRelocate(decoded.state)).toBe(true);
    }
  });

  it("rejects absent, empty and non-string codes", () => {
    for (const code of ["", "   ", "\t\n"]) {
      expect(decodeAnalysisPosition(code), JSON.stringify(code)).toEqual({
        ok: false,
        reason: "empty",
      });
    }
    for (const code of [null, undefined, 0, 42, -1, NaN, true, {}, [], [VALID]]) {
      expect(
        decodeAnalysisPosition(code as unknown as string),
        JSON.stringify(code),
      ).toEqual({ ok: false, reason: "empty" });
    }
  });

  it("rejects over-long codes before parsing", () => {
    const huge = `v1.V.${"0".repeat(300)}.1.X`;
    expect(huge.length).toBeGreaterThan(200);
    expect(decodeAnalysisPosition(huge)).toEqual({
      ok: false,
      reason: "too-long",
    });
    expect(decodeAnalysisPosition("A".repeat(10_000))).toEqual({
      ok: false,
      reason: "too-long",
    });
    expect(decodeAnalysisPosition(`${VALID}${"x".repeat(300)}`)).toEqual({
      ok: false,
      reason: "too-long",
    });
  });

  it("rejects bad versions", () => {
    for (const code of [
      "v2.V.0.1.X",
      "v10.V.0.1.X",
      "x1.V.0.1.X",
      "1.V.0.1.X",
      "v1x.V.0.1.X",
      "V.0.1.X",
      "garbage",
      "not-a-code",
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "bad-version",
      });
    }
  });

  it("rejects malformed and truncated codes", () => {
    for (const code of [
      "v1",
      "v1.",
      "v1.V",
      "v1.V.0.1",
      "v1.V.0.1.X.",
      "v1.V.0.1.X.extra",
      "v1.V.0.1.X..",
      VALID.slice(0, 3),
      VALID.slice(0, -2),
      VALID.slice(0, 8),
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "malformed",
      });
    }
  });

  it("rejects unknown variant tags", () => {
    for (const code of [
      "v1.Q.0.1.X",
      "v1.v.0.1.X",
      "v1.MOVE.0.1.X",
      "v1..0.1.X",
      "v1.VANISH.0.1.X",
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "bad-variant",
      });
    }
  });

  it("rejects bad cells", () => {
    for (const code of [
      "v1.V.9.1.X",
      "v1.V.-1.2.X",
      "v1.V.0x2.1.X",
      "v1.V.0 2.1.X",
      "v1.V.0.1e.X",
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "bad-cell",
      });
    }
  });

  it("rejects queues over the mark cap", () => {
    for (const code of [
      "v1.V.0123.1.X",
      "v1.V.012.1234.O",
      "v1.V.01234.12345.X",
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "too-many-marks",
      });
    }
  });

  it("rejects duplicated cells within and across queues", () => {
    for (const code of [
      "v1.V.00.1.O",
      "v1.V.012.12.O",
      "v1.V.012.20.O",
      "v1.V.11.22.X",
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "overlapping-cells",
      });
    }
  });

  it("rejects mark counts that break alternation", () => {
    for (const code of [
      "v1.V.01..X",
      "v1.V..12.X",
      "v1.V.012.3.X",
      "v1.V.0.123.X",
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "count-parity",
      });
    }
  });

  it("rejects invalid side to move", () => {
    for (const code of [
      "v1.V...O",
      "v1.V.0.1.O",
      "v1.V.0.1.Q",
      "v1.V.0.1.x",
      VALID.slice(0, -1),
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "side-to-move",
      });
    }
  });

  it("rejects positions where a side already holds a line", () => {
    const [xLine, oLine] = WINNING_COMBINATIONS;
    for (const code of [
      `v1.V.${xLine.join("")}.34.O`,
      `v1.V.026.${oLine.join("")}.X`,
      `v1.V.${xLine.join("")}.${oLine.join("")}.O`,
    ]) {
      expect(decodeAnalysisPosition(code), code).toEqual({
        ok: false,
        reason: "already-won",
      });
    }
  });

  it("never throws on hostile input", () => {
    const hostile: unknown[] = [
      null,
      undefined,
      0,
      42,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      true,
      false,
      {},
      [],
      [VALID],
      VALID,
      "v1.V.026.135.X".repeat(50),
    ];
    for (const input of hostile) {
      expect(() =>
        decodeAnalysisPosition(input as unknown as string),
      ).not.toThrow();
      const result = decodeAnalysisPosition(input as unknown as string);
      expect(typeof result.ok).toBe("boolean");
    }
  });
});

describe("readPositionLink", () => {
  it("reports absent when the search carries no position param", () => {
    for (const search of [
      "",
      "?",
      "?room=friday-game",
      "?positionx=abc",
      "?POSITION=v1.V.0.1.X",
      "?puzzle=vabc",
    ]) {
      expect(readPositionLink(search), search).toEqual(NO_POSITION_LINK);
    }
  });

  it("reports invalid with the codec reason", () => {
    expect(readPositionLink("?position")).toEqual({
      kind: "invalid",
      reason: "empty",
    });
    expect(readPositionLink("?position=")).toEqual({
      kind: "invalid",
      reason: "empty",
    });
    expect(readPositionLink("?position=%20%20")).toEqual({
      kind: "invalid",
      reason: "empty",
    });
    expect(readPositionLink("?position=garbage")).toEqual({
      kind: "invalid",
      reason: "bad-version",
    });
    expect(readPositionLink(`?position=${VALID.slice(0, -2)}`)).toEqual({
      kind: "invalid",
      reason: "malformed",
    });
    expect(readPositionLink("?position=v1.V.012.12.O")).toEqual({
      kind: "invalid",
      reason: "overlapping-cells",
    });
  });

  it("returns ready with the decoded setup and state", () => {
    const link = readPositionLink(`?position=${VALID}`);
    expect(link.kind).toBe("ready");
    if (link.kind !== "ready") return;
    const decoded = decodeAnalysisPosition(VALID);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(link.setup).toEqual(decoded.setup);
    expect(link.state).toEqual(decoded.state);
    expect(link.setup.variant).toBe(VANISH);
    expect(link.setup.sideToMove).toBe(X);
    expect(link.state.currentPlayer).toBe(X);
  });

  it("reads position independently of other params and tolerates padding", () => {
    const link = readPositionLink(
      `?room=friday-game&position=%20${encodeURIComponent(VALID)}%20`,
    );
    expect(link.kind).toBe("ready");
    const second = readPositionLink(`?position=${VALID}&room=friday-game`);
    expect(second.kind).toBe("ready");
  });
});

describe("positionShareUrl", () => {
  it("builds a ?position= URL for a valid setup", () => {
    const input = setup(VANISH, [0, 2, 6], [1, 3, 5], X);
    expect(positionShareUrl(input, "https://ttt.example", "/play")).toBe(
      `https://ttt.example/play?position=${VALID}`,
    );
  });

  it("returns null for a rejected setup", () => {
    expect(
      positionShareUrl(setup(VANISH, [0, 1, 2], [3, 4], O), "https://x", "/"),
    ).toBeNull();
    expect(
      positionShareUrl(
        null as unknown as AnalysisPositionSetup,
        "https://x",
        "/",
      ),
    ).toBeNull();
  });
});
