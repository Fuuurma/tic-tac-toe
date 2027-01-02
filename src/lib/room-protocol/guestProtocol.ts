import { rebuildDeadline } from "@/game/turnClock";
import { GameStatus, PlayerSymbol, oppositeSymbol } from "@/game/constants";
import { turnDurationOf, isGameActive } from "@/game/logic";
import type { GameState } from "@/game/logic";
import { type PeerMessage } from "@/lib/peer.wire";
import { applyForfeitIfActive } from "@/lib/peer.apply";
import { clearedMessage, keyedMessage } from "./messageI18n";
import type { PeerRoomMessage, PeerRoomState } from "./state";
import { recordSeriesRound } from "./series";

/** Guest-facing notice while the host's clock is frozen. */
// Localised at each use site (never stored): the pause notice must read
// the same value everywhere it is compared and set. A language switch
// mid-pause leaves the old notice up until the next frame — harmless.

/**
 * Guest-side game protocol.
 *
 * The guest treats the host as authoritative: `joined`/`gameStart`/
 * `gameUpdate` snapshots replace local state (and clear the optimistic
 * rollback snapshot), rematch prompts are display-only, and a host
 * `leave` ends the game with the guest as winner by forfeit.
 */
export interface GuestProtocolDeps {
  stateRef: { current: GameState; round?: number };
  guestSymbolRef: { current: PlayerSymbol | null };
  /** Optimistic-move rollback snapshot; cleared ONLY on an
   *  authoritative host update (never in the ref-sync effect). */
  pendingGuestStateRef: { current: GameState | null };
  /** True while THIS guest has an unanswered rematch request out. The host
   *  gates its prompt on the same flag, so without it here both sides can
   *  prompt at once and each waits 30s on the other. */
  rematchPendingRef: { current: boolean };
  /** True while THIS guest has a sync_request out and no snapshot answered
   *  it yet. Only a solicited state_snapshot may overwrite a live game; an
   *  unsolicited one (a stale or hostile frame) must not clobber play. */
  syncPendingRef: { current: boolean };
  /** Cancels this guest's rematch-expiry timer. */
  clearRematchTimeout: () => void;
  /**
   * Applies the host's pause to this guest's own clock. Separate from the
   * local `setPaused` because a guest must never REBUILD its deadline from
   * the frozen value — its real deadline stayed truthful while the host's
   * clock was stopped, so rebuilding would overstate the remaining time by
   * the whole pause. Freezing only stops the display draining.
   */
  onHostPause: (paused: boolean) => void;
  setState: React.Dispatch<React.SetStateAction<PeerRoomState>>;
  stopTimer: () => void;
}

const messageSnapshot = (state: PeerRoomState): PeerRoomMessage => ({
  message: state.message,
  messageKey: state.messageKey ?? null,
  messageVars: state.messageVars,
});

const completedStateFingerprint = (state: GameState): string =>
  JSON.stringify(state, (key, value) =>
    key === "turnDeadlineAt" ||
    key === "turnTimeRemaining" ||
    key === "lastMoveAt" ||
    key === "turnNotice"
      ? undefined
      : value,
  );

const sameCompletedState = (current: GameState, incoming: GameState): boolean =>
  current.gameStatus === GameStatus.COMPLETED &&
  incoming.gameStatus === GameStatus.COMPLETED &&
  completedStateFingerprint(current) === completedStateFingerprint(incoming);

/**
 * Handles one peer message addressed to the guest (routed by role in
 * buildRoomClient).
 */
