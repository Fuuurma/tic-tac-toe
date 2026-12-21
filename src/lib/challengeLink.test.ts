import { describe, expect, it } from "vitest";
import {
  NO_CHALLENGE_LINK,
  puzzleGameState,
  readChallengeLink,
} from "@/lib/challengeLink";
import { decodePuzzle, encodePuzzle } from "@/game/puzzleCode";
import {
  applyMove,
  createInitialGameState,
  type GameState,
} from "@/game/logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
} from "@/game/constants";

const vanishState = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const X_TO_MOVE_CODE = encodePuzzle(play(vanishState(), [1, 0, 3, 2]))!;
const O_TO_MOVE_CODE = encodePuzzle(play(vanishState(), [1, 0, 3]))!;

describe("readChallengeLink", () => {
  it("reports absent when the search carries no puzzle param", () => {
    expect(readChallengeLink("")).toEqual(NO_CHALLENGE_LINK);
    expect(readChallengeLink("?")).toEqual(NO_CHALLENGE_LINK);
    expect(readChallengeLink("?room=friday-game")).toEqual(NO_CHALLENGE_LINK);
    expect(readChallengeLink("?puzzlex=abc")).toEqual(NO_CHALLENGE_LINK);
    expect(readChallengeLink("?PUZZLE=abc")).toEqual(NO_CHALLENGE_LINK);
  });

  it("reports invalid for empty, malformed and tampered codes", () => {
    for (const search of [
      "?puzzle",
      "?puzzle=",
      "?puzzle=%20%20",
      "?puzzle=not-a-code",
      "?puzzle=v",
      `?puzzle=${X_TO_MOVE_CODE.slice(0, -1)}x`,
      `?puzzle=${X_TO_MOVE_CODE}extra`,
    ]) {
      expect(readChallengeLink(search), search).toEqual({ kind: "invalid" });
    }
  });

  it("decodes a valid code into the position the codec verified", () => {
    const link = readChallengeLink(`?puzzle=${X_TO_MOVE_CODE}`);
    expect(link.kind).toBe("ready");
    if (link.kind !== "ready") return;
    const expected = decodePuzzle(X_TO_MOVE_CODE)!;
    expect(link.state).toEqual(expected);
    expect(link.state.currentPlayer).toBe(PlayerSymbol.X);
    expect(link.state.moves[PlayerSymbol.X]).toEqual([1, 3]);
    expect(link.state.moves[PlayerSymbol.O]).toEqual([0, 2]);
  });

  it("keeps the side to move the code encoded, including O to move", () => {
    const link = readChallengeLink(`?puzzle=${O_TO_MOVE_CODE}`);
    expect(link.kind).toBe("ready");
    if (link.kind !== "ready") return;
    expect(link.state.currentPlayer).toBe(PlayerSymbol.O);
    expect(link.state.players[PlayerSymbol.O].type).toBe(PlayerTypes.HUMAN);
    expect(link.state.players[PlayerSymbol.X].type).toBe(
      PlayerTypes.COMPUTER,
    );
  });

  it("reads the puzzle param independently of other params", () => {
    const link = readChallengeLink(
      `?room=friday-game&puzzle=${encodeURIComponent(X_TO_MOVE_CODE)}`,
    );
    expect(link.kind).toBe("ready");
  });

  it("tolerates padding around the code", () => {
    const link = readChallengeLink(`?puzzle=%20${X_TO_MOVE_CODE}%20`);
    expect(link.kind).toBe("ready");
  });
});

describe("puzzleGameState", () => {
  const identity = {
    displayName: "Ada",
    color: Color.GREEN,
    playerShape: SymbolShape.STAR,
    opponentName: "R2",
    opponentColor: Color.PURPLE,
    opponentShape: SymbolShape.HEART,
  };

  it("gives the side to move the player's identity and the other side the opponent's", () => {
    const state = decodePuzzle(X_TO_MOVE_CODE)!;
    const seeded = puzzleGameState(state, identity);
    expect(seeded.currentPlayer).toBe(PlayerSymbol.X);
    expect(seeded.players[PlayerSymbol.X]).toEqual({
      ...state.players[PlayerSymbol.X],
      username: "Ada",
      color: Color.GREEN,
      shape: SymbolShape.STAR,
      type: PlayerTypes.HUMAN,
    });
    expect(seeded.players[PlayerSymbol.O]).toEqual({
      ...state.players[PlayerSymbol.O],
      username: "R2",
      color: Color.PURPLE,
      shape: SymbolShape.HEART,
      type: PlayerTypes.COMPUTER,
    });
  });

  it("maps the human onto O when the code says O to move", () => {
    const state = decodePuzzle(O_TO_MOVE_CODE)!;
    const seeded = puzzleGameState(state, identity);
    expect(seeded.currentPlayer).toBe(PlayerSymbol.O);
    expect(seeded.players[PlayerSymbol.O].username).toBe("Ada");
    expect(seeded.players[PlayerSymbol.O].type).toBe(PlayerTypes.HUMAN);
    expect(seeded.players[PlayerSymbol.X].username).toBe("R2");
    expect(seeded.players[PlayerSymbol.X].type).toBe(PlayerTypes.COMPUTER);
  });

  it("keeps the decoded position and pins the shared-puzzle clock", () => {
    const state = decodePuzzle(X_TO_MOVE_CODE)!;
    const seeded = puzzleGameState(state, identity);
    expect(seeded.board).toEqual(state.board);
    expect(seeded.moves).toEqual(state.moves);
    expect(seeded.moveCount).toBe(state.moveCount);
    expect(seeded.lastMoveIndex).toBe(state.lastMoveIndex);
    expect(seeded.nextToRemove).toEqual(state.nextToRemove);
    expect(seeded.variant).toBe(GameVariants.VANISH);
    expect(seeded.gameMode).toBe(GameModes.VS_COMPUTER);
    expect(seeded.aiDifficulty).toBe(AI_Difficulty.MASTER);
    expect(seeded.turnDurationMs).toBeNull();
    expect(seeded.challenge).toBe(state.challenge);
  });

  it("drops challenge mode and any clock so a shared puzzle records nothing", () => {
    const state = {
      ...decodePuzzle(X_TO_MOVE_CODE)!,
      challenge: true,
      turnDurationMs: 10_000,
      turnTimeRemaining: 9_000,
      turnDeadlineAt: 123,
    };
    const seeded = puzzleGameState(state, identity);
    expect(seeded.challenge).toBeUndefined();
    expect(seeded.turnDurationMs).toBeNull();
    expect(seeded.turnTimeRemaining).toBeUndefined();
    expect(seeded.turnDeadlineAt).toBeUndefined();
    expect(seeded.aiDifficulty).toBe(AI_Difficulty.MASTER);
  });
});
