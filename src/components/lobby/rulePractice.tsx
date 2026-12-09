import { useMemo, useState } from "react";
import { GameModes, GameStatus, GameVariants, PlayerSymbol } from "@/game/constants";
import { applyMove, freshGameState, type GameState } from "@/game/logic";
import { selectionClick, selectionInteraction, shiftTargets } from "@/lib/moveSelection";
import { t, useStrings } from "@/i18n/language";
import { Board } from "@/components/game/board";

export type PracticeVariant = typeof GameVariants.MOVE | typeof GameVariants.SLIDE;

const PRACTICE_MARKS: Record<PlayerSymbol, readonly number[]> = {
  [PlayerSymbol.X]: [0, 2, 7],
  [PlayerSymbol.O]: [1, 5, 6],
};

const practiceState = (variant: PracticeVariant): GameState => {
  const base = freshGameState();
  const board = base.board.slice();
  for (const index of PRACTICE_MARKS[PlayerSymbol.X]) board[index] = PlayerSymbol.X;
  for (const index of PRACTICE_MARKS[PlayerSymbol.O]) board[index] = PlayerSymbol.O;
  return {
    ...base,
    board,
    currentPlayer: PlayerSymbol.X,
    moves: {
      [PlayerSymbol.X]: [...PRACTICE_MARKS[PlayerSymbol.X]],
      [PlayerSymbol.O]: [...PRACTICE_MARKS[PlayerSymbol.O]],
    },
    gameMode: GameModes.VS_COMPUTER,
    variant,
    turnDurationMs: null,
    moveCount: 6,
    lastMoveIndex: 6,
    gameStatus: GameStatus.ACTIVE,
  };
};

export function RulePractice({ variant }: { variant: PracticeVariant }) {
  useStrings();
  const state = useMemo(() => practiceState(variant), [variant]);
  const [pickedFrom, setPickedFrom] = useState<number | null>(null);
  const [finished, setFinished] = useState<GameState | null>(null);
  const shown = finished ?? state;
  const done = finished !== null;

  const relocating = selectionInteraction(state);
  const selectableIndices = relocating && !done ? state.moves[state.currentPlayer] : [];
  const targetIndices =
    relocating && !done && pickedFrom !== null ? shiftTargets(state, pickedFrom) : undefined;

  const handleCellClick = (index: number) => {
    if (done) return;
    const click = selectionClick(state, index, pickedFrom);
    if (click.kind === "pick") {
      setPickedFrom(click.from);
      return;
    }
    if (click.kind !== "commit") return;
    const next = applyMove(state, { from: click.from, to: click.to });
    if (next === null) return;
    setFinished(next);
    setPickedFrom(null);
  };

  const colors = useMemo(
    () => ({
      [PlayerSymbol.X]: shown.players[PlayerSymbol.X].color,
      [PlayerSymbol.O]: shown.players[PlayerSymbol.O].color,
    }),
    [shown.players],
  );
  const shapes = useMemo(
    () => ({
      [PlayerSymbol.X]: shown.players[PlayerSymbol.X].shape,
      [PlayerSymbol.O]: shown.players[PlayerSymbol.O].shape,
    }),
    [shown.players],
  );

  const isMove = variant === GameVariants.MOVE;
  const ruleName = isMove ? t("variant.move") : t("variant.slide");
  const statusText = done
    ? t(isMove ? "practice.done.move" : "practice.done.slide")
    : t(isMove ? "practice.move.prompt" : "practice.slide.prompt");

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      <div className="glass-cell rounded-xl px-4 py-3">
        <h3 className="text-sm font-bold text-foreground">
          {t("practice.action", { variant: ruleName })}
        </h3>
        <p role="status" className="mt-0.5 text-sm leading-snug text-muted-foreground">
          {statusText}
        </p>
        {!done && variant === GameVariants.SLIDE && (
          <p className="mt-1 text-xs leading-snug text-muted-foreground">
            {t("practice.slide.note")}
          </p>
        )}
      </div>
      <Board
        board={shown.board}
        colors={colors}
        shapes={shapes}
        winningCombination={shown.winningCombination}
        nextToRemove={shown.nextToRemove}
        previewPlayer={done ? undefined : PlayerSymbol.X}
        previewColor={done ? undefined : colors[PlayerSymbol.X]}
        previewShape={done ? undefined : shapes[PlayerSymbol.X]}
        disabled={done}
        disabledReason={done ? t("practice.over") : undefined}
        selectableIndices={selectableIndices}
        selectedIndex={pickedFrom}
        targetIndices={targetIndices}
        targetsAreSlides={variant === GameVariants.SLIDE}
        onCancelSelection={() => setPickedFrom(null)}
        onCellClick={handleCellClick}
      />
    </div>
  );
}
