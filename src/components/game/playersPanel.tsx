import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref, type RefObject } from "react";
import {
  AI_Difficulty,
  COLOR_BG_CLASSES,
  COLOR_RGB,
  TURN_DURATION_MS,
  type AI_Difficulty as AI_DifficultyType,
  type Color,
  GameMode,
  GameModes,
  GameStatus,
  PlayerSymbol,
  PlayerTypes,
  COLOR_MARK_TEXT,
  COPY_FLASH_MS,
  GameVariants,
  oppositeSymbol,
} from "@/game/constants";
import { mustRelocate, turnDurationOf, variantOf, type GameState, type Move } from "@/game/logic";
import { projectReplayStates } from "@/lib/replayLink";
import { RIVAL_START_LEVEL } from "@/game/rival";
import type { GameStats } from "@/hooks/useGameStats";
import {
  getTurnTimeRemainingForDisplay,
  subscribeTurnTimeRemainingForDisplay,
} from "@/hooks/localTurnTimer";
import { Button } from "@/components/ui/button";
import { GameMark } from "@/components/lobby/gameMark";
import { MAX_REPLAY_MOVES } from "@/lib/replayCode";
import { PlayLinkSendButton } from "./playLinkSendButton";
import { ReplayShareActions } from "./replayShareActions";
import { Confirm } from "./confirm";
import { RecordBreakdown } from "./recordBreakdown";
import { SymbolShapeRenderer } from "./symbolShapeRenderer";
import { cn } from "@/lib/utils";
import { getDifficultyLabel, getLocale, getModeLabel, getShapeLabel, t, useStrings } from "@/i18n/language";
import { formatLosses, formatWins } from "@/i18n/recordFormat";
import { Check as CheckIcon, Copy as CopyIcon } from "lucide";
import { Crown, Flame, LogOut, Pencil, RotateCcw, Settings2, type LucideIcon } from "lucide-react";
import { MorphIcon } from "morphicons/react";
import { ThinkingOrb } from "thinking-orbs";

interface PlayersPanelProps {
  moves?: readonly Move[];
  gameState: GameState;
  message: string;
  stats?: GameStats;
  gameMode?: GameMode;
  aiDifficulty?: AI_DifficultyType;
  roomCode?: string;
  onNewGame?: () => void;
  onExit: () => void;
  /** Opens the one settings surface. Omitted by surfaces with no settings
   *  context of their own (the play-while-you-wait card), which then renders
   *  no gear rather than a dead control. */
  onOpenSettings?: () => void;
  /** Edits the player's own identity. Separate from settings: one is "how the
   *  app behaves", the other is "who is playing". Omitted for an online guest,
   *  whose symbol the host assigns. */
  onEditIdentity?: () => void;
  onAcceptRematch?: () => void;
  onDeclineRematch?: () => void;
  onCancelRematch?: () => void;
  onRequestRematch?: () => void;
  onPauseChange?: (paused: boolean) => void;
  moveSelection?: "picking" | "placed" | null;
  /**
   * True while a mid-game overlay freezes the clock. The countdown ring is a
   * CSS animation, so it kept draining while the numeric timer stood still —
   * the two disagreed for the rest of the turn and the ring read as though
   * the player were burning time they were not.
   */
  paused?: boolean;
}

const formatTime = (ms: number | undefined): number => {
  if (ms === undefined) return 0;
  return Math.max(0, Math.ceil(ms / 1000));
};

const getTimerColor = (seconds: number): string => {
  if (seconds <= 3) return "text-red-700 dark:text-red-400";
  return "text-emerald-700 dark:text-emerald-400";
};

const getGameModeLabel = (mode: string): string => {
  if (mode === GameModes.VS_COMPUTER) return getModeLabel(GameModes.VS_COMPUTER);
  if (mode === GameModes.VS_FRIEND) return getModeLabel(GameModes.VS_FRIEND);
  if (mode === GameModes.ONLINE) return getModeLabel(GameModes.ONLINE);
  return mode.replace("_", " ");
};

const getTimerBorderPath = (width: number, height: number): string => {
  const inset = 1.5;
  const bumpRadius = 24;
  const baseline = 24;
  const cornerRadius = Math.min(30, Math.max(18, width / 7));
  const left = inset;
  const right = width - inset;
  const bottom = height - inset;
  const center = width / 2;

  return [
    `M ${center} ${baseline - bumpRadius}`,
    `A ${bumpRadius} ${bumpRadius} 0 0 1 ${center + bumpRadius} ${baseline}`,
    `H ${right - cornerRadius}`,
    `A ${cornerRadius} ${cornerRadius} 0 0 1 ${right} ${baseline + cornerRadius}`,
    `V ${bottom - cornerRadius}`,
    `A ${cornerRadius} ${cornerRadius} 0 0 1 ${right - cornerRadius} ${bottom}`,
    `H ${left + cornerRadius}`,
    `A ${cornerRadius} ${cornerRadius} 0 0 1 ${left} ${bottom - cornerRadius}`,
    `V ${baseline + cornerRadius}`,
    `A ${cornerRadius} ${cornerRadius} 0 0 1 ${left + cornerRadius} ${baseline}`,
    `H ${center - bumpRadius}`,
    `A ${bumpRadius} ${bumpRadius} 0 0 1 ${center} ${baseline - bumpRadius}`,
  ].join(" ");
};

