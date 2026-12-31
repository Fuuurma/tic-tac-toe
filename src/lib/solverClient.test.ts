import { afterEach, describe, expect, it, vi } from "vitest";
import { Color, GameModes, GameVariants } from "@/game/constants";
import { createInitialGameState } from "@/game/logic";
import { buildTables, installSolution, readySolution, solve } from "@/game/solver";
import {
  idlePrefetchVariants,
  installWorkerMessage,
  mountRequestVariants,
  requestSolutions,
  subscribeSolverReady,
} from "./solverClient";

interface StubWorker {
  onmessage: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  posted: unknown[];
}

const stubWorker = (): StubWorker[] => {
  const instances: StubWorker[] = [];
  class MockWorker implements StubWorker {
    onmessage: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    posted: unknown[] = [];
    constructor() {
      instances.push(this);
    }
    postMessage(message: unknown) {
      this.posted.push(message);
    }
  }
  vi.stubGlobal("Worker", MockWorker);
  return instances;
};

const startState = (variant: (typeof GameVariants)[keyof typeof GameVariants]) =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.RED,
      opponentColor: Color.BLUE,
    },
    0,
  );

describe("solverClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("idlePrefetchVariants prefetches only VANISH when not resuming online", () => {
    expect(idlePrefetchVariants({ resumingOnline: false })).toEqual([GameVariants.VANISH]);
  });

  it("idlePrefetchVariants prefetches nothing while resuming online", () => {
    expect(idlePrefetchVariants({ resumingOnline: true })).toEqual([]);
  });

  it("mountRequestVariants requests VANISH when a challenge link arrived", () => {
    expect(mountRequestVariants({ challengeArrived: true })).toEqual([
      GameVariants.VANISH,
    ]);
  });

  it("mountRequestVariants requests nothing without a challenge link", () => {
    expect(mountRequestVariants({ challengeArrived: false })).toEqual([]);
  });

  it("requestSolutions is a no-op without Worker support", () => {
    expect(() => requestSolutions([GameVariants.MOVE])).not.toThrow();
  });

  it("drops the worker on error so a later requestSolutions retries", async () => {
    const instances: Array<{
      onmessage: ((event: unknown) => void) | null;
      onerror: ((event: unknown) => void) | null;
      posted: unknown[];
    }> = [];
    class MockWorker {
      onmessage: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      posted: unknown[] = [];
      constructor() {
        instances.push(this);
      }
      postMessage(message: unknown) {
        this.posted.push(message);
      }
    }
    vi.stubGlobal("Worker", MockWorker);
    const client = await import("./solverClient");
    client.requestSolutions([GameVariants.MOVE]);
    expect(instances).toHaveLength(1);
    expect(instances[0].posted).toEqual([[GameVariants.MOVE]]);

    instances[0].onerror?.(new Error("boom"));
    client.requestSolutions([GameVariants.MOVE]);
    expect(instances).toHaveLength(2);
    expect(instances[1].posted).toEqual([[GameVariants.MOVE]]);
  });

  it("installs tables from a posted message and notifies subscribers", () => {
    const { tables } = buildTables(GameVariants.MOVE);
    const copies = {
      keys: new Int32Array(tables.keys),
      outcome: new Uint8Array(tables.outcome),
      plies: new Int32Array(tables.plies),
    };
    let notified = 0;
    const unsubscribe = subscribeSolverReady(() => {
      notified += 1;
    });
    installWorkerMessage(GameVariants.MOVE, copies);
    unsubscribe();
    expect(readySolution(GameVariants.MOVE)).not.toBeNull();
    expect(notified).toBe(1);
    const solution = solve(GameVariants.MOVE);
    expect(solution.entry(copies.keys[0])).toBeDefined();
  }, 30_000);

  it("ensureSolution falls back to a synchronous solve only without Worker support", async () => {
    vi.resetModules();
    const solver = await import("@/game/solver");
    const client = await import("./solverClient");
    expect(solver.readySolution(GameVariants.MOVE)).toBeNull();
    const solution = client.ensureSolution(GameVariants.MOVE);
    expect(solution?.stateCount).toBe(5_390);
    expect(solver.readySolution(GameVariants.MOVE)).not.toBeNull();
    expect(client.ensureSolution(GameVariants.MOVE)).toBe(
      solver.readySolution(GameVariants.MOVE),
    );
  }, 30_000);

  it("ensureSolution requests a Worker build and returns null until tables are installed", async () => {
    vi.resetModules();
    const instances = stubWorker();
    const solver = await import("@/game/solver");
    const client = await import("./solverClient");
    expect(client.ensureSolution(GameVariants.MOVE)).toBeNull();
    expect(client.ensureSolution(GameVariants.MOVE)).toBeNull();
    expect(instances).toHaveLength(1);
    expect(instances[0].posted).toEqual([[GameVariants.MOVE]]);
    expect(solver.readySolution(GameVariants.MOVE)).toBeNull();

    const { tables } = solver.buildTables(GameVariants.MOVE);
    instances[0].onmessage?.({ data: { variant: GameVariants.MOVE, tables } });
    const solution = client.ensureSolution(GameVariants.MOVE);
    expect(solution?.entry(tables.keys[0])?.plies).toBe(tables.plies[0]);
    expect(instances[0].posted).toHaveLength(1);
  }, 30_000);

  it("lobby, daily, review and puzzle callers request tables instead of solving synchronously", async () => {
    vi.resetModules();
    const instances = stubWorker();
    const solver = await import("@/game/solver");
    const openings = await import("@/game/openings");
    const review = await import("@/game/review");
    const daily = await import("@/game/dailyPuzzle");
    const analysis = await import("@/game/analysisPosition");
    const puzzleCode = await import("@/game/puzzleCode");
    const vanishState = startState(GameVariants.VANISH);
    const moveState = startState(GameVariants.MOVE);

    expect(openings.buildOpeningAtlas(GameVariants.MOVE)).toEqual({
      variant: GameVariants.MOVE,
      openings: [],
    });
    expect(openings.evaluateReplies(GameVariants.MOVE, 0)).toEqual([]);
    expect(review.reviewGame(moveState, [{ from: null, to: 0 }]).supported).toBe(false);
    expect(analysis.evaluateAnalysisPosition(moveState)).toEqual({ kind: "unsupported" });
    expect(daily.dailyPuzzleMoves("2026-03-01")).toBeNull();
    expect(puzzleCode.encodePuzzle(vanishState)).toBeNull();
    expect(solver.readySolution(GameVariants.MOVE)).toBeNull();
    expect(solver.readySolution(GameVariants.VANISH)).toBeNull();
    expect(instances).toHaveLength(1);
    expect(instances[0].posted).toEqual([[GameVariants.MOVE], [GameVariants.VANISH]]);

    const { tables } = solver.buildTables(GameVariants.MOVE);
    instances[0].onmessage?.({ data: { variant: GameVariants.MOVE, tables } });
    const atlas = openings.buildOpeningAtlas(GameVariants.MOVE);
    expect(atlas.openings).toHaveLength(9);
    for (const opening of atlas.openings) {
      expect(opening.outcome).not.toBe("loss");
    }
    expect(openings.evaluateReplies(GameVariants.MOVE, 0)).toHaveLength(8);
    expect(review.reviewGame(moveState, [{ from: null, to: 0 }]).supported).toBe(true);
    expect(analysis.evaluateAnalysisPosition(moveState).kind).toBe("evaluated");
  }, 30_000);
});

describe("solver tables entry()", () => {
  it("binary search agrees with direct key lookup for every state of every variant", () => {
    for (const variant of [GameVariants.VANISH, GameVariants.MOVE, GameVariants.SLIDE]) {
      const { tables } = buildTables(variant);
      const installed = installSolution(variant, tables);
      for (let slot = 0; slot < tables.keys.length; slot += 1) {
        const entry = installed.entry(tables.keys[slot]);
        expect(entry).toBeDefined();
        expect(entry?.plies).toBe(tables.plies[slot]);
      }
    }
  }, 60_000);
});
