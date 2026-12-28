import {
  GameStatus,
  REMATCH_TIMEOUT_MS,
  type PlayerSettings,
  type PlayerSymbol,
} from "@/game/constants";
import { isGameActive, type GameState } from "@/game/logic";
import { freezeRemaining, rebuildDeadline } from "@/game/turnClock";
import { applyAuthorizedMove } from "@/lib/peer.apply";
import type { PeerMessage } from "@/lib/peer.wire";
import type { RoomClient } from "@/lib/roomClient";
import type { Reaction } from "@/lib/social";
import { disarmSyncReplyThrottle } from "./hostProtocol";
import { clearedMessage, keyedMessage } from "./messageI18n";
import { abandonTicket } from "./matchmaking";
import { closeRoomForReconnect, leaveRoom } from "./roomLifecycle";
import { EMPTY_SERIES } from "./series";
import type { PeerRole, PeerRoomState, PeerStatus } from "./state";

export type PendingPlayerSettings = PlayerSettings;

export const SOCIAL_COOLDOWN_MS = 3000;

export function canSendReaction(
  status: PeerStatus,
  lastSentAt: number,
  now = Date.now(),
): boolean {
  return status === "connected" && now - lastSentAt >= SOCIAL_COOLDOWN_MS;
}

export function shouldAcceptReaction(
  message: PeerMessage,
  lastReceivedAt: number,
  now = Date.now(),
): message is { type: "social_reaction"; id: Reaction } {
  return message.type === "social_reaction" && now - lastReceivedAt >= SOCIAL_COOLDOWN_MS;
}

export function freezeGameState(current: GameState, now = Date.now()): GameState {
  if (current.turnDeadlineAt === undefined) return current;
  return {
    ...current,
    turnTimeRemaining: freezeRemaining(current.turnDeadlineAt, now),
  };
}

export function rebuildDeadlineGameState(current: GameState, now = Date.now()): GameState {
  if (current.turnDeadlineAt === undefined) return current;
  return {
    ...current,
    turnDeadlineAt: rebuildDeadline(current.turnTimeRemaining, now),
  };
}

export function canSendHostMove(
  status: PeerStatus,
  hostSymbol: PlayerSymbol | null,
): hostSymbol is PlayerSymbol {
  return status === "connected" && hostSymbol !== null;
}

export interface GuestMoveDeps {
  roomRef: { current: RoomClient | null };
  stateRef: { current: GameState };
  pendingGuestStateRef: { current: GameState | null };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
}

export function dispatchGuestMove(
  deps: GuestMoveDeps,
  index: number,
  guestSymbol: PlayerSymbol | null,
  from?: number,
): boolean {
  if (!guestSymbol) return false;
  const optimistic = applyAuthorizedMove(deps.stateRef.current, index, guestSymbol, from);
  if (!optimistic) return false;

  const sent =
    deps.roomRef.current?.send(
      from === undefined ? { type: "move", index } : { type: "move", index, from },
    ) ?? false;
  if (!sent) return false;

  if (deps.pendingGuestStateRef.current === null) {
    deps.pendingGuestStateRef.current = deps.stateRef.current;
  }
  deps.stateRef.current = optimistic;
  deps.setState((prev) => ({ ...prev, gameState: optimistic }));
  return true;
}

export function isRematchEligibleGame(gameState: GameState): boolean {
  return gameState.winner !== null && gameState.gameStatus === GameStatus.COMPLETED;
}

export interface RematchGate {
  status: PeerStatus;
  gameState: GameState;
  isRematchPending: boolean;
  isRematchIncoming: boolean;
  ownSymbol: PlayerSymbol | null;
}

export function canRequestRematch(
  gate: RematchGate,
): gate is RematchGate & { ownSymbol: PlayerSymbol } {
  if (gate.status !== "connected") return false;
  if (!isRematchEligibleGame(gate.gameState)) return false;
  if (gate.isRematchPending) return false;
  if (gate.isRematchIncoming) return false;
  return gate.ownSymbol !== null;
}

export function canAcceptRematch(
  status: PeerStatus,
  gameState: GameState,
  isRematchIncoming: boolean,
): boolean {
  return status === "connected" && isRematchIncoming && isRematchEligibleGame(gameState);
}

