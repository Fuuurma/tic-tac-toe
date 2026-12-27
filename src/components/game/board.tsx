import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Color, PlayerSymbol, SymbolShape } from "@/game/constants";
import { deriveBoardCues, playBoardCues } from "@/lib/gameSound";
import { loadPreferences } from "@/lib/preferences";
import { resolveSupporterCosmetics, type SupporterCosmetics } from "@/lib/supporterCosmetics";
import { BoardCell } from "./boardCell";
import { t, useStrings } from "@/i18n/language";

interface BoardProps {
  board: (PlayerSymbol | null)[];
  colors: Record<PlayerSymbol, Color>;
  shapes: Record<PlayerSymbol, SymbolShape>;
  winningCombination: readonly [number, number, number] | null;
  nextToRemove: Record<PlayerSymbol, number | null>;
  previewPlayer?: PlayerSymbol;
  previewColor?: Color;
  previewShape?: SymbolShape;
  disabled: boolean;
  moveLocked?: boolean;
  /** Plain-language reason the board is unplayable (paused, waiting for the
   *  other player, game over). Surfaced in every empty cell's accessible
   *  name so "empty" is not the whole story. */
  disabledReason?: string;
  /** Cell to point at, for guided play. Plain games leave it unset. */
  hintIndex?: number | null;
  selectableIndices?: readonly number[];
  selectedIndex?: number | null;
  targetIndices?: readonly number[];
  targetsAreSlides?: boolean;
  onCancelSelection?: () => void;
  /** Fade retired marks out instead of removing them in a single frame. */
  showVanish?: boolean;
  cosmetics?: SupporterCosmetics;
  onCellClick: (index: number) => void;
}

/**
 * Memoized: the turn clock rewrites `turnTimeRemaining` once a second, and
 * every other prop here is a stable reference across a tick (board,
 * winningCombination and nextToRemove are spread-copied, not rebuilt). Only
 * `hovered` changes locally, and it lives inside this component. Without
 * memo the whole 9-cell subtree re-rendered on every idle tick.
 *
 * This only pays off if callers pass stable `colors`/`shapes` objects —
 * a fresh object literal each render fails every comparison and defeats both
 * this and BoardCell's own memo.
 */