const HUD_ACTION =
  "size-11 p-0 text-muted-foreground max-sm:h-14 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:flex-col max-sm:gap-1";
const HUD_ACTION_LABEL = "text-xs font-medium leading-none sm:hidden";

export function PlayersPanel({
  moves,
  gameState,
  message,
  stats,
  gameMode,
  aiDifficulty,
  roomCode,
  onNewGame,
  onExit,
  onOpenSettings,
  onEditIdentity,
  onAcceptRematch,
  onDeclineRematch,
  onCancelRematch,
  onRequestRematch,
  onPauseChange,
  paused,
  moveSelection,
}: PlayersPanelProps) {
  // Stored flags + derived read: a fresh game (moveCount 0) must not
  // re-open a confirm stored from the previous game. Resetting via effect
  // trips react-hooks/set-state-in-effect; deriving keeps the reset exact.
  const [showExitStored, setShowExit] = useState(false);
  const [showNewGameStored, setShowNewGame] = useState(false);
  const confirmPauseRef = useRef(false);
  const freshGame = gameState.moveCount === 0;
  const showExit = showExitStored && !freshGame;
  const showNewGame = showNewGameStored && !freshGame;
  const panelRef = useRef<HTMLDivElement>(null);
  const panelSize = usePanelSize(panelRef);
  const playAgainRef = useRef<HTMLButtonElement>(null);
  const terminalStatusRef = useRef<HTMLDivElement>(null);

  // Subscribes so a language switch re-renders the HUD.
  useStrings();
  const isActive =
    gameState.gameStatus === GameStatus.ACTIVE && gameState.winner === null;
  /** The colour of whoever won, or null for a draw: the win surfaces (line,
   *  card, restart tint) all key on it so none of them can wear a colour that
   *  belongs to nobody. */
  const winnerColor = gameState.winner ? gameState.players[gameState.winner].color : null;
  const isGameOver =
    gameState.gameStatus !== GameStatus.ACTIVE || gameState.winner !== null;
  const isTerminal = isGameOver && gameState.gameStatus !== GameStatus.WAITING;
  const isForfeit = gameState.forfeited === true;
  const isOnline = gameMode === GameModes.ONLINE;
  const exitLabel = isOnline ? t("game.leave") : t("game.exit");

  // Confirmations belong to the active round. A host terminal frame can make
  // Confirm close through isActive without calling onCancel, so discard both
  // stored prompts as the round ends or a fresh round starts. Adjusting this
  // state during render avoids the set-state-in-effect cascading render.
  useConfirmReset(isActive, freshGame, () => {
    setShowExit(false);
    setShowNewGame(false);
  });

  // The panel owns only the pause caused by these confirmation sheets. When
  // round state invalidates one, release that pause in the parent as well.
  const onPauseChangeRef = useRef(onPauseChange);
  // The latest handler is assigned in the commit phase, not in the render body
  // (the same fix as board.tsx / F760): a parent that passes a fresh inline
  // callback every render must not make this effect re-run, or its cleanup
  // releases the pause the confirmation is holding.
  useEffect(() => {
    onPauseChangeRef.current = onPauseChange;
  }, [onPauseChange]);

  useEffect(() => {
    if ((!isActive || freshGame) && confirmPauseRef.current) {
      confirmPauseRef.current = false;
      onPauseChangeRef.current?.(false);
    }

    // The transport-error view can unmount this panel while the room stays mounted.
    return () => {
      if (confirmPauseRef.current) {
        confirmPauseRef.current = false;
        onPauseChangeRef.current?.(false);
      }
    };
  }, [freshGame, isActive]);

  useTerminalFocus({
    isOnline,
    isActive,
    isTerminal,
    actionRef: playAgainRef,
    statusRef: terminalStatusRef,
  });

  const { isAITurn, activeLabel, relocating } = useActivePlayer(gameState, moveSelection ?? null);
  const replayShare =
    isTerminal &&
    !isOnline &&
    (gameMode === GameModes.VS_COMPUTER || gameMode === GameModes.VS_FRIEND) &&
    moves !== undefined &&
    moves.length === gameState.moveCount &&
    moves.length <= MAX_REPLAY_MOVES
      ? (() => {
          const states = projectReplayStates(variantOf(gameState), moves);
          const final = states?.[states.length - 1];
          if (!final) return null;
          if (final.board.some((cell, index) => cell !== gameState.board[index])) return null;
          return { variant: variantOf(gameState), moves, gameState };
        })()
      : null;

  // The panel owns only the pause a confirmation sheet causes; arming and
  // releasing it is one fact, so the click and confirm paths share it.
  const setConfirmPause = (paused: boolean) => {
    confirmPauseRef.current = paused;
    onPauseChange?.(paused);
  };

  // A fresh game (moveCount 0) has nothing to confirm either, and `showNewGame`
  // / `showExit` deliberately suppress the dialog for it. Arming the pause here
  // would then strand the game: only the dialog disarms it, so the timer stays
  // frozen and the board stays disabled with no visible pause state.
  const handleNewGameClick = () => {
    if (!onNewGame) return;
    if (isGameOver || freshGame) {
      onNewGame();
      return;
    }
    setShowNewGame(true);
    setConfirmPause(true);
  };

  const handleExitClick = () => {
    if (isGameOver || freshGame) {
      onExit();
      return;
    }
    setShowExit(true);
    setConfirmPause(true);
  };

  const handleExitConfirm = () => {
    setShowExit(false);
    setConfirmPause(false);
    onExit();
  };

  const handleExitCancel = () => {
    setShowExit(false);
    setConfirmPause(false);
  };

  const handleNewGameConfirm = () => {
    setShowNewGame(false);
    setConfirmPause(false);
    onNewGame?.();
  };

  const handleNewGameCancel = () => {
    setShowNewGame(false);
    setConfirmPause(false);
  };

  return (
    <div
      ref={panelRef}
      className={cn(
        // Phones: `contents` dissolves the HUD box so its rows join the game
        // column and order around the board: status on top, players, the
        // board, then the actions in a thumb-reach bar at the bottom edge.
        //
        // z-20: the record breakdown hangs off this box and runs taller than
        // it. While a game is live the HUD is not a stacking context, so the
        // panel's own z-30 beat the board; once it ends the root takes `glass`
        // (isolation: isolate), the whole HUD paints in DOM order, and the
        // board, which comes later, cut off the panel's last rows. Stating the
        // layer here keeps the HUD above the board in both states.
        "relative z-20 w-full px-4 pt-3 pb-4 max-sm:contents sm:rounded-2xl sm:px-5 sm:py-5",
        !isActive && "glass",
      )}
    >
      {isActive && turnDurationOf(gameState) === null && (
        <div
          aria-hidden="true"
          className="glass pointer-events-none !absolute inset-0 !rounded-2xl max-sm:hidden"
        />
      )}
      {isActive && turnDurationOf(gameState) !== null && (
        <TurnTimerOverlay
          gameState={gameState}
          panelSize={panelSize}
          paused={paused}
          duration={turnDurationOf(gameState) ?? TURN_DURATION_MS}
          turnKey={`${gameState.moveCount}-${gameState.currentPlayer}`}
        />
      )}
      {/* z-20, above the z-10 player-card grid: the record breakdown
          popover is anchored in this header and would otherwise be painted
          under the cards, which come later in the DOM at the same level. */}
      <div className="relative z-20 mb-3 flex items-center justify-between gap-2 max-sm:contents sm:mb-3.5">
        <PanelHeading
          isActive={isActive}
          gameMode={gameMode ?? gameState.gameMode}
          stats={stats}
          roomCode={roomCode}
          message={message}
          activeLabel={activeLabel}
          relocating={relocating}
          variantLabel={variantOf(gameState) === GameVariants.MOVE ? t("variant.move") : variantOf(gameState) === GameVariants.SLIDE ? t("variant.slide") : t("variant.vanish")}
        />
        <HudToolbar
          onOpenSettings={onOpenSettings}
          onEditIdentity={onEditIdentity}
          onNewGameClick={onNewGame ? handleNewGameClick : undefined}
          onExitClick={handleExitClick}
          isOnline={isOnline}
          exitLabel={exitLabel}
          isGameOver={isGameOver}
          winnerColor={winnerColor}
          newGameButtonRef={playAgainRef}
        >
          {isActive && (gameMode ?? gameState.gameMode) === GameModes.VS_FRIEND &&
            moves && moves.length > 0 && moves.length === gameState.moveCount &&
            moves.length <= MAX_REPLAY_MOVES && (
              <PlayLinkSendButton
                key={moves.length}
                state={gameState}
                moves={moves}
                className={HUD_ACTION}
              />
            )}
        </HudToolbar>
      </div>

      <PlayerCardGrid
        gameState={gameState}
        isActive={isActive}
        isAITurn={isAITurn}
        aiDifficulty={aiDifficulty}
      />

      {isTerminal && (
        <div
          ref={terminalStatusRef}
          tabIndex={-1}
          className="relative z-10 mt-3 outline-none max-sm:order-3 max-sm:mt-0 max-sm:px-4 max-sm:pt-3"
        >
          {gameState.winner ? (
            <GameEndActions
              headline={
                isForfeit
                  ? t("game.forfeitHeadline")
                  : t("game.winsHeadline", { name: gameState.players[gameState.winner].username || t("game.playerFallback") })
              }
              message={
                isForfeit
                  ? t("game.forfeitMessage", { name: gameState.players[oppositeSymbol(gameState.winner)].username || t("game.playerFallback") })
                  : message
              }
              onAcceptRematch={onAcceptRematch}
              onDeclineRematch={onDeclineRematch}
              onCancelRematch={onCancelRematch}
              onRequestRematch={onRequestRematch}
            />
          ) : (
            <GameEndActions
              headline={t("game.draw")}
              message={message}
              onAcceptRematch={onAcceptRematch}
              onDeclineRematch={onDeclineRematch}
              onCancelRematch={onCancelRematch}
              onRequestRematch={onRequestRematch}
            />
          )}
          {replayShare && (
            <ReplayShareActions
              variant={replayShare.variant}
              moves={replayShare.moves}
              gameState={replayShare.gameState}
            />
          )}
        </div>
      )}

      <ConfirmDialogs
        gameState={gameState}
        showExit={showExit}
        showNewGame={showNewGame}
        isActive={isActive}
        exitLabel={exitLabel}
        isOnline={isOnline}
        onExitConfirm={handleExitConfirm}
        onExitCancel={handleExitCancel}
        onNewGameConfirm={handleNewGameConfirm}
        onNewGameCancel={handleNewGameCancel}
      />
    </div>
  );
}

