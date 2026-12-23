import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GameModes,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  type GameState,
} from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { t, useStrings } from "@/i18n/language";
import { Board } from "@/components/game/board";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Check, Link2, RotateCcw, Undo2 } from "lucide-react";

type CopyState = { status: "idle" | "copied" | "failed"; link: string | null };

const IDLE_COPY: CopyState = { status: "idle", link: null };

const buildDraftStart = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant: GameVariants.VANISH,
      playerXName: t("settings.you"),
      playerOName: t("settings.opponent"),
      playerColor: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
      opponentColor: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.HUMAN,
      turnDurationMs: null,
    },
    0,
  );

const sideLabel = (side: PlayerSymbol): string =>
  t(side === PlayerSymbol.X ? "shape.x" : "shape.o");

export function ChallengeComposer({ onExit }: { onExit: () => void }) {
  useStrings();
  const [history, setHistory] = useState<GameState[]>(() => [buildDraftStart()]);
  const [copyState, setCopyState] = useState<CopyState>(IDLE_COPY);
  const revisionRef = useRef(0);
  const copyAttemptRef = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const state = history[history.length - 1];
  const movesMade = history.length - 1;
  const active = isGameActive(state);

  const draftCode = useMemo(
    () => (movesMade > 0 && isGameActive(state) ? encodePuzzle(state) : null),
    [state, movesMade],
  );

  const colors = useMemo(
    () => ({
      [PlayerSymbol.X]: state.players[PlayerSymbol.X].color,
      [PlayerSymbol.O]: state.players[PlayerSymbol.O].color,
    }),
    [state.players],
  );
  const shapes = useMemo(
    () => ({
      [PlayerSymbol.X]: state.players[PlayerSymbol.X].shape,
      [PlayerSymbol.O]: state.players[PlayerSymbol.O].shape,
    }),
    [state.players],
  );

  const invalidateCopy = useCallback(() => {
    revisionRef.current += 1;
    setCopyState(IDLE_COPY);
  }, []);

  const handleCellClick = useCallback(
    (index: number) => {
      if (!isGameActive(state)) return;
      const next = applyMove(state, { from: null, to: index }, 0);
      if (next === null) return;
      invalidateCopy();
      setHistory((current) => [...current, next]);
    },
    [invalidateCopy, state],
  );

  const undo = useCallback(() => {
    if (history.length <= 1) return;
    invalidateCopy();
    setHistory((current) => current.slice(0, -1));
  }, [history.length, invalidateCopy]);

  const reset = useCallback(() => {
    if (history.length <= 1) return;
    invalidateCopy();
    setHistory([buildDraftStart()]);
  }, [history.length, invalidateCopy]);

  const copyLink = useCallback(async () => {
    if (draftCode === null) return;
    const link = `${window.location.origin}${window.location.pathname}?puzzle=${draftCode}`;
    const revision = revisionRef.current;
    const attempt = copyAttemptRef.current + 1;
    copyAttemptRef.current = attempt;
    setCopyState(IDLE_COPY);
    const clipboard =
      typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== "function") {
      if (revisionRef.current !== revision || copyAttemptRef.current !== attempt) return;
      setCopyState({ status: "failed", link });
      return;
    }
    try {
      await clipboard.writeText(link);
      if (revisionRef.current !== revision || copyAttemptRef.current !== attempt) return;
      setCopyState({ status: "copied", link: null });
    } catch {
      if (revisionRef.current !== revision || copyAttemptRef.current !== attempt) return;
      setCopyState({ status: "failed", link });
    }
  }, [draftCode]);

  const feedback =
    movesMade === 0
      ? t("challengeComposer.empty")
      : !active
        ? t("challengeComposer.finished", {
            side: sideLabel(state.winner ?? state.currentPlayer),
          })
        : draftCode !== null
          ? t("challengeComposer.forcedWin", {
              side: sideLabel(state.currentPlayer),
            })
          : t("challengeComposer.noForcedWin", {
              side: sideLabel(state.currentPlayer),
            });

  const copyMessage =
    copyState.status === "copied"
      ? t("challengeShare.copied")
      : copyState.status === "failed"
        ? t("challengeShare.failed")
        : null;

  const finishedReason = !active
    ? t("challengeComposer.finished", {
        side: sideLabel(state.winner ?? state.currentPlayer),
      })
    : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-bold tracking-tight text-foreground focus:outline-none"
        >
          {t("challengeComposer.title")}
        </h3>
        <p className="text-xs leading-snug text-muted-foreground">
          {t("challengeComposer.hint")}
        </p>
      </div>
      {active && (
        <p className="min-h-5 text-sm font-semibold text-foreground">
          {t("challengeComposer.turn", {
            side: sideLabel(state.currentPlayer),
          })}
        </p>
      )}
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-foreground">
        {feedback}
        {copyMessage && (
          <span
            className={cn(
              "block text-xs",
              copyState.status === "failed"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {copyMessage}
          </span>
        )}
      </p>
      <Board
        board={state.board}
        colors={colors}
        shapes={shapes}
        winningCombination={state.winningCombination}
        nextToRemove={state.nextToRemove}
        previewPlayer={active ? state.currentPlayer : undefined}
        previewColor={active ? colors[state.currentPlayer] : undefined}
        previewShape={active ? shapes[state.currentPlayer] : undefined}
        disabled={!active}
        disabledReason={finishedReason}
        showVanish
        onCellClick={handleCellClick}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={undo}
          disabled={history.length <= 1}
        >
          <Undo2 className="size-4" aria-hidden="true" />
          {t("challengeComposer.undo")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={reset}
          disabled={history.length <= 1}
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          {t("challengeComposer.reset")}
        </Button>
      </div>
      {draftCode !== null && (
        <Button type="button" className="w-full" onClick={copyLink}>
          {copyState.status === "copied" ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Link2 className="size-4" aria-hidden="true" />
          )}
          {t("challengeComposer.copy")}
        </Button>
      )}
      {copyState.status === "failed" && copyState.link && (
        <input
          type="text"
          readOnly
          value={copyState.link}
          aria-label={t("challengeShare.linkLabel")}
          onFocus={(event) => event.currentTarget.select()}
          className="min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none sm:min-h-0"
        />
      )}
      <Button type="button" variant="outline" className="w-full" onClick={onExit}>
        {t("practice.back")}
      </Button>
    </div>
  );
}
