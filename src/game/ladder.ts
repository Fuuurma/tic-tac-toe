import { AI_Difficulty, GameVariants, type GameVariant } from "./constants";

export const LADDER_TIERS: readonly AI_Difficulty[] = [
  AI_Difficulty.EASY,
  AI_Difficulty.NORMAL,
  AI_Difficulty.HARD,
  AI_Difficulty.MASTER,
];

export type LadderState = Readonly<
  Record<GameVariant, readonly AI_Difficulty[]>
>;

export const createLadder = (): LadderState => ({
  [GameVariants.VANISH]: [],
  [GameVariants.MOVE]: [],
  [GameVariants.SLIDE]: [],
});

export const nextOpponent = (
  ladder: LadderState,
  variant: GameVariant,
): AI_Difficulty | null =>
  LADDER_TIERS.find((tier) => !ladder[variant].includes(tier)) ?? null;

export const isGauntletComplete = (
  ladder: LadderState,
  variant: GameVariant,
): boolean => nextOpponent(ladder, variant) === null;

export const applyLadderResult = (
  ladder: LadderState,
  variant: GameVariant,
  tier: AI_Difficulty,
  won: boolean,
): LadderState => {
  if (!won || tier !== nextOpponent(ladder, variant)) return ladder;
  return { ...ladder, [variant]: [...ladder[variant], tier] };
};