function useConfirmReset(
  isActive: boolean,
  freshGame: boolean,
  reset: () => void,
) {
  const [previousLifecycle, setPreviousLifecycle] = useState({
    isActive,
    freshGame,
  });
  if (
    previousLifecycle.isActive !== isActive ||
    previousLifecycle.freshGame !== freshGame
  ) {
    setPreviousLifecycle({ isActive, freshGame });
    if (!isActive || freshGame) {
      reset();
    }
  }
}

function useActivePlayer(gameState: GameState, moveSelection: "picking" | "placed" | null) {
  const activePlayer = gameState.players[gameState.currentPlayer];
  const isAITurn = activePlayer.type === PlayerTypes.COMPUTER;
  const relocating = !isAITurn && moveSelection !== null && mustRelocate(gameState);
  const sliding =
    !isAITurn &&
    moveSelection !== null &&
    variantOf(gameState) === GameVariants.SLIDE &&
    gameState.moves[gameState.currentPlayer].length >= gameState.maxMoves;
  const activeLabel = isAITurn
    ? t("game.thinking", { name: activePlayer.username || t("settings.aiFallback") })
    : relocating
      ? moveSelection === "placed"
        ? t("game.movePlace")
        : t("game.movePick")
      : sliding
        ? moveSelection === "placed"
          ? t("game.slidePlace")
          : t("game.slidePick")
        : t("game.turn", { name: activePlayer.username || t("game.playerFallback") });
  return { isAITurn, activeLabel, relocating: relocating || sliding };
}

