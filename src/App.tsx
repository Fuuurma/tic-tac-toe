import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { ErrorBoundary } from "@/components/errorBoundary";
import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  GameStatus,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
  TURN_DURATION_MS,
  localIsoDate,
  oppositeColor,
  type GameSetup,
  type SymbolShape,
} from "@/game/constants";

import {
  freshGameState,
  turnDurationOf,
  variantOf,
  type GameState,
  type Move,
} from "@/game/logic";
import {
  RIVAL_MAX_LEVEL,
  RIVAL_MIN_LEVEL,
  RIVAL_START_LEVEL,
  nextRivalLevel,
} from "@/game/rival";
import type { LobbyFormPayload } from "@/components/lobby/lobbyForm";
import { ChallengeLinkOffer } from "@/components/lobby/challengeLinkOffer";
import { LocalBoard } from "@/components/game/localBoard";
import { InstallHint } from "@/components/installHint";
import { PlayersPanel } from "@/components/game/playersPanel";
import { ShareBoardButton } from "@/components/shareBoardButton";
import type { OpponentSettings, SettingsTab } from "@/components/lobby/lobbyForm";
import type { PlayerSettings } from "@/game/constants";
import { setUpdatePromptGameActive } from "@/components/updatePromptStore";
import { useLocalGame } from "@/hooks/useLocalGame";
import {
  idlePrefetchVariants,
  mountRequestVariants,
  requestSolutions,
} from "@/lib/solverClient";
import { useSolverReady } from "@/hooks/useSolverReady";
import { readChallengeBest, writeChallengeBest } from "@/lib/challengeBest";
import {
  dailyStreak,
  hasSolvedDaily,
  recordDailySolve,
} from "@/lib/dailyPuzzleRecord";
import { dailyPuzzleShareUrl } from "@/lib/dailyPuzzleLink";
import { useGameStats } from "@/hooks/useGameStats";
import { useRecordGauntletResult } from "@/hooks/useRecordGauntletResult";
import { useRecordLocalResult } from "@/hooks/useRecordLocalResult";
import { useRecordMatchArchive } from "@/hooks/useRecordMatchArchive";
import { useDocumentHidden } from "@/hooks/useDocumentHidden";
import { NO_ROOM_INVITE, readRoomInvite } from "@/lib/roomId";
import {
  NO_CHALLENGE_LINK,
  puzzleGameState,
  readChallengeLink,
  type ChallengeLink,
  type PuzzleIdentity,
} from "@/lib/challengeLink";
import { encodeMoveLink, NO_PLAY_LINK, readPlayLink } from "@/lib/moveLink";
import { NO_REPLAY_LINK, readReplayLink } from "@/lib/replayLink";
import {
  replayForArchivedMatch,
  type ArchivedMatch,
  type ArchivedMatchReplay,
} from "@/lib/matchHistory";
import { ReplayLinkNotice } from "@/components/lobby/replayLinkNotice";
import {
  classifyBootRoute,
  preferencesIdentity,
  type PreferencesIdentity,
} from "@/lib/bootRoute";
import {
  clearOnlineSession,
  isExpiredOnlineSessionStored,
  readOnlineSession,
  type OnlineSession,
} from "@/lib/onlineSession";
import { ONLINE_UNAVAILABLE } from "@/lib/matchmaking";
import {
  clearHostSnapshot,
  isExpiredHostSnapshotStored,
  loadHostSnapshot,
  type HostSnapshot,
} from "@/lib/hostSnapshot";
import {
  clearLocalGameSnapshot,
  loadLocalGameSnapshot,
  saveLocalGameSnapshot,
  saveLocalGameSnapshotOnDisplayTicks,
  type LocalGameSnapshot,
} from "@/lib/localGameSnapshot";
import { getOrCreateGuestIdentity, saveDisplayName } from "@/lib/identity";
import { shouldShowOnboarding } from "@/lib/onboarding";
import { loadPreferences, savePreferences } from "@/lib/preferences";
import { landingVariantFromSearch } from "@/lib/variantLanding";
import { t } from "@/i18n/language";

