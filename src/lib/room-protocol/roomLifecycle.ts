import {
  Color,
  GAME_ID,
  GameModes,
  GameStatus,
  GameVariants,
  type GameVariant,
  PLAYER_CONFIG,
  PlayerSymbol,
  SymbolShape,
  TURN_DURATION_MS,
  type PeerSide,
  oppositeSymbol,
  randomPlayerSymbol,
} from "@/game/constants";
import { turnDurationOf, createInitialGameState, freshGameState } from "@/game/logic";
import type { GameState } from "@/game/logic";
import { rebuildDeadline } from "@/game/turnClock";
import { isPeerMessage, migrateLegacyShapes } from "@/lib/peer.wire";
import { chooseGuestColor, chooseGuestShape } from "@/lib/peer.apply";
import type { HostSnapshot } from "@/lib/hostSnapshot";
import { generateRoomId, ROOM_ID_PATTERN } from "@/lib/roomId";
import type { PeerMessage } from "@/lib/peer.wire";
import {
  buildRoomWsUrl,
} from "@/lib/matchmaking";
import { generateGuestDisplayName, getOrCreateGuestIdentity, sanitizeDisplayName } from "@/lib/identity";
import { RoomClient } from "@/lib/roomClient";
import { reportError } from "@/lib/errorReporting";
import { disarmSyncReplyThrottle } from "./hostProtocol";
import type { PeerRole, PeerRoomState, RoomGameRef } from "./state";
import type { PlayerSettings } from "@/game/constants";
import { clearedMessage, keyedMessage } from "./messageI18n";

/**
 * Room lifecycle controller, extracted from usePeerRoom (god-hook
 * decomposition, slice 4): builds the relay RoomClient (routing
 * messages by role), opens a room as host, joins as guest, and tears
 * down on leave.
 */
export interface RoomLifecycleDeps {
  roomRef: { current: RoomClient | null };
  stateRef: RoomGameRef;
  roleRef: { current: PeerRole };
  /** True while the current host room came from a quick-match allocation. */
  quickMatchHostRef: { current: boolean };
  hostSymbolRef: { current: PlayerSymbol | null };
  guestSymbolRef: { current: PlayerSymbol | null };
  hostDisplayName: string;
  hostColor: Color;
  hostShape?: SymbolShape;
  hostVariant?: GameVariant;
  hostTurnDurationMs?: number | null;
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  update: (patch: Partial<PeerRoomState>) => void;
  handleWsEvent: (event: { type: string; [k: string]: unknown }) => void;
  handleSocial?: (message: PeerMessage) => void;
  handleHostData: (message: PeerMessage) => void;
  handleGuestData: (message: PeerMessage) => void;
  stopTimer: () => void;
  rematchPendingRef: { current: boolean };
  /** Sync-reply throttle clock (hostProtocol) — disarmed on room entry
   *  so the first pull of a new room is never dropped by the previous
   *  room's cooldown (review 2026-10-03 repair P2). */
  lastSyncReplyAtRef: { current: number };
  /** Join gate for sync_request — cleared on room entry so a stale
   *  "guest joined" can never leak into the next room. */
  guestJoinedRef: { current: boolean };
  hostPendingSettingsRef: { current: PlayerSettings | null };
  /** Once-per-move reconnect full-deadline-reset budget (relayEvents) —
   *  cleared on room entry like the other room-scoped refs: its
   *  moveCount key restarts each game, so a consumed budget must not
   *  leak into the next room/round (F362). */
  reconnectResetsRef: { current: { moveCount: number } };
  /** Guest optimistic-move rollback snapshot (guestProtocol) — room-scoped:
   *  a snapshot from a previous room can only resurrect that room's state,
   *  so it is cleared on entry with the rest of the carried-over state. */
  pendingGuestStateRef: { current: GameState | null };
  /** Guest snapshot gate (guestProtocol, F618) — room-scoped: a sync_request
   *  left unanswered in the previous room must not admit a snapshot here. */
  syncPendingRef: { current: boolean };
  /** Absent-peer deadline (relayEvents, F712/F726) — room-scoped: a timer
   *  from a previous room's welcome must never fire into this one. */
  waitingForHostTimeoutRef: {
    current: ReturnType<typeof setTimeout> | null;
  };
  /** The absolute deadline behind that timer (relayEvents, F712) —
   *  room-scoped for the same reason. */
  waitingForHostDeadlineAtRef: { current: number | null };
}

