import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, LogOut } from "lucide-react";
import {
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type Color,
  type GameVariant,
} from "@/game/constants";
import type { GameState } from "@/game/logic";
import { Board } from "./board";
import { Button } from "@/components/ui/button";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";

const VARIANT_LABEL_KEY: Record<GameVariant, StringKey> = {
  [GameVariants.VANISH]: "variant.vanish",
  [GameVariants.MOVE]: "variant.move",
  [GameVariants.SLIDE]: "variant.slide",
};

interface ReplayTheaterProps {
  variant: GameVariant;
  states: readonly GameState[];
  onExit: () => void;
  exitLabel?: StringKey;
  onPlayVsComputer?: () => void;
  startAtFinalPly?: boolean;
}

const replayResult = (state: GameState): { text: string; color: Color | null } | null => {
  if (state.winner !== null) {
    return {
      text: t("game.winsHeadline", {
        name: state.players[state.winner].username || t("game.playerFallback"),
      }),
      color: state.players[state.winner].color,
    };
  }
  if (state.gameStatus === GameStatus.COMPLETED) {
    return { text: t("game.draw"), color: null };
  }
  return null;
};

export function ReplayTheater({ variant, states, onExit, exitLabel, onPlayVsComputer, startAtFinalPly = false }: ReplayTheaterProps) {
  useStrings();
  const total = states.length - 1;
  const [ply, setPly] = useState(startAtFinalPly ? total : 0);
  const state = states[ply] ?? states[0];
  const atStart = ply === 0;
  const atEnd = ply === total;
  const result = atEnd ? replayResult(state) : null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, select, textarea, [contenteditable="true"]')
      ) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setPly((value) => Math.max(0, value - 1));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setPly((value) => Math.min(total, value + 1));
      } else if (event.key === "Home") {
        event.preventDefault();
        setPly(0);
      } else if (event.key === "End") {
        event.preventDefault();
        setPly(total);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [total]);

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="flex items-end justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">
            {t("replay.title")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(VARIANT_LABEL_KEY[variant])}
          </p>
        </div>
        <p className="shrink-0 font-mono text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {t("replay.ply", { current: ply, total })}
        </p>
      </div>

      {onPlayVsComputer !== undefined && (
        <div className="px-1">
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={onPlayVsComputer}
          >
            {t("replay.playVsComputer")}
          </Button>
        </div>
      )}

      <Board
        board={state.board}
        colors={{
          [PlayerSymbol.X]: state.players[PlayerSymbol.X].color,
          [PlayerSymbol.O]: state.players[PlayerSymbol.O].color,
        }}
        shapes={{
          [PlayerSymbol.X]: state.players[PlayerSymbol.X].shape,
          [PlayerSymbol.O]: state.players[PlayerSymbol.O].shape,
        }}
        winningCombination={state.winningCombination}
        nextToRemove={state.nextToRemove}
        disabled={true}
        disabledReason={t("replay.boardLabel")}
        showVanish
        onCellClick={() => {}}
      />

      {result !== null && (
        <p
          role="status"
          className={
            result.color === null
              ? "px-1 text-center text-sm text-muted-foreground"
              : "px-1 text-center text-sm font-medium"
          }
          style={
            result.color === null
              ? undefined
              : { color: `var(--color-mark-${result.color})` }
          }
        >
          {result.text}
        </p>
      )}

      <div className="flex items-center gap-2 px-1">
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 min-w-11 px-4"
          aria-label={t("replay.first")}
          disabled={atStart}
          onClick={() => setPly(0)}
        >
          <ChevronsLeft className="size-5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 min-w-11 px-4"
          aria-label={t("replay.previous")}
          disabled={atStart}
          onClick={() => setPly((value) => Math.max(0, value - 1))}
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 min-w-11 px-4"
          aria-label={t("replay.next")}
          disabled={atEnd}
          onClick={() => setPly((value) => Math.min(total, value + 1))}
        >
          <ChevronRight className="size-5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 min-w-11 px-4"
          aria-label={t("replay.last")}
          disabled={atEnd}
          onClick={() => setPly(total)}
        >
          <ChevronsRight className="size-5" aria-hidden="true" />
        </Button>
        <div className="flex-1" />
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 gap-2 px-4"
          onClick={onExit}
        >
          <LogOut className="size-4" aria-hidden="true" />
          {t(exitLabel ?? "replay.exit")}
        </Button>
      </div>
    </div>
  );
}
