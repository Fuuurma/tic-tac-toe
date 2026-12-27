import { forwardRef, memo, useEffect, useState } from "react";
import { COLOR_RGB, Color, PlayerSymbol, SymbolShape } from "@/game/constants";
import { getShapeLabel, t, useStrings } from "@/i18n/language";
import { cn } from "@/lib/utils";
import { SymbolShapeRenderer } from "./symbolShapeRenderer";

interface BoardCellProps {
  index: number;
  value: PlayerSymbol | null;
  valueColor?: Color;
  valueShape?: SymbolShape;
  isNextToRemove: boolean;
  isWinningCell: boolean;
  /** A line has won and this mark is not on it: it steps back so the line is
   *  the one bright thing on the board. */
  isDimmed?: boolean;
  isDisabled: boolean;
  isMoveLocked?: boolean;
  /** Plain-language reason the cell cannot be played, appended to the
   *  accessible name. Absent when the cell is playable. */
  disabledReason?: string;
  isHovered: boolean;
  previewPlayer?: PlayerSymbol;
  previewColor?: Color;
  previewShape?: SymbolShape;
  /** The cell a guide wants the player to notice. Teaching surfaces only. */
  isHint?: boolean;
  isSelectable?: boolean;
  isSelected?: boolean;
  moveTarget?: boolean;
  slideTarget?: boolean;
  /** Let a retired mark fade out instead of vanishing in one frame. */
  showVanish?: boolean;
  colorRgb?: Record<Color, string>;
  tabIndex: number;
  onClick: (index: number) => void;
  onHover?: (index: number | null) => void;
}

/** Must be >= the `vanish` keyframe duration in src/index.css (`0.55s`); the
 *  ghost span is removed once it has played. The two are coupled by hand — it
 *  said "matches" while sitting at 600ms against a 550ms keyframe, which is
 *  harmless only because the teardown lands after the animation ends. */
const VANISH_MS = 550;

// Marks use the palette's own tokens (`--color-mark-*` in index.css): darker
// on the light well, the chip colour in dark. They used to be Tailwind's
// default -600 shades, whose hues drifted from their chips (yellow read as
// orange).
const SYMBOL_COLOR: Record<Color, string> = {
  [Color.BLUE]: "text-mark-blue",
  [Color.GREEN]: "text-mark-green",
  [Color.YELLOW]: "text-mark-yellow",
  [Color.ORANGE]: "text-mark-orange",
  [Color.RED]: "text-mark-red",
  [Color.PINK]: "text-mark-pink",
  [Color.PURPLE]: "text-mark-purple",
  [Color.GRAY]: "text-mark-gray",
};

// A pale colour carries a darker edge on the light board (none in dark: the
// token resolves to transparent there).
const SYMBOL_CASING: Partial<Record<Color, string>> = {
  [Color.YELLOW]: "var(--mark-casing-yellow)",
};

const NEXT_TO_REMOVE_CLASSES: Record<Color, string> = {
  [Color.BLUE]: "border-blue-500/70 shadow-lg shadow-blue-500/30",
  [Color.GREEN]: "border-green-500/70 shadow-lg shadow-green-500/30",
  [Color.YELLOW]: "border-yellow-500/70 shadow-lg shadow-yellow-500/30",
  [Color.ORANGE]: "border-orange-500/70 shadow-lg shadow-orange-500/30",
  [Color.RED]: "border-red-500/70 shadow-lg shadow-red-500/30",
  [Color.PINK]: "border-pink-500/70 shadow-lg shadow-pink-500/30",
  [Color.PURPLE]: "border-purple-500/70 shadow-lg shadow-purple-500/30",
  [Color.GRAY]: "border-gray-500/70 shadow-lg shadow-gray-500/30",
};

const OCCUPIED_TINT_CLASSES: Record<Color, string> = {
  [Color.BLUE]: "shadow-md shadow-blue-500/20",
  [Color.GREEN]: "shadow-md shadow-green-500/20",
  [Color.YELLOW]: "shadow-md shadow-yellow-500/20",
  [Color.ORANGE]: "shadow-md shadow-orange-500/20",
  [Color.RED]: "shadow-md shadow-red-500/20",
  [Color.PINK]: "shadow-md shadow-pink-500/20",
  [Color.PURPLE]: "shadow-md shadow-purple-500/20",
  [Color.GRAY]: "shadow-md shadow-gray-500/20",
};

