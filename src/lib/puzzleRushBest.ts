import { getBrowserStorage } from "./storage";
import { readPuzzleRushRecord, recordPuzzleRushRun } from "./puzzleRushRecord";

export const readPuzzleRushBest = (
  storage: Storage | null = getBrowserStorage(),
): number => readPuzzleRushRecord(storage).best;

export const writePuzzleRushBest = (
  streak: number,
  storage: Storage | null = getBrowserStorage(),
): number => recordPuzzleRushRun(streak, storage).best;
