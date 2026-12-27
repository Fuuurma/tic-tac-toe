import { useStrings } from "@/i18n/language";
import { GameStatus, oppositeSymbol, PlayerSymbol } from "@/game/constants";
import type { GameState } from "@/game/logic";
import { recordSeriesRound, type SeriesTally } from "@/lib/room-protocol/series";
import type { PeerRole, PeerRoomState } from "@/lib/room-protocol/state";

export function SeriesScore({
  series,
  role,
  gameState,
  hostSymbol,
  guestSymbol,
  localSymbol,
  winner,
  gameStatus,
  state,
}: {
  series?: SeriesTally;
  role?: PeerRole;
  gameState?: GameState;
  hostSymbol?: PlayerSymbol | null;
  guestSymbol?: PlayerSymbol | null;
  localSymbol?: PlayerSymbol | null;
  winner?: PlayerSymbol | null;
  gameStatus?: GameStatus;
  state?: PeerRoomState;
}) {
  const { t } = useStrings();
  const tally = series ?? state?.series;
  const resolvedRole = role ?? state?.role ?? null;
  const currentGame = gameState ?? state?.gameState;
  const currentWinner = winner ?? currentGame?.winner ?? null;
  const currentStatus = gameStatus ?? currentGame?.gameStatus;
  let resolvedHostSymbol = hostSymbol ?? state?.hostSymbol ?? null;
  let resolvedGuestSymbol = guestSymbol ?? state?.guestSymbol ?? null;
  if (resolvedGuestSymbol === null && resolvedRole === "guest" && localSymbol) {
    resolvedGuestSymbol = localSymbol;
  }
  if (resolvedHostSymbol === null && resolvedRole === "host" && localSymbol) {
    resolvedHostSymbol = localSymbol;
  }
  if (resolvedHostSymbol === null && resolvedGuestSymbol !== null) {
    resolvedHostSymbol = oppositeSymbol(resolvedGuestSymbol);
  }
  if (resolvedGuestSymbol === null && resolvedHostSymbol !== null) {
    resolvedGuestSymbol = oppositeSymbol(resolvedHostSymbol);
  }
  const displayTally =
    currentStatus === GameStatus.COMPLETED
      ? recordSeriesRound(tally, {
          hostSymbol: resolvedHostSymbol,
          guestSymbol: resolvedGuestSymbol,
          winner: currentWinner,
        })
      : tally;
  if (resolvedRole === null || displayTally === undefined) return null;
  if (displayTally.hostWins + displayTally.guestWins === 0) return null;
  const you = resolvedRole === "host" ? displayTally.hostWins : displayTally.guestWins;
  const them = resolvedRole === "host" ? displayTally.guestWins : displayTally.hostWins;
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