export const Board = memo(function Board({
  board,
  colors,
  shapes,
  winningCombination,
  nextToRemove,
  previewPlayer,
  previewColor,
  previewShape,
  disabled,
  moveLocked,
  disabledReason,
  hintIndex,
  selectableIndices,
  selectedIndex,
  targetIndices,
  targetsAreSlides,
  onCancelSelection,
  showVanish,
  cosmetics,
  onCellClick,
}: BoardProps) {
  // Own subscription: memo would otherwise hold the old group label.
  useStrings();
  const [mountedCosmetics] = useState<SupporterCosmetics>(() =>
    resolveSupporterCosmetics(),
  );
  const activeCosmetics = cosmetics ?? mountedCosmetics;
  const [hovered, setHovered] = useState<number | null>(null);
  const [rovingIndex, setRovingIndex] = useState(() => initialRovingIndex(board, disabled));
  const isMoveLocked = !disabled && moveLocked === true;
  const boardRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cellRefCallbacks = useMemo(
    () =>
      Array.from({ length: 9 }, (_, index) => (element: HTMLButtonElement | null) => {
        cellRefs.current[index] = element;
      }),
    [],
  );
  const cancelSelectionRef = useRef(onCancelSelection);
  const selectedIndexRef = useRef(selectedIndex);
  useEffect(() => {
    cancelSelectionRef.current = onCancelSelection;
    selectedIndexRef.current = selectedIndex ?? null;
  }, [onCancelSelection, selectedIndex]);
  const onCellClickRef = useRef(onCellClick);
  // The latest handler is assigned in the commit phase, not in the render
  // body: a ref mutated during render can tear the handler identity
  // mid-dispatch under a concurrent re-render (F760, the same fix as
  // playerSettingsSheet.tsx).
  useEffect(() => {
    onCellClickRef.current = onCellClick;
  }, [onCellClick]);

  const previousSnapshot = useRef<{
    board: (PlayerSymbol | null)[];
    winningCombination: readonly [number, number, number] | null;
  } | null>(null);
  useEffect(() => {
    const next = { board, winningCombination };
    const previous = previousSnapshot.current;
    previousSnapshot.current = next;
    if (previous === null) return;
    if (loadPreferences().sound === false) return;
    const cues = deriveBoardCues(previous, next);
    if (cues.length > 0) playBoardCues(cues);
  }, [board, winningCombination]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return;
      }

      const target = event.target;
      if (target instanceof HTMLElement) {
        const isInsideBoard = boardRef.current?.contains(target) ?? false;
        // Suppress only where digits are ENTRY — text fields and dialogs.
        // Plain buttons don't consume digit keys, so post-dialog focus
        // restoration to a panel button must keep the shortcut working
        // (the "without hijacking dialogs" smoke; needs-work 10-02 P1-2).
        // `dialog` matches the NATIVE element too: Sheet renders one with an
        // implicit ARIA role and no role attribute, so [role="dialog"] alone
        // lets a digit aimed at the confirm sheet slip a move onto the board
        // in the window before the pause flag lands (F364).
        const isFocusedControl = target.closest(
          'input, select, textarea, [contenteditable="true"], dialog, [role="dialog"]',
        );
        if (!isInsideBoard && isFocusedControl) return;
      }

      if (event.key === "Escape") {
        if (disabled || isMoveLocked) return;
        if (selectedIndexRef.current === null) return;
        event.preventDefault();
        cancelSelectionRef.current?.();
        return;
      }

      if (!/^[1-9]$/.test(event.key)) return;

      const index = Number(event.key) - 1;
      if (disabled || isMoveLocked) return;
      if (board[index] !== null && !(selectableIndices?.includes(index) ?? false)) return;

      event.preventDefault();
      onCellClickRef.current(index);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [board, disabled, isMoveLocked, selectableIndices]);

  const indexOfCell = (target: EventTarget | null): number => {
    if (!(target instanceof Node)) return -1;
    return cellRefs.current.findIndex(
      (element) => element !== null && element.contains(target),
    );
  };

  const handleBoardKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const current = indexOfCell(event.target);
    if (current < 0) return;
    const next = boardGridKeyTarget(current, event.key);
    if (next === null) return;
    event.preventDefault();
    if (next === current) return;
    setRovingIndex(next);
    cellRefs.current[next]?.focus();
  };

  const handleBoardFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const index = indexOfCell(event.target);
    if (index >= 0) setRovingIndex(index);
  };

  return (
    // The phone gutter lives here, not in the shell, so the well's
    // `max-w-[var(--board-max)]` measures the inset width.
    <div className="flex w-full max-w-md flex-col gap-1.5 max-sm:px-4">
      <div
        ref={boardRef}
        // The well is square, so it has to be bounded on BOTH axes. Left
        // width-driven it grows with the viewport and a landscape phone
        // (~667x375) got a 448px well in a 375px-tall screen: all nine cells
        // were unreachable without scrolling mid-turn, against a 10s clock.
        // --board-avail carries the height left over after the rest of the
        // column, and the landscape variant in index.css restates it for the
        // side-by-side layout, where the HUD no longer consumes any of it.
        className="no-touch-select relative mx-auto aspect-square w-full max-w-[var(--board-max)] glass-well rounded-2xl p-2.5 sm:p-3.5"
        data-palette-theme={activeCosmetics.theme.id}
      >
        <div
          role="group"
          aria-label={t("board.name")}
          aria-keyshortcuts="1 2 3 4 5 6 7 8 9"
          className="grid h-full w-full grid-rows-3 gap-1.5 sm:gap-2"
          onKeyDown={handleBoardKeyDown}
          onFocus={handleBoardFocus}
          style={
            previewColor
              ? ({ "--player-color": activeCosmetics.colorRgb[previewColor] } as React.CSSProperties)
              : undefined
          }
        >
          {[0, 1, 2].map((row) => (
            <div key={row} className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {[0, 1, 2].map((col) => {
                const index = row * 3 + col;
                const value = board[index];
                const isNext = value !== null && winningCombination === null && nextToRemove[value] === index;
                const isWinning = winningCombination?.includes(index) ?? false;
                return (
                  <BoardCell
                    key={index}
                    index={index}
                    value={value}
                    valueColor={value ? colors[value] : undefined}
                    valueShape={value ? shapes[value] : undefined}
                    isNextToRemove={isNext}
                    isWinningCell={isWinning}
                    isDimmed={winningCombination !== null && !isWinning}
                    isDisabled={disabled || isMoveLocked}
                    isMoveLocked={isMoveLocked}
                    disabledReason={disabledReason}
                    isHovered={hovered === index}
                    previewPlayer={previewPlayer}
                    previewColor={previewColor}
                    previewShape={previewShape}
                    colorRgb={activeCosmetics.colorRgb}
                    isHint={hintIndex === index}
                    isSelectable={!disabled && !isMoveLocked && (selectableIndices?.includes(index) ?? false)}
                    isSelected={selectedIndex === index}
                    moveTarget={value === null && selectedIndex !== null && selectedIndex !== undefined && (targetIndices === undefined || targetIndices.includes(index))}
                    slideTarget={targetsAreSlides === true}
                    showVanish={showVanish}
                    tabIndex={index === rovingIndex ? 0 : -1}
                    ref={cellRefCallbacks[index]}
                    onClick={onCellClick}
                    onHover={setHovered}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

function initialRovingIndex(board: (PlayerSymbol | null)[], disabled: boolean): number {
  if (!disabled) {
    const firstEmpty = board.findIndex((cell) => cell === null);
    if (firstEmpty !== -1) return firstEmpty;
  }
  return 4;
}

function boardGridKeyTarget(index: number, key: string): number | null {
  const row = Math.floor(index / 3);
  const col = index % 3;
  switch (key) {
    case "ArrowLeft":
      return col > 0 ? index - 1 : index;
    case "ArrowRight":
      return col < 2 ? index + 1 : index;
    case "ArrowUp":
      return row > 0 ? index - 3 : index;
    case "ArrowDown":
      return row < 2 ? index + 3 : index;
    case "Home":
      return row * 3;
    case "End":
      return row * 3 + 2;
    default:
      return null;
  }
}
