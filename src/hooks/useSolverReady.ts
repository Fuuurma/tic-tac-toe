import { useSyncExternalStore } from "react";
import type { GameVariant } from "@/game/constants";
import { readySolution } from "@/game/solver";
import { subscribeSolverReady } from "@/lib/solverClient";

export function useSolverReady(variant: GameVariant): boolean {
  return useSyncExternalStore(
    subscribeSolverReady,
    () => readySolution(variant) !== null,
    () => false,
  );
}
