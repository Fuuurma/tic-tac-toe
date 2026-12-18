import { describe, expect, it } from "vitest";
import { dailyPuzzleMoves } from "./dailyPuzzle";
import { challengeStatus } from "./challenge";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  type GameState,
  type Move,
} from "./logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "./constants";

const NOW = 5_000;
const TURN_MS = 10_000;

const puzzleInput = (initialMoves?: Move[]) => ({
  gameMode: GameModes.VS_COMPUTER,
  variant: GameVariants.VANISH,
  playerXName: "Human",
  playerOName: "Master",
  playerColor: Color.BLUE,
  opponentColor: Color.RED,
  humanSymbol: PlayerSymbol.X,
  opponentType: PlayerTypes.COMPUTER,
  aiDifficulty: AI_Difficulty.MASTER,
  turnDurationMs: TURN_MS,
  initialMoves,
});

const replay = (state: GameState, moves: Move[]): GameState => {
  let next = state;
  for (const move of moves) {
    const applied = applyMove(next, move, NOW);
    if (!applied) throw new Error(`replay move to ${move.to} was rejected`);
    next = applied;
  }
  return next;
};

describe("createInitialGameState with initialMoves", () => {
  const seed: Move[] = [
    { from: null, to: 4 },
    { from: null, to: 0 },
    { from: null, to: 8 },
    { from: null, to: 2 },
  ];

  it("equals a manual applyMove replay of the same seed", () => {
    const base = createInitialGameState(puzzleInput(), NOW);
    const seeded = createInitialGameState(puzzleInput(seed), NOW);
    expect(seeded).toEqual(replay(base, seed));
    expect(seeded.moveCount).toBe(seed.length);
  });

  it("discards the whole seed when one move is illegal", () => {
    const base = createInitialGameState(puzzleInput(), NOW);
    const illegal: Move[] = [
      { from: null, to: 4 },
      { from: null, to: 4 },
    ];
    expect(createInitialGameState(puzzleInput(illegal), NOW)).toEqual(base);
  });

  it("discards the seed when the playout ends the game", () => {
    const base = createInitialGameState(puzzleInput(), NOW);
    const winning: Move[] = [
      { from: null, to: 0 },
      { from: null, to: 3 },
      { from: null, to: 1 },
      { from: null, to: 4 },
      { from: null, to: 2 },
    ];
    expect(createInitialGameState(puzzleInput(winning), NOW)).toEqual(base);
  });

  it("restarts the turn clock from the injected now", () => {
    const seeded = createInitialGameState(puzzleInput(seed), NOW);
    expect(seeded.turnTimeRemaining).toBe(TURN_MS);
    expect(seeded.turnDeadlineAt).toBe(NOW + TURN_MS);
  });

  it("keeps a clockless seed clockless", () => {
    const seeded = createInitialGameState(
      { ...puzzleInput(seed), turnDurationMs: null },
      NOW,
    );
    expect(seeded.turnTimeRemaining).toBeUndefined();
    expect(seeded.turnDeadlineAt).toBeUndefined();
  });

  it("replays today's generated puzzle onto a forced-win X-to-move state", () => {
    const moves = dailyPuzzleMoves("2026-03-01");
    expect(moves).not.toBeNull();
    const puzzle = moves as Move[];
    const seeded = createInitialGameState(puzzleInput(puzzle), NOW);
    expect(seeded.moveCount).toBe(puzzle.length);
    expect(seeded.board).toEqual(replay(createInitialGameState(puzzleInput(), NOW), puzzle).board);
    expect(isGameActive(seeded)).toBe(true);
    expect(seeded.currentPlayer).toBe(PlayerSymbol.X);
    const status = challengeStatus(seeded);
    expect(status).not.toBeNull();
    expect(status?.forced).toBe(true);
    expect(status?.movesLeft).toBeGreaterThanOrEqual(2);
    expect(status?.movesLeft).toBeLessThanOrEqual(4);
  }, 120_000);
});
