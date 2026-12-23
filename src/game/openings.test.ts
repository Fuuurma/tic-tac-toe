import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GameVariants } from "./constants";
import { buildOpeningAtlas, evaluateReplies, symmetryOf } from "./openings";

describe("openings module purity", () => {
  it("imports no React and reads no wall clock", () => {
    const source = readFileSync(new URL("./openings.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/from\s+["']react/);
    expect(source).not.toMatch(/Date\.now\s*\(/);
  });
});

describe("symmetryOf", () => {
  it("maps the center, corners and edges", () => {
    expect(symmetryOf(4)).toBe("center");
    for (const cell of [0, 2, 6, 8]) expect(symmetryOf(cell), `corner ${cell}`).toBe("corner");
    for (const cell of [1, 3, 5, 7]) expect(symmetryOf(cell), `edge ${cell}`).toBe("edge");
  });
});

describe("buildOpeningAtlas", () => {
  it("evaluates all nine VANISH openings from the solver", () => {
    const atlas = buildOpeningAtlas(GameVariants.VANISH);
    expect(atlas.variant).toBe(GameVariants.VANISH);
    expect(atlas.openings).toHaveLength(9);
    atlas.openings.forEach((opening, cell) => {
      expect(opening.cell).toBe(cell);
      expect(opening.symmetry).toBe(symmetryOf(cell));
      expect(opening.labelKey).toBe(`opening.cell.${cell}`);
    });
    for (const cell of [1, 3, 5, 7]) {
      expect(atlas.openings[cell], `edge ${cell}`).toMatchObject({
        outcome: "win",
        plies: 13,
        movesLeft: 7,
      });
    }
    for (const cell of [0, 2, 4, 6, 8]) {
      expect(atlas.openings[cell], `cell ${cell}`).toMatchObject({
        outcome: "draw",
        plies: null,
        movesLeft: null,
      });
    }
  });

  it.each([GameVariants.MOVE, GameVariants.SLIDE])(
    "returns nine non-losing openings for %s",
    (variant) => {
      const atlas = buildOpeningAtlas(variant);
      expect(atlas.variant).toBe(variant);
      expect(atlas.openings.map((opening) => opening.cell)).toEqual([
        0, 1, 2, 3, 4, 5, 6, 7, 8,
      ]);
      for (const opening of atlas.openings) {
        expect(opening.outcome, `opening ${opening.cell}`).not.toBe("loss");
        if (opening.outcome === "draw") {
          expect(opening.plies).toBeNull();
          expect(opening.movesLeft).toBeNull();
        } else {
          expect(opening.plies).toBeTypeOf("number");
          expect(opening.movesLeft).toBe(Math.ceil((opening.plies ?? 0) / 2));
        }
      }
    },
  );
});

describe("evaluateReplies", () => {
  const OUTCOME_RANK = { loss: 0, draw: 1, win: 2 } as const;

  it.each([GameVariants.VANISH, GameVariants.MOVE, GameVariants.SLIDE])(
    "returns the eight legal replies for every %s opening",
    (variant) => {
      for (let opening = 0; opening < 9; opening += 1) {
        const replies = evaluateReplies(variant, opening);
        expect(replies, `opening ${opening}`).toHaveLength(8);
        expect(
          replies.map((reply) => reply.cell).sort((a, b) => a - b),
          `opening ${opening}`,
        ).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((cell) => cell !== opening));
        const optimal = replies.filter((reply) => reply.isOptimal);
        expect(optimal.length, `opening ${opening}`).toBeGreaterThan(0);
        const bestRank = Math.max(...replies.map((reply) => OUTCOME_RANK[reply.outcome]));
        for (const reply of optimal) {
          expect(OUTCOME_RANK[reply.outcome], `reply ${reply.cell}`).toBe(bestRank);
        }
      }
    },
  );

  it("marks O's slowest loss as optimal after a VANISH edge opening", () => {
    const replies = evaluateReplies(GameVariants.VANISH, 1);
    expect(replies.every((reply) => reply.outcome === "loss")).toBe(true);
    const slowest = Math.max(...replies.map((reply) => reply.plies ?? 0));
    for (const reply of replies) {
      expect(reply.isOptimal, `reply ${reply.cell}`).toBe(reply.plies === slowest);
      expect(reply.movesLeft).toBe(Math.ceil((reply.plies ?? 0) / 2));
    }
  });

  it("marks every drawing reply as optimal after a VANISH center opening", () => {
    const replies = evaluateReplies(GameVariants.VANISH, 4);
    const draws = replies.filter((reply) => reply.outcome === "draw");
    expect(draws.length).toBeGreaterThan(0);
    expect(replies.filter((reply) => reply.isOptimal)).toEqual(draws);
  });

  it("returns no replies for an invalid opening cell", () => {
    expect(evaluateReplies(GameVariants.VANISH, -1)).toEqual([]);
    expect(evaluateReplies(GameVariants.VANISH, 9)).toEqual([]);
    expect(evaluateReplies(GameVariants.VANISH, 1.5)).toEqual([]);
  });
});
