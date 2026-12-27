import { Color, GAME_RULES, GameModes, type GameVariant } from "./constants";
import {
  applyMove,
  createInitialGameState,
  legalMoves,
  type GameState,
  type Move,
} from "./logic";
import { lookupEntry } from "./solver";
import { ensureSolution } from "@/lib/solverClient";

export type OpeningSymmetry = "edge" | "corner" | "center";
export type OpeningOutcome = "win" | "loss" | "draw";

export interface OpeningEvaluation {
  cell: number;
  symmetry: OpeningSymmetry;
  outcome: OpeningOutcome;
  plies: number | null;
  movesLeft: number | null;
  labelKey: string;
}

export interface OpeningAtlas {
  variant: GameVariant;
  openings: OpeningEvaluation[];
}

export interface ReplyEvaluation {
  cell: number;
  outcome: OpeningOutcome;
  plies: number | null;
  movesLeft: number | null;
  isOptimal: boolean;
}

const CENTER_CELL = 4;
const CORNER_CELLS: readonly number[] = [0, 2, 6, 8];
const BOARD_CELLS: readonly number[] = Array.from(
  { length: GAME_RULES.BOARD_SIZE },
  (_, cell) => cell,
);

export const symmetryOf = (cell: number): OpeningSymmetry => {
  if (cell === CENTER_CELL) return "center";
  if (CORNER_CELLS.includes(cell)) return "corner";
  return "edge";
};

const openingState = (variant: GameVariant): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      turnDurationMs: null,
    },
    0,
  );

interface MoveEvaluation {
  outcome: OpeningOutcome;
  plies: number | null;
}

const movesLeftOf = (plies: number | null): number | null =>
  plies === null ? null : Math.ceil(plies / 2);

const invert = (outcome: "win" | "loss" | "undecided"): OpeningOutcome => {
  if (outcome === "undecided") return "draw";
  return outcome === "loss" ? "win" : "loss";
};

const evaluateMove = (
  variant: GameVariant,
  state: GameState,
  move: Move,
): MoveEvaluation => {
  const child = applyMove(state, move, 0);
  if (!child) throw new Error(`illegal opening move to ${move.to}`);
  const entry = lookupEntry(variant, child);
  if (!entry) throw new Error(`opening lookup needs a solved ${variant} solution`);
  const outcome = invert(entry.outcome);
  return { outcome, plies: outcome === "draw" ? null : entry.plies + 1 };
};

export const buildOpeningAtlas = (variant: GameVariant): OpeningAtlas => {
  if (!ensureSolution(variant)) return { variant, openings: [] };
  const state = openingState(variant);
  const openings = BOARD_CELLS.map((cell) => {
    const evaluation = evaluateMove(variant, state, { from: null, to: cell });
    return {
      cell,
      symmetry: symmetryOf(cell),
      outcome: evaluation.outcome,
      plies: evaluation.plies,
      movesLeft: movesLeftOf(evaluation.plies),
      labelKey: `opening.cell.${cell}`,
    };
  });
  return { variant, openings };
};

const OUTCOME_RANK: Record<OpeningOutcome, number> = { loss: 0, draw: 1, win: 2 };

export const evaluateReplies = (
  variant: GameVariant,
  openingCell: number,
): ReplyEvaluation[] => {
  if (
    !Number.isInteger(openingCell) ||
    openingCell < 0 ||
    openingCell >= GAME_RULES.BOARD_SIZE
  ) {
    return [];
  }
  if (!ensureSolution(variant)) return [];
  const opening = applyMove(openingState(variant), { from: null, to: openingCell }, 0);
  if (!opening) return [];
  const replies = legalMoves(opening).map((move) => {
    const evaluation = evaluateMove(variant, opening, move);
    return {
      cell: move.to,
      outcome: evaluation.outcome,
      plies: evaluation.plies,
      movesLeft: movesLeftOf(evaluation.plies),
    };
  });
  const bestRank = Math.max(...replies.map((reply) => OUTCOME_RANK[reply.outcome]));
  const tied = replies.filter((reply) => OUTCOME_RANK[reply.outcome] === bestRank);
  const tiedPlies = tied.flatMap((reply) => (reply.plies === null ? [] : [reply.plies]));
  const targetPlies =
    bestRank === OUTCOME_RANK.win
      ? Math.min(...tiedPlies)
      : bestRank === OUTCOME_RANK.loss
        ? Math.max(...tiedPlies)
        : null;
  return replies.map((reply) => ({
    ...reply,
    isOptimal:
      OUTCOME_RANK[reply.outcome] === bestRank &&
      (targetPlies === null || reply.plies === targetPlies),
  }));
};
