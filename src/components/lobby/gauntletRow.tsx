import { useState } from "react";
import { ChevronRight, Swords, Trophy } from "lucide-react";
import {
  GameVariants,
  type AI_Difficulty,
  type GameVariant,
} from "@/game/constants";
import { LADDER_TIERS, nextOpponent, type LadderState } from "@/game/ladder";
import { loadLadder } from "@/lib/ladderProgress";
import { getDifficultyLabel, t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";
import { modeRowClass } from "./modeRowClass";

const VARIANT_LABEL_KEYS: Record<GameVariant, StringKey> = {
  [GameVariants.VANISH]: "variant.vanish",
  [GameVariants.MOVE]: "variant.move",
  [GameVariants.SLIDE]: "variant.slide",
};

export function GauntletRow({
  variant,
  onPlay,
}: {
  variant: GameVariant;
  onPlay: (tier: AI_Difficulty) => boolean;
}) {
  useStrings();
  const [ladder] = useState<LadderState>(() => loadLadder());
  const next = nextOpponent(ladder, variant);
  const beaten = ladder[variant];
  const variantLabel = t(VARIANT_LABEL_KEYS[variant]);

  const handlePlay = () => {
    if (!next) return;
    onPlay(next);
  };

  const summary = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-sm font-semibold">
        {next ? t("gauntlet.title") : t("gauntlet.completeTitle")}
      </span>
      <span className="truncate text-sm text-muted-foreground">
        {next
          ? t("gauntlet.next", {
              variant: variantLabel,
              tier: getDifficultyLabel(next),
            })
          : t("gauntlet.completeDetail", { variant: variantLabel })}
      </span>
    </span>
  );

  return (
    <div className="flex flex-col">
      {next ? (
        <button
          type="button"
          onClick={handlePlay}
          aria-label={t("gauntlet.playLabel", {
            variant: variantLabel,
            tier: getDifficultyLabel(next),
          })}
          className={modeRowClass}
        >
          <Swords className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          {summary}
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground/70"
            aria-hidden="true"
          />
        </button>
      ) : (
        <div className="glass-cell flex min-h-11 w-full items-center gap-3 rounded-xl px-4 py-2.5">
          <Trophy className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          {summary}
        </div>
      )}
      <ol
        aria-label={t("gauntlet.tiersLabel")}
        className="sr-only"
      >
        {LADDER_TIERS.map((tier) => {
          const won = beaten.includes(tier);
          const current = tier === next;
          return (
            <li key={tier}>
              {getDifficultyLabel(tier)}
              <span className="sr-only">
                {won
                  ? t("gauntlet.tierBeaten")
                  : current
                    ? t("gauntlet.tierNext")
                    : t("gauntlet.tierLocked")}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
