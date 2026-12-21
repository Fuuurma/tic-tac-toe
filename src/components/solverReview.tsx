import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { GameStatus, GameVariants } from "@/game/constants";
import { variantOf, type GameState, type Move } from "@/game/logic";
import { reviewGame, type ReviewGrade } from "@/game/review";
import { t, useStrings } from "@/i18n/language";
import { cn } from "@/lib/utils";
import type { StringKey } from "@/i18n/en";

export interface MoveRecord {
  initial: GameState | null;
  moves: Move[];
  lastMoveCount: number;
  complete: boolean;
}

export function initialMoveRecord(
  gameState: GameState,
  seedMoves?: readonly Move[] | null,
): MoveRecord {
  if (variantOf(gameState) !== GameVariants.VANISH) {
    return { initial: null, moves: [], lastMoveCount: gameState.moveCount, complete: false };
  }
  if (gameState.moveCount === 0) {
    return { initial: gameState, moves: [], lastMoveCount: 0, complete: true };
  }
  if (seedMoves && seedMoves.length === gameState.moveCount) {
    return {
      initial: {
        ...gameState,
        board: Array(gameState.board.length).fill(null),
        currentPlayer: "X",
        winner: null,
        winningCombination: null,
        lastMoveIndex: null,
        moves: { X: [], O: [] },
        nextToRemove: { X: null, O: null },
        moveCount: 0,
        gameStatus: GameStatus.ACTIVE,
      },
      moves: seedMoves.map((move) => ({ from: move.from, to: move.to })),
      lastMoveCount: gameState.moveCount,
      complete: true,
    };
  }
  return { initial: null, moves: [], lastMoveCount: gameState.moveCount, complete: false };
}

export function advanceMoveRecord(
  record: MoveRecord,
  gameState: GameState,
  seedMoves?: readonly Move[] | null,
): MoveRecord {
  if (variantOf(gameState) !== GameVariants.VANISH) {
    return record.complete
      ? { initial: null, moves: [], lastMoveCount: gameState.moveCount, complete: false }
      : record;
  }
  if (gameState.moveCount === 0 && record.lastMoveCount !== 0) {
    return initialMoveRecord(gameState);
  }
  if (
    seedMoves &&
    gameState.moveCount === seedMoves.length &&
    gameState.moveCount < record.lastMoveCount
  ) {
    return initialMoveRecord(gameState, seedMoves);
  }
  if (gameState.moveCount === record.lastMoveCount) {
    return record;
  }
  if (
    record.complete &&
    gameState.moveCount === record.lastMoveCount + 1 &&
    gameState.lastMoveIndex !== null
  ) {
    return {
      ...record,
      moves: [...record.moves, { from: null, to: gameState.lastMoveIndex }],
      lastMoveCount: gameState.moveCount,
    };
  }
  if (gameState.moveCount < record.lastMoveCount) {
    return initialMoveRecord(gameState, seedMoves);
  }
  return { ...record, lastMoveCount: gameState.moveCount, complete: false };
}

const GRADE_LABEL_KEYS: Record<ReviewGrade, StringKey> = {
  best: "review.grade.best",
  good: "review.grade.good",
  mistake: "review.grade.mistake",
  blunder: "review.grade.blunder",
  unknown: "review.grade.unknown",
};

const GRADE_TONE: Record<ReviewGrade, string> = {
  best: "bg-emerald-500/15 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300",
  good: "bg-sky-500/15 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300",
  mistake: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
  blunder: "bg-rose-500/15 text-rose-800 dark:bg-rose-400/15 dark:text-rose-300",
  unknown: "bg-black/5 text-muted-foreground dark:bg-white/10",
};

const DISPLAY_GRADES: readonly ReviewGrade[] = ["best", "good", "mistake", "blunder"];

export interface SolverReviewStripProps {
  gameState: GameState;
  initialState: GameState | null;
  moves: readonly Move[];
  isOnline?: boolean;
  className?: string;
}

export function SolverReviewStrip({
  gameState,
  initialState,
  moves,
  isOnline = false,
  className,
}: SolverReviewStripProps) {
  useStrings();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const eligible =
    !isOnline &&
    gameState.winner !== null &&
    gameState.gameStatus === GameStatus.COMPLETED &&
    variantOf(gameState) === GameVariants.VANISH &&
    initialState !== null &&
    moves.length > 0;

  const reviewKey = `${eligible ? 1 : 0}:${moves.length}:${gameState.winner ?? ""}`;

  const review = useMemo(() => {
    if (!eligible || initialState === null) return null;
    return reviewGame(initialState, moves);
  }, [eligible, initialState, moves]);

  if (!eligible || !review || !review.supported || dismissedKey === reviewKey) {
    return null;
  }

  const turningPoint = review.biggestSwing;
  const gradesToShow =
    review.counts.unknown > 0 ? [...DISPLAY_GRADES, "unknown" as const] : DISPLAY_GRADES;

  const turningPointText = turningPoint
    ? t("review.turningPoint", {
        move: turningPoint.ply + 1,
        player: gameState.players[turningPoint.mover].username || turningPoint.mover,
        grade: t(GRADE_LABEL_KEYS[turningPoint.grade]),
      })
    : t("review.clean");

  return (
    <div className={cn("mx-auto w-full max-w-md max-sm:order-4 max-sm:px-4 sm:mt-2", className)}>
      <section
        aria-label={t("review.title")}
        className="glass flex flex-col gap-2 rounded-2xl px-3.5 py-2.5 text-xs shadow-sm transition-opacity duration-200 motion-reduce:transition-none"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t("review.title")}
            </p>
            <p className="mt-0.5 break-words text-xs font-medium leading-snug text-foreground">
              {turningPointText}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissedKey(reviewKey)}
            aria-label={t("review.dismiss")}
            className="glass-interactive inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none dark:border-white/10"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {gradesToShow.map((grade) => (
            <span
              key={grade}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums",
                GRADE_TONE[grade],
              )}
            >
              <span>{t(GRADE_LABEL_KEYS[grade])}</span>
              <span className="font-semibold">{review.counts[grade]}</span>
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
