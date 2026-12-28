import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { GAME_RULES, GameModes, GameStatus, GameVariants, PlayerSymbol, PlayerTypes } from "@/game/constants";
import { makeMove, variantOf, type GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { reviewGame, type ReviewGrade } from "@/game/review";
import { missedWin } from "@/game/retryWin";
import { useSolverReady } from "@/hooks/useSolverReady";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";
import { addMistakeDrills, extractMissedWinCodes } from "@/lib/mistakeDrills";
import { getBrowserSessionStorage } from "@/lib/storage";
import { ChallengeShareButton } from "./challengeShareButton";
import { ShareBoardButton } from "./shareBoardButton";
import { GradeReview } from "./game/gradeReview";
import { RetryWin } from "./game/retryWin";

const SOLVER_REVIEW_STORAGE_KEY = "tic-tac-toe:solver-review-log";

interface GameLog {
  start: GameState | null;
  cells: readonly number[];
  board: GameState["board"];
  moveCount: number;
  dismissed: boolean;
}

const startLog = (gameState: GameState): GameLog => ({
  start: gameState,
  cells: [],
  board: gameState.board,
  moveCount: gameState.moveCount,
  dismissed: false,
});

const advanceLog = (log: GameLog, gameState: GameState): GameLog => {
  if (gameState.board === log.board) return log;
  if (gameState.moveCount <= log.moveCount) return startLog(gameState);
  const { board, moveCount, lastMoveIndex } = gameState;
  if (moveCount !== log.moveCount + 1 || lastMoveIndex === null) {
    return { ...log, start: null, cells: [], board, moveCount };
  }
  return { ...log, cells: [...log.cells, lastMoveIndex], board, moveCount };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCellList = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every((cell) => Number.isInteger(cell) && cell >= 0 && cell < GAME_RULES.BOARD_SIZE);

const isLedger = (value: unknown): value is number[] =>
  isCellList(value) &&
  value.length <= GAME_RULES.MAX_MOVES_PER_PLAYER &&
  new Set(value).size === value.length;

const samePosition = (a: GameState, b: GameState): boolean =>
  a.moveCount === b.moveCount &&
  a.currentPlayer === b.currentPlayer &&
  a.moves.X.join() === b.moves.X.join() &&
  a.moves.O.join() === b.moves.O.join();

const restoreLog = (gameState: GameState): GameLog => {
  const unknownLog: GameLog = { ...startLog(gameState), start: null };
  try {
    const raw = getBrowserSessionStorage()?.getItem(SOLVER_REVIEW_STORAGE_KEY);
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (!isRecord(saved) || !isCellList(saved.cells)) return unknownLog;
    if (!isLedger(saved.x) || !isLedger(saved.o)) return unknownLog;
    if (saved.toMove !== PlayerSymbol.X && saved.toMove !== PlayerSymbol.O) return unknownLog;
    const { x, o, toMove, cells } = saved;
    const start: GameState = {
      ...gameState,
      board: gameState.board.map((_, cell) =>
        x.includes(cell) ? PlayerSymbol.X : o.includes(cell) ? PlayerSymbol.O : null,
      ),
      moves: { X: x, O: o },
      currentPlayer: toMove,
      moveCount: gameState.moveCount - cells.length,
    };
    let replayed: GameState | null = start;
    for (const cell of cells) {
      replayed = replayed && makeMove(replayed, cell, 0);
    }
    if (!replayed || !samePosition(replayed, gameState)) return unknownLog;
    return { ...unknownLog, start, cells };
  } catch {
    return unknownLog;
  }
};

const saveLog = (log: GameLog | null): void => {
  try {
    const storage = getBrowserSessionStorage();
    if (!log?.start) {
      storage?.removeItem(SOLVER_REVIEW_STORAGE_KEY);
      return;
    }
    const { moves, currentPlayer } = log.start;
    storage?.setItem(
      SOLVER_REVIEW_STORAGE_KEY,
      JSON.stringify({ x: moves.X, o: moves.O, toMove: currentPlayer, cells: log.cells }),
    );
  } catch {
    return;
  }
};

const GRADE_LABEL_KEYS: Record<ReviewGrade, StringKey> = {
  best: "review.grade.best",
  good: "review.grade.good",
  mistake: "review.grade.mistake",
  blunder: "review.grade.blunder",
  unknown: "review.grade.unknown",
};

const GRADE_ORDER: readonly ReviewGrade[] = ["best", "good", "mistake", "blunder", "unknown"];

export interface RetryContext {
  eligible: boolean;
  humanSymbol: PlayerSymbol | null;
}

export function SolverReviewStrip({
  gameState,
  resumed = false,
  retryContext,
}: {
  gameState: GameState;
  resumed?: boolean;
  retryContext?: RetryContext;
}) {
  useStrings();
  const solverReady = useSolverReady(GameVariants.VANISH);
  const [storedLog, setLog] = useState<GameLog>(() =>
    resumed ? restoreLog(gameState) : startLog(gameState),
  );
  const log = advanceLog(storedLog, gameState);
  if (log !== storedLog) setLog(log);

  const reviewable =
    gameState.gameMode !== GameModes.ONLINE && variantOf(gameState) === GameVariants.VANISH;
  const recording = reviewable && gameState.gameStatus === GameStatus.ACTIVE;
  useEffect(() => {
    saveLog(recording ? log : null);
  }, [recording, log]);

  const finished = reviewable && gameState.gameStatus === GameStatus.COMPLETED;
  const { start, cells, dismissed } = log;
  const review = useMemo(
    () =>
      finished && start !== null && cells.length > 0
        ? reviewGame(start, cells.map((to) => ({ from: null, to })))
        : null,
    [finished, start, cells, solverReady],
  );

  const sectionRef = useRef<HTMLElement>(null);
  const dismiss = () => {
    const hadFocus = sectionRef.current?.contains(document.activeElement) ?? false;
    setLog({ ...log, dismissed: true });
    if (!hadFocus) return;
    const scope: ParentNode = sectionRef.current?.closest("main") ?? document;
    const playAgain = Array.from(scope.querySelectorAll("button")).find(
      (button) => button.getAttribute("aria-label") === t("game.again"),
    );
    playAgain?.focus({ preventScroll: true });
  };

  const retry = useMemo(() => {
    if (!review?.supported || start === null) return null;
    const xIsHuman = gameState.players[PlayerSymbol.X].type === PlayerTypes.HUMAN;
    const oIsHuman = gameState.players[PlayerSymbol.O].type === PlayerTypes.HUMAN;
    const eligible =
      retryContext?.eligible ?? (gameState.challenge !== true && (xIsHuman || oIsHuman));
    if (!eligible) return null;
    const humanSymbol =
      retryContext !== undefined
        ? retryContext.humanSymbol
        : xIsHuman && oIsHuman
          ? null
          : xIsHuman
            ? PlayerSymbol.X
            : PlayerSymbol.O;
    return missedWin(start, review, humanSymbol);
  }, [review, start, gameState, retryContext]);

  const drillCodes = useMemo(() => {
    if (!finished || start === null || cells.length === 0) return [];
    if (gameState.gameMode !== GameModes.VS_COMPUTER) return [];
    const xIsHuman = gameState.players[PlayerSymbol.X].type === PlayerTypes.HUMAN;
    const oIsHuman = gameState.players[PlayerSymbol.O].type === PlayerTypes.HUMAN;
    const humanSymbol =
      retryContext?.humanSymbol ??
      (xIsHuman === oIsHuman ? null : xIsHuman ? PlayerSymbol.X : PlayerSymbol.O);
    if (humanSymbol === null) return [];
    return extractMissedWinCodes(
      start,
      cells.map((to) => ({ from: null, to })),
      humanSymbol,
    );
  }, [finished, start, cells, gameState, retryContext, solverReady]);

  const savedDrills = useRef<string | null>(null);
  useEffect(() => {
    if (drillCodes.length === 0) return;
    const signature = drillCodes.join("|");
    if (savedDrills.current === signature) return;
    savedDrills.current = signature;
    addMistakeDrills(drillCodes);
  }, [drillCodes]);

  const turningPoint = useMemo(() => {
    if (!review?.supported || !review.biggestSwing || start === null) return null;
    let current = start;
    for (let ply = 0; ply < review.biggestSwing.ply; ply += 1) {
      const cell = cells[ply];
      if (cell === undefined) return null;
      const next = makeMove(current, cell, 0);
      if (!next) return null;
      current = next;
    }
    return current;
  }, [review, start, cells]);

  if (!review?.supported || dismissed) return null;

  const challengeCode = turningPoint ? encodePuzzle(turningPoint) : null;
  const shareUrl = challengeCode ? `${window.location.origin}?puzzle=${challengeCode}` : "";
  const shareHeadline = gameState.winner
    ? t("game.winsHeadline", {
        name: gameState.players[gameState.winner].username || t("game.playerFallback"),
      })
    : t("game.draw");

  const decisive = review.biggestSwing;
  const verdict = decisive
    ? t("review.decisive", {
        move: decisive.ply + 1,
        player: gameState.players[decisive.mover].username || t("game.playerFallback"),
        grade: t(GRADE_LABEL_KEYS[decisive.grade]),
      })
    : t(review.counts.unknown > 0 ? "review.incomplete" : "review.clean");

  return (
    <div data-solver-review className="mt-2 max-sm:px-4 sm:mt-3">
      <section
        ref={sectionRef}
        aria-label={t("review.title")}
        className="glass flex items-start gap-1 rounded-xl py-1 pl-3 pr-1"
      >
        <div className="min-w-0 flex-1">
          <GradeReview review={review}>
            <p className="text-sm leading-snug font-semibold [overflow-wrap:anywhere]">
              {verdict}
            </p>
            <ul
              aria-label={t("review.counts")}
              className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground"
            >
              {GRADE_ORDER.filter(
                (grade) => grade !== "unknown" || review.counts.unknown > 0,
              ).map((grade) => (
                <li key={grade} className="whitespace-nowrap">
                  {t(GRADE_LABEL_KEYS[grade])}{" "}
                  <span className="font-semibold tabular-nums text-foreground">
                    {review.counts[grade]}
                  </span>
                </li>
              ))}
            </ul>
            {drillCodes.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("drills.saved", { count: drillCodes.length })}
              </p>
            )}
            {retry !== null && (
              <RetryWin
                key={`${retry.ply}:${retry.position.board.join(",")}:${retry.position.moves.X.join("-")}/${retry.position.moves.O.join("-")}`}
                retry={retry}
              />
            )}
            <ChallengeShareButton state={turningPoint} />
            <ShareBoardButton
              state={turningPoint}
              headline={shareHeadline}
              url={shareUrl}
            />
          </GradeReview>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("review.dismiss")}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </section>
    </div>
  );
}
