import { GameStatus, GameVariants, type GameVariant } from "./constants";
import {
  applyMove,
  freshGameState,
  legalMoves,
  variantRules,
  type GameState,
  type Move,
} from "./logic";

const BOARD_SIDE = 3;
const CELL_COUNT = BOARD_SIDE * BOARD_SIDE;
const COLUMNS = "abc";
const CELL = /^([a-c])([1-3])$/i;
const MOVE_TOKEN = /^([a-c][1-3])(?:->([a-c][1-3]))?(?:x([a-c][1-3]))?$/i;
const MOVE_NUMBER = /^\d+\.(.*)$/;
const HEADER_LINE = /^(variant|players|result|date)\s*:/i;

export const cellToCoord = (index: number): string => {
  if (!Number.isInteger(index) || index < 0 || index >= CELL_COUNT) {
    throw new RangeError(`cellToCoord: index out of range: ${index}`);
  }
  return `${COLUMNS[index % BOARD_SIDE]}${Math.floor(index / BOARD_SIDE) + 1}`;
};

export const coordToCell = (coord: string): number | null => {
  const match = CELL.exec(coord);
  if (!match) return null;
  return (Number(match[2]) - 1) * BOARD_SIDE + COLUMNS.indexOf(match[1].toLowerCase());
};

export const formatMove = (move: Move, evictedCell?: number | null): string => {
  const token =
    move.from === null
      ? cellToCoord(move.to)
      : `${cellToCoord(move.from)}->${cellToCoord(move.to)}`;
  return evictedCell === null || evictedCell === undefined
    ? token
    : `${token}x${cellToCoord(evictedCell)}`;
};

export const parseMove = (token: string): Move | null => {
  const match = MOVE_TOKEN.exec(token);
  if (!match) return null;
  const first = coordToCell(match[1]);
  if (first === null) return null;
  if (match[2] === undefined) return { from: null, to: first };
  const second = coordToCell(match[2]);
  if (second === null || second === first) return null;
  return { from: first, to: second };
};

export interface TranscriptMeta {
  playerX: string;
  playerO: string;
  result?: string;
  date?: string;
}

interface SimulatedTranscript {
  state: GameState;
  tokens: string[];
  applied: boolean;
}

const seedState = (variant: GameVariant): GameState => ({
  ...freshGameState(),
  gameStatus: GameStatus.ACTIVE,
  variant,
  turnDurationMs: null,
});

const evictedCellOf = (
  before: GameState,
  after: GameState,
  move: Move,
  variant: GameVariant,
): number | null => {
  if (move.from !== null) return null;
  if (!variantRules(variant).evictsOldest) return null;
  for (let cell = 0; cell < after.board.length; cell += 1) {
    if (before.board[cell] !== null && after.board[cell] === null) return cell;
  }
  return null;
};

const simulate = (moves: readonly Move[], variant: GameVariant): SimulatedTranscript => {
  let state = seedState(variant);
  let applied = true;
  const tokens: string[] = [];
  for (const move of moves) {
    const next = applied ? applyMove(state, move, 0) : null;
    if (next === null) {
      applied = false;
      tokens.push(formatMove(move));
      continue;
    }
    tokens.push(formatMove(move, evictedCellOf(state, next, move, variant)));
    state = next;
  }
  return { state, tokens, applied };
};

const resultOf = (state: GameState, applied: boolean): string => {
  if (state.winner !== null) return `${state.winner} wins`;
  if (applied && legalMoves(state).length === 0) return "Draw";
  return "Unfinished";
};

export const formatTranscript = (
  meta: TranscriptMeta,
  moves: readonly Move[],
  variant: GameVariant = GameVariants.VANISH,
): string => {
  const { state, tokens, applied } = simulate(moves, variant);
  const lines = [
    `Variant: ${variant}`,
    `Players: ${meta.playerX} (X) vs ${meta.playerO} (O)`,
    `Result: ${meta.result ?? resultOf(state, applied)}`,
  ];
  if (meta.date !== undefined) lines.push(`Date: ${meta.date}`);
  const pairs: string[] = [];
  for (let index = 0; index < tokens.length; index += 2) {
    pairs.push(`${index / 2 + 1}. ${tokens[index]} ${tokens[index + 1] ?? "..."}`);
  }
  if (pairs.length > 0) lines.push("", ...pairs);
  return lines.join("\n");
};

export const parseTranscriptMoves = (text: string): Move[] | null => {
  const moves: Move[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || HEADER_LINE.test(line)) continue;
    for (const token of line.split(/\s+/)) {
      const numbered = MOVE_NUMBER.exec(token);
      const rest = numbered ? numbered[1] : token;
      if (rest === "" || rest === "...") continue;
      const move = parseMove(rest);
      if (move === null) return null;
      moves.push(move);
    }
  }
  return moves;
};
