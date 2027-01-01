import type { Reaction } from "@/lib/social";
import { useCallback, useEffect, useRef, useState } from "react";
import { Color, GameModes, PlayerSymbol, SymbolShape, type GameVariant } from "@/game/constants";
import { freshGameState } from "@/game/logic";
import type { GameState } from "@/game/logic";
import { roundFrameFields, roundMovesForState, toWireGameState } from "@/lib/peer.wire";
import type { HostSnapshot } from "@/lib/hostSnapshot";
import type { PeerMessage } from "@/lib/peer.wire";
import { RoomClient } from "@/lib/roomClient";
import {
  startTurnTimer,
  stopTurnTimer,
} from "@/lib/room-protocol/turnTimer";
import { handleRelayEvent } from "@/lib/room-protocol/relayEvents";
import { runQuickMatch } from "@/lib/room-protocol/matchmaking";
import {
  joinAsGuest as joinAsGuestImpl,
  startAsHost as startAsHostImpl,
} from "@/lib/room-protocol/roomLifecycle";
import {
  applyHostMove as applyHostMoveMsg,
  acceptIncomingRematch,
  handleHostMessage,
  SYNC_REPLY_COOLDOWN_MS,
} from "@/lib/room-protocol/hostProtocol";
import { handleGuestMessage } from "@/lib/room-protocol/guestProtocol";
import { EMPTY_SERIES } from "@/lib/room-protocol/series";
import { clearedMessage } from "@/lib/room-protocol/messageI18n";
import {
  applyHostPauseFrame,
  applyIncomingReaction,
  applyLocalPause,
  applyRematchAccept,
  applyRematchCancel,
  applyRematchDecline,
  clearTimerRef,
  commitRoleMove,
  expireRematchRequest,
  handlePeerRoomEvent,
  leavePeerRoom,
  resetRoomScopedRefs,
  sendRematchRequest,
  sendSocialReaction,
  shouldRunTurnTimer,
  syncTurnTimer,
  teardownActiveRoom,
  teardownTransport,
} from "@/lib/room-protocol/peerRoomHelpers";
import type {
  PendingPlayerSettings,
  RoomTeardownDeps,
} from "@/lib/room-protocol/peerRoomHelpers";

/**
 * Online play hook for tic-tac-toe.
 *
 * Transport: Cloudflare Durable Object WebSocket relay inside the shared
 * `fuurma-matchmaking` Worker. The hook preserves the same public API so the
 * consuming surface (`OnlineGameSurface`) doesn't need to branch.
 *
 * The hook itself is the composition root: it owns the refs, the state and the
 * wiring between the protocol modules. Every decision it makes — what a pause
 * does to the clock, who may request a rematch, which side may move — lives in
 * a plain function over an explicit dependency bag below, so the rules are
 * testable without React and the hook stays a wiring diagram.
 *
 * Spec: hub/migrations/2026-07-games-do-websocket-migration.md
 */

export type { PeerRole, PeerRoomState, PeerStatus, QueueStage } from "@/lib/room-protocol/state";
import type { PeerRole, PeerRoomState, RoomGameRef } from "@/lib/room-protocol/state";

export {
  SOCIAL_COOLDOWN_MS,
  canSendReaction,
  shouldAcceptReaction,
  freezeGameState,
  rebuildDeadlineGameState,
  canSendHostMove,
  dispatchGuestMove,
  isRematchEligibleGame,
  canRequestRematch,
  canAcceptRematch,
  clearTimerRef,
  clearWaitingForHost,
  resetRoomScopedRefs,
  teardownActiveRoom,
  teardownTransport,
  shouldRunTurnTimer,
  syncTurnTimer,
  applyIncomingReaction,
  sendSocialReaction,
  applyLocalPause,
  applyHostPauseFrame,
  commitRoleMove,
  sendRematchRequest,
  applyRematchAccept,
  applyRematchDecline,
  applyRematchCancel,
  expireRematchRequest,
  handlePeerRoomEvent,
  leavePeerRoom,
} from "@/lib/room-protocol/peerRoomHelpers";
export type {
  PendingPlayerSettings,
  GuestMoveDeps,
  RematchGate,
  ResetRoomScopedRefsDeps,
  RoomTeardownDeps,
  TurnTimerGate,
  IncomingReactionDeps,
  SendReactionDeps,
  LocalPauseDeps,
  HostPauseDeps,
  RoleMoveDeps,
  RematchRequestDeps,
  RematchAcceptDeps,
  RematchDeclineDeps,
  RematchCancelDeps,
  ExpireRematchDeps,
  PeerRoomEventDeps,
  LeaveRoomDeps,
} from "@/lib/room-protocol/peerRoomHelpers";

