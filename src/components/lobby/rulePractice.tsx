import { useCallback, useMemo, useState } from "react";
import {
  GameModes,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
  type GameVariant,
} from "@/game/constants";
import { applyMove, createInitialGameState, type GameState } from "@/game/logic";
import { selectionClick, selectionInteraction, shiftTargets } from "@/lib/moveSelection";
import { t, useStrings } from "@/i18n/language";
import { Board } from "@/components/game/board";
import { Button } from "@/components/ui/button";

const SEED_PLACEMENTS = [0, 2, 5, 3, 7, 8] as const;

const buildPracticeState = (variant: GameVariant): GameState => {
  let state = createInitialGameState({
    gameMode: GameModes.VS_COMPUTER,
    variant,
    playerXName: t("settings.you"),
    playerOName: t("settings.opponent"),
    playerColor: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
    opponentColor: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
    humanSymbol: PlayerSymbol.X,
    opponentType: PlayerTypes.COMPUTER,
    turnDurationMs: null,
  });
  for (const to of SEED_PLACEMENTS) {
    const next = applyMove(state, { from: null, to }, 0);
    if (!next) throw new Error("practice seed placements must be legal");
    state = next;
  }
  return state;
};

const practiceInstruction = (variant: GameVariant): string =>
  variant === GameVariants.SLIDE
    ? t("practice.slide.hint")
    : t("practice.move.hint");

export function RulePractice({
  variant,
  onExit,
}: {
  variant: GameVariant;
  onExit: () => void;
}) {
  useStrings();
  const [state, setState] = useState<GameState>(() => buildPracticeState(variant));
  const [selectedFrom, setSelectedFrom] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const relocating = !done && selectionInteraction(state);
  const selectableIndices = relocating ? state.moves[state.currentPlayer] : [];
  const selectedIndex = relocating ? selectedFrom : null;
  const targetIndices =
    relocating && selectedFrom !== null ? shiftTargets(state, selectedFrom) : undefined;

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

  const handleCellClick = useCallback(
    (index: number) => {
      if (done) return;
      const click = selectionClick(state, index, selectedFrom);
      if (click.kind === "pick") {
        setSelectedFrom(click.from);
        setNotice(null);
        return;
      }
      if (click.kind === "commit") {
        const next = applyMove(state, { from: click.from, to: click.to }, 0);
        if (next) {
          setState(next);
          setDone(true);
        }
        setSelectedFrom(null);
        return;
      }
      if (click.kind === "place") {
        setNotice(t("practice.slide.placeTry"));
      }
    },
    [done, state, selectedFrom],
  );
  const cancelSelection = useCallback(() => setSelectedFrom(null), []);

  const status = done
    ? t("practice.done")
    : selectedFrom !== null
      ? variant === GameVariants.SLIDE
        ? t("game.slidePlace")
        : t("game.movePlace")
      : (notice ?? "");

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium text-foreground">
        {practiceInstruction(variant)}
      </p>
      {variant === GameVariants.SLIDE && (
        <p className="text-xs leading-snug text-muted-foreground">
          {t("practice.slide.placeNote")}
        </p>
      )}
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {status}
      </p>
      <Board
        board={state.board}
        colors={colors}
        shapes={shapes}
        winningCombination={state.winningCombination}
        nextToRemove={state.nextToRemove}
        previewPlayer={done ? undefined : state.currentPlayer}
        previewColor={done ? undefined : colors[state.currentPlayer]}
        previewShape={done ? undefined : shapes[state.currentPlayer]}
        disabled={done}
        disabledReason={done ? t("practice.over") : undefined}
        selectableIndices={selectableIndices}
        selectedIndex={selectedIndex}
        targetIndices={targetIndices}
        targetsAreSlides={variant === GameVariants.SLIDE}
        showVanish
        onCancelSelection={cancelSelection}
        onCellClick={handleCellClick}
      />
      <Button type="button" variant="outline" className="w-full" onClick={onExit}>
        {t("practice.back")}
      </Button>
    </div>
  );
}