/** Graceful teardown: notify the peer/relay BEFORE closing the socket.
 *  F7 regression pin — every close path must send `{type:"leave"}` first;
 *  a frame sent after close is silently dropped, so the peer never learns
 *  the room was left deliberately. Best-effort: send's boolean is ignored
 *  (a dead socket simply can't deliver). No-op on a null ref. */
export function leaveRoom(roomRef: { current: RoomClient | null }) {
  const room = roomRef.current;
  if (!room) return;
  roomRef.current = null;
  if ("setMessageHandler" in room && typeof room.setMessageHandler === "function") {
    room.setMessageHandler(() => {});
  }
  if ("setStatusHandler" in room && typeof room.setStatusHandler === "function") {
    room.setStatusHandler(() => {});
  }
  room.send({ type: "leave" });
  room.close();
}

export function closeRoomForReconnect(roomRef: { current: RoomClient | null }): void {
  const room = roomRef.current;
  if (!room) return;
  roomRef.current = null;
  room.setMessageHandler(() => {});
  room.setStatusHandler(() => {});
  room.closeForReconnect();
}

/** Closes any open room connection before opening a new one. Without
 *  this, a "Try again" after a timeout leaves the old WebSocket open,
 *  and its message handler can corrupt the new room's state via
 *  shared refs. */
function closeExistingRoom(roomRef: RoomLifecycleDeps["roomRef"]) {
  leaveRoom(roomRef);
}

export function clearWaitingForHostDeadline(
  deps: Pick<
    RoomLifecycleDeps,
    "waitingForHostTimeoutRef" | "waitingForHostDeadlineAtRef"
  >,
) {
  if (deps.waitingForHostTimeoutRef.current !== null) {
    clearTimeout(deps.waitingForHostTimeoutRef.current);
    deps.waitingForHostTimeoutRef.current = null;
  }
  deps.waitingForHostDeadlineAtRef.current = null;
}

export function buildRoomClient(deps: RoomLifecycleDeps, wsUrl: string, role: PeerSide, slotToken?: string): RoomClient {
  const { stateRef, roleRef, setState, handleWsEvent, handleHostData, handleGuestData } = deps;
  const identity = getOrCreateGuestIdentity();
  const client = new RoomClient({
    wsUrl,
    game: GAME_ID,
    guestId: identity.guestId,
    displayName: deps.hostDisplayName,
    role,
    slotToken,
  });
  client.setMessageHandler((msg) => {
    if (deps.roomRef.current !== client) return;
    // An older cached client may still send the hexagon the crescent replaced.
    migrateLegacyShapes(msg);
    // `error` is reserved by the relay: it rejects a client-sent one, so
    // every `error` frame here is the relay's own, never a peer's.
    if (msg.type === "welcome" || msg.type === "peer-joined" || msg.type === "peer-reconnected" || msg.type === "peer-left" || msg.type === "error") {
      handleWsEvent(msg as { type: string; [k: string]: unknown });
      if (msg.type === "welcome" && role === "guest") {
        const identity = getOrCreateGuestIdentity();
        client.send({
          type: "join",
          displayName: deps.hostDisplayName,
          guestId: identity.guestId,
          preferredColor: deps.hostColor,
          protocolVersion: 2,
        });
      }
      // F252: the guest's one-shot join fanned out to zero peers if the
      // host socket was down (reconnect grace). When the host comes back
      // the guest gets peer-reconnected — if the game is still WAITING the
      // join was lost and the handshake never ran, so resend it.
      // The same loss happens on a FIRST seat: a matchmaking allocation
      // can leave the waiting host without a seat while the guest's join
      // already fanned out, so peer-joined is the signal it can finally
      // reach a socket.
      if (
        (msg.type === "peer-reconnected" || msg.type === "peer-joined") &&
        role === "guest" &&
        deps.stateRef.current.gameStatus === GameStatus.WAITING
      ) {
        const identity = getOrCreateGuestIdentity();
        client.send({
          type: "join",
          displayName: deps.hostDisplayName,
          guestId: identity.guestId,
          preferredColor: deps.hostColor,
          protocolVersion: 2,
        });
      }
    } else if (isPeerMessage(msg)) {
      if (msg.type === "social_reaction") {
        deps.handleSocial?.(msg);
        return;
      }
      // isPeerMessage is a type predicate — msg is already PeerMessage.
      if (stateRef.current && roleRef.current) {
        if (roleRef.current === "host") {
          handleHostData(msg);
        } else {
          handleGuestData(msg);
          if (stateRef.current.gameStatus !== GameStatus.WAITING) {
            clearWaitingForHostDeadline(deps);
          }
        }
      }
    }
  });
  client.setStatusHandler((status, detail) => {
    if (deps.roomRef.current !== client) return;
    if (detail) {
      reportError(detail, { source: "roomLifecycle.transport" });
    }
    if (status === "connected" && roleRef.current === null) {
      // initial room connect: status will be set in welcome handler
    } else if (status === "reconnecting") {
      // needs-work 10-03 P2: guard the transient writes so transport-side
      // copies can't overwrite the relay's peer-specific grace message
      // ("Host disconnected. Reconnecting…" / peer-left reason lines).
      setState((prev) => {
        if (prev.status === "reconnecting") return prev;
        return { ...prev, status: "reconnecting", ...keyedMessage("mm.reconnecting") };
      });
    } else if (status === "disconnected") {
      setState((prev) => {
        // Terminal relay messages (peer-left reason lines) win over the
        // transport's generic "You left"/"Disconnected" — the relay frame
        // is the authoritative reason (needs-work 10-03 P1).
        //
        // `leftBySelf` is the test, not the message text: the generic "You
        // left" is translated, so comparing it against an English literal
        // silently stopped matching in any other locale and let the generic
        // message overwrite the relay's reason.
        if (prev.status === "disconnected" && prev.message && !prev.leftBySelf) {
          return prev;
        }
        return {
          ...prev,
          status: "disconnected",
          ...keyedMessage("mm.disconnected"),
          canRetryReconnect: prev.status === "reconnecting",
        };
      });
    } else if (status === "error") {
      setState((prev) => ({ ...prev, status: "error", ...keyedMessage("mm.connectionError") }));
    }
  });
  deps.roomRef.current = client;
  return client;
}

