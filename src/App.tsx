import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lightbulb, Loader2, Share2 } from "lucide-react";
import { ErrorBoundary } from "@/components/errorBoundary";
import {
  AI_Difficulty,
  AI_MOVE_DELAY_JITTER_MS,
  AI_MOVE_DELAY_MS,
  GameModes,
  GameVariants,
  GameStatus,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
  localIsoDate,
  oppositeColor,
  type GameSetup,
} from "@/game/constants";

import {
  applyMove,
  isGameActive,
  isValidMove,
  makeMove,
  turnDurationOf,
  variantOf,
  type GameState,
} from "@/game/logic";
import { getAIMove } from "@/game/ai";
import { SolverReviewStrip } from "@/components/solverReview";
import { LobbyForm, type LobbyFormPayload } from "@/components/lobby/lobbyForm";
import { ChallengeLinkOffer } from "@/components/lobby/challengeLinkOffer";
import { OnboardingFlow } from "@/components/onboarding/onboardingFlow";
import { BackgroundPattern } from "@/components/backgroundPattern";
import { LocalBoard } from "@/components/game/localBoard";
import { HelpDrawer } from "@/components/game/helpDrawer";
import { PlayersPanel } from "@/components/game/playersPanel";
import { Button } from "@/components/ui/button";
import { PreferencesSheet } from "@/components/lobby/preferencesSheet";
import {
  SettingsSheet,
  type OpponentSettings,
  type PlayerSettings,
  type SettingsTab,
} from "@/components/lobby/playerSettingsSheet";
import { setUpdatePromptGameActive } from "@/components/updatePromptStore";
import { useLocalGame } from "@/hooks/useLocalGame";
import { commitLocalMove } from "@/hooks/localTurnTimer";
import { requestSolutions } from "@/lib/solverClient";
import { useChallenge } from "@/hooks/useChallenge";
import { readChallengeBest, writeChallengeBest } from "@/lib/challengeBest";
import {
  dailyStreak,
  hasSolvedDaily,
  recordDailySolve,
} from "@/lib/dailyPuzzleRecord";
import { dailyPuzzleShareUrl } from "@/lib/dailyPuzzleLink";
import { useGameStats } from "@/hooks/useGameStats";
import { useRecordLocalResult } from "@/hooks/useRecordLocalResult";
import { useDocumentHidden } from "@/hooks/useDocumentHidden";
import { NO_ROOM_INVITE, readRoomInvite } from "@/lib/roomId";
import {
  NO_CHALLENGE_LINK,
  puzzleGameState,
  readChallengeLink,
  type ChallengeLink,
  type PuzzleIdentity,
} from "@/lib/challengeLink";
import {
  clearOnlineSession,
  readOnlineSession,
  type OnlineSession,
} from "@/lib/onlineSession";
import { ONLINE_UNAVAILABLE } from "@/lib/matchmaking";
import {
  clearHostSnapshot,
  loadHostSnapshot,
  type HostSnapshot,
} from "@/lib/hostSnapshot";
import {
  clearLocalGameSnapshot,
  loadLocalGameSnapshot,
  saveLocalGameSnapshot,
  type LocalGameSnapshot,
} from "@/lib/localGameSnapshot";
import { getOrCreateGuestIdentity, saveDisplayName } from "@/lib/identity";
import { shouldShowOnboarding } from "@/lib/onboarding";
import { loadPreferences, savePreferences } from "@/lib/preferences";
import { t, useStrings } from "@/i18n/language";
import { cn } from "@/lib/utils";

const OnlineGameSurface = lazy(() =>
  import("./components/game/onlineGameSurface").then((m) => ({ default: m.OnlineGameSurface })),
);

const REVIEW_BOARD_COLUMN = "max-sm:group-has-[[data-solver-review]]/game:min-h-fit";

