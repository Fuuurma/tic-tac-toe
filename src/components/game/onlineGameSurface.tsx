import { roundMovesForState } from "@/lib/peer.wire";
import { SocialReactions } from "./socialReactions";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  AI_Difficulty,
  type AI_Difficulty as AI_DifficultyType,
  COLOR_RGB,
  Color,
  GameModes,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  type PeerSide,
  type TurnAction,
  type GameVariant,
  GameVariants,
  oppositeSymbol,
} from "@/game/constants";
import { COPY_FLASH_MS, GameStatus } from "@/game/constants";
import { Board } from "./board";
import { SeriesScore } from "./seriesScore";
import { PlayersPanel } from "./playersPanel";
import { Button } from "@/components/ui/button";
import {
  usePeerRoom,
  type PeerRoomState,
  type PeerStatus,
} from "@/hooks/usePeerRoom";
import { useRecordOnlineMatchArchive } from "@/hooks/useRecordOnlineMatchArchive";
import { usePlayerCount } from "@/hooks/usePlayerCount";
import { useDeviceOnline } from "@/hooks/useDeviceOnline";
import { useDocumentHidden } from "@/hooks/useDocumentHidden";
import { useGameStats, type GameStats } from "@/hooks/useGameStats";
import { saveDisplayName } from "@/lib/identity";
import { nativeShare, nativeShareSupported } from "@/lib/nativeShare";
import { loadPreferences, savePreferences } from "@/lib/preferences";
import type { PlayerSettings } from "@/game/constants";

const HelpDrawer = lazy(() =>
  import("@/components/game/helpDrawer").then((m) => ({ default: m.HelpDrawer })),
);
const PreferencesSheet = lazy(() =>
  import("@/components/lobby/preferencesSheet").then((m) => ({ default: m.PreferencesSheet })),
);
const SettingsSheet = lazy(() =>
  import("@/components/lobby/playerSettingsSheet").then((m) => ({ default: m.SettingsSheet })),
);
import { QueueStrip, QueueWarmup, WarmupInvite } from "./queuePlay";
import { waitPhase, type WaitPhase } from "@/lib/room-protocol/waitPhase";
import {
  clearOnlineSession,
  ONLINE_SESSION_VERSION,
  opponentSessionFields,
  readOnlineSessionResultRecorded,
  refreshOnlineSession,
  writeOnlineSession,
  type OnlineSession,
} from "@/lib/onlineSession";
import {
  clearHostSnapshot,
  loadHostSnapshot,
  saveHostSnapshot,
} from "@/lib/hostSnapshot";
import { statusMessageText } from "@/lib/room-protocol/messageI18n";
import { selectionClick, selectionInteraction, selectionKey as selectionKeyFor, shiftTargets } from "@/lib/moveSelection";
import { turnDurationOf, variantOf, type GameState } from "@/game/logic";
import { Check as CheckIcon, Copy as CopyIcon, Link2 as LinkIcon } from "lucide";
import { Loader2, Share2, Wifi } from "lucide-react";
import { MorphIcon } from "morphicons/react";
import { t, useStrings } from "@/i18n/language";

type PeerRoom = ReturnType<typeof usePeerRoom>;

interface OnlineGameSurfaceProps {
  config: {
    displayName: string;
    color: Color;
    playerShape: SymbolShape;
    gameMode: typeof GameModes.ONLINE;
    variant?: GameVariant;
    turnDurationMs?: number | null;
    onlineRoomId: string;
    onlineAction: TurnAction;
    resumeRole?: PeerSide;
    opponentName?: string;
    opponentColor?: Color;
    opponentShape?: SymbolShape;
  };
  onExit: () => void;
}