function reportRoomConnectFailure(
  deps: RoomLifecycleDeps,
  room: RoomClient,
  role: PeerSide,
  err: unknown,
): void {
  if (deps.roomRef.current !== room) return;
  reportError(err, { source: "roomLifecycle.connect", role });
  deps.update({ status: "error", ...keyedMessage("online.connectFail"), canRetryReconnect: false });
}

export function startAsHost(
  deps: RoomLifecycleDeps,
  providedRoomId?: string,
  wsUrl?: string,
  slotToken?: string,
  resume?: HostSnapshot,
  quickMatch?: boolean,
) {
  const {
    roomRef,
    stateRef,
    roleRef,
    hostDisplayName,
    hostColor,
    hostShape,
    update,
    stopTimer,
  } = deps;
  stopTimer();
  closeExistingRoom(roomRef);
  deps.quickMatchHostRef.current = quickMatch ?? Boolean(slotToken);
  // A stale pending-rematch flag must not leak into the new room —
  // without this a stray rematchAccept arriving right after the room
  // swap is honored against a game that never asked for one
  // (needs-work 2026-09-10 P2).
  deps.rematchPendingRef.current = false;
  // F241: pending identity edits are room-scoped — a leftover from the
  // previous room would apply silently on the next room's rematch accept.
  deps.hostPendingSettingsRef.current = null;
  // Sync state is room-scoped too (review 2026-10-03 repair P2): the
  // joined gate must re-arm (no peer has joined THIS room yet) and the
  // reply throttle must not carry a cooldown over from the last room.
  deps.guestJoinedRef.current = false;
  disarmSyncReplyThrottle(deps.lastSyncReplyAtRef);
  deps.reconnectResetsRef.current.moveCount = -1;
  // Room-scoped like the rest: a snapshot taken in a previous room is
  // never a valid rollback target in this one (F275).
  deps.pendingGuestStateRef.current = null;
  deps.syncPendingRef.current = false;
  clearWaitingForHostDeadline(deps);
  const snapshot = slotToken === undefined ? resume : undefined;
  const roomId = providedRoomId ?? snapshot?.roomId ?? generateRoomId();
  let hostSymbol: PlayerSymbol;
  let guestSymbol: PlayerSymbol;
  let gameState: GameState;
  if (snapshot) {
    hostSymbol = snapshot.hostSymbol;
    guestSymbol = oppositeSymbol(hostSymbol);
    const deadline = snapshot.gameState.turnDeadlineAt;
    const now = Date.now();
    gameState =
      deadline !== undefined && deadline < now
        ? {
            ...snapshot.gameState,
            turnDeadlineAt: rebuildDeadline(
              snapshot.gameState.turnTimeRemaining,
              now,
              turnDurationOf(snapshot.gameState) ?? undefined,
            ),
          }
        : snapshot.gameState;
  } else {
    hostSymbol = randomPlayerSymbol();
    guestSymbol = oppositeSymbol(hostSymbol);
    const resolvedHostShape = hostShape ?? PLAYER_CONFIG[hostSymbol].defaultShape;
    const waitingGame = createInitialGameState({
      gameMode: GameModes.ONLINE,
      variant: deps.quickMatchHostRef.current
        ? GameVariants.VANISH
        : (deps.hostVariant ?? GameVariants.VANISH),
      turnDurationMs: deps.quickMatchHostRef.current
        ? TURN_DURATION_MS
        : (deps.hostTurnDurationMs ?? TURN_DURATION_MS),
      playerXName:
        hostSymbol === PlayerSymbol.X
          ? sanitizeDisplayName(hostDisplayName, generateGuestDisplayName())
          : "Waiting for opponent",
      playerOName:
        hostSymbol === PlayerSymbol.O
          ? sanitizeDisplayName(hostDisplayName, generateGuestDisplayName())
          : "Waiting for opponent",
      playerColor: hostColor,
      opponentColor: chooseGuestColor(Color.BLUE, hostColor),
      playerShape: resolvedHostShape,
      opponentShape: chooseGuestShape(resolvedHostShape, hostSymbol),
      humanSymbol: hostSymbol,
    });
    waitingGame.gameStatus = GameStatus.WAITING;
    gameState = waitingGame;
  }
  stateRef.current = gameState;
  stateRef.roundMoves = snapshot?.roundMoves ?? [];
  stateRef.round = snapshot?.round;
  deps.hostSymbolRef.current = hostSymbol;
  update({
    role: "host",
    status: "creating",
    roomId,
    hostSymbol,
    guestSymbol,
    gameState,
    roundMoves: stateRef.roundMoves,
    round: stateRef.round,
    ...clearedMessage(),
    rematchOutgoing: false,
    leftBySelf: false,
    canRetryReconnect: false,
  });
  roleRef.current = "host";

  const resolvedUrl = wsUrl ?? buildRoomWsUrl(roomId);
  const room = buildRoomClient(deps, resolvedUrl, "host", slotToken);
  room.connect().catch((err) => {
    reportRoomConnectFailure(deps, room, "host", err);
  });
}

