import { useCallback, useState } from "react";
import type { GameVariant } from "@/game/constants";
import {
  OpeningCompass,
  type OpeningCompassLabels,
} from "@/components/game/openingCompass";
import type { StringKey } from "@/i18n/en";
import { useStrings } from "@/i18n/language";
import {
  loadOpeningMastery,
  recordOpeningResult,
  saveOpeningMastery,
  type OpeningMasteryStore,
} from "@/lib/openingMastery";
import { cn } from "@/lib/utils";
import { Sheet } from "@/components/ui/sheet";

const OUTCOME_LEGEND: readonly {
  key: StringKey;
  glyph: string;
  className: string;
}[] = [
  {
    key: "compass.legend.win",
    glyph: "▲",
    className: "text-emerald-600 dark:text-emerald-400",
  },
  { key: "compass.legend.draw", glyph: "●", className: "text-muted-foreground" },
  { key: "compass.legend.loss", glyph: "▼", className: "text-destructive" },
];

export function OpeningCompassSheet({
  open,
  onClose,
  initialVariant,
}: {
  open: boolean;
  onClose: () => void;
  initialVariant?: GameVariant;
}) {
  const { t } = useStrings();
  return (
    <Sheet open={open} onClose={onClose} title={t("compass.title")} size="auto">
      <div className="px-4 pb-4">
        {open && <CompassBody initialVariant={initialVariant} />}
      </div>
    </Sheet>
  );
}

function CompassBody({ initialVariant }: { initialVariant?: GameVariant }) {
  const { t } = useStrings();
  const [mastery, setMastery] = useState<OpeningMasteryStore>(() =>
    loadOpeningMastery(),
  );

  const labels: OpeningCompassLabels = {
    title: t("compass.heading"),
    variantGroup: t("variant.group"),
    openingsGroup: t("compass.openingsGroup"),
    vanish: t("variant.vanish"),
    move: t("variant.move"),
    slide: t("variant.slide"),
    win: t("compass.win"),
    draw: t("compass.draw"),
    loss: t("compass.loss"),
    edge: t("compass.edge"),
    corner: t("compass.corner"),
    center: t("compass.center"),
    plies: t("compass.plies"),
    optimal: t("compass.optimal"),
    trap: t("compass.trap"),
    repliesTitle: t("compass.repliesTitle"),
    replyHint: t("compass.replyHint"),
    played: t("compass.played"),
    won: t("compass.won"),
    masterySummary: t("compass.masterySummary"),
    selectedSummary: t("compass.selectedSummary"),
    optimalReplies: t("compass.optimalReplies"),
  };

  const handleSelectOpening = useCallback(
    (variant: GameVariant, cell: number) => {
      const next = recordOpeningResult(
        loadOpeningMastery(),
        variant,
        cell,
        false,
        Date.now(),
      );
      saveOpeningMastery(next);
      setMastery(next);
    },
    [],
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <p className="text-sm leading-snug text-muted-foreground">
          {t("compass.intro")}
        </p>
        <ul className="flex flex-col gap-1 text-sm">
          {OUTCOME_LEGEND.map((item) => (
            <li key={item.key} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  "w-4 shrink-0 text-center font-bold",
                  item.className,
                )}
              >
                {item.glyph}
              </span>
              <span className="text-foreground">{t(item.key)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs leading-snug text-muted-foreground">
          {t("compass.badgeNote")}
        </p>
      </div>
      <OpeningCompass
        initialVariant={initialVariant}
        mastery={mastery}
        onSelectOpening={handleSelectOpening}
        labels={labels}
      />
    </div>
  );
}