export function clearTimerRef(
  ref: { current: ReturnType<typeof setTimeout> | number | null },
): void {
  if (ref.current !== null) {
    clearTimeout(ref.current);
    ref.current = null;
  }
}

export function clearWaitingForHost(
  timeoutRef: { current: ReturnType<typeof setTimeout> | null },
  deadlineRef: { current: number | null },
): void {
  clearTimerRef(timeoutRef);
  deadlineRef.current = null;
}

export interface ResetRoomScopedRefsDeps {
  guestJoinedRef: { current: boolean };
  lastSyncReplyAtRef: { current: number };
  hostPendingSettingsRef: { current: PendingPlayerSettings | null };
  reconnectResetsRef: { current: { moveCount: number } };
  pendingGuestStateRef: { current: GameState | null };
  syncPendingRef: { current: boolean };
}

export function resetRoomScopedRefs(deps: ResetRoomScopedRefsDeps): void {
  deps.guestJoinedRef.current = false;
  disarmSyncReplyThrottle(deps.lastSyncReplyAtRef);
  deps.hostPendingSettingsRef.current = null;
  deps.reconnectResetsRef.current.moveCount = -1;
  deps.pendingGuestStateRef.current = null;
  deps.syncPendingRef.current = false;
}

export interface RoomTeardownDeps {
  roomRef: { current: RoomClient | null };
  matchmakingTicketRef: { current: string | null };
  hasStartedRef: { current: boolean };
  rematchPendingRef: { current: boolean };
  quickMatchHostRef: { current: boolean };
  rematchTimeoutRef: { current: ReturnType<typeof setTimeout> | number | null };
  waitingForHostTimeoutRef: { current: ReturnType<typeof setTimeout> | null };
  waitingForHostDeadlineAtRef: { current: number | null };
  stopTimer: () => void;
}

function teardownRoomScopedState(deps: RoomTeardownDeps, reason: string): void {
  abandonTicket({ matchmakingTicketRef: deps.matchmakingTicketRef }, reason);
  deps.hasStartedRef.current = false;
  deps.rematchPendingRef.current = false;
  deps.quickMatchHostRef.current = false;
  clearTimerRef(deps.rematchTimeoutRef);
  clearWaitingForHost(deps.waitingForHostTimeoutRef, deps.waitingForHostDeadlineAtRef);
}

export function teardownActiveRoom(deps: RoomTeardownDeps, reason: string): void {
  teardownRoomScopedState(deps, reason);
  leaveRoom(deps.roomRef);
  deps.stopTimer();
}

export function teardownTransport(deps: RoomTeardownDeps, reason: string): void {
  teardownRoomScopedState(deps, reason);
  closeRoomForReconnect(deps.roomRef);
  deps.stopTimer();
}

export interface TurnTimerGate {
  role: PeerRole;
  status: PeerStatus;
  paused: boolean;
  hostPaused: boolean;
  gameState: GameState;
}

export function shouldRunTurnTimer(gate: TurnTimerGate): boolean {
  if (gate.role !== "host" && gate.role !== "guest") return false;
  if (gate.status !== "connected") return false;
  if (gate.paused) return false;
  if (gate.hostPaused) return false;
  return isGameActive(gate.gameState);
}

export function syncTurnTimer(
  active: boolean,
  startTimer: () => void,
  stopTimer: () => void,
): void {
  if (active) {
    startTimer();
    return;
  }
  stopTimer();
}

export interface IncomingReactionDeps {
  lastReactionRef: { current: number };
  setReaction: (reaction: { id: Reaction; at: number } | null) => void;
}

export function applyIncomingReaction(
  deps: IncomingReactionDeps,
  message: PeerMessage,
): void {
  const now = Date.now();
  if (!shouldAcceptReaction(message, deps.lastReactionRef.current, now)) return;
  deps.lastReactionRef.current = now;
  deps.setReaction({ id: message.id, at: now });
}

export interface SendReactionDeps {
  status: PeerStatus;
  roomRef: { current: RoomClient | null };
  lastSentReactionRef: { current: number };
}

export function sendSocialReaction(deps: SendReactionDeps, id: Reaction): boolean {
  const now = Date.now();
  if (!canSendReaction(deps.status, deps.lastSentReactionRef.current, now)) return false;
  const sent = deps.roomRef.current?.send({ type: "social_reaction", id }) ?? false;
  if (sent) deps.lastSentReactionRef.current = now;
  return sent;
}