export function OnlineGameSurface({ config, onExit }: OnlineGameSurfaceProps) {
  // Subscribes so a language switch re-renders banners and panels.
  useStrings();
  const peer = usePeerRoom({
    hostDisplayName: config.displayName,
    hostColor: config.color,
    hostShape: config.playerShape,
    hostVariant: config.variant,
    hostTurnDurationMs: config.turnDurationMs,
    gameMode: GameModes.ONLINE,
  });
  const isQuick = config.onlineAction === "quick";
  const isCreate = config.onlineAction === "create";
  const opponentSeed = useMemo(
    () =>
      opponentIdentitySeedFor(
        config.resumeRole,
        config.opponentName,
        config.opponentColor,
        config.opponentShape,
      ),
    [
      config.resumeRole,
      config.opponentName,
      config.opponentColor,
      config.opponentShape,
    ],
  );
  const deviceOnline = useDeviceOnline();
  // Only the searching state needs the live count, and only Quick Match has
  // a searching state worth watching. `queue` says "still in line"; `status`
  // cannot, since a paired host building its room holds `creating` too.
  const { count: playerCount } = usePlayerCount(isQuick && peer.state.queue === "searching");
  const playerWaiting = playerCount?.waiting;

  // Connection effect: runs when the action or room ID changes.
  // The cleanup leaves the room before re-connecting, so changing the action
  // mid-session disconnects cleanly instead of leaking a stale connection.
  // This is self-contained — it does NOT rely on the parent remounting via
  // a `key` prop to reset the connection.
  //
  // The peer ACTION functions are useCallback-stable in usePeerRoom, so
  // the effect depends on them individually — NOT on the `peer` object,
  // which is a fresh literal every render (dep on `peer` + the 1s turn
  // timer re-render = leave/reconnect every second).
  const { startQuickMatch, joinAsGuest, startAsHost, closeTransport } = peer;
  useEffect(() => {
    if (config.resumeRole === "guest" && config.onlineRoomId) {
      joinAsGuest(config.onlineRoomId);
    } else if (config.resumeRole === "host" && config.onlineRoomId) {
      const snapshot = loadHostSnapshot();
      if (snapshot && config.onlineRoomId === snapshot.roomId) {
        startAsHost(
          config.onlineRoomId,
          undefined,
          undefined,
          snapshot,
          config.onlineAction === "quick",
        );
      } else if (config.onlineAction === "quick") {
        startQuickMatch();
      } else {
        if (config.onlineAction === "create") {
          clearHostSnapshot();
        }
        startAsHost(config.onlineRoomId || undefined);
      }
    } else if (config.onlineAction === "quick") {
      startQuickMatch();
    } else if (config.onlineAction === "join" && config.onlineRoomId) {
      joinAsGuest(config.onlineRoomId);
    } else {
      if (config.onlineAction === "create") {
        clearHostSnapshot();
      }
      startAsHost(config.onlineRoomId || undefined);
    }
    return () => {
      closeTransport();
    };
  }, [config.onlineAction, config.onlineRoomId, config.resumeRole, startQuickMatch, joinAsGuest, startAsHost, closeTransport]);

  const wasOfflineRef = useRef(!deviceOnline);
  const retryReconnect = peer.retryReconnect;
  const peerStatus = peer.state.status;
  const canRetryReconnect = peer.state.canRetryReconnect;
  useEffect(() => {
    const wasOffline = wasOfflineRef.current;
    wasOfflineRef.current = !deviceOnline;
    if (!deviceOnline || !wasOffline) return;
    if (
      peerStatus === "reconnecting" ||
      (peerStatus === "disconnected" && canRetryReconnect)
    ) {
      retryReconnect();
    }
  }, [deviceOnline, peerStatus, canRetryReconnect, retryReconnect]);

  const gameStats = useGameStats();
  const sessionRoomId = peer.state.roomId;
  const sessionRole = peer.state.role;
  const opponentPlayer = guestOpponentPlayer(peer.state);
  const writeSession = useCallback(
    (resultRecorded: boolean) => {
      if (!sessionRoomId || !sessionRole) return;
      writeOnlineSession({
        version: ONLINE_SESSION_VERSION,
        roomId: sessionRoomId,
        role: sessionRole,
        onlineAction: config.onlineAction,
        displayName: config.displayName,
        color: config.color,
        playerShape: config.playerShape,
        resultRecorded,
        ...opponentIdentitySessionFields(opponentSeed),
        ...opponentSessionFields(opponentPlayer),
      });
    },
    [
      sessionRoomId,
      sessionRole,
      config.onlineAction,
      config.displayName,
      config.color,
      config.playerShape,
      opponentSeed,
      opponentPlayer,
    ],
  );
  const resultRecordedRef = useRecordOnlineResult(
    peer,
    gameStats,
    config.onlineRoomId,
    writeSession,
  );
  useRecordOnlineMatchArchive(
    peer.state.gameState,
    peer.state.roundMoves,
    GameModes.ONLINE,
    peer.state.roomId,
  );

  const gameStatusShowsGame = ["connected", "reconnecting", "disconnected"].includes(
    peer.state.status,
  );

  // The wait before the online game exists: in the Quick Match queue or in an
  // open room, paired and being connected, or over. The cards, the strip and
  // the handoff all key on this, never on message copy.
  const phase = waitPhase({
    action: config.onlineAction,
    role: peer.state.role,
    status: peer.state.status,
    queue: peer.state.queue,
    gameStatus: peer.state.gameState.gameStatus,
  });
  // The player's choice to fill the wait with a game against the computer.
  // The game lives while the wait does, and goes the moment the real board
  // replaces it (phase turns null once the match connects).
  const [warmupOpen, setWarmupOpen] = useState(false);
  const warmupVisible = warmupOpen && phase !== null;
  const preGame = peer.state.gameState.gameStatus === GameStatus.WAITING;
  const preGameRoom = !isQuick && preGame;
  const preGameRecovery =
    preGame &&
    (peer.state.status === "reconnecting" ||
      peer.state.status === "disconnected");
  // A host's room can blip into `reconnecting` while the warm-up is on
  // screen; the empty online board must not appear beside it.
  const showGame = gameStatusShowsGame && !warmupVisible && !preGameRecovery;
  const [warmupDifficulty, setWarmupDifficulty] = useState<AI_DifficultyType>(
    () => loadPreferences().aiDifficulty ?? AI_Difficulty.NORMAL,
  );
  const leaveRoom = peer.leave;
  const leaveAndExit = useCallback(() => {
    leaveRoom();
    clearOnlineSession();
    clearHostSnapshot();
    onExit();
  }, [leaveRoom, onExit]);

  const sessionStatus = peer.state.status;
  const sessionCanRetry = peer.state.canRetryReconnect;
  const gameMoveCount = peer.state.gameState.moveCount;
  const gameStatusValue = peer.state.gameState.gameStatus;
  const sessionRoundMoves = peer.state.roundMoves;
  const documentHidden = useDocumentHidden();
  useEffect(() => {
    const terminal =
      sessionStatus === "error" ||
      (sessionStatus === "disconnected" && !sessionCanRetry);
    if (terminal) {
      clearOnlineSession();
      return;
    }
    writeSession(resultRecordedRef.current);
  }, [
    sessionStatus,
    sessionCanRetry,
    sessionRoundMoves,
    documentHidden,
    writeSession,
    resultRecordedRef,
  ]);
  useEffect(() => {
    refreshOnlineSession();
  }, [gameMoveCount, gameStatusValue, sessionRoundMoves, sessionRoomId, sessionRole]);
  useEffect(() => {
    const refresh = () => {
      refreshOnlineSession();
    };
    const refreshWhenHidden = () => {
      if (document.visibilityState === "hidden") refresh();
    };
    window.addEventListener("pagehide", refresh);
    document.addEventListener("visibilitychange", refreshWhenHidden);
    return () => {
      window.removeEventListener("pagehide", refresh);
      document.removeEventListener("visibilitychange", refreshWhenHidden);
    };
  }, []);

  useEffect(() => {
    if (
      peer.state.role !== "host" ||
      !peer.state.roomId ||
      (config.onlineAction !== "create" && config.onlineAction !== "quick")
    ) {
      return;
    }
    const terminal =
      sessionStatus === "error" ||
      (sessionStatus === "disconnected" && !sessionCanRetry);
    if (
      terminal ||
      peer.state.gameState.gameStatus === GameStatus.COMPLETED
    ) {
      clearHostSnapshot();
      return;
    }
    if (peer.state.hostSymbol === null) return;
    saveHostSnapshot({
      version: 1,
      roomId: peer.state.roomId,
      hostSymbol: peer.state.hostSymbol,
      gameState: peer.state.gameState,
      ...roundMovesForState(peer.state.gameState, peer.state.roundMoves),
      round: peer.state.round,
    });
  }, [
    peer.state.gameState,
    peer.state.roundMoves,
    peer.state.round,
    peer.state.roomId,
    peer.state.role,
    peer.state.hostSymbol,
    config.onlineAction,
    sessionStatus,
    sessionCanRetry,
    documentHidden,
  ]);
  const shareUrl = roomShareUrl(
    typeof window !== "undefined" ? window.location.origin : "",
    peer.state.roomId,
  );
  const warmupInvite = (
    <WarmupInvite
      difficulty={warmupDifficulty}
      color={config.color}
      onDifficultyChange={(next) => {
        setWarmupDifficulty(next);
        savePreferences({ aiDifficulty: next });
      }}
      onStart={() => setWarmupOpen(true)}
    />
  );

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const [panelPaused, setPanelPaused] = useState(false);
  const overlaysPaused = settingsOpen || preferencesOpen || howToPlayOpen;
  // Mid-game overlays pause the turn clock like local play does: without
  // this the host's 10s timer keeps running (and can force a random move)
  // while the Settings sheet, Help drawer, or exit/rematch confirm is open.
  const setPeerPaused = peer.setPaused;
  useEffect(() => {
    setPeerPaused(overlaysPaused || panelPaused);
  }, [overlaysPaused, panelPaused, setPeerPaused]);

  const prevStatusRef = useRef<PeerStatus>(peer.state.status);
  const everConnectedRef = useRef(peer.state.status === "connected");
  const [reconnectedNotice, setReconnectedNotice] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);
  const boardLandmarkRef = useRef<HTMLDivElement>(null);
  const bannerFocusRef = useRef(false);
  const boardLive =
    peer.state.gameState.gameStatus === GameStatus.ACTIVE &&
    peer.state.gameState.winner === null;
  useEffect(() => {
    const prev = prevStatusRef.current;
    const curr = peer.state.status;
    prevStatusRef.current = curr;
    if (prev === curr) return;
    const wasNonConnected = prev === "reconnecting" || prev === "disconnected";
    const nowConnected = curr === "connected";
    if (wasNonConnected && nowConnected) {
      if (bannerFocusRef.current && document.activeElement === document.body) {
        boardLandmarkRef.current?.focus({ preventScroll: true });
      }
    }
    if (curr !== "reconnecting" && curr !== "disconnected") {
      bannerFocusRef.current = false;
    }
    const wasDropped = wasNonConnected && everConnectedRef.current;
    if (nowConnected) everConnectedRef.current = true;
    if (!wasDropped || !nowConnected || !boardLive) return;
    setReconnectedNotice(true);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setReconnectedNotice(false);
      noticeTimerRef.current = null;
    }, 3000);
  }, [peer.state.status, boardLive]);
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Seed from the live host player data; the next rematch picks the values
  // up via `peer.updatePendingSettings`. We refresh the buffered values each
  // time the user opens the sheet so they always edit the latest identity.
  const { pendingPlayerSettings, setPendingPlayerSettings, openSettings } =
    usePendingPlayerSettings(peer, config, setSettingsOpen);

  return (
    // Phones: the column fills the screen and the HUD dissolves into it
    // (PlayersPanel `max-sm:contents`), so `order` stacks status, players,
    // banners, board, then the action bar. Banners sit directly above the
    // board; with no game yet they are the only content and centre.
    // The status/queue banners and warm-up handoff read
    // var(--player-color) but nothing in this surface scoped it, so a
    // non-blue player saw the :root blue default. Scope it once here —
    // deeper consumers (player cards, winning cells, the confirm dialog)
    // still set their own.
    <div
      className="relative flex w-full max-w-md flex-col items-stretch gap-2 max-sm:h-full max-sm:max-w-none max-sm:justify-center sm:gap-3"
      style={{ "--player-color": COLOR_RGB[config.color] } as React.CSSProperties}
    >
      <div
        className="flex flex-col gap-2 empty:hidden max-sm:order-4 max-sm:px-4"
        onFocus={() => {
          const status = peer.state.status;
          if (status === "reconnecting" || status === "disconnected") {
            bannerFocusRef.current = true;
          }
        }}
        onBlur={() => {
          bannerFocusRef.current = false;
        }}
      >
        {/* Status banners — always on top so the user sees them first.
            A room code is an invitation token for a specific person, so it
            belongs to "create a room" only. Quick match is paired by the
            service; surfacing its internal room id would hand out a join key
            for a match nobody asked to be in. */}
        <RoomWaitBanner
          peer={peer}
          isCreate={isCreate}
          warmupVisible={warmupVisible}
          shareUrl={shareUrl}
          warmupInvite={warmupInvite}
          onCancel={leaveAndExit}
        />
        <QuickSearchBanner
          isQuick={isQuick}
          phase={phase}
          warmupVisible={warmupVisible}
          playerWaiting={playerWaiting}
          warmupInvite={warmupInvite}
          onCancel={leaveAndExit}
        />
        <QuickMatchedBanner
          isQuick={isQuick}
          phase={phase}
          warmupVisible={warmupVisible}
          onCancel={leaveAndExit}
        />
        <WarmupQueueStrip
          peer={peer}
          phase={phase}
          isQuick={isQuick}
          warmupVisible={warmupVisible}
          playerWaiting={playerWaiting}
          shareUrl={shareUrl}
          onLeave={leaveAndExit}
        />
        <RoomCreatingBanner peer={peer} isQuick={isQuick} onCancel={leaveAndExit} />
        <RoomConnectingBanner
          peer={peer}
          isQuick={isQuick}
          phase={phase}
          warmupVisible={warmupVisible}
          onCancel={leaveAndExit}
        />
        <ReconnectingBanner
          peer={peer}
          deviceOnline={deviceOnline}
          preGame={preGameRoom}
          detail={t("online.seatHeld")}
          warmupVisible={warmupVisible}
          onExit={leaveAndExit}
        />
        <ConnectionErrorBanner
          peer={peer}
          warmupVisible={warmupVisible}
          isQuick={isQuick}
          onExit={leaveAndExit}
        />
        <DisconnectedBanner
          peer={peer}
          deviceOnline={deviceOnline}
          warmupVisible={warmupVisible}
          isQuick={isQuick}
          onExit={leaveAndExit}
        />
        {reconnectedNotice && peer.state.status === "connected" && boardLive && (
          <div
            role="status"
            aria-live="polite"
            className="glass flex w-full items-center justify-center px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400"
          >
            {t("online.reconnected")}
          </div>
        )}
      </div>

      {warmupVisible && (
        <QueueWarmup
          player={{
            displayName: config.displayName,
            color: config.color,
            playerShape: config.playerShape,
          }}
          difficulty={warmupDifficulty}
          gameStats={gameStats}
          handoff={phase === "matched"}
          handoffTitle={isQuick ? undefined : t("queue.joinedTitle")}
          onStop={() => setWarmupOpen(false)}
        />
      )}

      {/* Game area — below the status banners */}
      {showGame && (
        <OnlineGameArea
          peer={peer}
          onlineAction={config.onlineAction}
          stats={gameStats.stats}
          overlaysPaused={overlaysPaused}
          opponentSeed={opponentSeed}
          onOpenSettings={() => setPreferencesOpen(true)}
          onEditIdentity={openSettings}
          onPauseChange={setPanelPaused}
          onExit={leaveAndExit}
          boardLandmarkRef={boardLandmarkRef}
        />
      )}
      <OnlineSheets
        peer={peer}
        settingsOpen={settingsOpen}
        preferencesOpen={preferencesOpen}
        howToPlayOpen={howToPlayOpen}
        pendingPlayerSettings={pendingPlayerSettings}
        setPendingPlayerSettings={setPendingPlayerSettings}
        setSettingsOpen={setSettingsOpen}
        setPreferencesOpen={setPreferencesOpen}
        setHowToPlayOpen={setHowToPlayOpen}
      />
    </div>
  );
}

