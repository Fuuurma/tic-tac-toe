import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lightbulb } from "lucide-react";
import { PlayerSymbol, PlayerTypes } from "@/game/constants";
import { bestMoves } from "@/game/challenge";
import { applyMove, type Move } from "@/game/logic";
import type { MissedWin } from "@/game/retryWin";
import { reviewGame } from "@/game/review";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Board } from "./board";

type RetryFeedback = "win" | "kept" | "handsWin" | "lost" | "unknown" | "hint";

const FEEDBACK_KEYS: Record<RetryFeedback, StringKey> = {
  win: "retryWin.feedbackWin",
  kept: "retryWin.feedbackKept",
  handsWin: "retryWin.feedbackHandsWin",
  lost: "retryWin.feedbackLost",
  unknown: "retryWin.feedbackUnknown",
  hint: "retryWin.feedbackHint",
};

export function RetryWin({ retry }: { retry: MissedWin }) {
  useStrings();
  const { position } = retry;
  const mover = position.currentPlayer;
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [feedback, setFeedback] = useState<RetryFeedback | null>(null);
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  const [succeeded, setSucceeded] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const resetAttempt = useCallback(() => {
    setFeedback(null);
    setHintIndex(null);
    setSucceeded(false);
  }, []);

  const closeSheet = useCallback(() => {
    setOpen(false);
    resetAttempt();
    triggerRef.current?.focus({ preventScroll: true });
  }, [resetAttempt]);

  useEffect(() => {
    if (!open) return;
    containerRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({
      preventScroll: true,
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      closeSheet();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closeSheet]);

  const playerLabel = `${position.players[mover].username || mover} (${mover})`;
  const heading = t("retryWin.heading", { player: playerLabel, move: retry.ply + 1 });

  const boardColors = useMemo(
    () => ({
      [PlayerSymbol.X]: position.players[PlayerSymbol.X].color,
      [PlayerSymbol.O]: position.players[PlayerSymbol.O].color,
    }),
    [position],
  );
  const boardShapes = useMemo(
    () => ({
      [PlayerSymbol.X]: position.players[PlayerSymbol.X].shape,
      [PlayerSymbol.O]: position.players[PlayerSymbol.O].shape,
    }),
    [position],
  );
  const previewPlayer =
    position.players[mover].type === PlayerTypes.HUMAN ? mover : undefined;

  const openSheet = () => {
    resetAttempt();
    setMounted(true);
    setOpen(true);
  };

  const attempt = (cell: number) => {
    if (succeeded) return;
    const move: Move = { from: null, to: cell };
    const next = applyMove(position, move, 0);
    if (next === null) return;
    const ply = reviewGame(position, [move]).plies[0];
    if (ply === undefined) return;
    if (next.winner === mover) {
      setSucceeded(true);
      setFeedback("win");
      return;
    }
    if (ply.outcomeAfter === "win") {
      setSucceeded(true);
      setFeedback("kept");
      return;
    }
    if (ply.outcomeAfter === "loss") {
      setFeedback("handsWin");
      return;
    }
    setFeedback(ply.outcomeAfter === "undecided" ? "lost" : "unknown");
  };

  const showHint = () => {
    if (succeeded) return;
    const [best] = bestMoves(position);
    if (best === undefined || best.from !== null) return;
    setHintIndex(best.to);
    setFeedback("hint");
  };

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="secondary"
        size="sm"
        onClick={openSheet}
        aria-label={`${t("retryWin.action")}: ${heading}`}
        className="mt-2"
      >
        {t("retryWin.action")}
      </Button>
      {mounted && (
        <Sheet
          open={open}
          onClose={closeSheet}
          title={heading}
          size="auto"
          bodyClassName="sm:pb-5"
          footer={
            <div className="flex gap-2">
              <Button
                type="button"
                variant="glass"
                size="sm"
                onClick={showHint}
                disabled={succeeded}
                className="h-12 flex-1 text-sm"
              >
                <Lightbulb className="size-4 text-amber-500" aria-hidden="true" />
                {t("challenge.hint")}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={closeSheet}
                className="h-12 flex-1 text-sm"
              >
                {t("retryWin.back")}
              </Button>
            </div>
          }
        >
          <div
            ref={containerRef}
            className="flex flex-col items-center gap-3 [--board-max:min(100%,20rem)]"
          >
            <p className="self-start text-sm text-muted-foreground">
              {t("retryWin.prompt")}
            </p>
            <p role="status" className="min-h-5 self-start text-sm font-semibold">
              {feedback !== null ? t(FEEDBACK_KEYS[feedback]) : ""}
            </p>
            <Board
              board={position.board}
              colors={boardColors}
              shapes={boardShapes}
              winningCombination={position.winningCombination}
              nextToRemove={position.nextToRemove}
              previewPlayer={previewPlayer}
              previewColor={previewPlayer ? position.players[previewPlayer].color : undefined}
              previewShape={previewPlayer ? position.players[previewPlayer].shape : undefined}
              disabled={!open || succeeded}
              hintIndex={hintIndex}
              showVanish
              onCellClick={attempt}
            />
          </div>
        </Sheet>
      )}
    </>
  );
}
