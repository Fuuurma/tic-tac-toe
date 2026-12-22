import { useStrings } from "@/i18n/language";
import type { SeriesTally } from "@/lib/room-protocol/series";
import type { PeerRole } from "@/lib/room-protocol/state";

export function SeriesScore({
  series,
  role,
}: {
  series?: SeriesTally;
  role: PeerRole;
}) {
  const { t } = useStrings();
  if (series === undefined || role === null) return null;
  if (series.hostWins + series.guestWins === 0) return null;
  const you = role === "host" ? series.hostWins : series.guestWins;
  const them = role === "host" ? series.guestWins : series.hostWins;
  return (
    <span
      role="status"
      aria-live="polite"
      className="block pb-1 text-center text-xs text-muted-foreground"
    >
      {t("online.series", { you, them })}
    </span>
  );
}
