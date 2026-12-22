import {
  applyMove,
  isGameActive,
  legalMoves,
  variantOf,
  type GameState,
  type Move,
} from "./logic";
import { lookupEntry, type SolverEntry } from "./solver";

export const RIVAL_MIN_LEVEL = 1;
export const RIVAL_MAX_LEVEL = 10;
export const RIVAL_START_LEVEL = 3;

interface RivalProfile {
  horizon: number;
  slip: number;
}

const RIVAL_PROFILES: readonly RivalProfile[] = [
  { horizon: 1, slip: 0.6 },
  { horizon: 1, slip: 0.35 },
  { horizon: 2, slip: 0.25 },
  { horizon: 2, slip: 0.14 },
  { horizon: 3, slip: 0.1 },
  { horizon: 4, slip: 0.07 },
  { horizon: 5, slip: 0.05 },
  { horizon: 7, slip: 0.03 },
  { horizon: 9, slip: 0.01 },
  { horizon: Infinity, slip: 0 },
];

export const isRivalLevel = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= RIVAL_MIN_LEVEL &&
  value <= RIVAL_MAX_LEVEL;

export const nextRivalLevel = (level: number, playerWon: boolean): number =>
  Math.min(
    RIVAL_MAX_LEVEL,
    Math.max(RIVAL_MIN_LEVEL, level + (playerWon ? 1 : -1)),
  );

const profileFor = (level: number): RivalProfile =>
  isRivalLevel(level)
    ? RIVAL_PROFILES[level - RIVAL_MIN_LEVEL]
    : RIVAL_PROFILES[RIVAL_START_LEVEL - RIVAL_MIN_LEVEL];

const randomOf = <T>(items: readonly T[], random: () => number): T =>
  items[Math.floor(random() * items.length)];

interface RivalChild {
  move: Move;
  state: GameState;
  entry: SolverEntry | null;
}

const distanceOf = (child: RivalChild): number => (child.entry?.plies ?? 0) + 1;

export const rivalMove = (
  state: GameState,
  level: number,
  random: () => number = Math.random,
): Move | null => {
  if (!isGameActive(state)) return null;
  const moves = legalMoves(state);
  if (moves.length === 0) return null;

  const variant = variantOf(state);
  const children: RivalChild[] = [];
  for (const move of moves) {
    const child = applyMove(state, move, 0);
    if (child === null) return null;
    children.push({ move, state: child, entry: lookupEntry(variant, child) });
  }

  for (const child of children) {
    if (child.state.winner === null && child.entry === null) return null;
  }

  const winning = children.find(
    (child) => child.state.winner === state.currentPlayer,
  );
  if (winning) return winning.move;

  const profile = profileFor(level);
  if (random() < profile.slip) return randomOf(moves, random);

  const visibleWins: RivalChild[] = [];
  const neutrals: RivalChild[] = [];
  const visibleLosses: RivalChild[] = [];
  for (const child of children) {
    const outcome = child.entry?.outcome;
    if (outcome === "loss" && distanceOf(child) <= profile.horizon) {
      visibleWins.push(child);
    } else if (outcome === "win" && distanceOf(child) <= profile.horizon) {
      visibleLosses.push(child);
    } else {
      neutrals.push(child);
    }
  }

  if (visibleWins.length > 0) {
    const nearest = Math.min(...visibleWins.map(distanceOf));
    return randomOf(
      visibleWins.filter((child) => distanceOf(child) === nearest),
      random,
    ).move;
  }
  if (neutrals.length > 0) return randomOf(neutrals, random).move;
  const farthest = Math.max(...visibleLosses.map(distanceOf));
  return randomOf(
    visibleLosses.filter((child) => distanceOf(child) === farthest),
    random,
  ).move;
};
