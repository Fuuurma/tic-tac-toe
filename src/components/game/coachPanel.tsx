import { GameVariants, type PlayerSymbol } from "@/game/constants";
import type { GameState } from "@/game/logic";
import { coachVerdict } from "@/game/liveCoach";
import { useSolverReady } from "@/hooks/useSolverReady";
import { useStrings } from "@/i18n/language";

export function CoachPanel({
  gameState,
  humanSymbol,
  enabled,
  onToggle,
}: {
  gameState: GameState;
  humanSymbol: PlayerSymbol;
  enabled: boolean;
  onToggle: () => void;
}) {
  const { t } = useStrings();
  const solverReady = useSolverReady(GameVariants.VANISH);
  const verdict = coachVerdict(gameState, humanSymbol);
  const showStatus = enabled && solverReady && verdict.supported;

  return (
    <div className="mx-auto w-full max-w-md max-sm:px-4">
      <div className="mx-auto mb-2 flex w-full max-w-[var(--board-max)] items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={enabled}
          className="glass-interactive inline-flex items-center gap-1.5 rounded-lg border border-black/10 px-2.5 py-1.5 text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-white/10"
        >
          {t("coach.toggle")}
        </button>
        {showStatus && (
          <span
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-muted-foreground"
          >
            {verdict.outcome === "win"
              ? t("coach.win", { count: verdict.movesLeft ?? 0 })
              : verdict.outcome === "loss"
                ? t("coach.loss", { count: verdict.movesLeft ?? 0 })
                : t("coach.draw")}
          </span>
        )}
      </div>
    </div>
  );
}
