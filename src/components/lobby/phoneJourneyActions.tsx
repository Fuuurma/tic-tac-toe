import type { Color } from "@/game/constants";
import { ctaStyle } from "@/lib/ctaStyle";
import { useId, type ReactNode } from "react";
import { ChevronRight, Play, Users } from "lucide-react";
import { t, useStrings } from "@/i18n/language";
import { cn } from "@/lib/utils";

const journeyRowClass =
  "glass-interactive flex min-h-12 w-full items-center gap-3 rounded-xl border border-black/10 px-4 py-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 dark:border-white/10";

interface PhoneJourneyActionsProps {
  color: Color;
  summary: string;
  onPlayNow: () => void;
  friendChoiceOpen: boolean;
  onToggleFriendChoice: () => void;
  friendChoice: ReactNode;
}

export function PhoneJourneyActions({
  color,
  summary,
  onPlayNow,
  friendChoiceOpen,
  onToggleFriendChoice,
  friendChoice,
}: PhoneJourneyActionsProps) {
  useStrings();
  const friendPanelId = useId();
  const summaryId = useId();
  return (
    <div className="flex flex-col gap-3 sm:hidden">
      <button
        type="button"
        onClick={onPlayNow}
        className={journeyRowClass}
        style={ctaStyle(color)}
        aria-label={t("lobby.playNow")}
        aria-describedby={summaryId}
      >
        <Play className="size-5 shrink-0" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-base font-bold">{t("lobby.playNow")}</span>
          <span id={summaryId} className="text-sm">{summary}</span>
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-current"
          aria-hidden="true"
        />
      </button>
      <button
        type="button"
        aria-expanded={friendChoiceOpen}
        aria-controls={friendPanelId}
        onClick={onToggleFriendChoice}
        className={journeyRowClass}
      >
        <Users className="size-5 shrink-0 text-amber-500" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm font-semibold">
          {t("lobby.playFriend")}
        </span>
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground/70 transition-transform",
            friendChoiceOpen && "rotate-90",
          )}
          aria-hidden="true"
        />
      </button>
      {friendChoiceOpen && <div id={friendPanelId}>{friendChoice}</div>}
    </div>
  );
}