const OnlineGameSurface = lazy(() =>
  import("./components/game/onlineGameSurface").then((m) => ({ default: m.OnlineGameSurface })),
);
const DuelResult = lazy(() =>
  import("./components/duelResult").then((m) => ({ default: m.DuelResult })),
);
const HelpDrawer = lazy(() =>
  import("./components/game/helpDrawer").then((m) => ({ default: m.HelpDrawer })),
);
const ReplayTheater = lazy(() =>
  import("./components/game/replayTheater").then((m) => ({ default: m.ReplayTheater })),
);
const PreferencesSheet = lazy(() =>
  import("./components/lobby/preferencesSheet").then((m) => ({ default: m.PreferencesSheet })),
);
const SettingsSheet = lazy(() =>
  import("./components/lobby/playerSettingsSheet").then((m) => ({ default: m.SettingsSheet })),
);

let lobbyFormModule: typeof import("./components/lobby/lobbyForm") | null = null;
let onboardingFlowModule: typeof import("./components/onboarding/onboardingFlow") | null = null;
if (import.meta.env.MODE === "test") {
  [lobbyFormModule, onboardingFlowModule] = await Promise.all([
    import("./components/lobby/lobbyForm"),
    import("./components/onboarding/onboardingFlow"),
  ]);
}

const LobbyForm = import.meta.env.MODE === "test" && lobbyFormModule
  ? lobbyFormModule.LobbyForm
  : lazy(() => import("./components/lobby/lobbyForm").then((m) => ({ default: m.LobbyForm })));
const OnboardingFlow = import.meta.env.MODE === "test" && onboardingFlowModule
  ? onboardingFlowModule.OnboardingFlow
  : lazy(() => import("./components/onboarding/onboardingFlow").then((m) => ({ default: m.OnboardingFlow })));
const BackgroundPattern = lazy(() =>
  import("./components/backgroundPattern").then((m) => ({ default: m.BackgroundPattern })),
);
const ReplayShareActions = lazy(() =>
  import("./components/game/replayShareActions").then((m) => ({ default: m.ReplayShareActions })),
);

type View = "onboarding" | "lobby" | "game" | "replay";

type RoundSetup = GameSetup & {
  seededMoves?: Move[];
  resumedOpponentIdentity?: {
    username?: string;
    shape?: SymbolShape;
  };
};

const NO_RECORD_STATE = freshGameState();

function resumedGameSetup(session: OnlineSession): RoundSetup {
  return {
    displayName: session.displayName,
    color: session.color,
    opponentColor: oppositeColor(session.color),
    playerShape: session.playerShape,
    opponentShape:
      session.opponentShape ?? PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
    gameMode: GameModes.ONLINE,
    variant: GameVariants.VANISH,
    aiDifficulty: AI_Difficulty.NORMAL,
    opponentName: session.opponentName ?? t("lobby.defaultAI"),
    opponentType: PlayerTypes.HUMAN,
    resumedOpponentIdentity: {
      username: session.opponentName,
      shape: session.opponentShape,
    },
    onlineRoomId: session.roomId,
    onlineAction: session.onlineAction,
    resumeRole: session.role,
  };
}

function prefsIdentity(): PreferencesIdentity {
  const prefs = loadPreferences();
  return preferencesIdentity({
    displayName: getOrCreateGuestIdentity().displayName,
    defaultOpponentName: t("lobby.defaultAI"),
    color: prefs.color,
    opponentColor: prefs.opponentColor,
    playerShape: prefs.playerShape,
    opponentShape: prefs.opponentShape,
    opponentName: prefs.opponentName,
    aiDifficulty: prefs.aiDifficulty,
  });
}

function resumedHostGameSetup(
  snapshot: HostSnapshot,
  onlineAction: "create" | "quick",
): GameSetup {
  const identity = prefsIdentity();
  return {
    displayName: identity.displayName,
    color: identity.color,
    opponentColor: identity.opponentColor,
    playerShape: identity.playerShape,
    opponentShape: identity.opponentShape,
    gameMode: GameModes.ONLINE,
    variant: variantOf(snapshot.gameState),
    turnDurationMs: turnDurationOf(snapshot.gameState),
    aiDifficulty: identity.aiDifficulty,
    opponentName: identity.opponentName,
    opponentType: PlayerTypes.HUMAN,
    onlineRoomId: snapshot.roomId,
    onlineAction,
    resumeRole: "host",
  };
}

function puzzleIdentity(): PuzzleIdentity {
  const identity = prefsIdentity();
  return {
    displayName: identity.displayName,
    color: identity.color,
    playerShape: identity.playerShape,
    opponentName: identity.opponentName,
    opponentColor: identity.opponentColor,
    opponentShape: identity.opponentShape,
  };
}

function useDeferredReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(() => setReady(true));
      return () => cancelIdleCallback(id);
    }
    const id = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(id);
  }, []);
  return ready;
}