const REVIEW_BOARD_FIT = [
  "max-sm:group-has-[[data-solver-review]]/game:flex",
  "max-sm:group-has-[[data-solver-review]]/game:min-h-48",
  "max-sm:group-has-[[data-solver-review]]/game:flex-1",
  "max-sm:group-has-[[data-solver-review]]/game:flex-col",
  "max-sm:group-has-[[data-solver-review]]/game:justify-center",
  "max-sm:group-has-[[data-solver-review]]/game:[container-type:size]",
  "max-sm:group-has-[[data-solver-review]]/game:[--board-max:min(100%,100cqh)]",
  "sm:group-has-[[data-solver-review]]/game:[--board-max:min(100%,calc(100dvh-20.5rem))]",
  "landscape-short:group-has-[[data-solver-review]]/game:[--board-max:min(100%,calc(100dvh-4rem))]",
].join(" ");

type View = "onboarding" | "lobby" | "game";

function resumedGameSetup(session: OnlineSession): GameSetup {
  return {
    displayName: session.displayName,
    color: session.color,
    opponentColor: oppositeColor(session.color),
    playerShape: session.playerShape,
    opponentShape: PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
    gameMode: GameModes.ONLINE,
    variant: GameVariants.VANISH,
    aiDifficulty: AI_Difficulty.NORMAL,
    opponentName: t("lobby.defaultAI"),
    opponentType: PlayerTypes.HUMAN,
    onlineRoomId: session.roomId,
    onlineAction: session.onlineAction,
    resumeRole: session.role,
  };
}

function resumedHostGameSetup(snapshot: HostSnapshot): GameSetup {
  const prefs = loadPreferences();
  const color = prefs.color ?? PLAYER_CONFIG[PlayerSymbol.X].defaultColor;
  return {
    displayName: getOrCreateGuestIdentity().displayName,
    color,
    opponentColor:
      prefs.opponentColor && prefs.opponentColor !== color
        ? prefs.opponentColor
        : oppositeColor(color),
    playerShape:
      prefs.playerShape ?? PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
    opponentShape:
      prefs.opponentShape ?? PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
    gameMode: GameModes.ONLINE,
    variant: variantOf(snapshot.gameState),
    turnDurationMs: turnDurationOf(snapshot.gameState),
    aiDifficulty: prefs.aiDifficulty ?? AI_Difficulty.NORMAL,
    opponentName: prefs.opponentName ?? t("lobby.defaultAI"),
    opponentType: PlayerTypes.HUMAN,
    onlineRoomId: snapshot.roomId,
    onlineAction: "create",
    resumeRole: "host",
  };
}

function puzzleIdentity(): PuzzleIdentity {
  const prefs = loadPreferences();
  const playerColor = prefs.color ?? PLAYER_CONFIG[PlayerSymbol.X].defaultColor;
  const opponentColor =
    prefs.opponentColor && prefs.opponentColor !== playerColor
      ? prefs.opponentColor
      : oppositeColor(playerColor);
  return {
    displayName: getOrCreateGuestIdentity().displayName,
    color: playerColor,
    playerShape:
      prefs.playerShape ?? PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
    opponentName: prefs.opponentName ?? t("lobby.defaultAI"),
    opponentColor,
    opponentShape:
      prefs.opponentShape ?? PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
  };
}

