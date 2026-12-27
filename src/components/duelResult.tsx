import { Trophy } from "lucide-react";
import { GameStatus, type PlayerSymbol } from "@/game/constants";
import type { GameState } from "@/game/logic";
import { t, useStrings } from "@/i18n/language";
import { Card } from "@/components/ui/card";
import { ChallengeShareButton } from "./challengeShareButton";

export function DuelResult({
  seeded,
  gameState,
  humanSymbol,
  target,
}: {
  seeded: GameState;
  gameState: GameState;
  humanSymbol: PlayerSymbol;
  target?: number;
}) {
  useStrings();
  if (
    gameState.gameStatus !== GameStatus.COMPLETED ||
    gameState.winner === null
  ) {
    return null;
  }

  if (gameState.winner !== humanSymbol) {
    return (
      <Card variant="glass" className="rounded-xl px-3 py-2">
        <p
          role="status"
          className="text-sm leading-snug font-semibold [overflow-wrap:anywhere]"
        >
          {target === undefined
            ? t("challenge.held")
            : t(target === 1 ? "duel.lost_one" : "duel.lost", { target })}
        </p>
      </Card>
    );
  }

  const moves = Math.ceil((gameState.moveCount - seeded.moveCount) / 2);
  const suffix = moves === 1 ? "_one" : "";
  const verdict =
    target === undefined
      ? t(`duel.won${suffix}`, { count: moves })
      : moves < target
        ? t(`duel.beat${suffix}`, { count: moves, target })
        : moves === target
          ? t(`duel.tie${suffix}`, { count: moves, target })
          : t(`duel.missed${suffix}`, { count: moves, target });

  return (
    <Card variant="glass" className="rounded-xl px-3 py-2">
      <div className="flex items-start gap-2">
        <Trophy
          className="mt-0.5 size-4 shrink-0 text-amber-500"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p
            role="status"
            className="text-sm leading-snug font-semibold [overflow-wrap:anywhere]"
          >
            {verdict}
          </p>
          <ChallengeShareButton
            state={seeded}
            beat={moves}
            label={t("duel.share")}
          />
        </div>
      </div>
    </Card>
  );
}