export interface LocalPauseDeps {
  pausedRef: { current: boolean };
  roleRef: { current: PeerRole };
  roomRef: { current: RoomClient | null };
  stateRef: { current: GameState };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  setPausedState: (paused: boolean) => void;
  stopTimer: () => void;
  broadcastGameState: (gameState: GameState, timeoutName?: string) => void;
}

export function applyLocalPause(deps: LocalPauseDeps, target: boolean): void {

  if (deps.pausedRef.current === target) return;
  deps.pausedRef.current = target;
  deps.setPausedState(target);

  if (deps.roleRef.current === "host") {
    deps.roomRef.current?.send({ type: "pause", paused: target });
  }
  const current = deps.stateRef.current;
  if (!isGameActive(current)) return;
  if (target) {
    freezeLocalClock(deps, current);
    return;
  }
  rebuildLocalClock(deps, current);
}

function freezeLocalClock(deps: LocalPauseDeps, current: GameState): void {
  deps.stopTimer();
  const frozen = freezeGameState(current);
  if (frozen === current) return;
  deps.stateRef.current = frozen;
  deps.setState((prev) => ({ ...prev, gameState: frozen }));
}

function rebuildLocalClock(deps: LocalPauseDeps, current: GameState): void {
  if (deps.roleRef.current !== "host") return;
  const rebuilt = rebuildDeadlineGameState(current);
  if (rebuilt === current) return;
  deps.stateRef.current = rebuilt;
  deps.setState((prev) => ({ ...prev, gameState: rebuilt }));
  deps.broadcastGameState(rebuilt);
}

export interface HostPauseDeps {
  hostPausedRef: { current: boolean };
  stateRef: { current: GameState };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  setHostPausedState: (paused: boolean) => void;
  stopTimer: () => void;
}

export function applyHostPauseFrame(deps: HostPauseDeps, paused: boolean): void {
  if (deps.hostPausedRef.current === paused) return;
  deps.hostPausedRef.current = paused;
  deps.setHostPausedState(paused);
  if (!paused) return;

  deps.stopTimer();
  const current = deps.stateRef.current;
  if (!isGameActive(current)) return;
  const frozen = freezeGameState(current);
  if (frozen === current) return;
  deps.setState((prev) => ({ ...prev, gameState: frozen }));
}

export interface RoleMoveDeps {
  role: PeerRole;
  status: PeerStatus;
  pausedRef: { current: boolean };
  hostSymbolRef: { current: PlayerSymbol | null };
  guestSymbol: PlayerSymbol | null;
  roomRef: { current: RoomClient | null };
  stateRef: { current: GameState };
  pendingGuestStateRef: { current: GameState | null };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  applyHostMove: (index: number, actor: PlayerSymbol, from?: number) => void;
}

export function commitRoleMove(deps: RoleMoveDeps, index: number, from?: number): void {

  if (deps.pausedRef.current) return;
  if (deps.role === "host") {

    const hostSymbol = deps.hostSymbolRef.current;
    if (!canSendHostMove(deps.status, hostSymbol)) return;
    deps.applyHostMove(index, hostSymbol, from);
    return;
  }
  if (deps.role === "guest") {
    dispatchGuestMove(
      {
        roomRef: deps.roomRef,
        stateRef: deps.stateRef,
        pendingGuestStateRef: deps.pendingGuestStateRef,
        setState: deps.setState,
      },
      index,
      deps.guestSymbol,
      from,
    );
  }
}

export interface RematchRequestDeps {
  role: PeerRole;
  status: PeerStatus;
  gameState: GameState;
  rematchIncoming: boolean;
  rematchPendingRef: { current: boolean };
  hostSymbolRef: { current: PlayerSymbol | null };
  guestSymbolRef: { current: PlayerSymbol | null };
  roomRef: { current: RoomClient | null };
  rematchTimeoutRef: { current: number | null };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  clearRematchTimeout: () => void;
  expireRematch: () => void;
}

