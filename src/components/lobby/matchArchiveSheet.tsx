import { useId, useMemo, useState } from "react";
import { ChevronRight, Play } from "lucide-react";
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
import { formatGamesTotal } from "@/i18n/recordFormat";
import {
  replayForArchivedMatch,
  type ArchivedMatch,
} from "@/lib/matchHistory";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { modeRowClass } from "./modeRowClass";

const VARIANT_LABEL_KEYS: Record<GameVariant, StringKey> = {
  [GameVariants.VANISH]: "variant.vanish",
  [GameVariants.MOVE]: "variant.move",
  [GameVariants.SLIDE]: "variant.slide",
};

const ARCHIVE_PREVIEW_COUNT = 10;

export function MatchArchiveSheet({
  open,
  onClose,
  entries,
  onReplayMatch,
  onPlayNow,
}: {
  open: boolean;
  onClose: () => void;
  entries: readonly ArchivedMatch[];
  onReplayMatch?: (match: ArchivedMatch) => void;
  onPlayNow?: () => void;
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
  const replayable = useMemo(
    () => sorted.filter((entry) => replayForArchivedMatch(entry) !== null),
    [sorted],
  );
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const [previousOpen, setPreviousOpen] = useState(open);
  if (open !== previousOpen) {
    setPreviousOpen(open);
    setExpanded(false);
  }
  const visible = expanded
    ? replayable
    : replayable.slice(0, ARCHIVE_PREVIEW_COUNT);
  const overflow = replayable.length > ARCHIVE_PREVIEW_COUNT;

  return (
    <Sheet open={open} onClose={onClose} title={t("archive.title")} size="auto">
      {replayable.length === 0 ? (
        <div className="flex flex-col gap-4 py-6">
          <p className="text-center text-sm text-muted-foreground">
            {t("archive.empty")}
          </p>
          {onPlayNow !== undefined && (
            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={onPlayNow}
            >
              <Play className="size-4" aria-hidden="true" />
              {t("lobby.playNow")}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <ul id={listId} className="divide-y divide-border/60">
            {visible.map((entry) => (
              <ArchiveRow
                key={entry.id}
                entry={entry}
                playedAtFormat={playedAtFormat}
                onReplay={
                  onReplayMatch === undefined
                    ? undefined
                    : () => onReplayMatch(entry)
                }
              />
            ))}
          </ul>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {formatGamesTotal(replayable.length, locale)}
            </span>
            {overflow && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={expanded}
                aria-controls={listId}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? t("archive.showLess") : t("archive.showMore")}
              </Button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function ArchiveRow({
  entry,
  playedAtFormat,
  onReplay,
}: {
  entry: ArchivedMatch;
  playedAtFormat: Intl.DateTimeFormat;
  onReplay?: () => void;
}) {
  const playerFallback = t("game.playerFallback");
  const xName = entry.players.X || playerFallback;
  const oName = entry.players.O || playerFallback;
  const metaParts = [
    t(VARIANT_LABEL_KEYS[entry.variant]),
    getModeLabel(entry.mode),
    entry.aiDifficulty !== undefined
      ? getDifficultyLabel(entry.aiDifficulty)
      : null,
    playedAtFormat.format(new Date(entry.playedAt)),
  ].filter((part): part is string => part !== null);
  const result = resultLabel(entry, playerFallback);
  const matchup = `${xName} (${PlayerSymbol.X}) ${t("lobby.vs")} ${oName} (${PlayerSymbol.O})`;
  const body = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-sm font-semibold text-foreground">
          {matchup}
        </span>
        <span className="shrink-0 text-xs font-semibold text-foreground">
          {result}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {metaParts.map((part, index) => (
          <span key={index}>
            {part}{" "}
          </span>
        ))}
      </span>
    </span>
  );

  if (onReplay === undefined) {
    return <li className="flex flex-col gap-0.5 py-3">{body}</li>;
  }
  return (
    <li>
      <button
        type="button"
        onClick={onReplay}
        aria-label={t("archive.replayLabel", { players: matchup })}
        className={modeRowClass}
      >
        {body}
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground/70"
          aria-hidden="true"
        />
      </button>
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
