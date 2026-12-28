import { useMemo } from "react";
import {
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "@/game/constants";
import type { StringKey } from "@/i18n/en";
import {
  getDifficultyLabel,
  getModeLabel,
  t,
  useStrings,
} from "@/i18n/language";
import type { ArchivedMatch } from "@/lib/matchHistory";
import { Sheet } from "@/components/ui/sheet";

const VARIANT_LABEL_KEYS: Record<GameVariant, StringKey> = {
  [GameVariants.VANISH]: "variant.vanish",
  [GameVariants.MOVE]: "variant.move",
  [GameVariants.SLIDE]: "variant.slide",
};

export function MatchArchiveSheet({
  open,
  onClose,
  entries,
}: {
  open: boolean;
  onClose: () => void;
  entries: readonly ArchivedMatch[];
}) {
  const { locale } = useStrings();
  const playedAtFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    [locale],
  );
  const sorted = useMemo(
    () =>
      [...entries].sort(
        (a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt),
      ),
    [entries],
  );

  return (
    <Sheet open={open} onClose={onClose} title={t("archive.title")} size="auto">
      {sorted.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t("archive.empty")}
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {sorted.map((entry) => (
            <ArchiveRow
              key={entry.id}
              entry={entry}
              playedAtFormat={playedAtFormat}
            />
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function ArchiveRow({
  entry,
  playedAtFormat,
}: {
  entry: ArchivedMatch;
  playedAtFormat: Intl.DateTimeFormat;
}) {
  const playerFallback = t("game.playerFallback");
  const xName = entry.players.X || playerFallback;
  const oName = entry.players.O || playerFallback;
  const meta = [
    t(VARIANT_LABEL_KEYS[entry.variant]),
    getModeLabel(entry.mode),
    entry.aiDifficulty !== undefined
      ? getDifficultyLabel(entry.aiDifficulty)
      : null,
    playedAtFormat.format(new Date(entry.playedAt)),
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const result = resultLabel(entry, playerFallback);

  return (
    <li className="flex flex-col gap-0.5 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-sm font-semibold text-foreground">
          {xName} ({PlayerSymbol.X}) {t("lobby.vs")} {oName} ({PlayerSymbol.O})
        </span>
        <span className="shrink-0 text-xs font-semibold text-foreground">
          {result}
        </span>
      </div>
      <span className="text-xs text-muted-foreground">{meta}</span>
    </li>
  );
}

function resultLabel(entry: ArchivedMatch, playerFallback: string): string {
  if (entry.winner === null) return t("archive.draw");
  const name = entry.players[entry.winner] || playerFallback;
  return entry.forfeited === true
    ? t("archive.forfeit", { name })
    : t("archive.win", { name });
}