export default function App() {
  const [challengeSearch] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.location.search;
  });
  const [challengeLink, setChallengeLink] = useState<ChallengeLink>(() =>
    readChallengeLink(challengeSearch),
  );
  const challengeArrived = challengeLink.kind !== "absent";
  const solverReady = useSolverReady(
    GameVariants.VANISH,
    mountRequestVariants({ challengeArrived }).includes(GameVariants.VANISH),
  );
  const challengePending = challengeArrived && !solverReady;
  const [solverWasReady, setSolverWasReady] = useState(solverReady);
  if (solverReady !== solverWasReady) {
    setSolverWasReady(solverReady);
    setChallengeLink(readChallengeLink(challengeSearch));
  }
  const [boot] = useState(() => {
    const hasExpiredOnlineResume =
      isExpiredOnlineSessionStored() || isExpiredHostSnapshotStored();
    const route = classifyBootRoute({
      search: challengeSearch,
      solverReady,
      onlineAvailable: !ONLINE_UNAVAILABLE,
      hasExpiredOnlineResume,
      readRoomInvite,
      readChallengeLink,
      readPlayLink,
      readReplayLink,
      readOnlineSession,
      loadHostSnapshot,
      loadLocalGameSnapshot,
      shouldShowOnboarding,
    });
    if (route.kind === "lobby" || route.kind === "onboarding") {
      const landingVariant = landingVariantFromSearch(challengeSearch);
      if (landingVariant !== null) {
        savePreferences({ variant: landingVariant });
      }
    }
    return route;
  });
  const roomInvite =
    boot.kind === "room-invite" || boot.kind === "challenge" || boot.kind === "play-link" || boot.kind === "replay-link"
      ? boot.roomInvite
      : NO_ROOM_INVITE;
  const playLink =
    boot.kind === "room-invite" || boot.kind === "challenge" || boot.kind === "play-link" || boot.kind === "replay-link"
      ? boot.playLink
      : NO_PLAY_LINK;
  const replayLink =
    boot.kind === "room-invite" || boot.kind === "challenge" || boot.kind === "play-link" || boot.kind === "replay-link"
      ? boot.replayLink
      : NO_REPLAY_LINK;
  const resumedSession = boot.kind === "resume-guest" ? boot.session : null;
  const resumedHostRoute = boot.kind === "resume-host" ? boot : null;
  const [resumedLocal, setResumedLocal] = useState<LocalGameSnapshot | null>(() =>
    boot.kind === "resume-local" ? boot.localSnapshot : null,
  );
  // Decided once, before anything below can create an identity. Someone
  // arriving on an invite link came to join a room, not to be walked through
  // the game; they can replay the tutorial from the lobby's help.
  const [view, setView] = useState<View>(() =>
    boot.kind === "resume-guest" || boot.kind === "resume-host" || boot.kind === "resume-local"
      ? "game"
      : boot.kind === "replay-link"
        ? replayLink.kind === "ready"
          ? "replay"
          : "lobby"
        : boot.kind === "onboarding"
          ? "onboarding"
          : "lobby",
  );
  const [onboardingMode, setOnboardingMode] = useState<"first-run" | "replay">("first-run");
  const [config, setConfig] = useState<RoundSetup | null>(() =>
    resumedSession
      ? resumedGameSetup(resumedSession)
      : resumedHostRoute
        ? resumedHostGameSetup(resumedHostRoute.hostSnapshot, resumedHostRoute.onlineAction)
        : resumedLocal
          ? resumedLocal.setup
          : null,
  );
  const [lastOnlineSetup, setLastOnlineSetup] = useState<GameSetup | null>(null);
  const [focusLobbyStart, setFocusLobbyStart] = useState(false);
  const [archiveReplay, setArchiveReplay] = useState<ArchivedMatchReplay | null>(null);
  const [expiredResumeDismissed, setExpiredResumeDismissed] = useState(false);

  useEffect(() => {
    setUpdatePromptGameActive(view === "game");
    return () => setUpdatePromptGameActive(false);
  }, [view]);

  const resumingOnline = resumedSession !== null || resumedHostRoute !== null;

  useEffect(() => {
    const kick = () => requestSolutions(idlePrefetchVariants({ resumingOnline }));
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(kick);
      return () => cancelIdleCallback(id);
    }
    const id = window.setTimeout(kick, 0);
    return () => window.clearTimeout(id);
  }, [resumingOnline]);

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
    setConfig(
      payload.seeded && payload.gameMode === GameModes.VS_FRIEND && playLink.kind === "ready"
        ? { ...payload, seededMoves: playLink.link.moves }
        : payload,
    );
    setView("game");
    if (payload.onlineRoomId && typeof window !== "undefined") {
      window.history.replaceState({}, "", window.location.pathname);
    }
  };

  const handlePlayChallenge = useCallback((state: GameState, target?: number) => {
    setFocusLobbyStart(false);
    setResumedLocal(null);
    const identity = puzzleIdentity();
    setConfig({
      displayName: identity.displayName,
      color: identity.color,
      opponentColor: identity.opponentColor,
      playerShape: identity.playerShape,
      opponentShape: identity.opponentShape,
      gameMode: GameModes.VS_COMPUTER,
      variant: variantOf(state),
      aiDifficulty: AI_Difficulty.MASTER,
      opponentName: identity.opponentName,
      opponentType: PlayerTypes.COMPUTER,
      onlineRoomId: "",
      onlineAction: "create",
      turnDurationMs: null,
      seeded: puzzleGameState(state, identity),
      duelTarget: target,
    });
    setView("game");
  }, []);

  const handleReplayArchivedMatch = useCallback((match: ArchivedMatch) => {
    const replay = replayForArchivedMatch(match);
    if (replay === null) return;
    setArchiveReplay(replay);
    setView("replay");
  }, []);

  const handlePlayReplayLink = useCallback(() => {
    if (replayLink.kind !== "ready") return;
    setFocusLobbyStart(false);
    setResumedLocal(null);
    const identity = prefsIdentity();
    const prefs = loadPreferences();
    setConfig({
      displayName: identity.displayName,
      color: identity.color,
      opponentColor: identity.opponentColor,
      playerShape: identity.playerShape,
      opponentShape: identity.opponentShape,
      gameMode: GameModes.VS_COMPUTER,
      variant: replayLink.variant,
      aiDifficulty: identity.aiDifficulty,
      opponentName: identity.opponentName,
      opponentType: PlayerTypes.COMPUTER,
      onlineRoomId: "",
      onlineAction: "create",
      turnDurationMs:
        prefs.turnDurationMs === undefined
          ? TURN_DURATION_MS
          : prefs.turnDurationMs,
    });
    setView("game");
    if (typeof window !== "undefined") {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [replayLink]);

  const handleExit = () => {
    clearOnlineSession();
    clearHostSnapshot();
    clearLocalGameSnapshot();
    setResumedLocal(null);
    setFocusLobbyStart(true);
    setView("lobby");
    setConfig(null);
  };

  const backgroundReady = useDeferredReady();

  return (
    <main id="main-content" className="relative isolate flex h-dvh w-full items-stretch justify-center overflow-y-auto bg-[image:var(--gradient-light)] dark:bg-[image:var(--gradient-dark)] sm:items-center">
      {/* Living symbol field: canvas layer above the gradient base */}
      {backgroundReady && (
        <Suspense fallback={null}>
          <BackgroundPattern />
        </Suspense>
      )}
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
          <Suspense fallback={null}>
            <OnboardingFlow
              mode={onboardingMode}
              onExit={() => {
                setFocusLobbyStart(false);
                setView("lobby");
              }}
            />
          </Suspense>
        )}
        {view === "lobby" && (
          <div className="flex w-full max-w-md flex-col gap-3 max-sm:h-full">
            {replayLink.kind === "invalid" && <ReplayLinkNotice />}
            <ChallengeLinkOffer
              link={challengePending ? NO_CHALLENGE_LINK : challengeLink}
              onPlay={handlePlayChallenge}
            />
            <div className="flex min-h-0 flex-1 flex-col">
              <Suspense fallback={null}>
                <LobbyForm
                  roomInvite={roomInvite}
                  expiredOnlineResume={
                    boot.kind === "lobby" &&
                    boot.expiredOnlineResume === true &&
                    !expiredResumeDismissed
                  }
                  onDismissExpiredResume={() => setExpiredResumeDismissed(true)}
                  initialOnlineSetup={lastOnlineSetup}
                  onStart={handleStart}
                  autoFocusStart={focusLobbyStart}
                  onReplayTutorial={() => {
                    setOnboardingMode("replay");
                    setView("onboarding");
                  }}
                  onReplayArchivedMatch={handleReplayArchivedMatch}
                />
              </Suspense>
            </div>
          </div>
        )}
        {view === "replay" && (archiveReplay !== null || replayLink.kind === "ready") && (
          <ErrorBoundary>
            <Suspense fallback={<GameSurfaceFallback />}>
              {archiveReplay !== null ? (
                <div className="flex w-full max-w-md flex-col">
                  <ReplayTheater
                    variant={archiveReplay.variant}
                    states={archiveReplay.states}
                    onExit={() => {
                      setArchiveReplay(null);
                      setView("lobby");
                    }}
                  />
                  <ReplayShareActions
                    variant={archiveReplay.variant}
                    moves={archiveReplay.moves}
                    gameState={archiveReplay.gameState}
                    transcriptDate={archiveReplay.transcriptDate}
                    hideWatchReplay
                  />
                </div>
              ) : replayLink.kind === "ready" ? (
                <div className="flex w-full max-w-md flex-col">
                  <ReplayTheater
                    variant={replayLink.variant}
                    states={replayLink.states}
                    onPlayVsComputer={handlePlayReplayLink}
                    startAtFinalPly
                    onExit={() => {
                      setView("lobby");
                      if (typeof window !== "undefined") {
                        window.history.replaceState({}, "", window.location.pathname);
                      }
                    }}
                  />
                  <ReplayShareActions
                    variant={replayLink.variant}
                    moves={replayLink.moves}
                    gameState={replayLink.states[replayLink.states.length - 1]}
                    hideWatchReplay
                  />
                </div>
              ) : null}
            </Suspense>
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
  config: RoundSetup;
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
        ...(config.resumeRole === "guest"
          ? {
              opponentName: config.resumedOpponentIdentity?.username,
              opponentColor: config.opponentColor,
              opponentShape: config.resumedOpponentIdentity?.shape,
            }
          : {}),
      }}
      onExit={onExit}
    />
  );
}

