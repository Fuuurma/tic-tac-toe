import { GameVariants, type GameVariant } from "@/game/constants";
import {
  installSolution,
  readySolution,
  solve,
  type Solution,
  type SolverTables,
} from "@/game/solver";

let worker: Worker | null = null;
const inFlight = new Set<GameVariant>();
const listeners = new Set<() => void>();

export const subscribeSolverReady = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const notify = () => {
  for (const listener of listeners) listener();
};

export const installWorkerMessage = (variant: GameVariant, tables: SolverTables): void => {
  installSolution(variant, tables);
  inFlight.delete(variant);
  notify();
};

export const idlePrefetchVariants = (options: { resumingOnline: boolean }): GameVariant[] =>
  options.resumingOnline ? [] : [GameVariants.VANISH];

export const mountRequestVariants = (options: {
  challengeArrived: boolean;
}): GameVariant[] => (options.challengeArrived ? [GameVariants.VANISH] : []);

export const requestSolutions = (variants: readonly GameVariant[]): void => {
  if (typeof Worker === "undefined") return;
  const missing = variants.filter(
    (variant) => readySolution(variant) === null && !inFlight.has(variant),
  );
  if (missing.length === 0) return;
  if (!worker) {
    worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ variant: GameVariant; tables: SolverTables }>) => {
      installWorkerMessage(event.data.variant, event.data.tables);
    };
    worker.onerror = () => {
      inFlight.clear();
      worker = null;
    };
  }
  for (const variant of missing) inFlight.add(variant);
  worker.postMessage(missing);
};

export const ensureSolution = (variant: GameVariant): Solution | null => {
  const ready = readySolution(variant);
  if (ready !== null) return ready;
  if (typeof Worker === "undefined") return solve(variant);
  requestSolutions([variant]);
  return null;
};
