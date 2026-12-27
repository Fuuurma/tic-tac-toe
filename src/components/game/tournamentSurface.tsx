import { useCallback, useId, useMemo, useState } from "react";
import { Trophy } from "lucide-react";
import {
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import {
  createInitialGameState,
  isValidMove,
  makeMove,
  type GameState,
} from "@/game/logic";
import {
  MAX_TOURNAMENT_SEATS,
  MIN_TOURNAMENT_SEATS,
  TOURNAMENT_MATCH_IDS,
  bracketMatches,
  playableMatches,
  type Tournament,
  type TournamentMatch,
} from "@/game/tournament";
import { getOrCreateGuestIdentity } from "@/lib/identity";
import { loadPreferences } from "@/lib/preferences";
import { getBrowserStorage } from "@/lib/storage";
import {
  loadTournamentRecord,
  recordTournamentResult,
  resetTournamentRecord,
  saveTournamentRecord,
  startTournament,
  type TournamentRecord,
} from "@/lib/tournamentRecord";
import { t, useStrings } from "@/i18n/language";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { LocalBoard } from "./localBoard";

type Screen = "setup" | "bracket" | "match";
type MatchStage = "handoff" | "playing";

interface ActiveMatch {
  match: TournamentMatch;
  xName: string;
  oName: string;
}

interface TournamentSurfaceProps {
  onExit: () => void;
  defaultSeatNames?: readonly string[];
  storage?: Storage | null;
}

const SEAT_COUNTS = Array.from(
  { length: MAX_TOURNAMENT_SEATS - MIN_TOURNAMENT_SEATS + 1 },
  (_, index) => MIN_TOURNAMENT_SEATS + index,
);

const seedSeatNames = (
  provided: readonly string[] | undefined,
  storage: Storage | null,
): string[] => {
  const source = [...(provided ?? [])];
  if (source.length === 0) {
    const identity = getOrCreateGuestIdentity(storage);
    source.push(identity.displayName);
    const opponentName = loadPreferences(storage).opponentName;
    if (opponentName) source.push(opponentName);
  }
  const names: string[] = [];
  for (let index = 0; index < MAX_TOURNAMENT_SEATS; index += 1) {
    const candidate = source[index]?.trim();
    if (candidate && !names.includes(candidate)) {
      names.push(candidate);
      continue;
    }
    const base = t("tournament.defaultSeat", { index: index + 1 });
    let fallback = base;
    let suffix = 2;
    while (names.includes(fallback)) {
      fallback = `${base} ${suffix}`;
      suffix += 1;
    }
    names.push(fallback);
  }
  return names;
};

const seatNameOf = (
  tournament: Tournament | null,
  seatId: string | null,
): string | null => {
  if (!tournament || !seatId) return null;
  return tournament.seats.find((seat) => seat.id === seatId)?.name ?? null;
};

const emptyRecord = (): TournamentRecord => ({
  tournament: null,
  lastChampion: null,
});

export function TournamentSurface({
  onExit,
  defaultSeatNames,
  storage: propStorage,
}: TournamentSurfaceProps) {
  useStrings();
  const storage = propStorage === undefined ? getBrowserStorage() : propStorage;
  const baseId = useId();
  const [record, setRecord] = useState<TournamentRecord>(() =>
    loadTournamentRecord(storage),
  );
  const [screen, setScreen] = useState<Screen>(() =>
    record.tournament ? "bracket" : "setup",
  );
  const [seatCount, setSeatCount] = useState<number>(MAX_TOURNAMENT_SEATS);
  const [seatNames, setSeatNames] = useState<string[]>(() =>
    seedSeatNames(defaultSeatNames, storage),
  );
  const [setupError, setSetupError] = useState<string | null>(null);
  const [activeMatch, setActiveMatch] = useState<ActiveMatch | null>(null);
  const [stage, setStage] = useState<MatchStage>("handoff");
  const [game, setGame] = useState<GameState | null>(null);

  const tournament = record.tournament;
  const matches = useMemo(
    () => (tournament ? bracketMatches(tournament) : []),
    [tournament],
  );
  const playableIds = useMemo(
    () =>
      new Set(
        tournament ? playableMatches(tournament).map((match) => match.id) : [],
      ),
    [tournament],
  );

  const roundLabel = (match: TournamentMatch): string =>
    match.round === "final"
      ? t("tournament.final")
      : t("tournament.semifinal", {
          index: match.id === TOURNAMENT_MATCH_IDS.semifinal1 ? 1 : 2,
        });

  const handleStart = () => {
    const next = startTournament(seatNames.slice(0, seatCount), storage);
    if (!next) {
      setSetupError(t("tournament.errorSeats"));
      return;
    }
    setSetupError(null);
    setRecord(next);
    setScreen("bracket");
  };

  const beginMatch = (match: TournamentMatch) => {
    if (!tournament || !playableIds.has(match.id)) return;
    const xName = seatNameOf(tournament, match.seatIds[0]);
    const oName = seatNameOf(tournament, match.seatIds[1]);
    if (!xName || !oName) return;
    const initial = createInitialGameState(
      {
        gameMode: GameModes.VS_FRIEND,
        variant: GameVariants.VANISH,
        playerXName: xName,
        playerOName: oName,
        playerColor: Color.BLUE,
        opponentColor: Color.RED,
        humanSymbol: PlayerSymbol.X,
        opponentType: PlayerTypes.HUMAN,
        turnDurationMs: null,
      },
      0,
    );
    setActiveMatch({ match, xName, oName });
    setGame(initial);
    setStage("handoff");
    setScreen("match");
  };

  const handleCellClick = useCallback(
    (index: number) => {
      if (!game || !activeMatch) return;
      if (!isValidMove(game, index, game.currentPlayer)) return;
      const next = makeMove(game, index);
      if (!next) return;
      setGame(next);
      if (next.winner === null) return;
      const winnerSeatId =
        next.winner === PlayerSymbol.X
          ? activeMatch.match.seatIds[0]
          : activeMatch.match.seatIds[1];
      if (!winnerSeatId) return;
      setRecord(
        recordTournamentResult(activeMatch.match.id, winnerSeatId, storage),
      );
    },
    [game, activeMatch, storage],
  );

  const backToBracket = () => {
    setActiveMatch(null);
    setGame(null);
    setStage("handoff");
    setScreen("bracket");
  };

  const handleReset = () => {
    const next = resetTournamentRecord(storage);
    setRecord(next);
    setActiveMatch(null);
    setGame(null);
    setScreen(next.tournament ? "bracket" : "setup");
  };

  const handleNewTournament = () => {
    const empty = emptyRecord();
    saveTournamentRecord(empty, storage);
    setRecord(empty);
    setActiveMatch(null);
    setGame(null);
    setSetupError(null);
    setScreen("setup");
  };

  if (screen === "setup" || !tournament) {
    return (
      <div data-testid="tournament-setup" className="flex flex-col gap-3">
        <p className="text-sm leading-snug text-muted-foreground">
          {t("tournament.intro")}
        </p>
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${baseId}-seat-count`}
            className="text-xs font-medium text-muted-foreground"
          >
            {t("tournament.seatCount")}
          </label>
          <select
            id={`${baseId}-seat-count`}
            value={seatCount}
            onChange={(event) => setSeatCount(Number(event.target.value))}
            className="h-11 w-full rounded-lg border border-input bg-background/60 px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary"
          >
            {SEAT_COUNTS.map((count) => (
              <option key={count} value={count}>
                {t("tournament.seatsOption", { count })}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          {Array.from({ length: seatCount }, (_, index) => (
            <div key={index} className="flex flex-col gap-1">
              <label
                htmlFor={`${baseId}-seat-${index}`}
                className="text-xs font-medium text-muted-foreground"
              >
                {t("tournament.seat", { index: index + 1 })}
              </label>
              <input
                id={`${baseId}-seat-${index}`}
                type="text"
                value={seatNames[index] ?? ""}
                data-testid={`tournament-seat-${index + 1}`}
                onChange={(event) => {
                  const value = event.target.value;
                  setSeatNames((current) =>
                    current.map((name, seatIndex) =>
                      seatIndex === index ? value : name,
                    ),
                  );
                }}
                className="h-11 w-full rounded-lg border border-input bg-background/60 px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
          ))}
        </div>
        {setupError && (
          <p
            role="alert"
            className="glass-cell rounded-lg border-destructive/30 px-3.5 py-2.5 text-sm text-destructive"
          >
            {setupError}
          </p>
        )}
        <Button type="button" className="w-full" onClick={handleStart}>
          {t("tournament.start")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={onExit}
        >
          {t("tournament.back")}
        </Button>
      </div>
    );
  }

  if (screen === "match" && activeMatch && game) {
    const winnerName =
      game.winner === PlayerSymbol.X
        ? activeMatch.xName
        : game.winner === PlayerSymbol.O
          ? activeMatch.oName
          : null;
    const currentName =
      game.currentPlayer === PlayerSymbol.X
        ? activeMatch.xName
        : activeMatch.oName;
    return (
      <div data-testid="tournament-match" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">
            {roundLabel(activeMatch.match)}
          </span>
          <p className="text-sm font-semibold text-foreground">
            {t("tournament.vs", {
              a: activeMatch.xName,
              b: activeMatch.oName,
            })}
          </p>
        </div>
        {stage === "handoff" ? (
          <div
            data-testid="tournament-handoff"
            className="flex flex-col gap-3"
          >
            <p
              role="status"
              className="text-sm leading-snug text-foreground"
            >
              {t("tournament.handoffPairing", {
                a: activeMatch.xName,
                b: activeMatch.oName,
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("tournament.handoffRoles", {
                x: activeMatch.xName,
                o: activeMatch.oName,
              })}
            </p>
            <Button
              type="button"
              className="w-full"
              onClick={() => setStage("playing")}
            >
              {t("tournament.handoffStart")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={backToBracket}
            >
              {t("tournament.backToBracket")}
            </Button>
          </div>
        ) : (
          <>
            <p role="status" className="min-h-5 text-sm text-foreground">
              {winnerName
                ? t("tournament.matchWinner", { name: winnerName })
                : t("tournament.turn", {
                    name: currentName,
                    symbol: game.currentPlayer,
                  })}
            </p>
            <div className="mx-auto w-full max-w-64">
              <LocalBoard
                gameState={game}
                paused={false}
                onCellClick={handleCellClick}
              />
            </div>
            {winnerName ? (
              <Button
                type="button"
                className="w-full"
                onClick={backToBracket}
              >
                {t("tournament.backToBracket")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={backToBracket}
              >
                {t("tournament.abandonMatch")}
              </Button>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div data-testid="tournament-bracket" className="flex flex-col gap-3">
      {record.lastChampion && (
        <div
          role="status"
          data-testid="tournament-champion"
          className="glass-cell flex items-center gap-2 rounded-lg px-3 py-2.5"
        >
          <Trophy
            className="size-5 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <span className="text-sm font-semibold text-foreground">
            {t("tournament.champion", { name: record.lastChampion.name })}
          </span>
        </div>
      )}
      <h2 className="text-sm font-semibold text-foreground">
        {t("tournament.bracket")}
      </h2>
      <ol
        aria-label={t("tournament.bracket")}
        className="flex flex-col gap-2"
      >
        {matches.map((match) => {
          const aName =
            seatNameOf(tournament, match.seatIds[0]) ?? t("tournament.tbd");
          const bName =
            seatNameOf(tournament, match.seatIds[1]) ?? t("tournament.tbd");
          const winnerName = seatNameOf(tournament, match.winnerSeatId);
          const canPlay = playableIds.has(match.id);
          return (
            <li
              key={match.id}
              data-testid={`tournament-match-${match.id}`}
              className="glass-cell flex flex-col gap-2 rounded-lg px-3 py-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {roundLabel(match)}
                </span>
                {winnerName && (
                  <span className="text-xs font-semibold text-foreground">
                    {t("tournament.winner", { name: winnerName })}
                  </span>
                )}
              </div>
              <p className="text-sm font-semibold text-foreground">
                {t("tournament.vs", { a: aName, b: bName })}
              </p>
              {canPlay ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => beginMatch(match)}
                  aria-label={t("tournament.playMatch", {
                    round: roundLabel(match),
                    a: aName,
                    b: bName,
                  })}
                >
                  {t("tournament.play")}
                </Button>
              ) : (
                !winnerName && (
                  <span className="text-xs text-muted-foreground">
                    {t("tournament.waiting")}
                  </span>
                )
              )}
            </li>
          );
        })}
      </ol>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={handleReset}
      >
        {t("tournament.reset")}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={handleNewTournament}
      >
        {t("tournament.new")}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={onExit}
      >
        {t("tournament.back")}
      </Button>
    </div>
  );
}

export function TournamentSurfaceSheet({
  open,
  onClose,
  defaultSeatNames,
}: {
  open: boolean;
  onClose: () => void;
  defaultSeatNames?: readonly string[];
}) {
  useStrings();
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("tournament.title")}
      size="auto"
    >
      <div className="px-4 pb-4">
        {open && (
          <TournamentSurface
            onExit={onClose}
            defaultSeatNames={defaultSeatNames}
          />
        )}
      </div>
    </Sheet>
  );
}