const initialState: PeerRoomState = {
  role: null,
  status: "idle",
  queue: "none",
  roomId: "",
  hostSymbol: null,
  guestSymbol: null,
  ...clearedMessage(),
  pausedStash: null,
  rematchIncoming: false,
  rematchOutgoing: false,
  leftBySelf: false,
  canRetryReconnect: false,
  series: EMPTY_SERIES,
  gameState: freshGameState(),
  roundMoves: [],
};

interface PeerRoomOptions {
  hostDisplayName: string;
  hostColor: Color;
  hostShape?: SymbolShape;
  gameMode: typeof GameModes.ONLINE;
  hostVariant?: GameVariant;
  hostTurnDurationMs?: number | null;
}

export function usePeerRoom(options: PeerRoomOptions) {
  const [state, setState] = useState<PeerRoomState>(initialState);
  const roomRef = useRef<RoomClient | null>(null);
  const [reaction, setReaction] = useState<{ id: Reaction; at: number } | null>(null);
  const lastReactionRef = useRef(0);
  const lastSentReactionRef = useRef(0);
  const handleSocial = useCallback((message: PeerMessage) => {
    applyIncomingReaction({ lastReactionRef, setReaction }, message);
  }, []);
  const sendReaction = useCallback((id: Reaction) => {
    return sendSocialReaction(
      { status: state.status, roomRef, lastSentReactionRef },
      id,
    );
  }, [state.status]);
  const stateRef: RoomGameRef = useRef<GameState>(initialState.gameState);
  const hostSymbolRef = useRef<PlayerSymbol | null>(null);
  const guestSymbolRef = useRef<PlayerSymbol | null>(null);
  const roleRef = useRef<PeerRole>(null);
  const tickRef = useRef<number | null>(null);
  const matchmakingTicketRef = useRef<string | null>(null);
  const hasStartedRef = useRef(false);
  // Host remembers when it has issued a rematch request. A guest `rematchAccept`
  // is only honored while a host request is pending and the game is terminal.
  // Without this gate a hostile or buggy guest can reset the host mid-game.
  const rematchPendingRef = useRef(false);
  // Guest-side F618 gate: armed only when a sync_request actually left the
  // socket, so guestProtocol applies just the snapshot it asked for.
  const syncPendingRef = useRef(false);
  // Throttle for sync_request replies (hostProtocol): the timestamp of
  // the last state_snapshot send bounds burst pulls to one per window.
  // Seeded one full window in the past so the first pull is answered.
  const lastSyncReplyAtRef = useRef(-SYNC_REPLY_COOLDOWN_MS);
  // True once a peer join was processed in this room — sync_request is
  // gated on this so a never-joined peer cannot pull state snapshots.
  const guestJoinedRef = useRef(false);
  // Host-side rematch deadline (fleet 09-13): a pending request expires
  // after REMATCH_TIMEOUT_MS so the host never waits forever on a guest
  // who walked away mid-prompt. On expiry the host sends rematchCancel —
  // the guest's existing handler clears its prompt.
  const rematchTimeoutRef = useRef<number | null>(null);
  // F712/F726: quick-match peers need a bound while the allocated counterpart
  // has not seated. Create rooms do not; the host must keep its invite code
  // alive. Room-scoped like the rest: cleared on room entry, leave, unmount.
  const waitingForHostTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // F712: the absolute epoch-ms behind that timer — the first opponent-less
  // welcome fixes it, so a reconnect's fresh welcome cannot slide the bound
  // forward by another full timeout per flap.
  const waitingForHostDeadlineAtRef = useRef<number | null>(null);
  // F738: only quick-match hosts have a bounded wait for an absent guest;
  // Create hosts keep their room code live until the invited guest arrives.
  const quickMatchHostRef = useRef(false);
  // Host remembers player settings (name/color/shape) the user edited from
  // the in-game edit button. Those changes only apply on the next rematch so
  // the live game is never mutated while it's in progress.
  const hostPendingSettingsRef = useRef<PendingPlayerSettings | null>(null);
  // Guest remembers the authoritative state right before applying an
  // optimistic move. If the host's authoritative update does not count the
  // move, we roll back so the UI does not drift from the host's state.
  const pendingGuestStateRef = useRef<GameState | null>(null);
  // Reconnect-grace bookkeeping (fleet 09-07 finding 2): the move the
  // last full timer reset was granted for.
  const reconnectResetsRef = useRef({ moveCount: -1 });
  // Overlay pause (fleet 09-22: host's mid-game Settings/Help overlays did
  // not pause the 10s turn timer while local play pauses via setPaused).
  // While paused the interval is stopped and the deadline is frozen; on
  // resume the deadline is rebuilt from the frozen remaining time so the
  // paused span never counts down the turn.
  const pausedRef = useRef(false);
  const [paused, setPausedState] = useState(false);
  // True when the HOST has frozen the clock (online only). Distinct from
  // `paused`, which is this client's own overlay — a guest must reflect the
  // host's pause without conflating it with its own.
  const [hostPaused, setHostPausedState] = useState(false);

  useEffect(() => {
    stateRef.current = state.gameState;
    roleRef.current = state.role;
    guestSymbolRef.current = state.guestSymbol;
    // NOTE: pendingGuestStateRef is NOT cleared here. The effect runs on
    // every state change, including the guest's own optimistic move. If we
    // cleared it here, the rollback path (host rejects move) would see null
    // and the guest would be stuck with an incorrect board. Instead, the
    // ref is cleared in handleGuestData only when an authoritative state
    // update (joined/gameStart/gameUpdate) arrives from the host.
  }, [state.gameState, state.role, state.guestSymbol]);

  const update = useCallback((patch: Partial<PeerRoomState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  }, []);

  const broadcastGameState = useCallback(
    (gameState: GameState, timeoutName?: string) => {
      roomRef.current?.send({
        type: "gameUpdate",
        gameState: toWireGameState(gameState),
        ...roundMovesForState(gameState, stateRef.roundMoves),
        ...roundFrameFields(stateRef.round),
        timeoutName,
      });
    },
    [],
  );

  const commitHostState = useCallback(
    (gameState: GameState) => {
      stateRef.current = gameState;
      const roundMoves = stateRef.roundMoves ?? [];
      setState((prev) => ({ ...prev, gameState, roundMoves }));
      broadcastGameState(gameState);
    },
    [broadcastGameState],
  );

  // Turn clock + host/guest protocols live in room-protocol modules
  // (god-hook decomposition); this hook is the composition root.
  const turnTimerDeps = useCallback(
    () => ({ stateRef, roleRef, tickRef, setState, broadcastGameState }),
    [broadcastGameState],
  );
  const stopTimer = useCallback(() => stopTurnTimer({ tickRef }), []);
  const startTimer = useCallback(() => startTurnTimer(turnTimerDeps()), [turnTimerDeps]);

  const setPaused = useCallback(
    (target: boolean) => {
      applyLocalPause(
        {
          pausedRef,
          roleRef,
          roomRef,
          stateRef,
          setState,
          setPausedState,
          stopTimer,
          broadcastGameState,
        },
        target,
      );
    },
    [broadcastGameState, stopTimer],
  );

  const hostPausedRef = useRef(false);
  const applyHostPause = useCallback(
    (paused: boolean) => {
      applyHostPauseFrame(
        { hostPausedRef, stateRef, setState, setHostPausedState, stopTimer },
        paused,
      );
    },
    [stopTimer],
  );

  const clearRematchTimeout = useCallback(() => {
    clearTimerRef(rematchTimeoutRef);
  }, []);

  const expireRematch = useCallback(() => {
    expireRematchRequest({
      rematchTimeoutRef,
      rematchPendingRef,
      roomRef,
      setState,
    });
  }, []);

  const hostDeps = useCallback(
    () => ({
      stateRef,
      roomRef,
      hostSymbolRef,
      rematchPendingRef,
      lastSyncReplyAtRef,
      guestJoinedRef,
      reconnectResetsRef,
      hostPendingSettingsRef,
      pendingGuestStateRef,
      pausedRef,
      setState,
      commitHostState,
      broadcastGameState,
      stopTimer,
      clearRematchTimeout,
    }),
    [broadcastGameState, commitHostState, stopTimer, clearRematchTimeout],
  );
  const applyHostMove = useCallback(
    (index: number, actor: PlayerSymbol, from?: number) => applyHostMoveMsg(hostDeps(), index, actor, from),
    [hostDeps],
  );
  const handleHostData = useCallback(
    (message: PeerMessage) => handleHostMessage(hostDeps(), message),
    [hostDeps],
  );

  const relayDeps = useCallback(
    () => ({
      roomRef,
      stateRef,
      roleRef,
      quickMatchHostRef,
      hostSymbolRef,
      guestSymbolRef,
      rematchPendingRef,
      reconnectResetsRef,
      pausedRef,
      setState,
      commitHostState,
      broadcastGameState,
      // A dropped pull (send → false while the socket is down) needs no
      // retry — the join resync and the host's next gameUpdate still
      // reconcile the guest. The flag is armed only on a real send, so a
      // snapshot that answers nothing we sent stays ignored (F618).
      requestSync: () => {
        if (roomRef.current?.send({ type: "sync_request" })) {
          syncPendingRef.current = true;
        }
      },
      startTimer,
      stopTimer,
      clearRematchTimeout,
      waitingForHostTimeoutRef,
      waitingForHostDeadlineAtRef,
    }),
    [broadcastGameState, commitHostState, startTimer, stopTimer, clearRematchTimeout],
  );
  const handleWsEvent = useCallback(
    (event: { type: string; [k: string]: unknown }) => {
      handlePeerRoomEvent(
        {
          setReaction,
          handleRelayEvent: (relayEvent) => handleRelayEvent(relayDeps(), relayEvent),
        },
        event,
      );
    },
    [relayDeps],
  );

  const guestDeps = useCallback(
    () => ({
      stateRef,
      guestSymbolRef,
      pendingGuestStateRef,
      rematchPendingRef,
      syncPendingRef,
      clearRematchTimeout,
      onHostPause: applyHostPause,
      setState,
      stopTimer,
    }),
    [stopTimer, clearRematchTimeout, applyHostPause],
  );
  const handleGuestData = useCallback(
    (message: PeerMessage) => handleGuestMessage(guestDeps(), message),
    [guestDeps],
  );

  const lifecycleDeps = useCallback(
    () => ({
      roomRef,
      stateRef,
      roleRef,
      hostSymbolRef,
      guestSymbolRef,
      hostDisplayName: options.hostDisplayName,
      hostColor: options.hostColor,
      hostShape: options.hostShape,
      hostVariant: options.hostVariant,
      hostTurnDurationMs: options.hostTurnDurationMs,
      setState,
      update,
      handleWsEvent,
      handleHostData,
      handleGuestData,
      handleSocial,
      stopTimer,
      rematchPendingRef,
      lastSyncReplyAtRef,
      guestJoinedRef,
      hostPendingSettingsRef,
      reconnectResetsRef,
      pendingGuestStateRef,
      syncPendingRef,
      waitingForHostTimeoutRef,
      waitingForHostDeadlineAtRef,
      quickMatchHostRef,
    }),
    [handleGuestData, handleHostData, handleSocial, handleWsEvent, options.hostColor, options.hostDisplayName, options.hostShape, options.hostTurnDurationMs, options.hostVariant, stopTimer, update],
  );

  const startAsHost = useCallback(
    (
      providedRoomId?: string,
      wsUrl?: string,
      slotToken?: string,
      resume?: HostSnapshot,
      quickMatch?: boolean,
    ) => {
      setState((prev) => ({ ...prev, series: EMPTY_SERIES }));
      startAsHostImpl(lifecycleDeps(), providedRoomId, wsUrl, slotToken, resume, quickMatch);
    },
    [lifecycleDeps],
  );

  const joinAsGuest = useCallback(
    (roomId: string, wsUrl?: string, slotToken?: string) => {
      setState((prev) => ({ ...prev, series: EMPTY_SERIES }));
      joinAsGuestImpl(lifecycleDeps(), roomId, wsUrl, slotToken);
    },
    [lifecycleDeps],
  );


  const markQuickMatchHost = useCallback(() => {
    quickMatchHostRef.current = true;
  }, []);

  const startQuickMatch = useCallback(async () => {
    await runQuickMatch({
      matchmakingTicketRef,
      hasStartedRef,
      stopTimer,
      setStatus: update,
      patchStatus: setState,
      hostDisplayName: options.hostDisplayName,
      startAsHost,
      joinAsGuest,
      markQuickMatchHost,
    });
  }, [joinAsGuest, markQuickMatchHost, options.hostDisplayName, startAsHost, stopTimer, update]);

  const sendMove = useCallback(
    (index: number, from?: number) => {
      commitRoleMove(
        {
          role: state.role,
          status: state.status,
          pausedRef,
          hostSymbolRef,
          guestSymbol: state.guestSymbol,
          roomRef,
          stateRef,
          pendingGuestStateRef,
          setState,
          applyHostMove,
        },
        index,
        from,
      );
    },
    [applyHostMove, state.guestSymbol, state.role, state.status],
  );

  const requestRematch = useCallback(() => {
    sendRematchRequest({
      role: state.role,
      status: state.status,
      gameState: state.gameState,
      rematchIncoming: state.rematchIncoming,
      rematchPendingRef,
      hostSymbolRef,
      guestSymbolRef,
      roomRef,
      rematchTimeoutRef,
      setState,
      clearRematchTimeout,
      expireRematch,
    });
  }, [
    state.role,
    state.status,
    state.gameState,
    state.rematchIncoming,
    clearRematchTimeout,
    expireRematch,
  ]);

  const acceptRematch = useCallback(() => {
    applyRematchAccept({
      role: state.role,
      status: state.status,
      gameState: state.gameState,
      rematchIncoming: state.rematchIncoming,
      roomRef,
      setState,
      acceptIncomingRematch: () => acceptIncomingRematch(hostDeps()),
    });
  }, [
    state.role,
    state.status,
    state.rematchIncoming,
    state.gameState,
    hostDeps,
  ]);

  const declineRematch = useCallback(() => {
    applyRematchDecline({ rematchIncoming: state.rematchIncoming, roomRef, setState });
  }, [state.rematchIncoming]);

  const cancelRematch = useCallback(() => {
    applyRematchCancel({ rematchPendingRef, roomRef, setState, clearRematchTimeout });
  }, [clearRematchTimeout]);

  const teardownDeps = useCallback(
    (): RoomTeardownDeps => ({
      roomRef,
      matchmakingTicketRef,
      hasStartedRef,
      rematchPendingRef,
      quickMatchHostRef,
      rematchTimeoutRef,
      waitingForHostTimeoutRef,
      waitingForHostDeadlineAtRef,
      stopTimer,
    }),
    [stopTimer],
  );

  const leave = useCallback(() => {
    leavePeerRoom({
      setReaction,
      teardown: () => teardownActiveRoom(teardownDeps(), "on leave"),
      pausedRef,
      setPausedState,
      hostPausedRef,
      setHostPausedState,
      resetRoomScopedRefs: () =>
        resetRoomScopedRefs({
          guestJoinedRef,
          lastSyncReplyAtRef,
          hostPendingSettingsRef,
          reconnectResetsRef,
          pendingGuestStateRef,
          syncPendingRef,
        }),
      setState,
    });
  }, [teardownDeps]);

  const closeTransport = useCallback(() => {
    teardownTransport(teardownDeps(), "on transport close");
  }, [teardownDeps]);

  useEffect(() => {
    // state.status gates the timer: while "reconnecting" the socket is down
    // and a forced-move broadcast is silently dropped (RoomClient.send →
    // false), applying a move locally the peer never sees — permanent
    // host/guest divergence (fleet needs-work 2026-09-07 P1 + 09-08 P2).
    syncTurnTimer(
      shouldRunTurnTimer({
        role: state.role,
        status: state.status,
        paused,
        hostPaused,
        gameState: stateRef.current,
      }),
      startTimer,
      stopTimer,
    );
    return () => stopTimer();
  }, [
    state.role,
    state.status,
    paused,
    hostPaused,
    state.gameState.gameStatus,
    state.gameState.winner,
    state.gameState.turnDeadlineAt,
    startTimer,
    stopTimer,
  ]);

  // Unmount cleanup: if the component tears down while a quick-match is
  // mid-poll, the async `startQuickMatch` loop would otherwise keep polling
  // for up to 2 minutes and only cancel the ticket at the very end. That
  // leaks the ticket on the Worker side for the whole grace window. Nilling
  // the ticket ref here breaks the poll loop immediately, and we fire a
  // best-effort `leaveMatch` so the Worker drops the ticket now. We also
  // close the room socket and stop the timer. No setState on unmount.
  // F257: an armed 30s rematch timeout must not survive unmount — it
  // would fire send() on a closed room and setState on a dead tree.
  // F712: an armed host-absent deadline must not fire on a dead tree.
  useEffect(() => {
    return () => {
      teardownTransport(teardownDeps(), "on unmount");
    };
  }, [teardownDeps]);

  const retryReconnect = useCallback(() => {
    roomRef.current?.reconnectNow();
  }, []);

  const updatePendingSettings = useCallback((next: PendingPlayerSettings) => {
    hostPendingSettingsRef.current = next;
  }, []);

  return {
    state,
    reaction, sendReaction,
    startAsHost,
    startQuickMatch,
    joinAsGuest,
    sendMove,
    requestRematch,
    acceptRematch,
    declineRematch,
    cancelRematch,
    retryReconnect,
    leave,
    closeTransport,
    updatePendingSettings,
    setPaused,
    paused,
    // True while the HOST has frozen the clock — a guest needs this to
    // disable its board and stop its countdown for the same reason a local
    // pause does. A host never sets this.
    hostPaused,
  };
}
