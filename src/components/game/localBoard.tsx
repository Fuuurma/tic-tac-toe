import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GameModes, GameStatus, PlayerSymbol, PlayerTypes } from "@/game/constants";
import { applyMove, isValidMove, type GameState } from "@/game/logic";
import { t, useStrings } from "@/i18n/language";
import { Board } from "./board";
import { MoveConfirmation } from "./MoveConfirmation";

interface LocalBoardProps {
  gameState: GameState;
  /** A mid-game overlay (settings, help, a confirm) has frozen the clock. */
  paused: boolean;
  onCellClick: (index: number) => void;
  selectableIndices?: readonly number[];
  selectedIndex?: number | null;
  targetIndices?: readonly number[];
  targetsAreSlides?: boolean;
  hintIndex?: number | null;
  onCancelSelection?: () => void;
}

type PendingMove =
  | { kind: "place"; to: number }
  | { kind: "shift"; from: number; to: number };

type ConfirmSession = {
  gameState: GameState;
  paused: boolean;
};

type PendingState = {
  gameState: GameState;
  session: ConfirmSession;
  active: boolean;
  move: PendingMove | null;
};

/**
 * The board of a game played on this device, wired from its game state.
 *
 * Shared by the vs Computer / vs Friend surface and the play-while-you-wait
 * warm-up, so "when is a cell dead and what does it say" has one answer.
 */