export function handleGuestMessage(deps: GuestProtocolDeps, message: PeerMessage) {
  const {
    stateRef,
    guestSymbolRef,
    pendingGuestStateRef,
    rematchPendingRef,
    syncPendingRef,
    clearRematchTimeout,
    setState,
    stopTimer,
  } = deps;
  {
    if (message.type === "joined" || message.type === "gameStart" || message.type === "gameUpdate" || message.type === "state_snapshot") {
      const frameRound = message.round;
      const trackedRound = stateRef.round;
      if (frameRound === undefined) {
        stateRef.round = undefined;
      } else if (trackedRound !== undefined && frameRound < trackedRound) {
        return;
      }
      const newerRound =
        frameRound !== undefined &&
        trackedRound !== undefined &&
        frameRound > trackedRound;
      const sameRound =
        frameRound !== undefined &&
        trackedRound !== undefined &&
        frameRound === trackedRound;
      const roundTransition =
        newerRound || (frameRound !== undefined && trackedRound === undefined);
      // A snapshot is only applied when this guest asked for one
      // (reconnect resync). An unsolicited snapshot must not overwrite a
      // live board. A solicited one is consumed here, so a duplicate or
      // late second snapshot is ignored.
      if (message.type === "state_snapshot" && !syncPendingRef.current) return;
      // A gameStart mid-play (ACTIVE with moves already made) is a
      // stale or hostile frame; applying it would wipe the live game. Join
      // gameStarts arrive from WAITING, and rematch gameStarts arrive after
      // a terminal game, so both still apply.
      if (
        message.type === "gameStart" &&
        !newerRound &&
        isGameActive(stateRef.current) &&
        stateRef.current.moveCount > 0
      ) {
        return;
      }
      const pending = pendingGuestStateRef.current;
      const moveRejected =
        pending !== null &&
        pending.moveCount === message.gameState.moveCount &&
        !roundTransition;
      if (
        sameRound &&
        message.gameState.moveCount < stateRef.current.moveCount &&
        !moveRejected
      ) {
        return;
      }
      if (
        sameRound &&
        stateRef.current.gameStatus === GameStatus.COMPLETED &&
        !moveRejected &&
        !sameCompletedState(stateRef.current, message.gameState)
      ) {
        return;
      }
      if (
        message.type !== "gameStart" &&
        !newerRound &&
        isGameActive(stateRef.current) &&
        message.gameState.moveCount < stateRef.current.moveCount &&
        !moveRejected
      ) {
        return;
      }
      if (message.type === "state_snapshot") {
        syncPendingRef.current = false;
      }
      // Anchor the deadline to THIS clock: the wire state carries only
      // `turnTimeRemaining` (toWireGameState strips the host's absolute
      // deadline), so `now + remaining` is skew-free. A deadline that does
      // arrive (older/hostile peer) is still host-clock — ignore it and
      // synthesize the same way.
      const gameState = isGameActive(message.gameState)
        ? {
            ...message.gameState,
            turnDeadlineAt: rebuildDeadline(
              message.gameState.turnTimeRemaining,
              Date.now(),
              turnDurationOf(message.gameState) ?? undefined,
            ),
          }
        : message.gameState;
      // Capture the rollback snapshot BEFORE clearing it. The host cannot
      // send an `error` (the relay reserves that type and bounces it back to
      // the sender), so it resyncs with a plain authoritative update instead.
      // An update whose moveCount still equals the pre-move snapshot means
      // the host rejected our optimistic move — say so, rather than letting
      // the mark silently vanish.
      const previousGameStatus = stateRef.current.gameStatus;
      const previousWinner = stateRef.current.winner;
      const previousGuestSymbol = guestSymbolRef.current;
      const localMidRound =
        isGameActive(stateRef.current) && stateRef.current.moveCount > 0;
      const startsNextRound =
        previousGameStatus === GameStatus.COMPLETED &&
        !moveRejected &&
        (roundTransition ||
          (frameRound === undefined && isGameActive(message.gameState)));
      const assignedSymbol = "symbol" in message ? message.symbol : undefined;
      const timeoutName =
        message.type === "gameUpdate" ? message.timeoutName : undefined;
      const seatAssignmentAllowed =
        message.type === "gameStart" ||
        previousGuestSymbol === null ||
        !localMidRound;
      const effectiveSymbol =
        assignedSymbol !== undefined && seatAssignmentAllowed
          ? assignedSymbol
          : null;
      stateRef.current = gameState;
      if (frameRound !== undefined) {
        stateRef.round = frameRound;
      }
      // An authoritative state update supersedes any pending optimistic
      // move, so clear the rollback snapshot. This is the ONLY place we
      // clear it — the ref-sync effect does NOT clear it because that
      // effect also fires on the guest's own optimistic move.
      pendingGuestStateRef.current = null;
      if (effectiveSymbol !== null) {
        guestSymbolRef.current = effectiveSymbol;
      }
      // A new game supersedes any request of ours that is still out: the
      // host answering it IS the accept. Leaving the flag set would make the
      // guest cancel a request nobody is waiting on, and block it from
      // asking for a third game until the 30s expiry fired.
      if (message.type === "gameStart") {
        rematchPendingRef.current = false;
        clearRematchTimeout();
      }
      setState((prev) => {
        const localSymbol = effectiveSymbol ?? prev.guestSymbol;
        const guestSymbolBeforeRound = previousGuestSymbol ?? prev.guestSymbol;
        return {
          ...prev,
          ...(startsNextRound && guestSymbolBeforeRound !== null
            ? {
                series: recordSeriesRound(prev.series, {
                  hostSymbol: oppositeSymbol(guestSymbolBeforeRound),
                  guestSymbol: guestSymbolBeforeRound,
                  winner: previousWinner,
                }),
              }
            : {}),
          status: "connected",
          gameState,
          roundMoves: message.roundMoves ?? (message.type === "gameStart" ? [] : prev.roundMoves),
          guestSymbol: localSymbol,
          ...(timeoutName !== undefined
            ? keyedMessage("peer.timeout", { name: timeoutName })
            : moveRejected
              ? keyedMessage("peer.moveRejected")
              : clearedMessage()),
          rematchOutgoing: message.type === "gameStart" ? false : prev.rematchOutgoing,
          // A terminal frame (state_snapshot/joined resync on a finished
          // game) does not supersede a live rematch prompt — only a new
          // ACTIVE game does.
          rematchIncoming: isGameActive(gameState) ? false : prev.rematchIncoming,
        };
      });
      return;
    }
    if (message.type === "rematchRequested") {
      const state = stateRef.current;
      // Mirror the host-side accept gate — a rematch prompt is only
      // meaningful on a terminal game. A mid-game request from a hostile
      // or buggy host must not pop the prompt over live play.
      if (state.winner === null || state.gameStatus !== GameStatus.COMPLETED) return;
      // Mirror the host's own pending gate (hostProtocol rematchRequested):
      // only one request may be in flight. Without this, a mutual ask leaves
      // both sides showing a prompt plus a "waiting for opponent" cancel,
      // each waiting 30s on the other with no way to settle it.
      if (rematchPendingRef.current) return;
      setState((prev) => {
        // A prompt already up is a no-op: answering one request and asking
        // another would leave both players waiting.
        if (prev.rematchIncoming) return prev;
        const ownSymbol = guestSymbolRef.current ?? prev.guestSymbol ?? null;
        if (ownSymbol === null) return prev;
        return {
          ...prev,
          ...keyedMessage("peer.wantsRematch", {
            name: state.players[oppositeSymbol(ownSymbol)].username,
          }),
          rematchIncoming: true,
        };
      });
      return;
    }
    if (message.type === "rematchCancel") {
      // Host withdrew a pending rematch request before the guest responded.
      // Clear the prompt so the guest UI no longer offers accept/decline.
      // Gate on the explicit rematchIncoming flag — never on the
      // user-facing message copy.
      setState((prev) =>
        prev.rematchIncoming
          ? { ...prev, ...keyedMessage("peer.rematchWithdrawn"), rematchIncoming: false }
          : prev,
      );
      return;
    }
    if (message.type === "rematchDecline") {
      if (!rematchPendingRef.current) return;
      rematchPendingRef.current = false;
      clearRematchTimeout();
      setState((prev) => ({
        ...prev,
        ...keyedMessage("peer.rematchDeclined"),
        rematchOutgoing: false,
      }));
      return;
    }
    if (message.type === "pause") {
      // The host froze the clock. Stop counting down (the countdown racing
      // to 0 against a stopped clock read as the game having expired) and
      // say why, so a refused move is legible rather than a mark that simply
      // disappears. The host is authoritative here; a guest cannot move the
      // host's clock with this frame.
      deps.onHostPause(message.paused);
      setState((prev) => {
        if (message.paused) {
          // Stash a live notice instead of destroying it — a
          // rematch prompt or error text outlives the pause and comes
          // back on resume. An empty/already-paused message stashes
          // nothing (and a repeated pause frame keeps the stash).
          const live = prev.message !== "" && prev.messageKey !== "peer.hostPaused";
          return {
            ...prev,
            ...keyedMessage("peer.hostPaused"),
            pausedStash: live ? messageSnapshot(prev) : prev.pausedStash,
          };
        }
        // Resume clears only the pause notice: restore the
        // stash if the pause text is still on screen, else leave
        // whatever a mid-pause frame wrote alone.
        if (prev.messageKey !== "peer.hostPaused") {
          return { ...prev, pausedStash: null };
        }
        return {
          ...prev,
          ...(prev.pausedStash ?? clearedMessage()),
          pausedStash: null,
        };
      });
      return;
    }
    if (message.type === "joinRefused") {
      stopTimer();
      setState((prev) => ({
        ...prev,
        status: "disconnected" as const,
        ...keyedMessage("peer.upgradeRequired"),
        canRetryReconnect: false,
      }));
      return;
    }
    if (message.type === "leave") {
      // Host explicitly left. The close event will follow, but we can
      // show a more specific message now.
      stopTimer();
      rematchPendingRef.current = false;
      clearRematchTimeout();
      const current = stateRef.current;
      setState((prev) => {
        // Symbols randomize per rematch — prefer the live ref, fall back
        // to the state-recorded symbol, and crown nobody rather than
        // guess X/O when neither is known yet.
        const guestSymbol = guestSymbolRef.current ?? prev.guestSymbol;
        const gameState = applyForfeitIfActive(current, guestSymbol);
        stateRef.current = gameState;
        if (prev.messageKey === "peer.upgradeRequired") return prev;
        return {
          ...prev,
          status: "disconnected" as const,
          gameState,
          ...keyedMessage("peer.hostLeft"),
          rematchIncoming: false,
          rematchOutgoing: false,
          canRetryReconnect: false,
        };
      });
      return;
    }
  }
}
