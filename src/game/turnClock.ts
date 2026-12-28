import { TURN_DURATION_MS } from "./constants";
import type { GameState } from "./logic";

/**
 * The turn clock's two arithmetic moves, in one place.
 *
 * A turn has an absolute `turnDeadlineAt` on the authoritative clock, but the
 * wire carries only `turnTimeRemaining` (the host's absolute deadline is
 * meaningless on a peer's clock). Converting between the two is the same two
 * expressions everywhere, and they had been written out six times with three
 * slightly different guards:
 *
 *   src/lib/room-protocol/turnTimer.ts      freeze + fallback rebuild
 *   src/hooks/localTurnTimer.ts             freeze + fallback rebuild
 *   src/hooks/usePeerRoom.ts                freeze (guarded) + rebuild (host only)
 *   src/hooks/useLocalGame.ts               freeze (guarded) + rebuild
 *   src/lib/room-protocol/guestProtocol.ts  rebuild from the wire
 *   src/lib/room-protocol/relayEvents.ts    rebuild after a disconnect
 *
 * The HOST/GUEST asymmetry around these calls is deliberate and stays where it
 * is (F226: a guest must not rebuild a deadline on resume, because its
 * deadline stayed truthful while only the display froze). This module owns the
 * arithmetic only — never the decision to call it.
 *
 * Pure and React-free by contract: `src/game/` is the engine, and
 * `engine-purity.test.ts` enforces that.
 */

/**
 * How much time is left on `deadlineAt` at `now`, never negative.
 *
 * A missing deadline means the state never carried one (the wire strips it), so
 * the remaining budget is the full turn — the same fallback the timers used
 * inline. A clock that has already passed clamps to 0 rather than reporting a
 * negative remainder, which would read as "time left: -2s".
 */
export function freezeRemaining(
  deadlineAt: number | undefined,
  now: number,
  budget: number = TURN_DURATION_MS,
): number {
  const deadline = deadlineAt ?? now + budget;
  return Math.max(0, deadline - now);
}

/**
 * The absolute deadline a remaining budget corresponds to on THIS clock.
 *
 * Used on resume (after a pause the deadline would otherwise have aged) and
 * after a reconnect (the old deadline is stale), and on the guest whenever the
 * host sends a budget instead of a clock.
 */
export function rebuildDeadline(
  remaining: number | undefined,
  now: number,
  budget: number = TURN_DURATION_MS,
): number {
  return now + (remaining ?? budget);
}

const displayRemainingByState = new WeakMap<GameState, number>();
const displaySubscribers = new Set<(state: GameState) => void>();

export function getTurnTimeRemainingForDisplay(state: GameState): number | undefined {
  return displayRemainingByState.get(state) ?? state.turnTimeRemaining;
}

export function subscribeTurnTimeRemainingForDisplay(
  listener: (state: GameState) => void,
): () => void {
  displaySubscribers.add(listener);
  return () => {
    displaySubscribers.delete(listener);
  };
}

export function publishTurnTimeRemaining(state: GameState, remaining: number) {
  if (getTurnTimeRemainingForDisplay(state) === remaining) return;
  displayRemainingByState.set(state, remaining);
  for (const listener of [...displaySubscribers]) listener(state);
}
