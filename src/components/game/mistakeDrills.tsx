import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bestMoves } from "@/game/challenge";
import { GameVariants } from "@/game/constants";
import { isValidMove } from "@/game/logic";
import { decodePuzzle } from "@/game/puzzleCode";
import { useSolverReady } from "@/hooks/useSolverReady";
import {
  readMistakeDrills,
  removeMistakeDrill,
  type MistakeDrill,
} from "@/lib/mistakeDrills";
import { t, useStrings } from "@/i18n/language";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { LocalBoard } from "./localBoard";

type DrillFeedback = "wrong" | "solved";

interface MistakeDrillsProps {
  open: boolean;
  onClose: () => void;
  onChange?: () => void;
}

export function MistakeDrills({ open, onClose, onChange }: MistakeDrillsProps) {
  useStrings();
  return (
    <Sheet open={open} onClose={onClose} title={t("drills.title")}>
      <div className="px-4 pb-4">
        {open && <DrillSession onClose={onClose} onChange={onChange} />}
      </div>
    </Sheet>
  );
}

function DrillSession({
  onClose,
  onChange,
}: {
  onClose: () => void;
  onChange?: () => void;
}) {
  useStrings();
  const solverReady = useSolverReady(GameVariants.VANISH);
  const [drills, setDrills] = useState<MistakeDrill[]>(readMistakeDrills);
  const drillsSynced = useRef(solverReady);
  useEffect(() => {
    if (!solverReady || drillsSynced.current) return;
    drillsSynced.current = true;
    setDrills(readMistakeDrills());
  }, [solverReady]);
  const [solvedCount, setSolvedCount] = useState(0);
  const [feedback, setFeedback] = useState<DrillFeedback | null>(null);
  const [hintIndex, setHintIndex] = useState<number | null>(null);

  const current = drills[0] ?? null;
  const state = useMemo(
    () => (current ? decodePuzzle(current.code) : null),
    [current, solverReady],
  );

  const handleCellClick = useCallback(
    (index: number) => {
      if (!state || !current) return;
      if (state.board[index] !== null) return;
      const fastest = bestMoves(state);
      const isFastest =
        isValidMove(state, index, state.currentPlayer) &&
        fastest.some((move) => move.from === null && move.to === index);
      if (!isFastest) {
        setFeedback("wrong");
        setHintIndex(fastest[0]?.to ?? null);
        return;
      }
      setDrills(removeMistakeDrill(current.code));
      setSolvedCount((count) => count + 1);
      setFeedback("solved");
      setHintIndex(null);
      onChange?.();
    },
    [state, current, onChange],
  );

  const feedbackText =
    feedback === "wrong"
      ? t("drills.wrong")
      : feedback === "solved"
        ? t("drills.solved")
        : "";

  if (current && state) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {t("drills.progress", {
            index: solvedCount + 1,
            count: solvedCount + drills.length,
          })}
        </p>
        <p role="status" className="min-h-5 text-sm font-semibold">
          {feedbackText}
        </p>
        <div className="mx-auto w-full max-w-64">
          <LocalBoard
            gameState={state}
            paused={false}
            hintIndex={hintIndex}
            onCellClick={handleCellClick}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="min-h-5 text-sm font-semibold">
        {feedbackText}
      </p>
      <p className="text-sm leading-snug text-muted-foreground">
        {solvedCount > 0 ? t("drills.allDone") : t("drills.empty")}
      </p>
      <Button type="button" variant="outline" className="w-full" onClick={onClose}>
        {t("drills.close")}
      </Button>
    </div>
  );
}