export default function App() {
  const [roomInvite] = useState(() => {
    if (typeof window === "undefined") return NO_ROOM_INVITE;
    return readRoomInvite(window.location.search);
  });
  const [challengeLink] = useState<ChallengeLink>(() => {
    if (typeof window === "undefined") return NO_CHALLENGE_LINK;
    return readChallengeLink(window.location.search);
  });
  const challengeArrived = challengeLink.kind !== "absent";
  const [resumedSession] = useState<OnlineSession | null>(() => {
    if (roomInvite.present || challengeArrived || ONLINE_UNAVAILABLE) return null;
    const session = readOnlineSession();
    return session?.role === "guest" ? session : null;
  });
  const [resumedHost] = useState<HostSnapshot | null>(() => {
    if (roomInvite.present || challengeArrived || ONLINE_UNAVAILABLE || resumedSession) return null;
    const snapshot = loadHostSnapshot();
    return snapshot && snapshot.gameState.gameStatus !== GameStatus.COMPLETED
      ? snapshot
      : null;
  });
  const [resumedLocal, setResumedLocal] = useState<LocalGameSnapshot | null>(() => {
    if (roomInvite.present || challengeArrived || resumedSession || resumedHost) return null;
    return loadLocalGameSnapshot();
  });
  // Decided once, before anything below can create an identity. Someone
  // arriving on an invite link came to join a room, not to be walked through
  // the game; they can replay the tutorial from the lobby's help.
  const [view, setView] = useState<View>(() =>
    resumedSession || resumedHost || resumedLocal
      ? "game"
      : !roomInvite.present && !challengeArrived && shouldShowOnboarding()
        ? "onboarding"
        : "lobby",
  );
  const [onboardingMode, setOnboardingMode] = useState<"first-run" | "replay">("first-run");
  const [config, setConfig] = useState<GameSetup | null>(() =>
    resumedSession
      ? resumedGameSetup(resumedSession)
      : resumedHost
        ? resumedHostGameSetup(resumedHost)
        : resumedLocal
          ? resumedLocal.setup
          : null,
  );
  const [lastOnlineSetup, setLastOnlineSetup] = useState<GameSetup | null>(null);
  const [puzzleGame, setPuzzleGame] = useState<GameState | null>(null);
  const [focusLobbyStart, setFocusLobbyStart] = useState(false);

  useEffect(() => {
    setUpdatePromptGameActive(view === "game");
    return () => setUpdatePromptGameActive(false);
  }, [view]);

  useEffect(() => {
    const kick = () =>
      requestSolutions([GameVariants.VANISH, GameVariants.MOVE, GameVariants.SLIDE]);
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(kick);
      return () => cancelIdleCallback(id);
    }
    const id = window.setTimeout(kick, 0);
    return () => window.clearTimeout(id);
  }, []);

  const handleStart = (payload: LobbyFormPayload) => {
    // `LobbyFormPayload` IS `GameSetup`, so there is nothing to copy across —
    // the eleven-field copy that used to live here is what let the two
    // declarations drift apart.
    setFocusLobbyStart(false);
    setResumedLocal(null);
    setLastOnlineSetup(
      payload.gameMode === GameModes.ONLINE
        ? payload.onlineAction === "quick"
          ? { ...payload, onlineRoomId: "" }
          : payload
        : null,
    );
    setConfig(payload);
    setView("game");
    if (payload.onlineRoomId && typeof window !== "undefined") {
      window.history.replaceState({}, "", window.location.pathname);
    }
  };

  const handlePlayChallenge = useCallback((state: GameState) => {
    setFocusLobbyStart(false);
    setResumedLocal(null);
    setPuzzleGame(puzzleGameState(state, puzzleIdentity()));
    setView("game");
  }, []);

  const handleExit = () => {
    clearOnlineSession();
    clearHostSnapshot();
    clearLocalGameSnapshot();
    setResumedLocal(null);
    setFocusLobbyStart(true);
    setView("lobby");
    setConfig(null);
    setPuzzleGame(null);
  };

  return (
    <main id="main-content" className="relative isolate flex h-dvh w-full items-stretch justify-center overflow-y-auto bg-[image:var(--gradient-light)] dark:bg-[image:var(--gradient-dark)] sm:items-center">
      {/* Living symbol field: canvas layer above the gradient base */}
      <BackgroundPattern />
      {/* Keep the dark scrim below the board; leave the light symbol field clear. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] dark:bg-[image:var(--bg-mask-dark)] dark:max-sm:bg-[image:var(--bg-mask-dark-phone)]"
      />
      {/* Below `sm` this wrapper stretches to the full scrollport so the
          phone game column can take the full height and centre the board in
          what remains. From `sm` up, auto margins restore content-height
          centring for desktop. */}
      <div className="relative z-10 flex w-full justify-center sm:my-auto">
        {view === "onboarding" && (
          <OnboardingFlow
            mode={onboardingMode}
            onExit={() => {
              setFocusLobbyStart(false);
              setView("lobby");
            }}
          />
        )}
        {view === "lobby" && (
          <div className="flex w-full max-w-md flex-col gap-3 max-sm:h-full">
            <ChallengeLinkOffer link={challengeLink} onPlay={handlePlayChallenge} />
            <div className="flex min-h-0 flex-1 flex-col">
              <LobbyForm
                roomInvite={roomInvite}
                initialOnlineSetup={lastOnlineSetup}
                onStart={handleStart}
                autoFocusStart={focusLobbyStart}
                onReplayTutorial={() => {
                  setOnboardingMode("replay");
                  setView("onboarding");
                }}
              />
            </div>
          </div>
        )}
        {view === "game" && puzzleGame && (
          <ErrorBoundary>
            <PuzzleGameSurface state={puzzleGame} onExit={handleExit} />
          </ErrorBoundary>
        )}
        {view === "game" && config && (
          <ErrorBoundary>
            <Suspense fallback={<GameSurfaceFallback />}>
              <GameView
                key={`${config.gameMode}:${config.displayName}:${config.opponentName}:${config.onlineRoomId}`}
                config={config}
                resumeLocal={resumedLocal}
                onExit={handleExit}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
    </main>
  );
}

function GameView({
  config,
  resumeLocal,
  onExit,
}: {
  config: GameSetup;
  resumeLocal?: LocalGameSnapshot | null;
  onExit: () => void;
}) {
  const isOnline = config.gameMode === GameModes.ONLINE;

  if (!isOnline) {
    return (
      <LocalGameSurface
        config={config}
        resumeLocal={resumeLocal}
        onExit={onExit}
      />
    );
  }
  return (
    <OnlineGameSurface
      config={{
        displayName: config.displayName,
        color: config.color,
        playerShape: config.playerShape,
        gameMode: GameModes.ONLINE,
        variant: config.variant,
        turnDurationMs: config.turnDurationMs,
        onlineRoomId: config.onlineRoomId,
        onlineAction: config.onlineAction,
        resumeRole: config.resumeRole,
      }}
      onExit={onExit}
    />
  );
}

function LocalGameSurface({
  config,
  resumeLocal,
  onExit,
}: {
  config: GameSetup;
  resumeLocal?: LocalGameSnapshot | null;
  onExit: () => void;
}) {
  const [playerSettings, setPlayerSettings] = useState<PlayerSettings>({
    displayName: config.displayName,
    color: config.color,
    playerShape: config.playerShape,
  });
  const [opponentSettings, setOpponentSettings] = useState<OpponentSettings>({
    opponentName: config.opponentName,
    opponentColor: config.opponentColor,
    opponentShape: config.opponentShape,
    opponentType: config.opponentType,
    aiDifficulty: config.aiDifficulty,
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("player");
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);

  // Settings edits made mid-game persist like lobby edits do, so the next
  // match reopens with the same setup.
  const handlePlayerSettingsChange = useCallback(
    (next: PlayerSettings) => {
      const nextOpponentColor =
        config.gameMode === GameModes.VS_COMPUTER
          ? oppositeColor(next.color)
          : config.gameMode === GameModes.VS_FRIEND &&
              next.color === opponentSettings.opponentColor
            ? playerSettings.color
            : opponentSettings.opponentColor;
      setPlayerSettings(next);
      setOpponentSettings({ ...opponentSettings, opponentColor: nextOpponentColor });
      saveDisplayName(next.displayName);
      savePreferences({
        color: next.color,
        playerShape: next.playerShape,
        opponentColor: nextOpponentColor,
      });
    },
    [config.gameMode, opponentSettings, playerSettings.color],
  );
  const handleOpponentSettingsChange = useCallback(
    (next: OpponentSettings) => {
      const nextPlayerColor =
        next.opponentColor === playerSettings.color
          ? opponentSettings.opponentColor
          : playerSettings.color;
      setOpponentSettings(next);
      setPlayerSettings({ ...playerSettings, color: nextPlayerColor });
      savePreferences({
        color: nextPlayerColor,
        opponentName: next.opponentName,
        opponentColor: next.opponentColor,
        opponentShape: next.opponentShape,
        aiDifficulty: next.aiDifficulty,
      });
    },
    [opponentSettings.opponentColor, playerSettings],
  );

  const input = useMemo(
    () => ({
      gameMode: config.gameMode as typeof GameModes.VS_COMPUTER | typeof GameModes.VS_FRIEND,
      playerName: playerSettings.displayName,
      opponentName: opponentSettings.opponentName,
      playerColor: playerSettings.color,
      opponentColor: opponentSettings.opponentColor,
      playerShape: playerSettings.playerShape,
      opponentShape: opponentSettings.opponentShape,
      aiDifficulty: opponentSettings.aiDifficulty,
      opponentType: opponentSettings.opponentType,
      variant: config.variant,
      challenge: config.challenge,
      dailyPuzzle: config.dailyPuzzle,
      turnDurationMs: config.turnDurationMs,
      resume: resumeLocal,
    }),
    [
      config.gameMode,
      playerSettings.displayName,
      playerSettings.color,
      playerSettings.playerShape,
      opponentSettings.opponentName,
      opponentSettings.opponentColor,
      opponentSettings.opponentShape,
      opponentSettings.aiDifficulty,
      opponentSettings.opponentType,
      config.variant,
      config.challenge,
      config.dailyPuzzle,
      config.turnDurationMs,
      resumeLocal,
    ],
  );
  // The local game's status line renders from `gameState.turnNotice` (see
  // the StatusLine below), so the hook returns no message of its own.
  const { gameState, humanSymbol, handleCellClick, handleReset, exit, setPaused, paused, selectableIndices, selectedIndex, cancelSelection, targetIndices } = useLocalGame(input);
  const gameStats = useGameStats();
  const { stats } = gameStats;
  useRecordLocalResult(gameState, humanSymbol, gameStats);
  const challenge = useChallenge(gameState, config.challenge === true);

  useEffect(() => {
    if (gameState.gameStatus === GameStatus.ACTIVE && gameState.moveCount > 0) {
      saveLocalGameSnapshot({
        version: 1,
        savedAtIso: localIsoDate(),
        setup: config,
        humanSymbol,
        gameState,
      });
    } else {
      clearLocalGameSnapshot();
    }
  }, [config, gameState, humanSymbol]);

  const challengeWon =
    config.challenge === true &&
    gameState.winner !== null &&
    gameState.winner === humanSymbol &&
    challenge?.assisted === false;
  const challengeXMoves = Math.ceil(gameState.moveCount / 2);
  useEffect(() => {
    if (!challengeWon) return;
    const prev = readChallengeBest();
    if (prev === null || challengeXMoves < prev) writeChallengeBest(challengeXMoves);
  }, [challengeWon, challengeXMoves]);

  const isDailyPuzzle = config.challenge === true && config.dailyPuzzle === true;
  const dailyWon = challengeWon && config.dailyPuzzle === true;
  useEffect(() => {
    if (!dailyWon) return;
    recordDailySolve(localIsoDate());
  }, [dailyWon]);

  const dailyToday = isDailyPuzzle ? localIsoDate() : null;
  const dailyRecorded = dailyToday !== null && hasSolvedDaily(dailyToday);
  const dailyStreakCount =
    dailyToday === null
      ? 0
      : dailyStreak(dailyToday) + (dailyWon && !dailyRecorded ? 1 : 0);

  let challengeMessage: string | null = null;
  if (config.challenge === true && gameState.winner !== null) {
    if (gameState.winner !== humanSymbol) {
      challengeMessage = t("challenge.held");
    } else if (challenge?.assisted) {
      challengeMessage = isDailyPuzzle
        ? t("daily.solvedAssisted")
        : t("challenge.solvedAssisted");
    } else if (isDailyPuzzle) {
      challengeMessage = t("daily.solved", { streak: dailyStreakCount });
    } else {
      const prev = readChallengeBest();
      const best = prev === null ? challengeXMoves : Math.min(prev, challengeXMoves);
      challengeMessage = t("challenge.solved", { count: challengeXMoves, best });
    }
  }

  const canShareDaily =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  const showDailyShare =
    isDailyPuzzle && gameState.winner !== null && canShareDaily;
  const onShareDaily = async () => {
    if (dailyToday === null) return;
    try {
      await navigator.share({
        title: t("daily.shareTitle"),
        text: t("daily.shareText", {
          date: dailyToday,
          streak: dailyStreakCount,
        }),
        url: dailyPuzzleShareUrl(
          dailyToday,
          window.location.origin,
          window.location.pathname,
        ),
      });
    } catch {
      return;
    }
  };

  const [panelPaused, setPanelPaused] = useState(false);
  const hidden = useDocumentHidden();

  useEffect(() => {
    setPaused(settingsOpen || preferencesOpen || howToPlayOpen || panelPaused || hidden);
  }, [settingsOpen, preferencesOpen, howToPlayOpen, panelPaused, hidden, setPaused]);

  return (
    // Portrait stacks HUD above board. A short landscape phone (~667x375)
    // cannot: stacking leaves the board wider than the screen is tall, so
    // the player scrolls to find the bottom row against a 10s clock. Once
    // the viewport is wider than it is tall the column lays out side by
    // side instead, which is the wide axis finally being used.
    <div className="group/game relative flex h-full w-full max-w-md flex-col items-stretch gap-2 sm:h-auto sm:gap-3 landscape-short:max-w-3xl landscape-short:flex-row landscape-short:items-start">
      <div className="max-sm:contents landscape-short:min-w-0 landscape-short:flex-1">
        <PlayersPanel
          gameState={gameState}
          stats={stats}
          gameMode={config.gameMode}
          // F578, same contract as the stats context above: the card shows
          // the tier the running game was created at, not the live selection.
          aiDifficulty={
            config.gameMode === GameModes.VS_COMPUTER
              ? gameState.aiDifficulty
              : undefined
          }
          message={challengeMessage ?? gameState.turnNotice ?? ""}
          moveSelection={selectedIndex !== null ? "placed" : selectableIndices.length > 0 ? "picking" : null}
          onNewGame={handleReset}
          onExit={() => {
            exit();
            onExit();
          }}
          onOpenSettings={() => setPreferencesOpen(true)}
          onEditIdentity={() => {
            setSettingsTab("player");
            setSettingsOpen(true);
          }}
          onPauseChange={(panelPause) => {
            setPanelPaused(panelPause);
            setPaused(settingsOpen || preferencesOpen || howToPlayOpen || panelPause || hidden);
          }}
          paused={paused}
        />
        {showDailyShare && (
          <div className="flex justify-center max-sm:order-4 max-sm:px-4 sm:mt-3">
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={onShareDaily}
              className="w-full max-w-md max-sm:h-12 max-sm:text-sm sm:w-auto"
            >
              <Share2 className="size-3.5" aria-hidden="true" />
              {t("online.share")}
            </Button>
          </div>
        )}
        <SolverReviewStrip gameState={gameState} resumed={Boolean(resumeLocal)} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col justify-center max-sm:order-5 landscape-short:min-w-0 landscape-short:flex-1", REVIEW_BOARD_COLUMN)}>
        {challenge && (
          <ChallengeStrip
            started={gameState.moves[PlayerSymbol.X].length > 0}
            forced={challenge.forced}
            movesLeft={challenge.movesLeft}
            hintEnabled={challenge.hintEnabled}
            gameOver={gameState.winner !== null}
            onHint={challenge.requestHint}
          />
        )}
        <div className={REVIEW_BOARD_FIT}>
          <LocalBoard
            gameState={gameState}
            paused={paused}
            onCellClick={handleCellClick}
            selectableIndices={selectableIndices}
            selectedIndex={selectedIndex}
            targetIndices={targetIndices}
            targetsAreSlides={variantOf(gameState) === GameVariants.SLIDE}
            hintIndex={challenge?.hintIndex ?? null}
            onCancelSelection={cancelSelection}
          />
        </div>
      </div>
      <HelpDrawer
        inline
        isOpen={howToPlayOpen}
        onClose={() => setHowToPlayOpen(false)}
        turnDurationMs={turnDurationOf(gameState)}
      />
      <SettingsSheet
        isOpen={settingsOpen}
        gameMode={config.gameMode as typeof GameModes.VS_COMPUTER | typeof GameModes.VS_FRIEND}
        tab={settingsTab}
        onTabChange={setSettingsTab}
        player={playerSettings}
        opponent={opponentSettings}
        onPlayerChange={handlePlayerSettingsChange}
        onOpponentChange={handleOpponentSettingsChange}
        onClose={() => setSettingsOpen(false)}
      />

      <PreferencesSheet
        isOpen={preferencesOpen}
        onClose={() => setPreferencesOpen(false)}
        onHowToPlay={() => {
          setPreferencesOpen(false);
          setHowToPlayOpen(true);
        }}
      />
    </div>
  );
}

function ChallengeStrip({
  started,
  forced,
  movesLeft,
  hintEnabled,
  gameOver,
  onHint,
}: {
  started: boolean;
  forced: boolean;
  movesLeft: number;
  hintEnabled: boolean;
  gameOver: boolean;
  onHint: () => void;
}) {
  useStrings();
  return (
    <div className="mx-auto w-full max-w-md max-sm:px-4">
      <div className="mx-auto mb-2 flex w-full max-w-[var(--board-max)] items-center justify-between gap-2">
      <span role="status" className="text-xs font-medium text-muted-foreground">
        {!started ? "" : forced ? t("challenge.forcedWin", { count: movesLeft }) : t("challenge.slipped")}
      </span>
      <button
        type="button"
        onClick={onHint}
        disabled={!hintEnabled || gameOver}
        className="glass-interactive inline-flex items-center gap-1.5 rounded-lg border border-black/10 px-2.5 py-1.5 text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10"
      >
        <Lightbulb className="size-3.5 text-amber-500" aria-hidden="true" />
        {t("challenge.hint")}
      </button>
      </div>
    </div>
  );
}

// Skeleton of the game surface (players panel + board well) shown while the
// lazy online chunk loads. Mirrors the real layout so the swap doesn't shift,
// and uses the app's loading vocabulary — glass-cell placeholders with the
// pulse-slow token plus the Loader2 spinner used on every other busy surface.
function GameSurfaceFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="relative flex w-full max-w-md flex-col items-stretch gap-2 sm:gap-3"
    >
      {/* Players panel skeleton */}
      <div
        aria-hidden="true"
        className="glass w-full rounded-2xl px-4 py-4 sm:px-5 sm:py-5"
      >
        <div className="mb-3 flex items-center justify-between gap-2 sm:mb-3.5">
          <div className="flex flex-col gap-1.5">
            <div className="h-3 w-16 rounded-md bg-muted-foreground/15 animate-pulse-slow" />
            <div className="h-3.5 w-28 rounded-md bg-muted-foreground/15 animate-pulse-slow" />
          </div>
          <div className="flex gap-1.5">
            <div className="size-9 rounded-lg bg-muted-foreground/15 animate-pulse-slow sm:size-10" />
            <div className="size-9 rounded-lg bg-muted-foreground/15 animate-pulse-slow sm:size-10" />
            <div className="size-9 rounded-lg bg-muted-foreground/15 animate-pulse-slow sm:size-10" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="glass-cell h-[52px] rounded-xl animate-pulse-slow sm:h-14" />
          <div className="glass-cell h-[52px] rounded-xl animate-pulse-slow sm:h-14" />
        </div>
      </div>
      {/* Board well skeleton — same shell as Board so dimensions match */}
      <div
        aria-hidden="true"
        className="glass-well relative mx-auto aspect-square w-full rounded-2xl p-2.5 sm:p-3.5"
      >
        <div className="grid h-full w-full grid-rows-3 gap-1.5 sm:gap-2">
          {[0, 1, 2].map((row) => (
            <div key={row} className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {[0, 1, 2].map((col) => (
                <div
                  key={col}
                  className="glass-cell rounded-xl animate-pulse-slow"
                />
              ))}
            </div>
          ))}
        </div>
        <div className="absolute inset-0 grid place-items-center">
          <span className="glass inline-flex items-center gap-1.5 px-4 py-3 text-sm text-muted-foreground">
            <Loader2
              className="size-4 animate-spin text-[rgb(var(--player-color))]"
              aria-hidden="true"
            />
            {t("app.loading")}
          </span>
        </div>
      </div>
    </div>
  );
}

