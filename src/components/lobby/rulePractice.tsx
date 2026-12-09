import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  return {
    ...state,
    nextToRemove: { [PlayerSymbol.X]: null, [PlayerSymbol.O]: null },
  };
};

const practiceRuleLabel = (variant: GameVariant): string =>
  variant === GameVariants.SLIDE ? t("variant.slide") : t("variant.move");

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
  const headingRef = useRef<HTMLHeadingElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (done) backButtonRef.current?.focus();
  }, [done]);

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

  const guidance = done
    ? t("practice.done")
    : selectedFrom !== null
      ? t("practice.picked")
      : (notice ?? practiceInstruction(variant));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-bold tracking-tight text-foreground focus:outline-none"
        >
          {t("practice.title", { rule: practiceRuleLabel(variant) })}
        </h3>
        {variant === GameVariants.SLIDE && (
          <p className="text-xs leading-snug text-muted-foreground">
            {t("practice.slide.placeNote")}
          </p>
        )}
      </div>
      <p role="status" className="min-h-5 text-sm text-foreground">
        {guidance}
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
      <Button
        ref={backButtonRef}
        type="button"
        variant="outline"
        className="w-full"
        onClick={onExit}
      >
        {t("practice.back")}
      </Button>
    </div>
  );
}
