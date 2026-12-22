import { useCallback, useMemo, useRef, useState } from "react";
import { challengeStatus } from "@/game/challenge";
import { PlayerSymbol, localIsoDate } from "@/game/constants";
import {
  applyMove,
  isGameActive,
  legalMoves,
  type GameState,
} from "@/game/logic";
import { defenderMove } from "@/game/puzzleRush";
import {
  replayWeeklyPosition,
  weeklyChampionship,
  weeklyPositionScore,
  type WeeklyChampionship as WeeklySet,
  type WeeklyPosition,
} from "@/game/weeklyChampionship";
import {
  readWeeklyChampionshipRecord,
  recordWeeklyPositionSolved,
  recordWeeklySetScore,
  type WeeklyChampionshipRecord,
} from "@/lib/weeklyChampionshipRecord";
import { t, useStrings } from "@/i18n/language";
import { Board } from "./board";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";

interface PositionOutcome {
  status: "solved" | "failed";
  movesUsed: number;
  points: number;
}

type OutcomeSlots = [
  PositionOutcome | null,
  PositionOutcome | null,
  PositionOutcome | null,
];

interface SetRun {
  index: number;
  game: GameState | null;
  xMovesUsed: number;
  outcome: PositionOutcome | null;
  outcomes: OutcomeSlots;
}

const openPosition = (
  set: WeeklySet,
  index: number,
  outcomes: OutcomeSlots,
): SetRun => ({
  index,
  game: replayWeeklyPosition(set.positions[index].moves),
  xMovesUsed: 0,
  outcome: null,
  outcomes,
});

const setScoreOf = (outcomes: OutcomeSlots): number =>
  outcomes.reduce((sum, outcome) => sum + (outcome?.points ?? 0), 0);

function Stat({
  label,
  value,
  testId,
}: {
  label: string;
  value: string | number;
  testId: string;
}) {
  return (
    <div className="glass-cell flex min-w-0 flex-col items-center rounded-lg px-2 py-1.5">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span data-testid={testId} className="text-base font-bold tabular-nums text-foreground">
        {value}
      </span>
    </div>
  );
}