function useRecordOnlineResult(
  peer: PeerRoom,
  { recordWin, recordLoss }: Pick<
    ReturnType<typeof useGameStats>,
    "recordWin" | "recordLoss"
  >,
  roomId: string,
  writeSession: (resultRecorded: boolean) => void,
): { current: boolean } {
  const localSymbol = localPlayerSymbol(peer.state);
  // Record online game results.
  // One result per terminal episode. moveCount cannot be the key: the host
  // controls it, and resending a terminal frame would inflate the guest's
  // tally. Re-arm only on a genuinely live frame (gameStart /
  // rematch / WAITING), so reconnect and resync replays of the same
  // terminal state cannot recount.
  const [seed] = useState(() => readOnlineSessionResultRecorded(roomId));
  const resultRecordedRef = useRef(seed);
  const variant = variantOf(peer.state.gameState);
  useEffect(() => {
    const terminal =
      peer.state.gameState.winner !== null ||
      peer.state.gameState.gameStatus === GameStatus.COMPLETED;
    if (!terminal) {
      if (peer.state.status !== "connected") return;
      if (!resultRecordedRef.current) return;
      resultRecordedRef.current = false;
      writeSession(false);
      return;
    }
    if (
      resultRecordedRef.current ||
      localSymbol === null ||
      peer.state.gameState.winner === null
    ) {
      return;
    }
    resultRecordedRef.current = true;
    if (peer.state.gameState.winner === localSymbol) {
      recordWin({ gameMode: GameModes.ONLINE, variant });
    } else {
      recordLoss({ gameMode: GameModes.ONLINE, variant });
    }
    writeSession(true);
  }, [
    peer.state.gameState.winner,
    peer.state.gameState.gameStatus,
    peer.state.status,
    localSymbol,
    variant,
    recordWin,
    recordLoss,
    writeSession,
  ]);
  return resultRecordedRef;
}