function usePanelSize(panelRef: RefObject<HTMLDivElement | null>) {
  const [panelSize, setPanelSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const updateSize = () => {
      const { width, height } = panel.getBoundingClientRect();
      setPanelSize((current) =>
        current.width === width && current.height === height
          ? current
          : { width, height },
      );
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [panelRef]);

  return panelSize;
}

function useTerminalFocus({
  isOnline,
  isActive,
  isTerminal,
  actionRef,
  statusRef,
}: {
  isOnline: boolean;
  isActive: boolean;
  isTerminal: boolean;
  actionRef: RefObject<HTMLButtonElement | null>;
  statusRef: RefObject<HTMLDivElement | null>;
}) {
  const wasActiveRef = useRef(isActive);

  useLayoutEffect(() => {
    const becameTerminal = wasActiveRef.current && isTerminal;
    wasActiveRef.current = isActive;
    if (!becameTerminal || isOnline) return;

    const active = document.activeElement;
    if (active instanceof Element) {
      if (
        active.closest(
          'dialog, [role="dialog"], input, select, textarea, [contenteditable="true"]',
        )
      ) {
        return;
      }
      if (active === actionRef.current || statusRef.current?.contains(active)) {
        return;
      }
    }

    (actionRef.current ?? statusRef.current)?.focus({ preventScroll: true });
  }, [isActive, isTerminal, isOnline, actionRef, statusRef]);
}

function TurnTimerOverlay({
  gameState,
  panelSize,
  paused,
  duration,
  turnKey,
}: {
  gameState: GameState;
  panelSize: { width: number; height: number };
  paused?: boolean;
  duration: number;
  turnKey: string;
}) {
  const seconds = formatTime(
    useSyncExternalStore(subscribeTurnTimeRemainingForDisplay, () =>
      getTurnTimeRemainingForDisplay(gameState),
    ),
  );
  return (
    <>
      {/* Phones drop the bump-tab ring and mask: the ring pokes above
          the HUD into the status bar, and the number carries the time. */}
      <div
        aria-hidden="true"
        className="glass pointer-events-none !absolute inset-x-0 -top-3 bottom-0 !rounded-2xl !border-0 max-sm:hidden"
        style={{
          WebkitMaskImage:
            "radial-gradient(circle 24px at 50% 24px, black 99%, transparent 100%), linear-gradient(black 0 0)",
          maskImage:
            "radial-gradient(circle 24px at 50% 24px, black 99%, transparent 100%), linear-gradient(black 0 0)",
          WebkitMaskSize: "100% 48px, 100% calc(100% - 24px)",
          maskSize: "100% 48px, 100% calc(100% - 24px)",
          WebkitMaskPosition: "0 0, 0 24px",
          maskPosition: "0 0, 0 24px",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
        }}
      />
      {panelSize.width > 0 && panelSize.height > 0 && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${panelSize.width} ${panelSize.height + 12}`}
          preserveAspectRatio="none"
          className={cn(
            "pointer-events-none absolute -top-3 left-0 z-[2] h-[calc(100%+0.75rem)] w-full overflow-visible max-sm:hidden",
            getTimerColor(seconds),
          )}
        >
          <path
            d={getTimerBorderPath(panelSize.width, panelSize.height + 12)}
            pathLength={100}
            fill="none"
            stroke="rgb(var(--glass-border) / 0.28)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
          <path
            key={turnKey}
            d={getTimerBorderPath(panelSize.width, panelSize.height + 12)}
            pathLength={100}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeDasharray="100 100"
            strokeLinecap="butt"
            vectorEffect="non-scaling-stroke"
            className="animate-countdown-border"
            style={
              {
                "--timer-duration": `${duration}ms`,
                // Freeze the ring with the clock. `animation-play-state`
                // holds the current offset instead of restarting the
                // animation, so the ring resumes exactly where the
                // number left off.
                animationPlayState: paused ? "paused" : "running",
              } as React.CSSProperties
            }
          />
        </svg>
      )}
      <div
        role="timer"
        aria-label={t("game.timer", { seconds })}
        className={cn(
          "pointer-events-none absolute left-1/2 top-3 z-[3] flex size-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center",
          // On phones the clock is an inline chip above the header, not a
          // disc on the ring, so it does not cover the status line.
          "max-sm:right-4 max-sm:left-auto max-sm:top-[max(0.75rem,var(--inset-top))] max-sm:h-11 max-sm:w-14 max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-lg max-sm:glass-cell",
          getTimerColor(seconds),
        )}
      >
        <span className="font-mono text-base font-bold tabular-nums">
          {seconds}
        </span>
      </div>
    </>
  );
}

interface PanelHeadingProps {
  isActive: boolean;
  gameMode: GameMode;
  stats?: GameStats;
  roomCode?: string;
  message: string;
  activeLabel: string;
  relocating?: boolean;
  variantLabel?: string;
}

function PanelHeading({
  isActive,
  gameMode,
  stats,
  roomCode,
  message,
  activeLabel,
  relocating,
  variantLabel,
}: PanelHeadingProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      className={cn(
        "min-w-0 flex-1 max-sm:order-1 max-sm:flex-none max-sm:px-4 max-sm:pt-[max(0.75rem,var(--inset-top))]",
        // Phones: the mark, then the title over the record, the whole
        // block as tall as the 44px clock beside it so the three line up
        // and the cards below start a full gap clear of the clock.
        "max-sm:grid max-sm:grid-cols-[auto_1fr] max-sm:items-center",
        isActive && "sm:max-w-[calc(50%-2rem)] max-sm:pr-22",
      )}
    >
      <GameMark size="sm" className="sm:hidden max-sm:col-start-1 max-sm:row-span-2 max-sm:mr-3" />
      <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-muted-foreground max-sm:col-start-2 max-sm:gap-y-0 max-sm:text-base max-sm:leading-5">
        <h1
          ref={titleRef}
          tabIndex={-1}
          className="max-sm:basis-full max-sm:text-xl max-sm:font-bold max-sm:leading-6 max-sm:tracking-tight max-sm:text-foreground outline-none"
        >
          {getGameModeLabel(gameMode)}
        </h1>
        <RoomCodeButton roomCode={roomCode} />
        {variantLabel && (
          <span
            className="glass-cell inline-flex min-h-5 items-center rounded-md px-1.5 py-0.5 text-xs font-semibold text-muted-foreground"
            title={t("game.rulesLabel", { variant: variantLabel })}
          >
            {variantLabel}
          </span>
        )}
        <RecordChip stats={stats} gameMode={gameMode} />
      </div>
      {isActive && (
        <div
          role="status"
          className={cn(
            // A peer-supplied notice runs up to PEER_MAX_ERROR_LENGTH (200 chars).
            // `truncate` cut it to a couple of glyphs on a 320px phone, so
            // the player saw what looked like an empty status line. Two
            // clamped lines keep the HUD compact and still carry the start
            // of the message; the full text is announced by the status role.
            "mt-1 line-clamp-2 text-sm max-sm:col-start-2",
            // An explicit status message is alert-worthy; the default
            // turn label is not. Key off message presence, not copy.
            message
              ? "font-medium text-amber-600 dark:text-amber-400"
              : "text-muted-foreground",
            // Phones: the highlighted player card already says whose
            // turn it is, so the default label is screen-reader-only —
            // but not a message or a Move relocate instruction.
            !message && !relocating && "max-sm:sr-only max-sm:mt-0",
          )}
        >
          {message || activeLabel}
        </div>
      )}
    </div>
  );
}

function RoomCodeButton({ roomCode }: { roomCode?: string }) {
  const [copiedRoom, setCopiedRoom] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const copyRoomCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopyError(false);
      setCopiedRoom(true);
      window.setTimeout(() => setCopiedRoom(false), COPY_FLASH_MS);
    } catch {
      // The other two copy affordances on this screen both say when the
      // clipboard refused; this one used to fail silently, leaving the reader
      // pressing a button that appeared to work.
      setCopyError(true);
    }
  };

  if (!roomCode) return null;

  return (
    <button
      type="button"
      onClick={copyRoomCode}
      className="glass-cell inline-flex max-w-40 min-h-11 min-w-0 items-center gap-1 rounded-md px-3 py-1.5 font-mono text-sm font-semibold tracking-wide text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      title={t("game.copyRoomTitle", { code: roomCode })}
      aria-label={t("game.copyRoomAria", { code: roomCode })}
    >
      <span className="sr-only">{t("game.roomCodeSr")}</span>
      <span className="truncate">{roomCode}</span>
      {copiedRoom && (
        <span role="status" aria-live="polite" className="sr-only">
          {t("game.copied")}
        </span>
      )}
      {copyError && (
        <span role="status" aria-live="polite" className="text-sm font-normal normal-case tracking-normal text-destructive">
          {t("online.copyFail")}
        </span>
      )}
      <MorphIcon
        icon={copiedRoom ? CheckIcon : CopyIcon}
        className={`size-3 shrink-0 ${copiedRoom ? "text-emerald-500" : "text-muted-foreground"}`}
        aria-hidden="true"
      />
    </button>
  );
}

function RecordChip({
  stats,
  gameMode,
}: {
  stats?: GameStats;
  gameMode: GameMode;
}) {
  if (!stats || stats.totalGames <= 0) return null;
  const locale = getLocale();
  const winsText = formatWins(stats.wins, locale);
  const lossesText = formatLosses(stats.losses, locale);
  return (
    // The chip and its breakdown share one hover target: the
    // numbers are what someone points at, so they must open it too.
    <RecordBreakdown
      stats={stats}
      gameMode={gameMode}
    >
      <span
        role="status"
        aria-label={t("game.record", { wins: winsText, losses: lossesText })}
        className="font-medium normal-case tracking-normal text-muted-foreground"
      >
        <span className="text-emerald-600 dark:text-emerald-400">{winsText}</span>
        <span className="mx-0.5 text-muted-foreground/50">·</span>
        <span className="text-red-500">{lossesText}</span>
        {stats.currentWinStreak > 1 && (
          <span className="ml-1 inline-flex items-center gap-0.5 text-amber-500">
            · <Flame className="size-3" aria-hidden="true" />
            {stats.currentWinStreak}
          </span>
        )}
        <span className="mx-0.5 text-muted-foreground/50">·</span>
        <span className="text-muted-foreground/70">
          {t("game.bestStreak", { count: stats.bestWinStreak })}
        </span>
      </span>
    </RecordBreakdown>
  );
}

interface HudActionButtonProps {
  icon: LucideIcon;
  label: string;
  ariaLabel: string;
  onClick: () => void;
  className?: string;
  style?: React.CSSProperties;
  buttonRef?: Ref<HTMLButtonElement>;
}

function HudActionButton({
  icon: Icon,
  label,
  ariaLabel,
  onClick,
  className,
  style,
  buttonRef,
}: HudActionButtonProps) {
  return (
    <Button
      ref={buttonRef}
      variant="glass"
      size="sm"
      onClick={onClick}
      aria-label={ariaLabel}
      className={cn(HUD_ACTION, className)}
      style={style}
    >
      <Icon className="size-4 max-sm:size-5" aria-hidden="true" />
      <span className={HUD_ACTION_LABEL}>{label}</span>
    </Button>
  );
}

interface HudToolbarProps {
  children?: React.ReactNode;
  onOpenSettings?: () => void;
  onEditIdentity?: () => void;
  onNewGameClick?: () => void;
  onExitClick: () => void;
  isGameOver: boolean;
  isOnline: boolean;
  exitLabel: string;
  winnerColor: Color | null;
  newGameButtonRef?: Ref<HTMLButtonElement>;
}

function HudToolbar({
  children,
  onOpenSettings,
  onEditIdentity,
  onNewGameClick,
  onExitClick,
  isGameOver,
  isOnline,
  exitLabel,
  winnerColor,
  newGameButtonRef,
}: HudToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label={t("game.actions")}
      className="relative flex shrink-0 justify-end gap-1.5 sm:has-[button:nth-of-type(5)]:gap-1 sm:has-[button:nth-of-type(5)]:[&>button]:w-8 max-sm:order-9 max-sm:mt-auto max-sm:justify-stretch max-sm:gap-2 max-sm:px-4 max-sm:pt-3 max-sm:pb-[max(0.75rem,var(--inset-bottom))]"
    >
      {onOpenSettings && (
        <HudActionButton
          icon={Settings2}
          label={t("settings.open")}
          ariaLabel={t("settings.open")}
          onClick={onOpenSettings}
        />
      )}
      {onEditIdentity && (
        <HudActionButton
          icon={Pencil}
          label={t("game.edit")}
          ariaLabel={t("game.editSettings")}
          onClick={onEditIdentity}
        />
      )}
      {children}
      {onNewGameClick && (
        <HudActionButton
          icon={RotateCcw}
          label={isGameOver ? t("game.again") : t("game.restart")}
          ariaLabel={isGameOver ? t("game.again") : t("game.restartTitle")}
          onClick={onNewGameClick}
          buttonRef={newGameButtonRef}
          className={isGameOver ? "max-sm:font-semibold max-sm:text-foreground" : undefined}
          // Game over: the restart is the next thing a phone player wants,
          // so it takes the win tint in the bar — in the WINNER's colour,
          // like the line and the card. A fixed emerald was a third
          // "someone won" green that belonged to nobody; a draw stays neutral.
          style={
            winnerColor
              ? ({ "--glass-tint": COLOR_RGB[winnerColor], "--glass-alpha": "0.22" } as React.CSSProperties)
              : undefined
          }
        />
      )}
      <HudActionButton
        icon={LogOut}
        label={isOnline ? t("game.leaveConfirm") : t("game.exitConfirm")}
        ariaLabel={exitLabel}
        onClick={onExitClick}
        className="hover:text-red-500"
        style={{ "--glass-sweep-color": "239 68 68" } as React.CSSProperties}
      />
    </div>
  );
}

function PlayerCardGrid({
  gameState,
  isActive,
  isAITurn,
  aiDifficulty,
}: {
  gameState: GameState;
  isActive: boolean;
  isAITurn: boolean;
  aiDifficulty?: AI_DifficultyType;
}) {
  const aiDifficultyLabel = (symbol: PlayerSymbol): string | undefined => {
    if (
      gameState.players[symbol].type !== PlayerTypes.COMPUTER ||
      !aiDifficulty
    ) {
      return undefined;
    }
    if (aiDifficulty === AI_Difficulty.ADAPTIVE) {
      return t("difficulty.adaptive.level", {
        level: gameState.rivalLevel ?? RIVAL_START_LEVEL,
      });
    }
    return getDifficultyLabel(aiDifficulty);
  };
  return (
    <div className="no-touch-select relative z-10 grid grid-cols-2 gap-2.5 max-sm:order-2 max-sm:px-4 max-sm:pt-3">
      <PlayerCard
        playerSymbol={PlayerSymbol.X}
        player={gameState.players[PlayerSymbol.X]}
        isCurrent={gameState.currentPlayer === PlayerSymbol.X && isActive}
        isWinner={gameState.winner === PlayerSymbol.X}
        isForfeit={gameState.forfeited === true}
        isAITurn={isAITurn && gameState.currentPlayer === PlayerSymbol.X && isActive}
        aiDifficultyLabel={aiDifficultyLabel(PlayerSymbol.X)}
      />
      <PlayerCard
        playerSymbol={PlayerSymbol.O}
        player={gameState.players[PlayerSymbol.O]}
        isCurrent={gameState.currentPlayer === PlayerSymbol.O && isActive}
        isWinner={gameState.winner === PlayerSymbol.O}
        isForfeit={gameState.forfeited === true}
        isAITurn={isAITurn && gameState.currentPlayer === PlayerSymbol.O && isActive}
        aiDifficultyLabel={aiDifficultyLabel(PlayerSymbol.O)}
      />
    </div>
  );
}

interface ConfirmDialogsProps {
  gameState: GameState;
  showExit: boolean;
  showNewGame: boolean;
  isActive: boolean;
  exitLabel: string;
  isOnline: boolean;
  onExitConfirm: () => void;
  onExitCancel: () => void;
  onNewGameConfirm: () => void;
  onNewGameCancel: () => void;
}

function ConfirmDialogs({
  gameState,
  showExit,
  showNewGame,
  isActive,
  exitLabel,
  isOnline,
  onExitConfirm,
  onExitCancel,
  onNewGameConfirm,
  onNewGameCancel,
}: ConfirmDialogsProps) {
  const humanPlayer = Object.values(gameState.players).find(
    (p) => p.type !== PlayerTypes.COMPUTER,
  );
  const humanColor = humanPlayer ? COLOR_RGB[humanPlayer.color] : "255 255 255";

  return (
    <>
      <Confirm
        isOpen={showExit && isActive}
        title={exitLabel}
        description={isOnline ? t("game.exitOnlineDesc") : t("game.exitLocalDesc")}
        confirmText={isOnline ? t("game.leaveConfirm") : t("game.exitConfirm")}
        destructive
        playerColor={humanColor}
        onConfirm={onExitConfirm}
        onCancel={onExitCancel}
      />
      <Confirm
        isOpen={showNewGame && isActive}
        title={isActive ? t("game.restartTitle") : t("game.againTitle")}
        confirmText={isActive ? t("game.restart") : t("game.again")}
        playerColor={humanColor}
        onConfirm={onNewGameConfirm}
        onCancel={onNewGameCancel}
      />
    </>
  );
}

const PlayerCard = memo(function PlayerCard({
  playerSymbol,
  player,
  isCurrent,
  isWinner,
  isForfeit,
  isAITurn,
  aiDifficultyLabel,
}: {
  playerSymbol: PlayerSymbol;
  player: GameState["players"][PlayerSymbol];
  isCurrent: boolean;
  isWinner: boolean;
  isForfeit: boolean;
  isAITurn: boolean;
  aiDifficultyLabel?: string;
}) {
  // Own subscription: memo would otherwise hold the old language.
  useStrings();
  const displayName = player.username || t("game.cardPlayer", { symbol: playerSymbol });
  return (
    <div
      role="group"
      aria-label={`${displayName}, ${playerSymbol}, ${getShapeLabel(player.shape)}${aiDifficultyLabel ? `, ${aiDifficultyLabel}` : ""}${isCurrent ? t("game.currentTurn") : ""}${isWinner ? `, ${t("game.winner")}` : ""}`}
      className={cn(
        "flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 transition-colors sm:px-3.5 sm:py-3",
        isCurrent && "border-[rgb(var(--player-color)/0.4)] bg-[rgb(var(--player-color)/0.1)] shadow-sm",
        // The winner is marked in the colour they already own everywhere else
        // on screen. The crown, not the hue, is what says "won" (status is
        // never colour-alone); it arrives with the board's flourish.
        isWinner &&
          "border-[rgb(var(--player-color)/0.55)] bg-[rgb(var(--player-color)/0.18)] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
        !isCurrent && !isWinner && "glass-cell border-white/30 dark:border-white/10",
      )}
      style={{ "--player-color": COLOR_RGB[player.color] } as React.CSSProperties}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg shadow-sm",
          COLOR_MARK_TEXT[player.color],
          COLOR_BG_CLASSES[player.color],
        )}
      >
        <SymbolShapeRenderer shape={player.shape} strokeWidth={10} className="h-4.5 w-4.5" />
      </span>
      <div className="min-w-0 flex-1 text-sm font-semibold leading-tight">
        <span className="inline-block max-w-full max-sm:line-clamp-2 max-sm:break-words sm:truncate landscape-short:line-clamp-2 landscape-short:whitespace-normal landscape-short:break-words">
          {displayName}
        </span>
        {aiDifficultyLabel && (
          // Stacked under the name on phones: "AI (Normal)" is wider than the
          // room a half-width card leaves at 360px, and wrapped as "(Normal" / ")".
          <span className="ml-1 text-xs font-medium text-muted-foreground max-sm:ml-0 max-sm:block max-sm:w-full landscape-short:ml-0 landscape-short:block">
            ({aiDifficultyLabel})
          </span>
        )}
      </div>
      {isWinner && !isForfeit && (
        <Crown
          className="size-4 shrink-0 animate-crown-pop text-[rgb(var(--player-color))]"
          aria-hidden="true"
        />
      )}
      {isCurrent && !isWinner && (
        <ThinkingOrb
          state={isAITurn ? "solving" : "listening"}
          size={20}
          aria-label={isAITurn ? t("game.aiThinking") : t("game.waitingMove")}
          className="shrink-0"
        />
      )}
    </div>
  );
});

interface GameEndActionsProps {
  headline: string | null;
  message: string | null;
  onAcceptRematch?: () => void;
  onDeclineRematch?: () => void;
  onCancelRematch?: () => void;
  onRequestRematch?: () => void;
}

function GameEndActions({
  headline,
  message,
  onAcceptRematch,
  onDeclineRematch,
  onCancelRematch,
  onRequestRematch,
}: GameEndActionsProps) {
  return (
    <div className="flex flex-col gap-1.5 text-center">
      {headline && (
        // The board and the winner's crown already say who won, in that
        // player's own colour. "X wins!" over the top repeated it in words (and
        // in a colour that belonged to nobody), so it is announced rather than
        // printed: assistive technology still gets the sentence.
        <div role="status" className="sr-only">
          {headline}
        </div>
      )}
      {message && (
        <div role="status" className="text-sm text-muted-foreground">
          {message}
        </div>
      )}
      {(onAcceptRematch ||
        onDeclineRematch ||
        onCancelRematch ||
        onRequestRematch) && (
        <div className="mx-auto mt-1 flex flex-wrap items-center justify-center gap-1.5">
          {onCancelRematch && (
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={onCancelRematch}
            >
              {t("game.cancelRematch")}
            </Button>
          )}
          {onDeclineRematch && (
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={onDeclineRematch}
            >
              {t("game.declineRematch")}
            </Button>
          )}
          {onRequestRematch && (
            <Button
              type="button"
              size="sm"
              onClick={onRequestRematch}
            >
              {t("game.rematch")}
            </Button>
          )}
          {onAcceptRematch && (
            <Button
              type="button"
              size="sm"
              onClick={onAcceptRematch}
            >
              {t("game.acceptRematch")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
