import { afterEach, describe, expect, it, vi } from "vitest";
import { GameVariants } from "@/game/constants";
import { buildTables, installSolution, readySolution, solve } from "@/game/solver";
import { installWorkerMessage, requestSolutions, subscribeSolverReady } from "./solverClient";

describe("solverClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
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
