import { describe, expect, it } from "vitest";
import { AI_Difficulty, GameVariants } from "./constants";
import {
  LADDER_TIERS,
  applyLadderResult,
  createLadder,
  isGauntletComplete,
  nextOpponent,
} from "./ladder";

describe("ladder", () => {
  it("orders the rungs by the existing AI difficulties, easiest first", () => {
    expect(LADDER_TIERS).toEqual(Object.values(AI_Difficulty));
    expect(LADDER_TIERS).toEqual(["EASY", "NORMAL", "HARD", "MASTER"]);
  });

  it("starts with nothing beaten and the easiest tier as the first opponent", () => {
    const ladder = createLadder();
    for (const variant of Object.values(GameVariants)) {
      expect(nextOpponent(ladder, variant)).toBe(AI_Difficulty.EASY);
      expect(isGauntletComplete(ladder, variant)).toBe(false);
    }
  });

  it("advances one rung on a win against the current rung", () => {
    const ladder = applyLadderResult(
      createLadder(),
      GameVariants.VANISH,
      AI_Difficulty.EASY,
      true,
    );
    expect(nextOpponent(ladder, GameVariants.VANISH)).toBe(AI_Difficulty.NORMAL);
  });

  it("leaves the rung unchanged on a loss", () => {
    const before = applyLadderResult(
      createLadder(),
      GameVariants.VANISH,
      AI_Difficulty.EASY,
      true,
    );
    const after = applyLadderResult(
      before,
      GameVariants.VANISH,
      AI_Difficulty.NORMAL,
      false,
    );
    expect(after).toBe(before);
    expect(nextOpponent(after, GameVariants.VANISH)).toBe(AI_Difficulty.NORMAL);
  });

  it("keeps beaten tiers beaten", () => {
    let ladder = createLadder();
    ladder = applyLadderResult(ladder, GameVariants.MOVE, AI_Difficulty.EASY, true);
    ladder = applyLadderResult(ladder, GameVariants.MOVE, AI_Difficulty.NORMAL, false);
    ladder = applyLadderResult(ladder, GameVariants.MOVE, AI_Difficulty.NORMAL, true);
    expect(ladder[GameVariants.MOVE]).toEqual([
      AI_Difficulty.EASY,
      AI_Difficulty.NORMAL,
    ]);
  });

  it("ignores a win against a tier that is not the current rung", () => {
    const ladder = createLadder();
    expect(
      applyLadderResult(ladder, GameVariants.SLIDE, AI_Difficulty.HARD, true),
    ).toBe(ladder);
    expect(
      applyLadderResult(ladder, GameVariants.SLIDE, AI_Difficulty.EASY, true),
    ).not.toBe(ladder);
  });

  it("completes the gauntlet after beating Master without inventing a tier", () => {
    let ladder = createLadder();
    for (const tier of LADDER_TIERS) {
      ladder = applyLadderResult(ladder, GameVariants.SLIDE, tier, true);
    }
    expect(isGauntletComplete(ladder, GameVariants.SLIDE)).toBe(true);
    expect(nextOpponent(ladder, GameVariants.SLIDE)).toBeNull();
    expect(ladder[GameVariants.SLIDE]).toEqual([...LADDER_TIERS]);
    expect(LADDER_TIERS).toHaveLength(4);
  });

  it("tracks each rule variant independently", () => {
    const ladder = applyLadderResult(
      createLadder(),
      GameVariants.VANISH,
      AI_Difficulty.EASY,
      true,
    );
    expect(nextOpponent(ladder, GameVariants.VANISH)).toBe(AI_Difficulty.NORMAL);
    expect(nextOpponent(ladder, GameVariants.MOVE)).toBe(AI_Difficulty.EASY);
    expect(nextOpponent(ladder, GameVariants.SLIDE)).toBe(AI_Difficulty.EASY);
  });

  it("does not mutate the ladder it was given", () => {
    const ladder = createLadder();
    const next = applyLadderResult(
      ladder,
      GameVariants.VANISH,
      AI_Difficulty.EASY,
      true,
    );
    expect(ladder).toEqual(createLadder());
    expect(next).not.toBe(ladder);
  });
});
