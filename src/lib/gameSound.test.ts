"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deriveBoardCues,
  playBoardCues,
  resetGameSoundForTests,
  type BoardSnapshot,
} from "./gameSound";

const empty = Array<string | null>(9).fill(null);

const snapshot = (
  board: (string | null)[],
  winningCombination: readonly [number, number, number] | null = null,
): BoardSnapshot => ({ board, winningCombination });

describe("deriveBoardCues", () => {
  it("stays silent on the initial mount", () => {
    expect(deriveBoardCues(null, snapshot(empty))).toEqual([]);
  });

  it("stays silent when the snapshot is unchanged", () => {
    const board = ["X", ...empty.slice(1)];
    expect(deriveBoardCues(snapshot(board), snapshot([...board]))).toEqual([]);
  });

  it("cues a placement when exactly one mark lands", () => {
    const next = ["X", ...empty.slice(1)];
    expect(deriveBoardCues(snapshot(empty), snapshot(next))).toEqual(["place"]);
  });

  it("cues placement and vanish when one mark leaves and one lands", () => {
    const previous = snapshot(["X", "X", "X", null, null, null, null, null, null]);
    const next = snapshot(["X", "X", null, null, "X", null, null, null, null]);
    expect(deriveBoardCues(previous, next)).toEqual(["place", "vanish"]);
  });

  it("cues the win when a winning line newly completes", () => {
    const previous = snapshot(["X", "X", null, "O", "O", null, null, null, null]);
    const next = snapshot(["X", "X", "X", "O", "O", null, null, null, null], [0, 1, 2]);
    expect(deriveBoardCues(previous, next)).toEqual(["win"]);
  });

  it("stays silent on a reset", () => {
    const previous = snapshot(
      ["X", "O", "X", "O", "X", "O", null, null, null],
      [0, 2, 4],
    );
    expect(deriveBoardCues(previous, snapshot(empty))).toEqual([]);
  });

  it("stays silent on multi-cell churn", () => {
    const next = ["X", "O", ...empty.slice(2)];
    expect(deriveBoardCues(snapshot(empty), snapshot(next))).toEqual([]);
  });

  it("stays silent once the game is already won", () => {
    const board = ["X", "X", "X", "O", "O", null, null, null, null];
    const won = snapshot(board, [0, 1, 2]);
    expect(deriveBoardCues(won, snapshot([...board], [0, 1, 2]))).toEqual([]);
  });
});

class FakeGainNode {
  gain = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  connect = vi.fn();
}

class FakeOscillatorNode {
  type = "sine";
  frequency = { setValueAtTime: vi.fn() };
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = "running";
  currentTime = 0;
  destination = {};
  oscillators: FakeOscillatorNode[] = [];
  resume = vi.fn(() => Promise.resolve());
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  createOscillator() {
    const oscillator = new FakeOscillatorNode();
    this.oscillators.push(oscillator);
    return oscillator;
  }
  createGain() {
    return new FakeGainNode();
  }
}

const installAudioContext = (value: unknown): void => {
  Object.defineProperty(window, "AudioContext", {
    configurable: true,
    writable: true,
    value,
  });
};

afterEach(() => {
  resetGameSoundForTests();
  FakeAudioContext.instances = [];
  Reflect.deleteProperty(window, "AudioContext");
});

describe("playBoardCues", () => {
  it("does nothing when Web Audio is missing", () => {
    expect(() => playBoardCues(["place"])).not.toThrow();
  });

  it("does nothing for an empty cue list", () => {
    installAudioContext(FakeAudioContext);
    playBoardCues([]);
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it("starts one synthesized tone for a placement", () => {
    installAudioContext(FakeAudioContext);
    playBoardCues(["place"]);
    expect(FakeAudioContext.instances).toHaveLength(1);
    const [tone] = FakeAudioContext.instances[0].oscillators;
    expect(FakeAudioContext.instances[0].oscillators).toHaveLength(1);
    expect(tone.start).toHaveBeenCalledTimes(1);
    expect(tone.stop).toHaveBeenCalledTimes(1);
  });

  it("plays the whole win fanfare", () => {
    installAudioContext(FakeAudioContext);
    playBoardCues(["win"]);
    expect(FakeAudioContext.instances[0].oscillators.length).toBeGreaterThanOrEqual(3);
  });

  it("reuses one AudioContext across cues", () => {
    installAudioContext(FakeAudioContext);
    playBoardCues(["place"]);
    playBoardCues(["vanish"]);
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("resumes a suspended context", () => {
    class SuspendedAudioContext extends FakeAudioContext {
      state = "suspended";
    }
    installAudioContext(SuspendedAudioContext);
    playBoardCues(["place"]);
    expect(SuspendedAudioContext.instances[0].resume).toHaveBeenCalledTimes(1);
  });

  it("swallows a constructor that throws", () => {
    class BlockedAudioContext {
      constructor() {
        throw new Error("audio blocked");
      }
    }
    installAudioContext(BlockedAudioContext);
    expect(() => playBoardCues(["place"])).not.toThrow();
  });

  it("swallows a node that throws", () => {
    class BrokenNodeAudioContext extends FakeAudioContext {
      createOscillator(): FakeOscillatorNode {
        throw new Error("node blocked");
      }
    }
    installAudioContext(BrokenNodeAudioContext);
    expect(() => playBoardCues(["place"])).not.toThrow();
  });
});
