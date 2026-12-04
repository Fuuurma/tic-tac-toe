import { describe, expect, it } from "vitest";
import { GameVariants } from "@/game/constants";
import { buildTables, installSolution, readySolution, solve } from "@/game/solver";
import { installWorkerMessage, requestSolutions, subscribeSolverReady } from "./solverClient";

describe("solverClient", () => {
  it("requestSolutions is a no-op without Worker support", () => {
    expect(() => requestSolutions([GameVariants.MOVE])).not.toThrow();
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
  });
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
  });
});