export function LocalBoard({ gameState, paused, onCellClick, selectableIndices, selectedIndex, targetIndices, targetsAreSlides, hintIndex, onCancelSelection }: LocalBoardProps) {
  useStrings();
  const [confirmMoves, setConfirmMoves] = useState(false);
  const isUntimedLocal =
    gameState.gameMode === GameModes.VS_FRIEND &&
    gameState.turnDurationMs === null &&
    gameState.players[PlayerSymbol.X].type === PlayerTypes.HUMAN &&
    gameState.players[PlayerSymbol.O].type === PlayerTypes.HUMAN;
  const confirmVisible = isUntimedLocal;
  const confirmActive =
    confirmMoves &&
    isUntimedLocal &&
    !paused &&
    gameState.gameStatus === GameStatus.ACTIVE &&
    gameState.players[gameState.currentPlayer].type === PlayerTypes.HUMAN;
  const session = useMemo<ConfirmSession>(
    () => ({ gameState, paused }),
    [gameState, paused],
  );
  const [pending, setPending] = useState<PendingState>(() => ({
    gameState,
    session,
    active: confirmActive,
    move: null,
  }));

  const pendingMove =
    confirmActive &&
    pending.gameState === gameState &&
    pending.session === session &&
    pending.active === confirmActive
      ? pending.move
      : null;
  const pendingMoveRef = useRef<PendingMove | null>(null);
  useEffect(() => {
    pendingMoveRef.current = pendingMove;
  }, [pendingMove]);

  const cancelPending = useCallback(() => {
    const cur = pendingMoveRef.current;
    pendingMoveRef.current = null;
    setPending((prev) => ({ ...prev, move: null }));
    if (cur?.kind === "shift") onCancelSelection?.();
  }, [onCancelSelection]);

  useEffect(() => {
    if (!pendingMove) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (event.defaultPrevented) return;
      event.preventDefault();
      cancelPending();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pendingMove, cancelPending]);

  const handleBoardClick = useCallback(
    (index: number) => {
      if (!confirmActive) {
        pendingMoveRef.current = null;
        setPending((cur) => ({ ...cur, move: null }));
        onCellClick(index);
        return;
      }
      const isShiftCommit =
        selectedIndex !== null &&
        selectedIndex !== undefined &&
        (targetIndices?.includes(index) ?? false);
      if (isShiftCommit) {
        const next: PendingMove = { kind: "shift", from: selectedIndex as number, to: index };
        pendingMoveRef.current = next;
        setPending({ gameState, session, active: confirmActive, move: next });
        return;
      }
      const isRelocatePick = selectableIndices?.includes(index) ?? false;
      const isPlaceCommit =
        (selectedIndex === null || selectedIndex === undefined) &&
        !isRelocatePick &&
        isValidMove(gameState, index, gameState.currentPlayer);
      if (isPlaceCommit) {
        const next: PendingMove = { kind: "place", to: index };
        pendingMoveRef.current = next;
        setPending({ gameState, session, active: confirmActive, move: next });
        return;
      }
      pendingMoveRef.current = null;
      setPending((cur) => ({ ...cur, move: null }));
      onCellClick(index);
    },
    [confirmActive, onCellClick, selectedIndex, targetIndices, selectableIndices, gameState, session],
  );

  const confirmPending = useCallback(() => {
    const pendingNow = pendingMoveRef.current;
    if (!pendingNow) return;
    pendingMoveRef.current = null;
    setPending((cur) => ({ ...cur, move: null }));
    onCellClick(pendingNow.to);
  }, [onCellClick]);

  const previewPlayer =
    gameState.players[gameState.currentPlayer].type === PlayerTypes.HUMAN
      ? gameState.currentPlayer
      : undefined;
  const previewColor = previewPlayer
    ? gameState.players[previewPlayer].color
    : undefined;

  // Stable across a turn-clock tick: the tick spread-copies the state, so
  // both players keep the same identity objects. Rebuilding these as fresh
  // object literals every render failed Board's memo (and BoardCell's) on
  // every comparison, re-rendering all nine cells once a second for nothing.
  const boardColors = useMemo(
    () => ({
      [PlayerSymbol.X]: gameState.players[PlayerSymbol.X].color,
      [PlayerSymbol.O]: gameState.players[PlayerSymbol.O].color,
    }),
    [gameState.players],
  );
  const boardShapes = useMemo(
    () => ({
      [PlayerSymbol.X]: gameState.players[PlayerSymbol.X].shape,
      [PlayerSymbol.O]: gameState.players[PlayerSymbol.O].shape,
    }),
    [gameState.players],
  );

  const displayBoard = useMemo(() => {
    if (!pendingMove) return gameState.board;
    const preview = applyMove(
      gameState,
      {
        from: pendingMove.kind === "shift" ? pendingMove.from : null,
        to: pendingMove.to,
      },
      0,
    );
    return preview?.board ?? gameState.board;
  }, [pendingMove, gameState]);

  const isAITurn =
    gameState.gameStatus === GameStatus.ACTIVE &&
    gameState.players[gameState.currentPlayer].type === PlayerTypes.COMPUTER;
  const isBoardDisabled =
    paused || gameState.gameStatus !== GameStatus.ACTIVE;
  const isMoveLocked = !isBoardDisabled && isAITurn;
  // Why the board is unplayable, in words. Every empty cell announces
  // "empty" alone, which reads as interactive and behaves as a dead end.
  const boardDisabledReason = paused
    ? t("app.boardPaused")
    : isAITurn
      ? t("app.boardWaitingComputer")
      : gameState.gameStatus !== GameStatus.ACTIVE
        ? t("app.boardGameOver")
        : undefined;

  return (
    <div className="flex w-full flex-col items-center">
      <Board
        board={displayBoard}
        colors={boardColors}
        shapes={boardShapes}
        winningCombination={gameState.winningCombination}
        nextToRemove={gameState.nextToRemove}
        previewPlayer={pendingMove ? undefined : previewPlayer}
        previewColor={pendingMove ? undefined : previewColor}
        previewShape={pendingMove || !previewPlayer ? undefined : gameState.players[previewPlayer].shape}
        disabled={isBoardDisabled}
        moveLocked={isMoveLocked}
        disabledReason={boardDisabledReason}
        selectableIndices={pendingMove ? [] : selectableIndices}
        selectedIndex={pendingMove ? null : selectedIndex}
        targetIndices={pendingMove ? [] : targetIndices}
        targetsAreSlides={targetsAreSlides}
        hintIndex={pendingMove ? undefined : (hintIndex ?? undefined)}
        onCancelSelection={onCancelSelection}
        showVanish
        onCellClick={handleBoardClick}
      />
      <MoveConfirmation
        visible={confirmVisible}
        enabled={confirmMoves}
        onEnabledChange={setConfirmMoves}
        pending={pendingMove !== null}
        onConfirm={confirmPending}
        onCancel={cancelPending}
      />
    </div>
  );
}