export function joinAsGuest(deps: RoomLifecycleDeps, roomId: string, wsUrl?: string, slotToken?: string) {
  const { roomRef, roleRef, update, stopTimer } = deps;
  stopTimer();
  closeExistingRoom(roomRef);
  deps.quickMatchHostRef.current = false;
  deps.rematchPendingRef.current = false;
  deps.hostPendingSettingsRef.current = null;
  deps.guestJoinedRef.current = false;
  disarmSyncReplyThrottle(deps.lastSyncReplyAtRef);
  deps.reconnectResetsRef.current.moveCount = -1;
  deps.syncPendingRef.current = false;
  clearWaitingForHostDeadline(deps);
  const trimmed = roomId.trim();
  if (!ROOM_ID_PATTERN.test(trimmed)) {
    update({ status: "error", ...keyedMessage("mm.enterRoom"), canRetryReconnect: false });
    return;
  }
  // The guest's symbol is assigned by the host's `joined` message — clear
  // any symbol carried over from a previous room so a peer leaving before
  // `joined` arrives crowns nobody instead of a stale recorded symbol.
  deps.guestSymbolRef.current = null;
  // F275: the carried-over GameState belongs to the previous room — every
  // gameStatus gate in this stack reads stateRef (the F252 join resend, the
  // welcome sync pull, the rematchRequested terminal gate), so a stale
  // COMPLETED/ACTIVE reports "game in progress" for a room that has not
  // started and suppresses the resend that unstrands the guest. Seed a
  // fresh WAITING placeholder; the host's `joined`/`gameStart` replaces it
  // wholesale. The optimistic rollback snapshot is room-scoped too — a
  // stray "Invalid move" before that first frame would resurrect the old
  // state.
  const waitingState: GameState = { ...freshGameState(), gameMode: GameModes.ONLINE };
  deps.stateRef.current = waitingState;
  deps.stateRef.roundMoves = [];
  deps.stateRef.round = undefined;
  deps.pendingGuestStateRef.current = null;
  update({ role: "guest", status: "connecting", roomId: trimmed, guestSymbol: null, gameState: waitingState, roundMoves: [], round: undefined, ...keyedMessage("online.joining"), rematchOutgoing: false, leftBySelf: false, canRetryReconnect: false });
  roleRef.current = "guest";

  const resolvedUrl = wsUrl ?? buildRoomWsUrl(trimmed);
  const room = buildRoomClient(deps, resolvedUrl, "guest", slotToken);
  room.connect().catch((err) => {
    reportRoomConnectFailure(deps, room, "guest", err);
  });
}
