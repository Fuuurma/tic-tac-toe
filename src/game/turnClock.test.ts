import { describe, it, expect } from "vitest";
import { TURN_DURATION_MS } from "./constants";
import { freshGameState, type GameState } from "./logic";
import {
  freezeRemaining,
  getTurnTimeRemainingForDisplay,
  publishTurnTimeRemaining,
  rebuildDeadline,
  subscribeTurnTimeRemainingForDisplay,
} from "./turnClock";

// The turn clock's two conversions had been written out six times across the
// peer timers, the local timer, the pause/resume path and two wire paths. The
// copies were identical, so nothing failed — but the guards around them had
// already drifted three ways, and a change to either expression had to be made
// six times to stay consistent.

const NOW = 1_700_000_000_000;

describe("freezeRemaining", () => {
  it("returns the time left on a live deadline", () => {
    expect(freezeRemaining(NOW + 4_000, NOW)).toBe(4_000);
  });

  it("clamps a passed deadline to zero rather than going negative", () => {
    expect(freezeRemaining(NOW - 9_000, NOW)).toBe(0);
    expect(freezeRemaining(NOW, NOW)).toBe(0);
  });

  it("falls back to the full turn when the state carries no deadline", () => {
    // The wire strips turnDeadlineAt, so this is the guest's normal shape.
    expect(freezeRemaining(undefined, NOW)).toBe(TURN_DURATION_MS);
  });
});

describe("rebuildDeadline", () => {
  it("anchors a remaining budget on the local clock", () => {
    expect(rebuildDeadline(7_000, NOW)).toBe(NOW + 7_000);
  });

  it("uses a full turn when the remaining budget is missing", () => {
    expect(rebuildDeadline(undefined, NOW)).toBe(NOW + TURN_DURATION_MS);
  });

  it("treats an explicit zero as zero, not as missing", () => {
    // 0 is a real state (a turn that expired while disconnected); `??` keeps
    // it, where `||` would have substituted a fresh turn and handed the player
    // time they had already used.
    expect(rebuildDeadline(0, NOW)).toBe(NOW);
  });
});

describe("freeze then rebuild", () => {
  it("round-trips a live clock, and a paused clock does not drain", () => {
    const deadline = NOW + 6_000;
    const frozen = freezeRemaining(deadline, NOW + 1_000);
    expect(frozen).toBe(5_000);
    // Resume 30 seconds later: the budget is what was frozen, not what the
    // wall clock ate while paused.
    expect(rebuildDeadline(frozen, NOW + 31_000)).toBe(NOW + 36_000);
  });
});

describe("turn time display store", () => {
  it("reads the state's own remaining until a tick publishes one", () => {
    const state = { ...freshGameState(), turnTimeRemaining: 4_200 };
    expect(getTurnTimeRemainingForDisplay(state)).toBe(4_200);
  });

  it("publish notifies subscribers with the state and get returns the tick value", () => {
    const state = freshGameState();
    const seen: GameState[] = [];
    const unsubscribe = subscribeTurnTimeRemainingForDisplay((s) => seen.push(s));

    publishTurnTimeRemaining(state, 3_000);

    expect(getTurnTimeRemainingForDisplay(state)).toBe(3_000);
    expect(seen).toEqual([state]);

    unsubscribe();
    publishTurnTimeRemaining(state, 2_000);
    expect(seen).toEqual([state]);
    expect(getTurnTimeRemainingForDisplay(state)).toBe(2_000);
  });

  it("does not re-notify while the published value is unchanged", () => {
    const state = { ...freshGameState(), turnTimeRemaining: 5_000 };
    let calls = 0;
    const unsubscribe = subscribeTurnTimeRemainingForDisplay(() => {
      calls += 1;
    });

    publishTurnTimeRemaining(state, 4_000);
    publishTurnTimeRemaining(state, 4_000);

    expect(calls).toBe(1);
    unsubscribe();
  });

  it("keys entries by state object so a fresh snapshot reads its own field", () => {
    const first = { ...freshGameState(), turnTimeRemaining: 5_000 };
    const second = { ...first };
    publishTurnTimeRemaining(first, 1_000);

    expect(getTurnTimeRemainingForDisplay(first)).toBe(1_000);
    expect(getTurnTimeRemainingForDisplay(second)).toBe(5_000);
  });
});