function usePendingPlayerSettings(
  peer: PeerRoom,
  config: OnlineGameSurfaceProps["config"],
  setSettingsOpen: (open: boolean) => void,
) {
  const hostPlayerFromState = hostPlayerFor(peer.state);
  const [pendingPlayerSettings, setPendingPlayerSettings] = useState<PlayerSettings>(
    hostPlayerFromState
      ? {
          displayName: hostPlayerFromState.username,
          color: hostPlayerFromState.color,
          playerShape: hostPlayerFromState.shape,
        }
      : {
          displayName: config.displayName,
          color: config.color,
          playerShape: config.playerShape,
        },
  );

  const openSettings = () => {
    if (hostPlayerFromState) {
      setPendingPlayerSettings({
        displayName: hostPlayerFromState.username,
        color: hostPlayerFromState.color,
        playerShape: hostPlayerFromState.shape,
      });
    }
    setSettingsOpen(true);
  };

  return { pendingPlayerSettings, setPendingPlayerSettings, openSettings };
}

/** The symbol this client plays, whichever side of the room it holds. */
function localPlayerSymbol(state: PeerRoomState): PlayerSymbol | null {
  return state.role === "host" ? state.hostSymbol : state.guestSymbol;
}

function hostPlayerFor(state: PeerRoomState) {
  const localSymbol = localPlayerSymbol(state);
  return localSymbol && state.role === "host"
    ? state.gameState.players[localSymbol]
    : null;
}

function guestOpponentPlayer(state: PeerRoomState) {
  if (state.role !== "guest") return null;
  const hostSymbol =
    state.hostSymbol ??
    (state.guestSymbol === null ? null : oppositeSymbol(state.guestSymbol));
  if (hostSymbol === null) return null;
  const player = state.gameState.players[hostSymbol];
  return player.username === "" ? null : player;
}

// Online rematch is terminal-only: requestRematch no-ops mid-game for both
// roles, so don't offer "Start a new game" until the game is over. While
// the opponent's request is on screen the labeled Accept/Decline prompt
// IS the answer, so asking again would be a second, contradictory offer.
function canRequestOnlineRematch(state: PeerRoomState): boolean {
  const isOnlineGameOver =
    state.gameState.winner !== null ||
    state.gameState.gameStatus !== GameStatus.ACTIVE;
  return (
    state.status === "connected" &&
    isOnlineGameOver &&
    !state.rematchIncoming &&
    !state.rematchOutgoing
  );
}

function isBoardInputDisabled(
  peer: PeerRoom,
  localSymbol: PlayerSymbol | null,
): boolean {
  return (
    peer.paused ||
    peer.hostPaused ||
    peer.state.status !== "connected" ||
    localSymbol === null ||
    peer.state.gameState.currentPlayer !== localSymbol ||
    peer.state.gameState.gameStatus !== "ACTIVE"
  );
}

function boardDisabledReason(
  peer: PeerRoom,
  localSymbol: PlayerSymbol | null,
): string | undefined {
  return peer.paused || peer.hostPaused
    ? t("app.boardPaused")
    : peer.state.status !== "connected"
      ? t("game.notConnected")
      : peer.state.gameState.currentPlayer !== localSymbol
        ? t("game.waitingOpponent")
        : peer.state.gameState.gameStatus !== "ACTIVE"
          ? t("app.boardGameOver")
          : undefined;
}

// Same rule as the share banner: the HUD's copyable chip is a join
// credential, and a quick match was never something the opponent was
// invited to.
const EMPTY_INDICES: readonly number[] = [];

function onlineRoomCode(
  onlineAction: TurnAction,
  roomId: string,
): string | undefined {
  return onlineAction === "quick" ? undefined : roomId || undefined;
}

function onlineSurfacePaused(peer: PeerRoom, overlaysPaused: boolean): boolean {
  return (
    peer.paused ||
    peer.hostPaused ||
    overlaysPaused ||
    peer.state.status === "reconnecting" ||
    peer.state.status === "disconnected"
  );
}

type OpponentIdentitySeed = {
  username?: string;
  color?: Color;
  shape?: SymbolShape;
};

function opponentIdentitySeedFor(
  resumeRole: PeerSide | undefined,
  username: string | undefined,
  color: Color | undefined,
  shape: SymbolShape | undefined,
): OpponentIdentitySeed | null {
  if (resumeRole !== "guest") return null;
  if (username === undefined && shape === undefined) {
    return null;
  }
  return { username, color, shape };
}

