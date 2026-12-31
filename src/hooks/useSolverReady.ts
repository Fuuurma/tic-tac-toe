import { useEffect, useSyncExternalStore } from "react";
import type { GameVariant } from "@/game/constants";
import { readySolution } from "@/game/solver";
import { requestSolutions, subscribeSolverReady } from "@/lib/solverClient";

export function useSolverReady(variant: GameVariant, enabled = true): boolean {
  useEffect(() => {
    if (enabled) requestSolutions([variant]);
  }, [variant, enabled]);
  return useSyncExternalStore(
    subscribeSolverReady,
    () => readySolution(variant) !== null,
    () => false,
  );
}