function usePuzzleGame(initialState: GameState) {
  const [gameState, setGameState] = useState(initialState);
  const [paused, setPausedState] = useState(false);
  const pausedRef = useRef(false);
  const aiTimeoutRef = useRef<number | null>(null);
  const gameStateRef = useRef(gameState);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  const setPaused = useCallback((target: boolean) => {
    if (pausedRef.current === target) return;
    pausedRef.current = target;
    setPausedState(target);
  }, []);

  const handleCellClick = useCallback((index: number) => {
    if (pausedRef.current) return;
    setGameState((prev) => {
      if (prev.players[prev.currentPlayer].type === PlayerTypes.COMPUTER) return prev;
      if (!isValidMove(prev, index, prev.currentPlayer)) return prev;
      return makeMove(prev, index) ?? prev;
    });
  }, []);

  const handleReset = useCallback(() => {
    if (aiTimeoutRef.current !== null) {
      window.clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    setGameState(initialState);
  }, [initialState]);

  const currentPlayerType = gameState.players[gameState.currentPlayer].type;

  useEffect(() => {
    if (
      !paused &&
      gameState.gameStatus === GameStatus.ACTIVE &&
      currentPlayerType === PlayerTypes.COMPUTER
    ) {
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
      }
      const scheduledSymbol = gameState.currentPlayer;
      aiTimeoutRef.current = window.setTimeout(() => {
        const prev = gameStateRef.current;
        if (!isGameActive(prev)) return;
        if (prev.currentPlayer !== scheduledSymbol) return;
        if (prev.players[prev.currentPlayer].type !== PlayerTypes.COMPUTER) return;
        const move = getAIMove(
          prev,
          prev.aiDifficulty ?? AI_Difficulty.MASTER,
          scheduledSymbol,
        );
        if (move === null) return;
        const next = applyMove(prev, move);
        if (!next) return;
        commitLocalMove({ setGameState }, prev, next, (cur) => {
          if (!isGameActive(cur)) return cur;
          if (cur.currentPlayer !== scheduledSymbol) return cur;
          if (cur.players[cur.currentPlayer].type !== PlayerTypes.COMPUTER) return cur;
          return applyMove(cur, move) ?? cur;
        });
      }, AI_MOVE_DELAY_MS + Math.random() * AI_MOVE_DELAY_JITTER_MS);
    }
    return () => {
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
    };
  }, [
    gameState.currentPlayer,
    gameState.gameStatus,
    gameState.winner,
    gameState.moveCount,
    currentPlayerType,
    paused,
  ]);

  useEffect(
    () => () => {
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
      }
    },
    [],
  );

  return { gameState, handleCellClick, handleReset, setPaused, paused };
}