export const BoardCell = memo(
  forwardRef<HTMLButtonElement, BoardCellProps>(function BoardCell(
    props: BoardCellProps,
    ref: React.Ref<HTMLButtonElement>,
  ) {
    // Subscribes so a language switch rebuilds the aria label even though no
    // prop changed (the memo would otherwise hold the old language).
    useStrings();
    const ghost = useVanishGhost(props.showVanish ?? false, props.value, props.valueShape, props.valueColor);
    const { index, value, valueShape, isNextToRemove, isDisabled, isMoveLocked, disabledReason, isHint, onClick, onHover } = props;
    const colorRgb = props.colorRgb ?? COLOR_RGB;

    return (
      <button
        type="button"
        ref={ref}
        tabIndex={props.tabIndex}
        aria-label={buildAriaLabel(index, value, valueShape, isNextToRemove, disabledReason, isHint, props.isSelectable, props.isSelected, props.moveTarget, props.slideTarget)}
        aria-keyshortcuts={String(index + 1)}
        aria-disabled={isDisabled || (value !== null && !props.isSelectable)}
        aria-pressed={props.isSelectable ? props.isSelected === true : undefined}
        disabled={isDisabled && !isMoveLocked}
        onClick={() => {
          if (isDisabled) return;
          if (value !== null && !props.isSelectable) return;
          onClick(index);
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") onHover?.(index);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") onHover?.(null);
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) onHover?.(index);
        }}
        onBlur={() => onHover?.(null)}
        className={getBoardCellClassName(props)}
        style={
          value && props.valueColor
            ? ({
                "--cell-rgb": colorRgb[props.valueColor],
                // The board sets --player-color to the NEXT player, for the hover
                // preview. A winning cell must light in the colour of the mark it
                // holds, which is the winner's.
                ...(props.isWinningCell ? { "--player-color": colorRgb[props.valueColor] } : {}),
              } as React.CSSProperties)
            : undefined
        }
      >
        {renderBoardCellContents(props, ghost)}
      </button>
    );
  }),
);

/**
 * The mark that was just here, kept alive long enough to fade. The engine
 * clears a retired cell in the same commit that places the new mark, so
 * without this the vanish is one frame, easy to miss on the very rule the
 * game is named for.
 */
interface VanishGhost {
  shape: SymbolShape;
  color: Color;
}

function useVanishGhost(
  enabled: boolean,
  value: PlayerSymbol | null,
  shape: SymbolShape | undefined,
  color: Color | undefined,
): VanishGhost | null {
  const [last, setLast] = useState({ value, shape, color });
  const [ghost, setGhost] = useState<VanishGhost | null>(null);

  // Derived from props during render (the pattern Sheet uses for `open`), not
  // from an effect, so the ghost exists in the same commit the mark leaves.
  if (last.value !== value) {
    setLast({ value, shape, color });
    if (value) setGhost(null);
    else if (enabled && last.shape && last.color) setGhost({ shape: last.shape, color: last.color });
  }

  useEffect(() => {
    if (!ghost) return;
    const id = window.setTimeout(() => setGhost(null), VANISH_MS);
    return () => window.clearTimeout(id);
  }, [ghost]);

  return ghost;
}

function renderBoardCellContents(props: BoardCellProps, ghost: VanishGhost | null) {
  const {
    value,
    valueColor,
    valueShape,
    isNextToRemove,
    isWinningCell,
    isDisabled,
    isHovered,
    previewPlayer,
    previewColor,
    previewShape,
  } = props;
  const showPreview = !value && !isDisabled && isHovered && previewPlayer;

  return (
    <>
      {ghost && (
        <span
          aria-hidden="true"
          data-vanishing="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center animate-vanish"
        >
          <SymbolShapeRenderer
            shape={ghost.shape}
            strokeWidth={7}
            casing={SYMBOL_CASING[ghost.color]}
            className={cn("h-3/5 w-3/5", SYMBOL_COLOR[ghost.color])}
          />
        </span>
      )}
      {value && valueShape && (
        <SymbolShapeRenderer
          shape={valueShape}
          strokeWidth={7}
          casing={SYMBOL_CASING[valueColor ?? Color.GRAY]}
          className={cn(
            "h-3/5 w-3/5 transition-all duration-300 ease-out animate-pop-in",
            isNextToRemove && !isWinningCell && "animate-sos-blink",
            SYMBOL_COLOR[valueColor ?? Color.GRAY],
          )}
        />
      )}

      {showPreview && previewPlayer && previewShape && (
        <SymbolShapeRenderer
          shape={previewShape}
          strokeWidth={7}
          casing={previewColor && SYMBOL_CASING[previewColor]}
          className={cn(
            "absolute h-3/5 w-3/5 opacity-30 scale-90 transition-all duration-200",
            previewColor && SYMBOL_COLOR[previewColor],
          )}
        />
      )}
    </>
  );
}