export function sendRematchRequest(deps: RematchRequestDeps): void {

  const ownSymbol =
    deps.role === "host" ? deps.hostSymbolRef.current : deps.guestSymbolRef.current;
  const gate: RematchGate = {
    status: deps.status,
    gameState: deps.gameState,
    isRematchPending: deps.rematchPendingRef.current,
    isRematchIncoming: deps.rematchIncoming,
    ownSymbol,
  };
  if (!canRequestRematch(gate)) return;

  deps.rematchPendingRef.current = true;
  deps.roomRef.current?.send({ type: "rematchRequested", requesterSymbol: gate.ownSymbol });
  deps.clearRematchTimeout();
  deps.rematchTimeoutRef.current = window.setTimeout(deps.expireRematch, REMATCH_TIMEOUT_MS);
  deps.setState((prev) => ({
    ...prev,
    ...keyedMessage("peer.waitingAccept"),
    rematchOutgoing: true,
  }));
}

export interface RematchAcceptDeps {
  role: PeerRole;
  status: PeerStatus;
  gameState: GameState;
  rematchIncoming: boolean;
  roomRef: { current: RoomClient | null };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  acceptIncomingRematch: () => void;
}

export function applyRematchAccept(deps: RematchAcceptDeps): void {

  if (!canAcceptRematch(deps.status, deps.gameState, deps.rematchIncoming)) return;
  if (deps.role === "host") {
    deps.acceptIncomingRematch();
    return;
  }
  deps.roomRef.current?.send({ type: "rematchAccept" });
  deps.setState((prev) => ({ ...prev, ...clearedMessage(), rematchIncoming: false }));
}

export interface RematchDeclineDeps {
  rematchIncoming: boolean;
  roomRef: { current: RoomClient | null };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
}

export function applyRematchDecline(deps: RematchDeclineDeps): void {

  if (!deps.rematchIncoming) return;
  deps.roomRef.current?.send({ type: "rematchDecline" });
  deps.setState((prev) => ({ ...prev, ...clearedMessage(), rematchIncoming: false }));
}

export interface RematchCancelDeps {
  rematchPendingRef: { current: boolean };
  roomRef: { current: RoomClient | null };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  clearRematchTimeout: () => void;
}

export function applyRematchCancel(deps: RematchCancelDeps): void {

  if (!deps.rematchPendingRef.current) return;
  deps.rematchPendingRef.current = false;
  deps.clearRematchTimeout();
  deps.roomRef.current?.send({ type: "rematchCancel" });
  deps.setState((prev) => ({ ...prev, ...clearedMessage(), rematchOutgoing: false }));
}

export interface ExpireRematchDeps {
  rematchTimeoutRef: { current: number | null };
  rematchPendingRef: { current: boolean };
  roomRef: { current: RoomClient | null };
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
}

export function expireRematchRequest(deps: ExpireRematchDeps): void {
  deps.rematchTimeoutRef.current = null;
  if (!deps.rematchPendingRef.current) return;
  deps.rematchPendingRef.current = false;
  deps.roomRef.current?.send({ type: "rematchCancel" });
  deps.setState((prev) => ({
    ...prev,
    ...keyedMessage("peer.rematchExpired"),
    rematchOutgoing: false,
  }));
}

export interface PeerRoomEventDeps {
  setReaction: (reaction: { id: Reaction; at: number } | null) => void;
  handleRelayEvent: (event: { type: string; [k: string]: unknown }) => void;
}

export function handlePeerRoomEvent(
  deps: PeerRoomEventDeps,
  event: { type: string; [k: string]: unknown },
): void {
  if (event.type === "peer-left") deps.setReaction(null);
  deps.handleRelayEvent(event);
}

export interface LeaveRoomDeps {
  setReaction: (reaction: { id: Reaction; at: number } | null) => void;
  teardown: () => void;
  pausedRef: { current: boolean };
  setPausedState: (paused: boolean) => void;
  hostPausedRef: { current: boolean };
  setHostPausedState: (paused: boolean) => void;
  resetRoomScopedRefs: () => void;
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
}

export function leavePeerRoom(deps: LeaveRoomDeps): void {
  deps.setReaction(null);
  deps.teardown();
  deps.pausedRef.current = false;
  deps.setPausedState(false);
  deps.hostPausedRef.current = false;
  deps.setHostPausedState(false);

  deps.resetRoomScopedRefs();
  deps.setState((prev) => ({
    ...prev,
    status: "disconnected",
    queue: "none",
    ...keyedMessage("peer.youLeft"),
    rematchIncoming: false,
    rematchOutgoing: false,
    leftBySelf: true,
    canRetryReconnect: false,
    series: EMPTY_SERIES,
  }));
}