function PuzzleGameSurface({
  state,
  onExit,
}: {
  state: GameState;
  onExit: () => void;
}) {
  const { gameState, handleCellClick, handleReset, setPaused, paused } =
    usePuzzleGame(state);
  const [panelPaused, setPanelPaused] = useState(false);
  const hidden = useDocumentHidden();

  useEffect(() => {
    setPaused(panelPaused || hidden);
  }, [panelPaused, hidden, setPaused]);

  return (
    <div className="group/game relative flex h-full w-full max-w-md flex-col items-stretch gap-2 sm:h-auto sm:gap-3 landscape-short:max-w-3xl landscape-short:flex-row landscape-short:items-start">
      <div className="max-sm:contents landscape-short:min-w-0 landscape-short:flex-1">
        <PlayersPanel
          gameState={gameState}
          message={gameState.turnNotice ?? ""}
          gameMode={GameModes.VS_COMPUTER}
          aiDifficulty={gameState.aiDifficulty}
          onNewGame={handleReset}
          onExit={onExit}
          onPauseChange={setPanelPaused}
          paused={paused}
        />
        <SolverReviewStrip gameState={gameState} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col justify-center max-sm:order-5 landscape-short:min-w-0 landscape-short:flex-1", REVIEW_BOARD_COLUMN)}>
        <div className={REVIEW_BOARD_FIT}>
          <LocalBoard gameState={gameState} paused={paused} onCellClick={handleCellClick} />
        </div>
      </div>
    </div>
  );
}