const isResumableLocalState = (state: GameState): boolean =>
  state.gameStatus === GameStatus.ACTIVE && state.moveCount > 0;

function LocalGameSurface({
  config,
  resumeLocal,
  onExit,
}: {
  config: RoundSetup;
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
  const [everSettings, setEverSettings] = useState(false);
  const [everPreferences, setEverPreferences] = useState(false);
  const [everHowToPlay, setEverHowToPlay] = useState(false);
  if (settingsOpen && !everSettings) setEverSettings(true);
  if (preferencesOpen && !everPreferences) setEverPreferences(true);
  if (howToPlayOpen && !everHowToPlay) setEverHowToPlay(true);
  const [confirmMoves, setConfirmMoves] = useState(false);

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

  const sharedPuzzle = config.seeded !== undefined;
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
      seeded: config.seeded,
      seededMoves: config.seededMoves,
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
      config.seeded,
      config.seededMoves,
      resumeLocal,
    ],
  );
  // The local game's status line renders from `gameState.turnNotice` (see
  // the StatusLine below), so the hook returns no message of its own.
  const { gameState, moves, humanSymbol, handleCellClick, handleReset, exit, setPaused, paused, selectableIndices, selectedIndex, cancelSelection, targetIndices, roundId } = useLocalGame(input);
  const gameStats = useGameStats();
  const { stats } = gameStats;
  useRecordLocalResult(
    sharedPuzzle ? NO_RECORD_STATE : gameState,
    humanSymbol,
    gameStats,
  );
  useRecordGauntletResult(
    sharedPuzzle ? NO_RECORD_STATE : gameState,
    humanSymbol,
    config,
  );
  useRecordMatchArchive(gameState, moves, config.gameMode, roundId);

  const playCode = useMemo(
    () => config.gameMode === GameModes.VS_FRIEND && moves.length > 0
      ? encodeMoveLink(config.variant, moves)
      : undefined,
    [config.gameMode, config.variant, moves],
  );
  const snapshotFor = useCallback(
    (state: GameState): LocalGameSnapshot & { gameState: GameState & { playCode?: string } } => ({
      version: 1,
      savedAtIso: localIsoDate(),
      setup: config,
      humanSymbol,
      gameState: playCode ? { ...state, playCode } : state,
    }),
    [config, humanSymbol, playCode],
  );

  useEffect(() => {
    if (sharedPuzzle) return;
    if (isResumableLocalState(gameState)) {
      saveLocalGameSnapshot(snapshotFor(gameState));
    } else {
      clearLocalGameSnapshot();
    }
  }, [sharedPuzzle, gameState, snapshotFor]);

  useEffect(() => {
    if (sharedPuzzle) return;
    return saveLocalGameSnapshotOnDisplayTicks((state) =>
      isResumableLocalState(state) ? snapshotFor(state) : null,
    );
  }, [sharedPuzzle, snapshotFor]);

  const challengeWon =
    config.challenge === true &&
    gameState.winner !== null &&
    gameState.winner === humanSymbol;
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
    } else if (isDailyPuzzle) {
      challengeMessage = t("daily.solved", { streak: dailyStreakCount });
    } else {
      const prev = readChallengeBest();
      const best = prev === null ? challengeXMoves : Math.min(prev, challengeXMoves);
      challengeMessage = t("challenge.solved", { count: challengeXMoves, best });
    }
  }

  let rivalMessage: string | null = null;
  if (
    config.gameMode === GameModes.VS_COMPUTER &&
    config.challenge !== true &&
    gameState.aiDifficulty === AI_Difficulty.ADAPTIVE &&
    gameState.winner !== null
  ) {
    const level = gameState.rivalLevel ?? RIVAL_START_LEVEL;
    const playerWon = gameState.winner === humanSymbol;
    const nextLevel = nextRivalLevel(level, playerWon);
    if (playerWon && level >= RIVAL_MAX_LEVEL) {
      rivalMessage = t("rival.top");
    } else if (!playerWon && level <= RIVAL_MIN_LEVEL) {
      rivalMessage = t("rival.floor", { level: nextLevel });
    } else if (nextLevel > level) {
      rivalMessage = t("rival.up", { level: nextLevel });
    } else {
      rivalMessage = t("rival.down", { level: nextLevel });
    }
  }

  const localRoundFinished =
    !sharedPuzzle &&
    config.challenge !== true &&
    gameState.gameStatus === GameStatus.COMPLETED;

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
          moves={moves}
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
          message={challengeMessage ?? rivalMessage ?? gameState.turnNotice ?? ""}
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
        <InstallHint roundFinished={localRoundFinished} />
        {config.seeded !== undefined && config.gameMode === GameModes.VS_COMPUTER && (
          <div className="max-sm:order-4 max-sm:px-4 sm:mt-3">
            <Suspense fallback={null}>
              <DuelResult
                seeded={config.seeded}
                gameState={gameState}
                humanSymbol={humanSymbol}
                target={config.duelTarget}
              />
            </Suspense>
          </div>
        )}
        {isDailyPuzzle && gameState.winner !== null && dailyToday !== null && (
          <div className="flex justify-center max-sm:order-4 max-sm:px-4 sm:mt-3">
            <ShareBoardButton
              state={gameState}
              headline={t("daily.shareText", {
                date: dailyToday,
                streak: dailyStreakCount,
              })}
              url={dailyPuzzleShareUrl(
                dailyToday,
                window.location.origin,
                window.location.pathname,
              )}
              shareTitle={t("daily.shareTitle")}
            />
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col justify-center max-sm:order-5 landscape-short:min-w-0 landscape-short:flex-1">
        <LocalBoard
          confirmMoves={confirmMoves}
          gameState={gameState}
          paused={paused}
          onCellClick={handleCellClick}
          selectableIndices={selectableIndices}
          selectedIndex={selectedIndex}
          targetIndices={targetIndices}
          targetsAreSlides={variantOf(gameState) === GameVariants.SLIDE}
          onCancelSelection={cancelSelection}
        />
      </div>
      {(everHowToPlay || howToPlayOpen) && (
        <Suspense fallback={null}>
          <HelpDrawer
            variant={variantOf(gameState)}
            inline
            isOpen={howToPlayOpen}
            onClose={() => setHowToPlayOpen(false)}
            turnDurationMs={turnDurationOf(gameState)}
          />
        </Suspense>
      )}
      {(everSettings || settingsOpen) && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {(everPreferences || preferencesOpen) && (
        <Suspense fallback={null}>
          <PreferencesSheet
            inMatch
            moveConfirmation={gameState.gameMode === GameModes.VS_FRIEND && gameState.turnDurationMs === null
              ? { enabled: confirmMoves, onChange: setConfirmMoves }
              : undefined}
            isOpen={preferencesOpen}
            onClose={() => setPreferencesOpen(false)}
            onHowToPlay={() => {
              setPreferencesOpen(false);
              setHowToPlayOpen(true);
            }}
          />
        </Suspense>
      )}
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