function opponentIdentitySessionFields(
  opponentSeed: OpponentIdentitySeed | null,
): Pick<OnlineSession, "opponentName" | "opponentShape"> {
  if (opponentSeed === null) return {};
  return {
    ...(opponentSeed.username === undefined
      ? {}
      : { opponentName: opponentSeed.username }),
    ...(opponentSeed.shape === undefined
      ? {}
      : { opponentShape: opponentSeed.shape }),
  };
}

function hasPlayerNames(gameState: GameState): boolean {
  return Object.values(gameState.players).some((player) => player.username !== "");
}

function displayGameState(
  state: PeerRoomState,
  opponentSeed: OpponentIdentitySeed | null,
  syncedPlayersSeen: boolean,
): GameState {
  const gameState = state.gameState;
  if (opponentSeed === null || syncedPlayersSeen) return gameState;
  const opponentSymbol =
    state.hostSymbol ??
    (state.guestSymbol === null
      ? PlayerSymbol.O
      : oppositeSymbol(state.guestSymbol));
  const opponent = gameState.players[opponentSymbol];
  return {
    ...gameState,
    players: {
      ...gameState.players,
      [opponentSymbol]: {
        ...opponent,
        username: opponentSeed.username ?? opponent.username,
        color: opponentSeed.color ?? opponent.color,
        shape: opponentSeed.shape ?? opponent.shape,
      },
    },
  };
}