export function WeeklyChampionship({
  onExit,
  todayIso = localIsoDate(),
}: {
  onExit: () => void;
  todayIso?: string;
}) {
  useStrings();
  const set = useMemo(() => weeklyChampionship(todayIso), [todayIso]);
  const [record, setRecord] = useState<WeeklyChampionshipRecord>(() =>
    set ? readWeeklyChampionshipRecord(set.weekKey) : readWeeklyChampionshipRecord(""),
  );
  const [run, setRun] = useState<SetRun | null>(null);
  const [newBest, setNewBest] = useState(false);
  const runRef = useRef<SetRun | null>(null);

  const commitRun = useCallback((next: SetRun | null) => {
    runRef.current = next;
    setRun(next);
  }, []);

  const startSet = useCallback(() => {
    if (!set) return;
    setNewBest(false);
    commitRun(openPosition(set, 0, [null, null, null]));
  }, [set, commitRun]);

  const handleCellClick = useCallback(
    (cellIndex: number) => {
      const current = runRef.current;
      if (!set || !current || !current.game || current.outcome) return;
      if (current.index >= set.positions.length) return;
      const game = current.game;
      const move = legalMoves(game).find((candidate) => candidate.to === cellIndex);
      if (!move) return;
      const afterX = applyMove(game, move, 0);
      if (!afterX) return;
      const xMovesUsed = current.xMovesUsed + 1;
      const position: WeeklyPosition = set.positions[current.index];
      let nextGame: GameState = afterX;
      let outcome: PositionOutcome;
      if (afterX.winner === PlayerSymbol.X) {
        outcome = {
          status: "solved",
          movesUsed: xMovesUsed,
          points: weeklyPositionScore(xMovesUsed),
        };
      } else if (!isGameActive(afterX)) {
        outcome = { status: "failed", movesUsed: xMovesUsed, points: 0 };
      } else {
        const status = challengeStatus(afterX);
        const remaining = position.movesLeft - xMovesUsed;
        if (!status?.forced || status.movesLeft > remaining) {
          outcome = { status: "failed", movesUsed: xMovesUsed, points: 0 };
        } else {
          const reply = defenderMove(afterX);
          const afterO = reply ? applyMove(afterX, reply, 0) : null;
          if (!afterO || !isGameActive(afterO)) {
            nextGame = afterO ?? afterX;
            outcome = { status: "failed", movesUsed: xMovesUsed, points: 0 };
          } else {
            commitRun({ ...current, game: afterO, xMovesUsed });
            return;
          }
        }
      }
      const outcomes: OutcomeSlots = [
        current.outcomes[0],
        current.outcomes[1],
        current.outcomes[2],
      ];
      outcomes[current.index] = outcome;
      let saved = readWeeklyChampionshipRecord(set.weekKey);
      if (outcome.status === "solved") {
        saved = recordWeeklyPositionSolved(set.weekKey, current.index);
      }
      if (outcomes.every((slot) => slot !== null)) {
        const score = setScoreOf(outcomes);
        const previousBest = saved.best;
        saved = recordWeeklySetScore(set.weekKey, score);
        setNewBest(score > previousBest);
      }
      setRecord(saved);
      commitRun({ ...current, game: nextGame, xMovesUsed, outcome, outcomes });
    },
    [set, commitRun],
  );

  const advance = useCallback(() => {
    const current = runRef.current;
    if (!set || !current) return;
    if (current.index + 1 >= set.positions.length) {
      commitRun({
        ...current,
        index: set.positions.length,
        game: null,
        outcome: null,
        xMovesUsed: 0,
      });
      return;
    }
    commitRun(openPosition(set, current.index + 1, current.outcomes));
  }, [set, commitRun]);

  const game = run?.game ?? null;
  const players = game?.players;
  const colors = useMemo(
    () =>
      players
        ? {
            [PlayerSymbol.X]: players[PlayerSymbol.X].color,
            [PlayerSymbol.O]: players[PlayerSymbol.O].color,
          }
        : null,
    [players],
  );
  const shapes = useMemo(
    () =>
      players
        ? {
            [PlayerSymbol.X]: players[PlayerSymbol.X].shape,
            [PlayerSymbol.O]: players[PlayerSymbol.O].shape,
          }
        : null,
    [players],
  );

  if (!set) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm leading-snug text-muted-foreground">
          {t("weekly.unavailable")}
        </p>
        <Button type="button" variant="outline" className="w-full" onClick={onExit}>
          {t("weekly.back")}
        </Button>
      </div>
    );
  }

  const solvedCount = record.solved.filter(Boolean).length;
  const score = run ? setScoreOf(run.outcomes) : 0;
  const finished = run !== null && run.index >= set.positions.length;
  const playing = run !== null && !finished;
  const movesLeft =
    playing && !run.outcome
      ? Math.max(0, set.positions[run.index].movesLeft - run.xMovesUsed)
      : 0;

  return (
    <div className="flex flex-col gap-3">
      {run === null ? (
        <>
          <p className="text-sm leading-snug text-muted-foreground">{t("weekly.intro")}</p>
          <div className="grid grid-cols-2 gap-2">
            <Stat label={t("weekly.best")} value={record.best} testId="weekly-best" />
            <Stat
              label={t("weekly.solved")}
              value={`${solvedCount}/${set.positions.length}`}
              testId="weekly-solved"
            />
          </div>
          <Button type="button" className="w-full" onClick={startSet}>
            {t("weekly.start")}
          </Button>
        </>
      ) : finished ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label={t("weekly.score")} value={score} testId="weekly-score" />
            <Stat label={t("weekly.best")} value={record.best} testId="weekly-best" />
            <Stat
              label={t("weekly.solved")}
              value={`${solvedCount}/${set.positions.length}`}
              testId="weekly-solved"
            />
          </div>
          <p role="status" className="min-h-5 text-sm text-foreground">
            {t("weekly.summary", { score })}
            {newBest ? ` ${t("weekly.newBest")}` : ""}
          </p>
          <Button type="button" className="w-full" onClick={startSet}>
            {t("weekly.again")}
          </Button>
        </>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-2">
            <Stat
              label={t("weekly.position")}
              value={`${run.index + 1}/${set.positions.length}`}
              testId="weekly-position"
            />
            <Stat label={t("weekly.score")} value={score} testId="weekly-score" />
            <Stat label={t("weekly.best")} value={record.best} testId="weekly-best" />
            <Stat
              label={t("weekly.solved")}
              value={`${solvedCount}/${set.positions.length}`}
              testId="weekly-solved"
            />
          </div>
          <p role="status" className="min-h-5 text-sm text-foreground">
            {run.outcome
              ? run.outcome.status === "solved"
                ? t("weekly.solvedPosition", {
                    count: run.outcome.movesUsed,
                    points: run.outcome.points,
                  })
                : t("weekly.slipped")
              : t("weekly.prompt", { count: movesLeft })}
          </p>
          {game && colors && shapes && (
            <div className="mx-auto w-full max-w-64">
              <Board
                board={game.board}
                colors={colors}
                shapes={shapes}
                winningCombination={game.winningCombination}
                nextToRemove={game.nextToRemove}
                previewPlayer={run.outcome ? undefined : PlayerSymbol.X}
                previewColor={run.outcome ? undefined : colors[PlayerSymbol.X]}
                previewShape={run.outcome ? undefined : shapes[PlayerSymbol.X]}
                disabled={run.outcome !== null}
                disabledReason={run.outcome ? t("weekly.boardOver") : undefined}
                showVanish
                onCellClick={handleCellClick}
              />
            </div>
          )}
          {run.outcome && (
            <Button type="button" className="w-full" onClick={advance}>
              {run.index + 1 < set.positions.length ? t("weekly.next") : t("weekly.finish")}
            </Button>
          )}
        </>
      )}

      <Button type="button" variant="outline" className="w-full" onClick={onExit}>
        {t("weekly.back")}
      </Button>
    </div>
  );
}

export function WeeklyChampionshipSheet({
  open,
  onClose,
  todayIso,
}: {
  open: boolean;
  onClose: () => void;
  todayIso?: string;
}) {
  useStrings();
  return (
    <Sheet open={open} onClose={onClose} title={t("weekly.title")} size="auto">
      <div className="px-4 pb-4">
        {open && <WeeklyChampionship onExit={onClose} todayIso={todayIso} />}
      </div>
    </Sheet>
  );
}
