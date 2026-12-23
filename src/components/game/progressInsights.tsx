import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { GameVariants, type GameVariant } from "@/game/constants";
import { useStrings } from "@/i18n/language";
import {
  readGameProgress,
  summarizeGameProgress,
  type GameProgressEntry,
} from "@/lib/gameProgress";

export interface ProgressInsightsProps {
  records?: readonly GameProgressEntry[];
  onDismiss?: () => void;
}

export function ProgressInsights({ records, onDismiss }: ProgressInsightsProps) {
  const { locale, t } = useStrings();
  const [dismissed, setDismissed] = useState(false);
  const [stored, setStored] = useState<readonly GameProgressEntry[]>(() =>
    readGameProgress(),
  );

  useEffect(() => {
    if (records !== undefined) return;
    const refresh = () => setStored(readGameProgress());
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [records]);

  if (dismissed) return null;

  const summary = summarizeGameProgress(records ?? stored);
  const formatPercent = (value: number): string =>
    new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 0,
    }).format(value);
  const variantLabel = (variant: GameVariant): string =>
    variant === GameVariants.MOVE
      ? t("variant.move")
      : variant === GameVariants.SLIDE
        ? t("variant.slide")
        : t("variant.vanish");

  return (
    <section
      aria-label={t("progress.title")}
      className="glass rounded-2xl p-3 text-xs"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t("progress.title")}
        </h2>
        <button
          type="button"
          onClick={() => {
            setDismissed(true);
            onDismiss?.();
          }}
          aria-label={t("progress.dismiss")}
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {summary.gamesPlayed === 0 ? (
        <p className="text-muted-foreground">{t("progress.empty")}</p>
      ) : (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          <div>
            <dt className="text-muted-foreground">{t("progress.games")}</dt>
            <dd className="text-sm font-semibold tabular-nums">
              {summary.gamesPlayed}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">
              {t("progress.mistakeRate")}
            </dt>
            <dd className="text-sm font-semibold tabular-nums">
              {summary.mistakeRate === null
                ? t("progress.noGrades")
                : formatPercent(summary.mistakeRate)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">
              {t("progress.bestVariant")}
            </dt>
            <dd className="text-sm font-semibold">
              {summary.bestVariant === null
                ? t("progress.noGrades")
                : `${variantLabel(summary.bestVariant.variant)} · ${t(
                    "progress.winRate",
                    { rate: formatPercent(summary.bestVariant.winRate) },
                  )}`}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("progress.streak")}</dt>
            <dd className="text-sm font-semibold tabular-nums">
              {summary.currentStreak}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