function OnlineGameArea({
  peer,
  onlineAction,
  stats,
  overlaysPaused,
  opponentSeed,
  onOpenSettings,
  onEditIdentity,
  onPauseChange,
  onExit,
  boardLandmarkRef,
}: {
  peer: PeerRoom;
  onlineAction: TurnAction;
  stats: GameStats;
  overlaysPaused: boolean;
  opponentSeed: OpponentIdentitySeed | null;
  onOpenSettings: () => void;
  onEditIdentity: () => void;
  onPauseChange: (paused: boolean) => void;
  onExit: () => void;
  boardLandmarkRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [syncedPlayersRoomId, setSyncedPlayersRoomId] = useState<string | null>(null);
  const playersSyncedNow = hasPlayerNames(peer.state.gameState);
  if (
    opponentSeed !== null &&
    playersSyncedNow &&
    syncedPlayersRoomId !== peer.state.roomId
  ) {
    setSyncedPlayersRoomId(peer.state.roomId);
  }
  const syncedPlayersSeen =
    playersSyncedNow || syncedPlayersRoomId === peer.state.roomId;
  const gameState = useMemo(
    () => displayGameState(peer.state, opponentSeed, syncedPlayersSeen),
    [peer.state, opponentSeed, syncedPlayersSeen],
  );
  const localSymbol = localPlayerSymbol(peer.state);
  const paused = onlineSurfacePaused(peer, overlaysPaused);
  const [selection, setSelection] = useState<{ key: string; from: number | null }>({
    key: "",
    from: null,
  });
  const key = selectionKeyFor(gameState, paused);
  if (selection.key !== key) {
    setSelection({ key, from: null });
  }
  const relocatePhase = useMemo(
    () =>
      selectionInteraction(gameState) &&
      localSymbol !== null &&
      gameState.currentPlayer === localSymbol,
    [gameState, localSymbol],
  );
  const selectedFrom = relocatePhase && selection.key === key ? selection.from : null;
  const selectableIndices: readonly number[] = useMemo(
    () =>
      relocatePhase
        ? gameState.moves[gameState.currentPlayer]
        : EMPTY_INDICES,
    [relocatePhase, gameState],
  );
  const targetIndices: readonly number[] | undefined = useMemo(
    () => (selectedFrom !== null ? shiftTargets(gameState, selectedFrom) : undefined),
    [gameState, selectedFrom],
  );
  const cancelSelection = useCallback(() => {
    setSelection((cur) => (cur.from === null ? cur : { ...cur, from: null }));
  }, [setSelection]);
  const sendMove = peer.sendMove;
  const handleCellClick = useCallback(
    (index: number) => {
      if (!relocatePhase) {
        sendMove(index);
        return;
      }
      const click = selectionClick(gameState, index, selectedFrom);
      if (click.kind === "pick") {
        setSelection((cur) => ({ ...cur, from: click.from }));
        return;
      }
      if (click.kind === "commit") {
        sendMove(click.to, click.from);
        return;
      }
      if (click.kind === "place") {
        sendMove(click.to);
      }
    },
    [relocatePhase, selectedFrom, gameState, sendMove, setSelection],
  );
  const message = onlineMessage(peer.state.status, statusMessageText(peer.state));
  const canRequestRematch = canRequestOnlineRematch(peer.state);
  const { requestRematch, acceptRematch, declineRematch, cancelRematch } = peer;
  const rematchIncoming = peer.state.rematchIncoming;
  const rematchOutgoing = peer.state.rematchOutgoing;
  // Either side may ask for another game; the receiver answers with Accept or
  // Decline. Both roles get the same controls.
  const rematch = useMemo(
    () => ({
      onNewGame: canRequestRematch ? () => requestRematch() : undefined,
      onAcceptRematch: rematchIncoming ? () => acceptRematch() : undefined,
      onDeclineRematch: rematchIncoming ? () => declineRematch() : undefined,
      onCancelRematch: rematchOutgoing ? () => cancelRematch() : undefined,
      onRequestRematch:
        canRequestRematch && !rematchOutgoing
          ? () => requestRematch()
          : undefined,
    }),
    [
      canRequestRematch,
      rematchIncoming,
      rematchOutgoing,
      requestRematch,
      acceptRematch,
      declineRematch,
      cancelRematch,
    ],
  );
  const preview = useMemo(() => {
    const player =
      localSymbol !== null && gameState.currentPlayer === localSymbol
        ? gameState.currentPlayer
        : undefined;
    return {
      player,
      color:
        localSymbol !== null
          ? gameState.players[localSymbol]?.color
          : undefined,
      shape: player ? gameState.players[player].shape : undefined,
    };
  }, [gameState, localSymbol]);
  // Stable across a turn-clock tick, so Board's memo actually holds. Fresh
  // object literals here failed every comparison and re-rendered all nine
  // cells once a second for nothing.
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

  return (
    <>
      <SocialReactions ready={peer.state.status === "connected"} reaction={peer.reaction} send={peer.sendReaction} />
      <PlayersPanel
        moves={peer.state.roundMoves}
        gameState={gameState}
        stats={stats}
        message={message}
        gameMode={GameModes.ONLINE}
        roomCode={onlineRoomCode(onlineAction, peer.state.roomId)}
        onNewGame={rematch.onNewGame}
        onOpenSettings={onOpenSettings}
        onEditIdentity={peer.state.role === "host" ? onEditIdentity : undefined}
        onPauseChange={onPauseChange}
        moveSelection={selectedFrom !== null ? "placed" : selectableIndices.length > 0 ? "picking" : null}
        paused={paused}
        onAcceptRematch={rematch.onAcceptRematch}
        onDeclineRematch={rematch.onDeclineRematch}
        onCancelRematch={rematch.onCancelRematch}
        onRequestRematch={rematch.onRequestRematch}
        onExit={onExit}
      />

      <div
        ref={boardLandmarkRef}
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col justify-center max-sm:order-5 outline-none"
      >
        <SeriesScore
          series={peer.state.series}
          role={peer.state.role}
          gameState={gameState}
          hostSymbol={peer.state.hostSymbol}
          guestSymbol={peer.state.guestSymbol}
        />
        <Board
          board={gameState.board}
          colors={boardColors}
          shapes={boardShapes}
          winningCombination={gameState.winningCombination}
          nextToRemove={gameState.nextToRemove}
          previewPlayer={preview.player}
          previewColor={preview.color}
          previewShape={preview.shape}
          disabled={isBoardInputDisabled(peer, localSymbol)}
          disabledReason={boardDisabledReason(peer, localSymbol)}
          selectableIndices={selectableIndices}
          selectedIndex={selectedFrom}
          targetIndices={targetIndices}
          targetsAreSlides={variantOf(gameState) === GameVariants.SLIDE}
          onCancelSelection={cancelSelection}
          showVanish
          onCellClick={handleCellClick}
        />
      </div>
    </>
  );
}

function RoomWaitBanner({
  peer,
  isCreate,
  warmupVisible,
  shareUrl,
  warmupInvite,
  onCancel,
}: {
  peer: PeerRoom;
  isCreate: boolean;
  warmupVisible: boolean;
  shareUrl: string;
  warmupInvite: ReactNode;
  onCancel: () => void;
}) {
  if (peer.state.status !== "waiting" || !isCreate || warmupVisible) return null;
  return (
    <>
      <RoomIdShare
        roomId={peer.state.roomId}
        shareUrl={shareUrl}
        onCancel={onCancel}
      />
      <div className="glass flex flex-col items-center gap-2 p-3 max-sm:gap-3 max-sm:p-5">
        {warmupInvite}
        <p className="text-sm leading-tight text-muted-foreground max-sm:text-center">
          {t("queue.roomKept")}
        </p>
      </div>
    </>
  );
}

function QuickSearchBanner({
  isQuick,
  phase,
  warmupVisible,
  playerWaiting,
  warmupInvite,
  onCancel,
}: {
  isQuick: boolean;
  phase: WaitPhase | null;
  warmupVisible: boolean;
  playerWaiting: number | undefined;
  warmupInvite: ReactNode;
  onCancel: () => void;
}) {
  if (!isQuick || phase !== "searching" || warmupVisible) return null;
  return (
    <OnlineConnectionState
      message={t("online.finding")}
      detail={quickMatchDetail(playerWaiting)}
      hint={t("queue.keepSpot")}
      cancelLabel={t("online.cancelSearch")}
      onCancel={onCancel}
    >
      {warmupInvite}
    </OnlineConnectionState>
  );
}

function QuickMatchedBanner({
  isQuick,
  phase,
  warmupVisible,
  onCancel,
}: {
  isQuick: boolean;
  phase: WaitPhase | null;
  warmupVisible: boolean;
  onCancel: () => void;
}) {
  if (!isQuick || phase !== "matched" || warmupVisible) return null;
  return (
    <OnlineConnectionState
      message={t("queue.matchedTitle")}
      hint={t("queue.matchedBody")}
      cancelLabel={t("queue.cancel")}
      onCancel={onCancel}
    />
  );
}

function WarmupQueueStrip({
  peer,
  phase,
  isQuick,
  warmupVisible,
  playerWaiting,
  shareUrl,
  onLeave,
}: {
  peer: PeerRoom;
  phase: WaitPhase | null;
  isQuick: boolean;
  warmupVisible: boolean;
  playerWaiting: number | undefined;
  shareUrl: string;
  onLeave: () => void;
}) {
  if (!warmupVisible || phase === null) return null;
  return (
    <QueueStrip
      phase={phase}
      detail={isQuick ? quickStripDetail(playerWaiting) : undefined}
      message={statusMessageText(peer.state) || t("online.connectFail")}
      title={isQuick ? undefined : t("queue.roomWaiting")}
      leaveLabel={isQuick ? undefined : t("queue.closeRoom")}
      invite={
        isQuick
          ? undefined
          : {
              url: shareUrl,
              shareTitle: t("online.shareTitle"),
              shareText: t("online.shareText", { code: peer.state.roomId }),
            }
      }
      onLeave={onLeave}
      // Only a search can be run again; a closed room is made from setup.
      onSearchAgain={
        isQuick
          ? () => {
              void peer.startQuickMatch();
            }
          : undefined
      }
    />
  );
}

function RoomCreatingBanner({
  peer,
  isQuick,
  onCancel,
}: {
  peer: PeerRoom;
  isQuick: boolean;
  onCancel: () => void;
}) {
  if (peer.state.status !== "creating" || isQuick) return null;
  return (
    <OnlineConnectionState
      message={t("online.creating")}
      onCancel={onCancel}
    />
  );
}

function RoomConnectingBanner({
  peer,
  isQuick,
  phase,
  warmupVisible,
  onCancel,
}: {
  peer: PeerRoom;
  isQuick: boolean;
  phase: WaitPhase | null;
  warmupVisible: boolean;
  onCancel: () => void;
}) {
  if (
    peer.state.status !== "connecting" ||
    warmupVisible ||
    (isQuick && phase !== null)
  ) {
    return null;
  }
  return (
    <OnlineConnectionState
      // relayEvents already writes the accurate reason here ("Waiting
      // for host…", a relay rejection, a room-not-found). A hardcoded
      // string threw it away, so a join that fails for a knowable
      // reason spun on "Joining room…" indefinitely with no way to tell
      // a slow host from a dead room.
      message={statusMessageText(peer.state) || t("online.joining")}
      onCancel={onCancel}
    />
  );
}

function ReconnectingBanner({
  peer,
  deviceOnline,
  preGame,
  detail,
  warmupVisible,
  onExit,
}: {
  peer: PeerRoom;
  deviceOnline: boolean;
  preGame: boolean;
  detail?: string;
  warmupVisible: boolean;
  onExit: () => void;
}) {
  if (peer.state.status !== "reconnecting") return null;
  const showExit = preGame && !warmupVisible;
  return (
    <div
      role="status"
      aria-live="polite"
      className="glass flex w-full flex-col items-center gap-2 border-amber-500/40 bg-amber-500/15 px-3 py-2 text-amber-950 dark:text-amber-50"
    >
      <span className="inline-flex items-center gap-1.5 text-sm font-medium">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {deviceOnline
          ? statusMessageText(peer.state) || t("online.reconnecting")
          : t("lobby.onlineOffline")}
      </span>
      {detail && (
        <span className="text-sm text-muted-foreground">
          {detail}
        </span>
      )}
      <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
        <Button
          size="sm"
          variant="glass"
          onClick={() => peer.retryReconnect()}
          disabled={!deviceOnline}
          aria-disabled={!deviceOnline}
          className="w-full sm:w-auto max-sm:h-12"
        >
          {t("online.retry")}
        </Button>
        {showExit && (
          <Button
            size="sm"
            variant="glass"
            onClick={onExit}
            className="w-full sm:w-auto max-sm:h-12"
          >
            {t("online.backSetup")}
          </Button>
        )}
      </div>
    </div>
  );
}

function ConnectionErrorBanner({
  peer,
  warmupVisible,
  isQuick,
  onExit,
}: {
  peer: PeerRoom;
  warmupVisible: boolean;
  isQuick: boolean;
  onExit: () => void;
}) {
  if (peer.state.status !== "error" || warmupVisible) return null;
  return (
    <div
      role="alert"
      className="glass flex w-full flex-col items-center gap-2 border-destructive/30 bg-destructive/15 px-3 py-2"
    >
      <span className="text-sm text-destructive">
        {statusMessageText(peer.state) || t("online.connectFail")}
      </span>
      <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
        {isQuick && (
          <Button
            size="sm"
            variant="glass"
            onClick={() => {
              void peer.startQuickMatch();
            }}
            className="w-full sm:w-auto max-sm:h-12"
          >
            {t("online.tryAgain")}
          </Button>
        )}
        <Button
          size="sm"
          variant="glass"
          onClick={onExit}
          className="w-full sm:w-auto max-sm:h-12"
        >
          {t("online.backSetup")}
        </Button>
      </div>
    </div>
  );
}

function DisconnectedBanner({
  peer,
  deviceOnline,
  warmupVisible,
  isQuick,
  onExit,
}: {
  peer: PeerRoom;
  deviceOnline: boolean;
  warmupVisible: boolean;
  isQuick: boolean;
  onExit: () => void;
}) {
  if (peer.state.status !== "disconnected" || warmupVisible) return null;
  const reason = statusMessageText(peer.state) || t("mm.disconnected");
  return (
    <div
      role="status"
      aria-live="polite"
      className="glass flex w-full flex-col items-center gap-2 border-amber-500/40 bg-amber-500/15 px-3 py-2"
    >
      <span className="text-sm font-medium text-amber-950 dark:text-amber-50">
        {reason}
      </span>
      <div className="flex w-full flex-col gap-1.5 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
        {peer.state.canRetryReconnect && (
          <Button
            size="sm"
            variant="glass"
            onClick={() => peer.retryReconnect()}
            disabled={!deviceOnline}
            aria-disabled={!deviceOnline}
            className="w-full sm:w-auto max-sm:h-12"
          >
            {t("online.retry")}
          </Button>
        )}
        {!peer.state.canRetryReconnect && isQuick && (
          <Button
            size="sm"
            variant="glass"
            onClick={() => {
              void peer.startQuickMatch();
            }}
            className="w-full sm:w-auto max-sm:h-12"
          >
            {t("queue.searchAgain")}
          </Button>
        )}
        <Button
          size="sm"
          variant="glass"
          onClick={onExit}
          className="w-full sm:w-auto max-sm:h-12"
        >
          {t("online.backSetup")}
        </Button>
      </div>
    </div>
  );
}

function OnlineSheets({
  peer,
  settingsOpen,
  preferencesOpen,
  howToPlayOpen,
  pendingPlayerSettings,
  setPendingPlayerSettings,
  setSettingsOpen,
  setPreferencesOpen,
  setHowToPlayOpen,
}: {
  peer: PeerRoom;
  settingsOpen: boolean;
  preferencesOpen: boolean;
  howToPlayOpen: boolean;
  pendingPlayerSettings: PlayerSettings;
  setPendingPlayerSettings: Dispatch<SetStateAction<PlayerSettings>>;
  setSettingsOpen: (open: boolean) => void;
  setPreferencesOpen: (open: boolean) => void;
  setHowToPlayOpen: (open: boolean) => void;
}) {
  const [everSettings, setEverSettings] = useState(false);
  const [everPreferences, setEverPreferences] = useState(false);
  const [everHowToPlay, setEverHowToPlay] = useState(false);
  if (settingsOpen && !everSettings) setEverSettings(true);
  if (preferencesOpen && !everPreferences) setEverPreferences(true);
  if (howToPlayOpen && !everHowToPlay) setEverHowToPlay(true);
  return (
    <>
      {(everSettings || settingsOpen) && (
        <Suspense fallback={null}>
          <SettingsSheet
            isOpen={settingsOpen && peer.state.role === "host"}
            gameMode={GameModes.ONLINE}
            tab="player"
            onTabChange={() => undefined}
            player={pendingPlayerSettings}
            opponent={{
              opponentName: t("settings.opponentFallback"),
              opponentColor: Color.GRAY,
              opponentShape: SymbolShape.O,
              opponentType: PlayerTypes.HUMAN,
              aiDifficulty: AI_Difficulty.EASY,
            }}
            onPlayerChange={setPendingPlayerSettings}
            onOpponentChange={() => undefined}
            onClose={() => {
              if (peer.state.role === "host") {
                peer.updatePendingSettings({
                  displayName: pendingPlayerSettings.displayName,
                  color: pendingPlayerSettings.color,
                  playerShape: pendingPlayerSettings.playerShape,
                });
                saveDisplayName(pendingPlayerSettings.displayName);
                savePreferences({
                  color: pendingPlayerSettings.color,
                  playerShape: pendingPlayerSettings.playerShape,
                });
              }
              setSettingsOpen(false);
            }}
          />
        </Suspense>
      )}

      {(everPreferences || preferencesOpen) && (
        <Suspense fallback={null}>
          <PreferencesSheet
            inMatch
            isOpen={preferencesOpen}
            onClose={() => setPreferencesOpen(false)}
            onHowToPlay={() => {
              setPreferencesOpen(false);
              setHowToPlayOpen(true);
            }}
          />
        </Suspense>
      )}
      {(everHowToPlay || howToPlayOpen) && (
        <Suspense fallback={null}>
          <HelpDrawer
            inline
            variant={variantOf(peer.state.gameState)}
            isOpen={howToPlayOpen}
            onClose={() => setHowToPlayOpen(false)}
            turnDurationMs={turnDurationOf(peer.state.gameState)}
          />
        </Suspense>
      )}
    </>
  );
}

function onlineMessage(status: PeerStatus, fallback: string): string {
  if (status === "creating") return t("online.findingMatch");
  if (status === "waiting") return t("online.waitingOpponent");
  if (status === "connecting") return t("online.connecting");
  if (status === "reconnecting") return fallback || t("online.reconnecting");
  if (status === "error") return fallback;
  return fallback;
}

/**
 * The live line under a Quick Match search.
 *
 * This reports the QUEUE, not the lobby's "players online", because the
 * queue includes the person reading it: "0 players online" while you are the
 * one searching is self-contradictory, and the number you actually want is
 * how many OTHER people you can be paired with right now. So count the rest
 * of the queue, and say so plainly when you are first — which is a real,
 * reassuring state rather than a failure.
 */
function quickMatchDetail(waiting: number | undefined): string {
  if (waiting === undefined) return t("online.queueCheck");
  // The health read can also land before the join has registered, in which
  // case `waiting` undercounts by one — the same "you're first" copy is the
  // right answer either way, and the next poll corrects it.
  const others = Math.max(0, waiting - 1);
  if (others === 0) {
    return t("online.queueFirst");
  }
  return others === 1
    ? t("online.queueOne", { count: others })
    : t("online.queueMany", { count: others });
}

/** The same queue read as `quickMatchDetail`, short enough for the strip. */
function quickStripDetail(waiting: number | undefined): string {
  if (waiting === undefined) return t("queue.stripCheck");
  const others = Math.max(0, waiting - 1);
  if (others === 0) return t("queue.stripFirst");
  return others === 1
    ? t("queue.stripOne", { count: others })
    : t("queue.stripMany", { count: others });
}

/** The link that opens the lobby straight into this room. */
function roomShareUrl(origin: string, roomId: string): string {
  return origin ? `${origin}/?room=${roomId}` : roomId;
}

function RoomIdShare({
  roomId,
  shareUrl,
  onCancel,
}: {
  roomId: string;
  shareUrl: string;
  onCancel: () => void;
}) {
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [copyError, setCopyError] = useState(false);
  const canShare = nativeShareSupported();

  const onCopy = async (kind: "code" | "link", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(false);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), COPY_FLASH_MS);
    } catch {
      setCopyError(true);
    }
  };

  const onShare = () => {
    void nativeShare({
      title: t("online.shareTitle"),
      text: t("online.shareText", { code: roomId }),
      url: shareUrl,
    });
  };

  return (
    <div className="glass flex w-full flex-col items-center gap-2 p-3 max-sm:gap-3 max-sm:p-5">
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-1.5 text-sm font-semibold text-foreground max-sm:text-lg"
      >
        <Wifi className="size-3.5 text-[rgb(var(--player-color))] max-sm:size-5" aria-hidden="true" />
        {t("online.roomReady")}
      </div>
      <p className="text-sm leading-tight text-muted-foreground max-sm:text-center">
        {t("online.sendCode")}
      </p>
      <span
        className="glass-cell max-w-full break-all rounded-lg px-3 py-2 font-mono text-sm font-bold tracking-wide text-foreground sm:text-base"
      >
        <span className="sr-only">{t("online.roomCodeSr")}</span>
        {roomId}
      </span>
      <div className="grid w-full gap-1.5 max-sm:gap-2 sm:flex sm:w-auto">
        <Button
          size="sm"
          variant="glass"
          onClick={() => onCopy("code", roomId)}
          className="w-full sm:w-auto max-sm:h-12"
        >
          <MorphIcon
            icon={copied === "code" ? CheckIcon : CopyIcon}
            className={`size-3.5 ${copied === "code" ? "text-emerald-500" : ""}`}
            aria-hidden="true"
          />
          {t("online.copyCode")}
        </Button>
        <Button
          size="sm"
          variant="glass"
          onClick={() => onCopy("link", shareUrl)}
          className="w-full sm:w-auto max-sm:h-12"
        >
          <MorphIcon
            icon={copied === "link" ? CheckIcon : LinkIcon}
            className={`size-3.5 ${copied === "link" ? "text-emerald-500" : ""}`}
            aria-hidden="true"
          />
          {t("online.copyLink")}
        </Button>
        {canShare && (
          // A phone's own share sheet (Messages, WhatsApp…) is the natural
          // way to invite someone, so it leads the list there.
          <Button size="sm" variant="glass" onClick={onShare} className="w-full max-sm:order-first max-sm:h-12 max-sm:text-base max-sm:font-semibold sm:w-auto">
            <Share2 className="size-3.5" aria-hidden="true" />
            {t("online.share")}
          </Button>
        )}
        <Button
          size="sm"
          variant="glass"
          onClick={onCancel}
          className="w-full sm:w-auto max-sm:h-12"
        >
          {t("online.backSetup")}
        </Button>
      </div>
      {copied && (
        <span role="status" aria-live="polite" className="text-sm text-emerald-600 dark:text-emerald-400">
          {copied === "code" ? t("online.codeCopied") : t("online.linkCopied")}
        </span>
      )}
      {copyError && (
        <span role="status" aria-live="polite" className="text-sm text-destructive">
          {t("online.copyFail")}
        </span>
      )}
    </div>
  );
}

function OnlineConnectionState({
  message,
  detail,
  hint,
  cancelLabel,
  onCancel,
  children,
}: {
  message: string;
  detail?: string;
  /** An offer to make the wait useful, shown between the status and the exit. */
  children?: ReactNode;
  /** Overrides the room-flavoured default. A Quick Match has no room to change. */
  hint?: string;
  cancelLabel?: string;
  onCancel: () => void;
}) {
  return (
    <div className="glass flex flex-col items-center gap-2 p-4 max-sm:gap-3 max-sm:p-6">
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground max-sm:text-base"
      >
        <Loader2 className="size-4 animate-spin text-[rgb(var(--player-color))]" aria-hidden="true" />
        {message}
      </span>
      {detail && (
        <p role="status" aria-live="polite" className="text-sm leading-tight text-muted-foreground max-sm:text-center">
          {detail}
        </p>
      )}
      {children}
      <p className="text-sm leading-tight text-muted-foreground max-sm:text-center">
        {hint ?? t("online.setupHint")}
      </p>
      <Button size="sm" variant="glass" onClick={onCancel} className="w-full sm:w-auto max-sm:h-12">
        {cancelLabel ?? t("online.backSetup")}
      </Button>
    </div>
  );
}
