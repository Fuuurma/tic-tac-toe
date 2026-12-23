import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlayerSymbol } from "@/game/constants";
import { legalMoves } from "@/game/logic";
import {
  playRushMove,
  rushMovesLeft,
  rushScore,
  rushTimeLimitMs,
  startRush,
  timeoutRush,
  type RushEndReason,
  type RushState,
} from "@/game/puzzleRush";
import { readPuzzleRushBest, writePuzzleRushBest } from "@/lib/puzzleRushBest";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";
import { Board } from "@/components/game/board";
import { Button } from "@/components/ui/button";

const TICK_MS = 250;

const END_COPY: Record<RushEndReason, StringKey> = {
  slipped: "rush.slipped",
  timeout: "rush.timeout",
  exhausted: "rush.exhausted",
};

const randomSeed = (): number => Math.floor(Math.random() * 0x1_0000_0000);

function Stat({ label, value, testId }: { label: string; value: string | number; testId: string }) {
  return (
    <div className="glass-cell flex min-w-0 flex-col items-center rounded-lg px-2 py-1.5">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span data-testid={testId} className="text-base font-bold tabular-nums text-foreground">
        {value}
      </span>
    </div>
  );
}

export function PuzzleRushSurface({
  onExit,
  seedSource = randomSeed,
}: {
  onExit: () => void;
  seedSource?: () => number;
}) {
  useStrings();
  const [storedBest, setStoredBest] = useState<number>(() => readPuzzleRushBest() ?? 0);
  const [run, setRun] = useState<RushState>(() => startRush(seedSource()));
  const [newBest, setNewBest] = useState(false);
  const [remainingMs, setRemainingMs] = useState(() => rushTimeLimitMs(0));
  const runRef = useRef<RushState>(run);
  const deadlineRef = useRef(0);
  const againRef = useRef<HTMLButtonElement>(null);

  const commit = useCallback((next: RushState) => {
    const previous = runRef.current;
    runRef.current = next;
    setRun(next);
    if (next.over && !previous.over) {
      const before = readPuzzleRushBest() ?? 0;
      const score = rushScore(next);
      writePuzzleRushBest(score);
      setStoredBest(Math.max(before, score));
      setNewBest(score > before);
      return;
    }
    if (previous.over || previous.streak !== next.streak) {
      const limit = rushTimeLimitMs(next.streak);
      deadlineRef.current = Date.now() + limit;
      setRemainingMs(limit);
    }
  }, []);

  const begin = useCallback(() => {
    setNewBest(false);
    const next = startRush(seedSource());
    runRef.current = next;
    setRun(next);
    const limit = rushTimeLimitMs(next.streak);
    deadlineRef.current = Date.now() + limit;
    setRemainingMs(limit);
  }, [seedSource]);

  const playing = !run.over;

  useEffect(() => {
    deadlineRef.current = Date.now() + rushTimeLimitMs(runRef.current.streak);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, deadlineRef.current - Date.now());
      setRemainingMs(left);
      const current = runRef.current;
      if (left === 0 && !current.over) commit(timeoutRush(current));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [playing, commit]);

  useEffect(() => {
    if (run.over) againRef.current?.focus();
  }, [run.over]);

  const game = run.game;
  const players = game?.players;
  const colors = useMemo(
    () =>
      players
        ? { [PlayerSymbol.X]: players[PlayerSymbol.X].color, [PlayerSymbol.O]: players[PlayerSymbol.O].color }
        : null,
    [players],
  );
  const shapes = useMemo(
    () =>
      players
        ? { [PlayerSymbol.X]: players[PlayerSymbol.X].shape, [PlayerSymbol.O]: players[PlayerSymbol.O].shape }
        : null,
    [players],
  );

  const handleCellClick = useCallback(
    (index: number) => {
      const current = runRef.current;
      if (current.over || !current.game) return;
      const move = legalMoves(current.game).find((candidate) => candidate.to === index);
      if (!move) return;
      commit(playRushMove(current, move));
    },
    [commit],
  );

  const score = rushScore(run);
  const best = Math.max(storedBest, score);
  const seconds = Math.ceil(remainingMs / 1000);

  return (
    <div className="flex w-full max-w-md flex-col gap-3 px-4">
      <h1 className="text-center text-xl font-bold text-foreground">{t("rush.title")}</h1>
      <div className="grid grid-cols-5 gap-2">
        <Stat label={t("rush.streak")} value={score} testId="rush-streak" />
        <Stat label={t("rush.solved")} value={score} testId="rush-solved" />
        <Stat label={t("rush.best")} value={best} testId="rush-best" />
        <Stat label={t("rush.movesLeft")} value={rushMovesLeft(run)} testId="rush-moves-left" />
        <Stat label={t("rush.time")} value={run.over ? "—" : `${seconds}s`} testId="rush-time" />
      </div>
      <p className="text-sm text-muted-foreground">{t("rush.rule")}</p>
      <p role="status" className="min-h-5 text-sm text-foreground">
        {run.over
          ? `${t(END_COPY[run.endReason ?? "slipped"])} ${t("rush.summary", { count: score })}`
          : t("rush.prompt", { count: rushMovesLeft(run) })}
        {run.over && newBest ? ` ${t("rush.newBest")}` : ""}
      </p>
      {game && colors && shapes && (
        <div className="mx-auto w-full max-w-64">
          <Board
            board={game.board}
            colors={colors}
            shapes={shapes}
            winningCombination={game.winningCombination}
            nextToRemove={game.nextToRemove}
            previewPlayer={run.over ? undefined : PlayerSymbol.X}
            previewColor={run.over ? undefined : colors[PlayerSymbol.X]}
            previewShape={run.over ? undefined : shapes[PlayerSymbol.X]}
            disabled={run.over}
            disabledReason={run.over ? t("rush.boardOver") : undefined}
            showVanish
            onCellClick={handleCellClick}
          />
        </div>
      )}
      {run.over && (
        <div className="flex flex-col gap-2">
          <Button ref={againRef} type="button" className="w-full" onClick={begin}>
            {t("rush.again")}
          </Button>
          <Button type="button" variant="outline" className="w-full" onClick={onExit}>
            {t("rush.back")}
          </Button>
        </div>
      )}
      {!run.over && (
        <Button type="button" variant="outline" className="w-full" onClick={onExit}>
          {t("rush.back")}
        </Button>
      )}
    </div>
  );
}
