import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StringKey } from "@/i18n/en";
import { useStrings } from "@/i18n/language";
import type { GameReview, ReviewGrade } from "@/game/review";

const GRADE_LABEL_KEYS: Record<ReviewGrade, StringKey> = {
  best: "review.grade.best",
  good: "review.grade.good",
  mistake: "review.grade.mistake",
  blunder: "review.grade.blunder",
  unknown: "review.grade.unknown",
};

const GRADE_ORDER: readonly ReviewGrade[] = ["best", "good", "mistake", "blunder", "unknown"];

const GRADE_TONE: Record<ReviewGrade, string> = {
  best: "text-emerald-600 dark:text-emerald-400",
  good: "text-foreground",
  mistake: "text-amber-600 dark:text-amber-400",
  blunder: "text-red-500",
  unknown: "text-muted-foreground",
};

export function GradeReview({ review }: { review: GameReview }) {
  const { t } = useStrings();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  if (!review.supported) {
    return (
      <p className="glass mt-2 rounded-xl px-3 py-2 text-xs text-muted-foreground">
        {t("review.incomplete")}
      </p>
    );
  }

  const decisive = review.biggestSwing;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="mt-2 flex min-h-11 w-full items-center gap-1.5 rounded-lg px-1 text-left text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="min-w-0 flex-1">{t("review.title")}</span>
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div id={panelId} data-grade-review className="glass mt-2 rounded-xl p-3 text-xs">
          <ol aria-label={t("review.title")} className="flex flex-col gap-0.5">
            {review.plies.map((ply) => (
              <li key={ply.ply} className="flex items-baseline gap-2">
                <span className="w-7 shrink-0 text-right font-semibold tabular-nums text-muted-foreground">
                  #{ply.ply + 1}
                </span>
                <span className="w-4 shrink-0 font-semibold">{ply.mover}</span>
                <span className={cn("font-medium", GRADE_TONE[ply.grade])}>
                  {t(GRADE_LABEL_KEYS[ply.grade])}
                </span>
              </li>
            ))}
          </ol>
          {decisive !== null && (
            <p className="mt-1.5 border-t border-black/10 pt-1.5 font-medium dark:border-white/10">
              {t("review.decisive", {
                move: decisive.ply + 1,
                player: decisive.mover,
                grade: t(GRADE_LABEL_KEYS[decisive.grade]),
              })}
            </p>
          )}
          <dl className="mt-1.5 flex flex-wrap gap-x-3 border-t border-black/10 pt-1.5 text-muted-foreground dark:border-white/10">
            {GRADE_ORDER.map((grade) => (
              <div key={grade} className="flex items-baseline gap-1 whitespace-nowrap">
                <dt>{t(GRADE_LABEL_KEYS[grade])}</dt>
                <dd className="font-semibold tabular-nums text-foreground">{review.counts[grade]}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
