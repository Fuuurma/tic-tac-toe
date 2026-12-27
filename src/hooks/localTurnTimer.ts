import { freezeRemaining, rebuildDeadline } from "@/game/turnClock";
import { applyMove, randomLegalMove, turnDurationOf } from "@/game/logic";
import type { GameState } from "@/game/logic";
import { GameStatus, TURN_DURATION_MS } from "@/game/constants";
import { t } from "@/i18n/language";

/**
 * Turn-clock controller for local play, extracted from useLocalGame
 * (mirroring room-protocol/turnTimer.ts — the local hook is its own
 * authority, so there is no role gate and no wire broadcast).
 *
 * The deadline lives on the game state; this interval only maintains
 * the `turnTimeRemaining` display and fires the forced random move when
 * a turn expires. A forced move also raises the "ran out of time"
 * status message, which the next applied move — or a reset — clears.
 */
export interface LocalTurnTimerDeps {
  /** Latest committed game state (kept current by the hook). */
  stateRef: { current: GameState };
  /** Interval handle, owned by the hook as a useRef. */
  tickRef: { current: number | null };
  /**
   * True while a mid-game overlay freezes the clock. The interval is
   * stopped on pause, but React only runs the passive effect that clears it
   * on the NEXT commit — so a tick can still fire in that window against a
   * deadline that has already expired. Without this guard it plays a forced
   * random move for the player who just paused.
   */
  pausedRef: { current: boolean };
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
}

const displayRemainingByState = new WeakMap<GameState, number>();
const displaySubscribers = new Set<() => void>();

export function getTurnTimeRemainingForDisplay(state: GameState): number | undefined {
  return displayRemainingByState.get(state) ?? state.turnTimeRemaining;
}

export function subscribeTurnTimeRemainingForDisplay(listener: () => void): () => void {
  displaySubscribers.add(listener);
  return () => {
    displaySubscribers.delete(listener);
  };
}

function publishTurnTimeRemaining(state: GameState, remaining: number) {
  if (getTurnTimeRemainingForDisplay(state) === remaining) return;
  displayRemainingByState.set(state, remaining);
  for (const listener of [...displaySubscribers]) listener();
}

/** Stops the turn-clock interval (no-op when not running). */
export function stopLocalTurnTimer(deps: Pick<LocalTurnTimerDeps, "tickRef">) {
  if (deps.tickRef.current !== null) {
    window.clearInterval(deps.tickRef.current);
    deps.tickRef.current = null;
  }
}

/**
 * Applies a move precomputed off `prev` (the latest committed
 * snapshot). The guarded updater drops the commit when a concurrent
 * update landed first; the notice the move clears lives on the game
 * state, so a stale snapshot means another commit already ran and owns
 * the status line.
 *
 * `rebase` handles the case where the concurrent update is *not* a rival
 * move. The turn clock rewrites `turnTimeRemaining` onto a fresh object
 * every second, and the AI's move is scheduled 700–1300ms after the turn
 * starts — so roughly half of all AI moves land in the same batch as a
 * clock tick. Dropping them stranded the AI's turn until it expired, so
 * `rebase` re-derives the same move from whatever state did commit. It
 * must stay pure (StrictMode double-invokes updaters) and must return the
 * state unchanged when another move genuinely owns the board.
 */
export function commitLocalMove(
  deps: Pick<LocalTurnTimerDeps, "setGameState">,
  prev: GameState,
  next: GameState,
  rebase?: (cur: GameState) => GameState,
) {
  deps.setGameState((cur) => (cur === prev ? next : rebase ? rebase(cur) : cur));
}

/** Starts (or restarts) the 1s turn-clock tick. Call from effects or
 *  event handlers — never during render. */
export function startLocalTurnTimer(deps: LocalTurnTimerDeps) {
  const { stateRef, tickRef, pausedRef, setGameState } = deps;
  stopLocalTurnTimer(deps);
  tickRef.current = window.setInterval(() => {
    // Updaters must stay pure (StrictMode double-invokes them), so the
    // impure work — Date.now() and the random forced move — runs here
    // off the latest snapshot, matching room-protocol turnTimer. The
    // updater then only applies the precomputed result when the state
    // is still the snapshot we decided from; a concurrent commit
    // (click, AI move) makes the next tick recompute fresh.
    if (pausedRef.current) return;
    const prev = stateRef.current;
    if (prev.winner !== null || prev.gameStatus !== GameStatus.ACTIVE) return;
    if (turnDurationOf(prev) === null) return;
    // Use the absolute deadline so the timer stays correct even when
    // the browser throttles setInterval in background tabs. Falls back
    // to decrementing turnTimeRemaining when no deadline is set.
    const budget = turnDurationOf(prev) ?? TURN_DURATION_MS;
    const deadline = prev.turnDeadlineAt ?? rebuildDeadline(prev.turnTimeRemaining, Date.now(), budget);
    const remaining = freezeRemaining(deadline, Date.now());
    if (remaining <= 0) {
      const random = randomLegalMove(prev);
      if (random === null) return;
      const updated = applyMove(prev, random);
      if (!updated) return;
      setGameState((cur) =>
        cur === prev
          ? {
              ...updated,
              turnNotice: t("peer.timeout", {
                name: prev.players[prev.currentPlayer].username || t("game.playerFallback"),
              }),
            }
          : cur,
      );
      return;
    }
    if (displaySubscribers.size === 0 || prev.turnDeadlineAt === undefined) {
      const next = { ...prev, turnTimeRemaining: remaining, turnDeadlineAt: deadline };
      setGameState((cur) => (cur === prev ? next : cur));
      return;
    }
    publishTurnTimeRemaining(prev, remaining);
  }, 1000);
}