function getBoardCellClassName({
  value,
  valueColor,
  isNextToRemove,
  isWinningCell,
  isDimmed,
  isDisabled,
  isHint,
  isSelectable,
  isSelected,
  moveTarget,
}: BoardCellProps): string {
  return cn(
    "relative flex aspect-square items-center justify-center rounded-xl transition-all duration-200",
    "[&>*]:pointer-events-none",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
    !isWinningCell && !isNextToRemove && !value && !(moveTarget && !isDisabled) && !(isHint && !isDisabled) && "glass-cell",
    !isDisabled && !value && "cursor-pointer motion-safe:active:scale-[0.97]",
    !isDisabled && !value && "hover:border-[rgb(var(--player-color)/0.5)] hover:bg-[rgb(var(--player-color)/0.1)]",
    !isDisabled && value && "hover:shadow-sm",
    isSelectable && !isSelected && !isDisabled && "cursor-pointer hover:border-[rgb(var(--cell-rgb)/0.6)]",
    isSelected && "border-2 border-[rgb(var(--cell-rgb)/0.9)] bg-[rgb(var(--cell-rgb)/0.22)] shadow-lg motion-safe:scale-105 motion-safe:-translate-y-0.5",
    isDisabled && !value && "cursor-not-allowed opacity-50",
    moveTarget && !value && !isDisabled && "border-2 border-dashed border-[rgb(var(--player-color)/0.7)] bg-[rgb(var(--player-color)/0.14)]",
    isHint && !value && !isDisabled && "animate-pulse-slow border-[rgb(var(--player-color)/0.7)] bg-[rgb(var(--player-color)/0.14)] ring-2 ring-[rgb(var(--player-color)/0.45)]",
    // One step up from the occupied tint (--cell-tint-alpha 0.16), in the
    // mark's own colour: the same idea, asserted.
    isWinningCell && "bg-[rgb(var(--player-color)/0.3)] border-2 border-[rgb(var(--player-color)/0.85)] animate-win-claim",
    value && !isWinningCell && "cell-tint",
    // The loser's marks keep their colour but not their weight: two bright
    // lines of three made the win a comparison instead of an answer.
    value && isDimmed && "opacity-55",
    !isWinningCell && isNextToRemove && value && "border-2 animate-wiggle",
    !isWinningCell && isNextToRemove && value && valueColor && NEXT_TO_REMOVE_CLASSES[valueColor],
    !isWinningCell && !isNextToRemove && value && valueColor && OCCUPIED_TINT_CLASSES[valueColor],
  );
}

const buildAriaLabel = (
  index: number,
  value: PlayerSymbol | null,
  valueShape: SymbolShape | undefined,
  isNextToRemove: boolean,
  disabledReason?: string,
  isHint?: boolean,
  isSelectable?: boolean,
  isSelected?: boolean,
  moveTarget?: boolean,
  slideTarget?: boolean,
): string => {
  const row = Math.floor(index / 3) + 1;
  const col = (index % 3) + 1;
  if (value) {
    const mark = valueShape ? getShapeLabel(valueShape) : value;
    if (isSelected) return t("board.occupiedCellSelected", { row, col, mark });
    if (isSelectable) return t("board.occupiedCellSelectable", { row, col, mark });
    return isNextToRemove
      ? t("board.occupiedCellRemoving", { row, col, mark })
      : t("board.occupiedCell", { row, col, mark });
  }
  if (moveTarget) return slideTarget ? t("board.emptyCellSlideHere", { row, col }) : t("board.emptyCellMoveHere", { row, col });
  // An unplayable cell used to announce as plain "empty", which tells a
  // screen-reader user nothing about why it cannot be played — the board
  // looked interactive and behaved like a dead end. Say it outright.
  if (disabledReason && isHint) return t("board.emptyCellReasonHint", { row, col, reason: disabledReason });
  if (disabledReason) return t("board.emptyCellReason", { row, col, reason: disabledReason });
  if (isHint) return t("board.emptyCellHint", { row, col });
  return t("board.emptyCell", { row, col });
};
